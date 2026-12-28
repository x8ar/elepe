//! The driver: owns the turntable and runs it against the player.

use std::collections::VecDeque;
use std::future::pending;
use std::sync::{Arc, Weak};
use std::time::Duration;

use elepe_core::error::DomainError;
use elepe_core::model::{Album, SidePlan, UtcMillis};
use elepe_core::ports::{
    Clock, DeviceVolume, PlaybackPort, PlaybackSnapshot, PortErrorKind, PortResult,
};
use elepe_core::turntable::sleep::{Elapsed, slept};
use elepe_core::turntable::{Command, Effect, Fault, Observation, State, Turntable, Unpaused};
use thiserror::Error;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinHandle;
use tokio::time::{Instant, sleep_until};
use tracing::{debug, info, warn};

use super::view::{Event, EventSink, PlayerVolume, TurntableView};

/// How long adaptive polling stays off after the provider quota ran out.
pub const QUOTA_SUSPENSION: Duration = Duration::from_hours(1);

/// While a side plays, its runout is watched or a pause is owed, the driver
/// never waits longer than this, so that a sleep is noticed soon after the
/// wake. Such a wake sends nothing.
const SLEEP_WATCH: Duration = Duration::from_secs(30);

/// The shortest time between two looks at the player that the window's focus
/// asks for, whatever they read.
const LOOK_GAP: Duration = Duration::from_secs(5);

/// Requests queued for the driver before senders have to wait.
const QUEUE_DEPTH: usize = 16;

/// Why a request to the driver failed.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum DriverError {
    /// The turntable refused the command.
    #[error(transparent)]
    Domain(#[from] DomainError),
    /// The driver task is no longer running.
    #[error("the turntable driver has stopped")]
    Stopped,
}

impl DriverError {
    /// The word the log gets for this error: the turntable's refusal code, or
    /// `Stopped`.
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Domain(refused) => refused.code(),
            Self::Stopped => "Stopped",
        }
    }
}

/// While this is kept after [`DriverHandle::put_away`], no record goes on: the
/// driver refuses every command but an eject. Dropping it, however its owner
/// ends, is what gives the turntable back, so nothing has to be sent.
#[derive(Debug, Default)]
pub struct Hold;

/// Why the record was not put away.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum PutAwayError {
    /// A side plays. It goes on, and there is no hold.
    #[error("a side is playing")]
    SidePlaying,
    /// The driver task is no longer running.
    #[error("the turntable driver has stopped")]
    Stopped,
}

/// The instant a poll's answer describes: the response time minus half the
/// round trip. The player read its position about halfway through the
/// exchange, so that is when the snapshot is true.
pub fn observed_at(sent: Duration, received: Duration) -> Duration {
    let round_trip = received.saturating_sub(sent);
    received.saturating_sub(round_trip / 2)
}

/// What a look at the player found, and so what is left to do about the volume.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Look {
    /// Nothing is known and nothing is to be read: a look too soon after the
    /// last one, reads suspended, or a read that brought no answer.
    Nothing,
    /// The player was read, and this is its volume.
    Volume(DeviceVolume),
    /// The player was not read, or it reads as no player: the volume is to be
    /// read on its own, which also finds the device a drop would use.
    OnlyVolume,
}

enum Request {
    Look(oneshot::Sender<Look>),
    Command(Command, oneshot::Sender<Result<TurntableView, DomainError>>),
    PutAway(Weak<Hold>, oneshot::Sender<Result<(), PutAwayError>>),
    View(oneshot::Sender<TurntableView>),
    Pressing(oneshot::Sender<Option<(Album, SidePlan)>>),
    /// Answered once no try of an owed pause is due or out.
    OwedSettled(oneshot::Sender<()>),
}

/// A cheap, cloneable way to talk to the driver. The driver stops when the
/// last handle is dropped.
#[derive(Debug, Clone)]
pub struct DriverHandle {
    requests: mpsc::Sender<Request>,
    /// How many reads of the player are under way, dropped ones included.
    reads: watch::Receiver<usize>,
}

impl DriverHandle {
    /// Sends a command and returns the view once its effects have run.
    pub async fn command(&self, command: Command) -> Result<TurntableView, DriverError> {
        let (reply, answer) = oneshot::channel();
        self.requests
            .send(Request::Command(command, reply))
            .await
            .map_err(|_| DriverError::Stopped)?;
        Ok(answer.await.map_err(|_| DriverError::Stopped)??)
    }

    /// Puts the record away, as an eject does, unless a side plays. It is one
    /// request, so no needle drop fits between the check and the eject. From
    /// then on every command but an eject is refused for as long as `hold` is
    /// kept. One install at a time holds it: a later put-back takes it over.
    ///
    /// A request given up before the driver gets to it does nothing.
    pub async fn put_away(&self, hold: &Arc<Hold>) -> Result<(), PutAwayError> {
        let (reply, answer) = oneshot::channel();
        self.requests
            .send(Request::PutAway(Arc::downgrade(hold), reply))
            .await
            .map_err(|_| PutAwayError::Stopped)?;
        answer.await.map_err(|_| PutAwayError::Stopped)?
    }

    /// Looks at the player now, for a window that got the focus: at most one
    /// look in five seconds. While a side plays, or its runout is watched,
    /// this is a poll, or it waits for the one under way, and the turntable
    /// takes it in like any other; otherwise nothing is read here. It never
    /// starts anything, and never holds up a command.
    pub async fn look(&self) -> Result<Look, DriverError> {
        let (reply, answer) = oneshot::channel();
        self.requests
            .send(Request::Look(reply))
            .await
            .map_err(|_| DriverError::Stopped)?;
        answer.await.map_err(|_| DriverError::Stopped)
    }

    /// Waits until the one try of an owed pause that is due now is over, or
    /// nothing is owed, and then until no read of the player is under way. A
    /// read that was dropped still runs, and may be renewing the login. A try
    /// held back for a later instant is not waited for.
    pub async fn settled(&self) -> Result<(), DriverError> {
        let (reply, answer) = oneshot::channel();
        self.requests
            .send(Request::OwedSettled(reply))
            .await
            .map_err(|_| DriverError::Stopped)?;
        answer.await.map_err(|_| DriverError::Stopped)?;
        self.reads
            .clone()
            .wait_for(|under_way| *under_way == 0)
            .await
            .map_err(|_| DriverError::Stopped)?;
        Ok(())
    }

    /// The current view.
    pub async fn view(&self) -> Result<TurntableView, DriverError> {
        let (reply, answer) = oneshot::channel();
        self.requests
            .send(Request::View(reply))
            .await
            .map_err(|_| DriverError::Stopped)?;
        answer.await.map_err(|_| DriverError::Stopped)
    }

    /// The album on the platter and the plan it was pressed with, or `None`
    /// when the platter is empty. A read like [`Self::view`]: it does not
    /// touch the player and announces nothing.
    pub async fn pressing(&self) -> Result<Option<(Album, SidePlan)>, DriverError> {
        let (reply, answer) = oneshot::channel();
        self.requests
            .send(Request::Pressing(reply))
            .await
            .map_err(|_| DriverError::Stopped)?;
        answer.await.map_err(|_| DriverError::Stopped)
    }
}

/// Both clocks at one instant.
#[derive(Debug, Clone, Copy)]
struct Stamp {
    monotonic: Duration,
    wall: UtcMillis,
}

impl Stamp {
    fn take(clock: &dyn Clock) -> Self {
        Self {
            monotonic: clock.monotonic(),
            wall: clock.now_utc(),
        }
    }

    /// What passed on each clock since `earlier`.
    fn since(self, earlier: Self) -> Elapsed {
        let wall_ms = u64::try_from(self.wall.0.saturating_sub(earlier.wall.0)).unwrap_or(0);
        Elapsed {
            monotonic: self.monotonic.saturating_sub(earlier.monotonic),
            wall: Duration::from_millis(wall_ms),
        }
    }
}

/// How a wait was meant to go, and when it began.
#[derive(Debug, Clone, Copy)]
struct Wait {
    /// `None` when there was no timer: nothing can be late.
    planned: Option<Duration>,
    began: Stamp,
}

/// Why the player is being read, and so what its answer is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Purpose {
    Poll,
    Landing,
    /// Before a pause that did not arrive is tried again.
    Owed,
}

/// What a read task brings back: the player's answer and when, on the
/// monotonic clock, the request was sent and the answer received.
struct Answer {
    state: PortResult<Option<PlaybackSnapshot>>,
    sent: Duration,
    received: Duration,
}

/// The read under way. Dropping it detaches the task, which runs to its end:
/// a login renewal in it must not be cut short.
type Reading = Option<(Purpose, JoinHandle<Answer>)>;

/// Waits for the read under way and frees the slot. A task that did not finish
/// brings no answer. With no read this never returns.
async fn finished(reading: &mut Reading) -> (Purpose, Option<Answer>) {
    let Some((purpose, task)) = reading else {
        return pending().await;
    };
    let purpose = *purpose;
    let answer = task.await.ok();
    *reading = None;
    if answer.is_none() {
        warn!("a read of the player did not finish");
    }
    (purpose, answer)
}

/// Counts a read as under way for as long as its task holds this, however the
/// task ends.
struct UnderWay(Arc<watch::Sender<usize>>);

impl UnderWay {
    fn new(reads: &Arc<watch::Sender<usize>>) -> Self {
        reads.send_modify(|under_way| *under_way += 1);
        Self(Arc::clone(reads))
    }
}

impl Drop for UnderWay {
    fn drop(&mut self) {
        self.0.send_modify(|under_way| *under_way -= 1);
    }
}

/// Sleeps until `at`, or for ever without one.
async fn until(at: Option<Instant>) {
    match at {
        Some(at) => sleep_until(at).await,
        None => pending().await,
    }
}

/// What woke the loop.
enum Wake {
    Request(Option<Request>),
    /// The read under way ended: `None` when its task did not finish.
    Answer(Purpose, Option<Answer>),
    /// A timer fired: see [`DriverTask::on_timer`].
    Timer,
}

/// The driver's event loop. Run it on any Tokio runtime with
/// [`DriverTask::run`].
pub struct DriverTask {
    requests: mpsc::Receiver<Request>,
    turntable: Turntable,
    playback: Arc<dyn PlaybackPort>,
    clock: Arc<dyn Clock>,
    events: Arc<dyn EventSink>,
    /// The one read of the player that may be under way.
    reading: Reading,
    /// Counts every read under way, for whoever waits for them to end.
    reads: Arc<watch::Sender<usize>>,
    /// The hold of the latest put-away, gone when its owner lets it go.
    hold: Weak<Hold>,
    /// Those waiting for the try of an owed pause to be over.
    closing: Vec<oneshot::Sender<()>>,
    /// When the last look that was not turned away came in.
    looked_at: Option<Instant>,
    /// The looks waiting for the poll under way.
    looks: Vec<oneshot::Sender<Look>>,
    /// The next adaptive poll.
    poll_at: Option<Instant>,
    /// The forced check just after the side should have ended.
    tick_at: Option<Instant>,
    /// The next read of where the needle landed, while a landing is pending.
    check_at: Option<Instant>,
    /// Adaptive polling is off until then (quota exhausted).
    suspended_until: Option<Instant>,
    /// The volume the last successful poll reported; `None` is a poll that
    /// found no player.
    volume: Option<DeviceVolume>,
    /// A poll has answered since the driver began. Only then does `volume`
    /// mean something: before it, "no device" would be a guess.
    seen: bool,
    /// The log was told that polls fail, and has not been told of an answer
    /// since.
    reads_failing: bool,
    /// What the turntable said of a failed pause at the end of the last turn,
    /// for the log.
    unpaused: Option<Unpaused>,
    /// When the loop last woke.
    woke: Stamp,
}

/// Builds a driver: the handle to talk to it and the task to run.
pub fn driver(
    playback: Arc<dyn PlaybackPort>,
    clock: Arc<dyn Clock>,
    events: Arc<dyn EventSink>,
) -> (DriverHandle, DriverTask) {
    let (sender, requests) = mpsc::channel(QUEUE_DEPTH);
    let woke = Stamp::take(clock.as_ref());
    let (reads, under_way) = watch::channel(0);
    (
        DriverHandle {
            requests: sender,
            reads: under_way,
        },
        DriverTask {
            requests,
            turntable: Turntable::new(),
            playback,
            clock,
            events,
            reading: None,
            reads: Arc::new(reads),
            hold: Weak::new(),
            closing: Vec::new(),
            looked_at: None,
            looks: Vec::new(),
            poll_at: None,
            tick_at: None,
            check_at: None,
            suspended_until: None,
            volume: None,
            seen: false,
            reads_failing: false,
            unpaused: None,
            woke,
        },
    )
}

impl DriverTask {
    /// Serves requests and polls the player until every handle is dropped.
    /// Writes are awaited here, in order; reads have a task of their own.
    pub async fn run(mut self) {
        loop {
            let (wake, wait) = self.wait().await;
            let answered = matches!(wake, Wake::Answer(..));
            let slept = self.notice_sleep(wait, answered).await;
            match wake {
                Wake::Request(Some(request)) => self.serve(request).await,
                Wake::Request(None) => break,
                // What was read before the sleep says nothing of now.
                Wake::Answer(..) if slept => {}
                Wake::Answer(purpose, answer) => match purpose {
                    Purpose::Poll => self.take_poll(answer).await,
                    Purpose::Landing => self.take_landing(answer).await,
                    Purpose::Owed => self.take_owed(answer).await,
                },
                Wake::Timer => self.on_timer().await,
            }
            self.answer_closing();
            self.note_unpaused();
        }
    }

    /// Writes what became of a failed pause, when that changed. It is looked at
    /// once a turn, so it covers every way the turntable can get there.
    fn note_unpaused(&mut self) {
        let now = self.turntable.unpaused();
        let before = std::mem::replace(&mut self.unpaused, now);
        match (before, now) {
            (Some(Unpaused::GivenUp), Some(Unpaused::GivenUp)) => {}
            (_, Some(Unpaused::GivenUp)) => warn!("a failed pause will not be tried again"),
            (Some(Unpaused::WillRetry), None) => info!("a failed pause is no longer owed"),
            _ => {}
        }
    }

    /// One of the turntable's instants, on the timers' own clock.
    fn timer_at(&self, at: Duration) -> Instant {
        Instant::now() + at.saturating_sub(self.clock.monotonic())
    }

    /// Acts on the first timer that is due: the turntable's deadline or the
    /// next track's start, which need no read, the landing read, the read
    /// before an owed pause is tried again, or a poll. A read due while another
    /// is under way waits for it, so it stays due. A wake with none due only
    /// looked for a sleep.
    async fn on_timer(&mut self) {
        let now = self.clock.monotonic();
        if self.turntable.deadline().is_some_and(|at| at <= now) {
            // The deadline is also the end of an owed side, or of the watch:
            // only a side that plays is given up for not being read.
            let played = matches!(self.turntable.state(), State::Playing { .. });
            let effects = self.turntable.observe(Observation::DeadlineReached, now);
            if played && matches!(self.turntable.state(), State::Runout { .. }) {
                warn!("the player could not be read after the side's end; giving it up");
            }
            self.execute(effects).await;
            self.settle();
            self.announce();
        } else if self.turntable.next_track_at().is_some_and(|at| at <= now) {
            // Only the title moves on: no read is planned or moved by it.
            self.announce();
        } else if self.reading.is_some() {
            // Woken to look for a sleep: there is one read slot.
        } else if self.check_at.is_some_and(|at| at <= Instant::now()) {
            self.check_landing();
        } else if self.turntable.owed_read_at().is_some_and(|at| at <= now) {
            self.read(Purpose::Owed);
        } else if [self.poll_at, self.tick_at]
            .into_iter()
            .flatten()
            .any(|at| at <= Instant::now())
        {
            self.poll();
        }
    }

    /// Whether something is timed by the turntable: a side that plays, a
    /// runout inside its watch, or a pause still owed. A sleep moves all of
    /// them.
    fn timed(&self) -> bool {
        self.turntable.may_read(self.clock.monotonic()) || self.turntable.deadline().is_some()
    }

    async fn wait(&mut self) -> (Wake, Wait) {
        let now = Instant::now();
        let watch_at = self.timed().then(|| now + SLEEP_WATCH);
        // The reads' timers wait while the one slot is taken.
        let idle = self.reading.is_none();
        let owed_at = self.turntable.owed_read_at().map(|at| self.timer_at(at));
        let reads = [self.poll_at, self.tick_at, self.check_at, owed_at]
            .into_iter()
            .filter(|_| idle);
        let deadline_at = self.turntable.deadline().map(|at| self.timer_at(at));
        // No read is needed for it, so a read under way does not hold it.
        let track_at = self.turntable.next_track_at().map(|at| self.timer_at(at));
        let next = [deadline_at, track_at, watch_at]
            .into_iter()
            .chain(reads)
            .flatten()
            .min();
        let wait = Wait {
            planned: next.map(|at| at.saturating_duration_since(now)),
            began: Stamp::take(self.clock.as_ref()),
        };
        // In this order: a press goes before an answer it may overtake.
        let wake = tokio::select! {
            biased;
            request = self.requests.recv() => Wake::Request(request),
            (purpose, answer) = finished(&mut self.reading) => Wake::Answer(purpose, answer),
            () = until(next) => Wake::Timer,
        };
        (wake, wait)
    }

    /// Tells the turntable that the computer slept, before the wake is handled,
    /// and says whether it did. Only the wait is measured for lateness, so a
    /// slow answer or press is no sleep. A read sent before the sleep, under
    /// way or just `answered`, is dropped and made again at once. Otherwise the
    /// next read is only ever brought forward.
    async fn notice_sleep(&mut self, wait: Wait, answered: bool) -> bool {
        let now = Stamp::take(self.clock.as_ref());
        let previous = std::mem::replace(&mut self.woke, now);
        let Some(planned) = wait.planned else {
            return false;
        };
        // A runout after its watch still takes a sleep noticed by a request.
        if !matches!(
            self.turntable.state(),
            State::Playing { .. } | State::Runout { .. }
        ) && self.turntable.deadline().is_none()
        {
            return false;
        }
        let Some(uncounted) = slept(planned, now.since(wait.began), now.since(previous)) else {
            return false;
        };
        info!("the computer slept while a side played, was watched or was owed a pause");
        let lost = self.drop_read() || answered;
        let effects = self
            .turntable
            .observe(Observation::Slept { uncounted }, now.monotonic);
        self.execute(effects).await;
        let poll_at = self.poll_at;
        self.settle();
        let again = lost.then(|| self.after_suspension(Instant::now()));
        self.poll_at = [poll_at, self.poll_at, again].into_iter().flatten().min();
        self.announce();
        true
    }

    async fn serve(&mut self, request: Request) {
        match request {
            Request::Look(reply) => self.look(reply),
            Request::OwedSettled(reply) => self.closing.push(reply),
            Request::View(reply) => {
                let _ = reply.send(self.view());
            }
            Request::Pressing(reply) => {
                let pressing = self
                    .turntable
                    .pressing()
                    .map(|(album, plan)| (album.clone(), plan.clone()));
                let _ = reply.send(pressing);
            }
            Request::Command(command, reply) => {
                // With the record put away for an install, none goes on. An
                // eject passes: closing Elepé sends one.
                let answer = if self.hold.strong_count() > 0 && !matches!(command, Command::Eject) {
                    Err(DomainError::InvalidTransition {
                        state: self.turntable.state().name(),
                        command: command.name(),
                    })
                } else {
                    self.apply(command).await
                };
                let _ = reply.send(answer);
            }
            Request::PutAway(hold, reply) => self.put_away(hold, reply).await,
        }
    }

    /// Hands a command to the turntable and runs what it asks for.
    async fn apply(&mut self, command: Command) -> Result<TurntableView, DomainError> {
        let now = self.clock.monotonic();
        let on_platter = self.on_platter();
        let effects = self.turntable.handle(command, now)?;
        // The press overtakes the read: its answer is dropped. A refused
        // command changes nothing, so it keeps it.
        self.drop_read();
        self.execute(effects).await;
        if let Some((album_id, placement)) = on_platter
            && self.turntable.state() == State::Idle
        {
            self.hand_back().await;
            self.events.emit(Event::RecordPutBack {
                album_id,
                placement,
            });
        }
        self.settle();
        self.announce();
        Ok(self.view())
    }

    /// See [`DriverHandle::put_away`].
    async fn put_away(
        &mut self,
        hold: Weak<Hold>,
        reply: oneshot::Sender<Result<(), PutAwayError>>,
    ) {
        // Whoever gave up no longer expects the record to move.
        if reply.is_closed() {
            return;
        }
        // The turntable refuses it for one reason only: a side plays.
        let answer = match self.apply(Command::PutAway).await {
            Ok(_) => {
                self.hold = hold;
                Ok(())
            }
            Err(_) => Err(PutAwayError::SidePlaying),
        };
        let _ = reply.send(answer);
    }

    /// Reads the player for a look, or has it wait for the poll under way. A
    /// landing check already watches the player, and its read is not to be
    /// pushed back by a slow one.
    fn look(&mut self, reply: oneshot::Sender<Look>) {
        let now = Instant::now();
        let soon = self.looked_at.is_some_and(|at| now < at + LOOK_GAP);
        if soon || self.suspended() {
            let _ = reply.send(Look::Nothing);
            return;
        }
        self.looked_at = Some(now);
        let watched =
            !self.turntable.landing_pending() && self.turntable.may_read(self.clock.monotonic());
        if watched && self.reading.is_none() {
            self.poll();
        }
        if watched && matches!(self.reading, Some((Purpose::Poll, _))) {
            self.looks.push(reply);
        } else {
            let _ = reply.send(Look::OnlyVolume);
        }
    }

    /// Answers the looks that were waiting for a poll.
    fn answer_looks(&mut self, found: Look) {
        for reply in self.looks.drain(..) {
            let _ = reply.send(found);
        }
    }

    /// Gives up the read under way, if there is one, and says whether there
    /// was. Whoever waited for it learns nothing.
    fn drop_read(&mut self) -> bool {
        self.answer_looks(Look::Nothing);
        self.reading.take().is_some()
    }

    /// Answers those waiting for an owed pause, once its try is neither due
    /// nor out. A try held back for later is none that can be waited for.
    fn answer_closing(&mut self) {
        let out = matches!(self.reading, Some((Purpose::Owed, _)));
        let now = self.clock.monotonic();
        if out || self.turntable.owed_read_at().is_some_and(|at| at <= now) {
            return;
        }
        for reply in self.closing.drain(..) {
            let _ = reply.send(());
        }
    }

    /// The album and placement of the record on the platter, if there is one.
    fn on_platter(&self) -> Option<(String, u64)> {
        let album_id = self.turntable.album_id()?.to_owned();
        Some((album_id, self.turntable.placement()?))
    }

    /// Reads the player in a task of its own, so that no press waits for it.
    /// The task notes the instants itself: the loop may be busy by then.
    fn read(&mut self, purpose: Purpose) {
        let playback = Arc::clone(&self.playback);
        let clock = Arc::clone(&self.clock);
        let under_way = UnderWay::new(&self.reads);
        let task = tokio::spawn(async move {
            let _under_way = under_way;
            let sent = clock.monotonic();
            let state = playback.state().await;
            Answer {
                state,
                sent,
                received: clock.monotonic(),
            }
        });
        self.reading = Some((purpose, task));
    }

    /// Sends a poll to ask how things are.
    fn poll(&mut self) {
        self.poll_at = None;
        // The forced check stays due until a read is sent after it.
        if self.tick_at.is_some_and(|at| at <= Instant::now()) {
            self.tick_at = None;
        }
        let now = self.clock.monotonic();
        if !self.turntable.may_read(now) {
            self.settle();
            return;
        }
        self.read(Purpose::Poll);
    }

    /// Tells the turntable what a poll found. Without an answer there is
    /// nothing to tell, and the next poll is planned.
    async fn take_poll(&mut self, answer: Option<Answer>) {
        let Some(Answer {
            state,
            sent,
            received,
        }) = answer
        else {
            self.settle();
            self.answer_looks(Look::Nothing);
            return;
        };
        let found = match &state {
            Ok(Some(snapshot)) => Look::Volume(snapshot.volume),
            Ok(None) => Look::OnlyVolume,
            Err(_) => Look::Nothing,
        };
        let at = observed_at(sent, received);
        let observation = match state {
            Ok(snapshot) => {
                if std::mem::take(&mut self.reads_failing) {
                    info!("the player can be read again");
                }
                self.suspended_until = None;
                self.volume = snapshot.as_ref().map(|snapshot| snapshot.volume);
                self.seen = true;
                Observation::Snapshot(snapshot)
            }
            Err(error) => {
                if matches!(error.kind, PortErrorKind::QuotaExceeded { .. }) {
                    warn!("provider quota exhausted; suspending adaptive polling");
                    self.suspended_until = Some(Instant::now() + QUOTA_SUSPENSION);
                } else if !std::mem::replace(&mut self.reads_failing, true) {
                    // Once: polls repeat for as long as the fault lasts.
                    warn!(kind = error.kind.code(), "the player could not be read");
                }
                Observation::PollFailed(error.kind)
            }
        };
        let effects = self.turntable.observe(observation, at);
        self.execute(effects).await;
        self.settle();
        self.announce();
        // After the state event, so that what the poll saw is shown first.
        self.answer_looks(found);
    }

    /// Sends one read to see where the needle landed.
    fn check_landing(&mut self) {
        self.check_at = None;
        if self.turntable.landing_pending() {
            self.read(Purpose::Landing);
        }
    }

    /// Tells the turntable where the needle landed. The read is no poll: it
    /// never touches the volume, what the driver has seen or the quota pause,
    /// and a failed read, or one with no answer, only says nothing. Only when
    /// the turntable asks for something does the driver run it, plan the next
    /// poll again and announce.
    async fn take_landing(&mut self, answer: Option<Answer>) {
        let (snapshot, at) = match answer {
            Some(Answer {
                state,
                sent,
                received,
            }) => {
                let snapshot = state.unwrap_or_else(|error| {
                    debug!(
                        kind = error.kind.code(),
                        "could not read where the needle landed"
                    );
                    None
                });
                (snapshot, observed_at(sent, received))
            }
            None => (None, self.clock.monotonic()),
        };
        let effects = self.turntable.observe(Observation::Landed(snapshot), at);
        // Nothing or only another read: nothing the listener or the poll pace
        // can see has changed.
        let quiet = effects
            .iter()
            .all(|effect| matches!(effect, Effect::CheckLanding { .. }));
        self.execute(effects).await;
        if !quiet {
            self.settle();
            self.announce();
        }
    }

    /// Tells the turntable what the read for an owed pause found, and sends the
    /// pause if it asks for it. It is no poll: it never touches the record on
    /// the platter, the volume, what the driver has seen, the quota pause or
    /// the next poll. It announces only when what is to be said of the pause
    /// changes. A read with no answer counts as a failed one.
    async fn take_owed(&mut self, answer: Option<Answer>) {
        let (read, at) = match answer {
            Some(Answer {
                state, received, ..
            }) => (state.map_err(|error| error.kind), received),
            None => (Err(PortErrorKind::Unexpected), self.clock.monotonic()),
        };
        if let Err(kind) = &read {
            debug!(
                kind = kind.code(),
                "could not read the player before pausing it again"
            );
        }
        let said = self.turntable.unpaused();
        // The waits count from the answer: no position is taken from it.
        let effects = self.turntable.observe(Observation::OwedRead(read), at);
        self.execute(effects).await;
        if self.turntable.unpaused() != said {
            self.announce();
        }
    }

    /// Carries out what the turntable asked for, and whatever its reaction to
    /// a failure asks for in turn.
    async fn execute(&mut self, effects: Vec<Effect>) {
        let mut queue: VecDeque<Effect> = effects.into();
        while let Some(effect) = queue.pop_front() {
            match effect {
                Effect::PlaySide {
                    uris,
                    offset,
                    position_ms,
                } => {
                    let observation =
                        match self.playback.play_side(&uris, offset, position_ms).await {
                            Ok(()) => Observation::RequestReturned,
                            Err(error) => {
                                warn!(
                                    kind = error.kind.code(),
                                    "the player did not start the side"
                                );
                                Observation::PlayFailed(error.kind)
                            }
                        };
                    let now = self.clock.monotonic();
                    queue.extend(self.turntable.observe(observation, now));
                }
                Effect::Pause => {
                    let paused = self.playback.pause().await.map_err(|error| error.kind);
                    if let Err(kind) = &paused {
                        warn!(kind = kind.code(), "the player did not pause");
                        self.events.emit(Event::PauseFailed(Fault::from_kind(kind)));
                    }
                    let now = self.clock.monotonic();
                    let observation = Observation::PauseReturned(paused);
                    queue.extend(self.turntable.observe(observation, now));
                }
                Effect::ScheduleTick { at } => {
                    let delay = at.saturating_sub(self.clock.monotonic());
                    self.tick_at = Some(Instant::now() + delay);
                }
                Effect::CheckLanding { after } => {
                    self.check_at = Some(Instant::now() + after);
                }
                Effect::Prime {
                    context_uri,
                    track_uri,
                    position_ms,
                } => {
                    info!("the side started on another track; priming the requested one");
                    let observation = match self
                        .playback
                        .prime(&context_uri, &track_uri, position_ms)
                        .await
                    {
                        Ok(()) => Observation::RequestReturned,
                        Err(error) => {
                            warn!(
                                kind = error.kind.code(),
                                "the priming request failed; the side plays on"
                            );
                            Observation::PrimeFailed(error.kind)
                        }
                    };
                    let now = self.clock.monotonic();
                    queue.extend(self.turntable.observe(observation, now));
                }
                Effect::Mislanded {
                    side,
                    requested,
                    found,
                } => {
                    warn!(
                        side = %side,
                        requested = requested + 1,
                        found = found + 1,
                        "the needle landed on another track again; the side plays on"
                    );
                }
                Effect::StuckAtEnd { side } => {
                    info!(
                        side = %side,
                        "the player did not stop at the end of the side; paused it (is crossfade on?)"
                    );
                }
                Effect::LogSide(listen) => self.events.emit(Event::SideListened(listen)),
                Effect::LogAlbumComplete {
                    album_id,
                    placement,
                } => {
                    self.events.emit(Event::AlbumHeardInFull {
                        album_id,
                        placement,
                    });
                }
            }
        }
    }

    /// The record went back in its sleeve: lets the player put back what
    /// playing changed in its own settings. A failure is only logged; the
    /// record is back either way.
    async fn hand_back(&self) {
        if let Err(error) = self.playback.release().await {
            warn!(
                kind = error.kind.code(),
                "the player's own settings were not put back"
            );
        }
    }

    /// Plans the next poll from the turntable's state.
    fn settle(&mut self) {
        let state = self.turntable.state();
        if !matches!(state, State::Playing { .. }) {
            self.tick_at = None;
        }
        if !self.turntable.landing_pending() {
            self.check_at = None;
        }
        let now = self.clock.monotonic();
        let Some(delay) = self.turntable.next_poll_delay(now) else {
            self.poll_at = None;
            return;
        };
        let at = self.after_suspension(Instant::now() + delay);
        // A quota pause may outlast the watch: then there is nothing to plan.
        let due = now + at.saturating_duration_since(Instant::now());
        self.poll_at = self.turntable.may_read(due).then_some(at);
    }

    /// `at`, or the end of the quota pause if that is later.
    fn after_suspension(&self, at: Instant) -> Instant {
        self.suspended_until.map_or(at, |until| at.max(until))
    }

    /// Sends the state, with the track the clock has reached: after a sleep or
    /// a failed read no answer has moved it on.
    fn announce(&mut self) {
        self.turntable.show_track(self.clock.monotonic());
        self.events.emit(Event::State(self.view()));
    }

    fn view(&self) -> TurntableView {
        let now = self.clock.monotonic();
        TurntableView {
            state: self.turntable.state(),
            album_id: self.turntable.album_id().map(str::to_owned),
            position: self.turntable.position(now),
            fault: self.turntable.fault(),
            has_next_side: self.turntable.has_next_side(),
            polling_suspended: self.suspended(),
            volume: self.player_volume(),
            unpaused: self.turntable.unpaused(),
        }
    }

    /// Whether the quota pause is in force.
    fn suspended(&self) -> bool {
        self.suspended_until
            .is_some_and(|until| until > Instant::now())
    }

    fn player_volume(&self) -> PlayerVolume {
        match (self.seen, self.volume) {
            (false, _) => PlayerVolume::NotSeen,
            (true, None) => PlayerVolume::NoDevice,
            (true, Some(volume)) => PlayerVolume::Device(volume),
        }
    }
}
