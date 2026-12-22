//! The driver: owns the turntable and runs it against the player.

use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;

use elepe_core::error::DomainError;
use elepe_core::model::{Album, SidePlan, UtcMillis};
use elepe_core::ports::{Clock, DeviceVolume, PlaybackPort, PortErrorKind};
use elepe_core::turntable::clock::MIN_POLL;
use elepe_core::turntable::sleep::{Elapsed, slept};
use elepe_core::turntable::{Command, Effect, Fault, Observation, State, Turntable};
use thiserror::Error;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep_until};
use tracing::{debug, info, warn};

use super::view::{Event, EventSink, PlayerVolume, TurntableView};

/// How long adaptive polling stays off after the provider quota ran out.
pub const QUOTA_SUSPENSION: Duration = Duration::from_hours(1);

/// While a side plays the driver never waits longer than this, so that a sleep
/// is noticed soon after the wake. Such a wake sends nothing.
const SLEEP_WATCH: Duration = Duration::from_secs(30);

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

/// The instant a poll's answer describes: the response time minus half the
/// round trip. The player read its position about halfway through the
/// exchange, so that is when the snapshot is true.
pub fn observed_at(sent: Duration, received: Duration) -> Duration {
    let round_trip = received.saturating_sub(sent);
    received.saturating_sub(round_trip / 2)
}

enum Request {
    Command(Command, oneshot::Sender<Result<TurntableView, DomainError>>),
    View(oneshot::Sender<TurntableView>),
    Pressing(oneshot::Sender<Option<(Album, SidePlan)>>),
}

/// A cheap, cloneable way to talk to the driver. The driver stops when the
/// last handle is dropped.
#[derive(Debug, Clone)]
pub struct DriverHandle {
    requests: mpsc::Sender<Request>,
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

/// What woke the loop.
enum Wake {
    Request(Option<Request>),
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
    /// The next adaptive poll.
    poll_at: Option<Instant>,
    /// The forced check just after the side should have ended.
    tick_at: Option<Instant>,
    /// The next read of where the needle landed, while a landing is pending.
    check_at: Option<Instant>,
    /// Adaptive polling is off until then (quota exhausted).
    suspended_until: Option<Instant>,
    /// A pause failed: poll again at the fastest pace to repeat it.
    urgent: bool,
    /// The volume the last successful poll reported; `None` is a poll that
    /// found no player.
    volume: Option<DeviceVolume>,
    /// A poll has answered since the driver began. Only then does `volume`
    /// mean something: before it, "no device" would be a guess.
    seen: bool,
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
    (
        DriverHandle { requests: sender },
        DriverTask {
            requests,
            turntable: Turntable::new(),
            playback,
            clock,
            events,
            poll_at: None,
            tick_at: None,
            check_at: None,
            suspended_until: None,
            urgent: false,
            volume: None,
            seen: false,
            woke,
        },
    )
}

/// Only these states have anything to learn from the player: a side that is
/// playing, and a runout that must stay paused.
fn is_pollable(state: State) -> bool {
    matches!(state, State::Playing { .. } | State::Runout { .. })
}

impl DriverTask {
    /// Serves requests and polls the player until every handle is dropped.
    pub async fn run(mut self) {
        loop {
            let (wake, wait) = self.wait().await;
            self.notice_sleep(wait).await;
            match wake {
                Wake::Request(Some(request)) => self.serve(request).await,
                Wake::Request(None) => break,
                Wake::Timer => self.on_timer().await,
            }
        }
    }

    /// The turntable's deadline as a timer, while a side plays.
    fn deadline_at(&self) -> Option<Instant> {
        let deadline = self.turntable.deadline()?;
        Some(Instant::now() + deadline.saturating_sub(self.clock.monotonic()))
    }

    /// Acts on the first timer that is due: the turntable's deadline, which
    /// needs no read, the landing read, or a poll. A wake with none due only
    /// looked for a sleep.
    async fn on_timer(&mut self) {
        let now = self.clock.monotonic();
        if self.turntable.deadline().is_some_and(|at| at <= now) {
            warn!("the player could not be read after the side's end; giving it up");
            let effects = self.turntable.observe(Observation::DeadlineReached, now);
            self.execute(effects).await;
            self.settle();
            self.announce();
        } else if self.check_at.is_some_and(|at| at <= Instant::now()) {
            self.check_landing().await;
        } else if [self.poll_at, self.tick_at]
            .into_iter()
            .flatten()
            .any(|at| at <= Instant::now())
        {
            self.poll().await;
        }
    }

    async fn wait(&mut self) -> (Wake, Wait) {
        let now = Instant::now();
        let watch_at =
            matches!(self.turntable.state(), State::Playing { .. }).then(|| now + SLEEP_WATCH);
        let next = [
            self.deadline_at(),
            self.poll_at,
            self.tick_at,
            self.check_at,
            watch_at,
        ]
        .into_iter()
        .flatten()
        .min();
        let wait = Wait {
            planned: next.map(|at| at.saturating_duration_since(now)),
            began: Stamp::take(self.clock.as_ref()),
        };
        let wake = match next {
            Some(at) => tokio::select! {
                request = self.requests.recv() => Wake::Request(request),
                () = sleep_until(at) => Wake::Timer,
            },
            None => Wake::Request(self.requests.recv().await),
        };
        (wake, wait)
    }

    /// Tells the turntable that the computer slept, before the wake is handled.
    /// Only the wait is measured for lateness, so a slow answer or press is no
    /// sleep. The next read is only ever brought forward by it.
    async fn notice_sleep(&mut self, wait: Wait) {
        let now = Stamp::take(self.clock.as_ref());
        let previous = std::mem::replace(&mut self.woke, now);
        let Some(planned) = wait.planned else { return };
        if !matches!(self.turntable.state(), State::Playing { .. }) {
            return;
        }
        let Some(uncounted) = slept(planned, now.since(wait.began), now.since(previous)) else {
            return;
        };
        info!("the computer slept while a side played");
        let effects = self
            .turntable
            .observe(Observation::Slept { uncounted }, now.monotonic);
        self.execute(effects).await;
        let poll_at = self.poll_at;
        self.settle();
        self.poll_at = [poll_at, self.poll_at].into_iter().flatten().min();
        self.announce();
    }

    async fn serve(&mut self, request: Request) {
        match request {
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
                let now = self.clock.monotonic();
                let on_platter = self.on_platter();
                let answer = match self.turntable.handle(command, now) {
                    Ok(effects) => {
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
                    Err(error) => Err(error),
                };
                let _ = reply.send(answer);
            }
        }
    }

    /// The album and placement of the record on the platter, if there is one.
    fn on_platter(&self) -> Option<(String, u64)> {
        let album_id = self.turntable.album_id()?.to_owned();
        Some((album_id, self.turntable.placement()?))
    }

    /// Asks the player how things are and tells the turntable.
    async fn poll(&mut self) {
        self.poll_at = None;
        if self.tick_at.is_some_and(|at| at <= Instant::now()) {
            self.tick_at = None;
        }
        if !is_pollable(self.turntable.state()) {
            self.settle();
            return;
        }
        self.urgent = false;

        let sent = self.clock.monotonic();
        let answer = self.playback.state().await;
        let at = observed_at(sent, self.clock.monotonic());
        let observation = match answer {
            Ok(snapshot) => {
                self.suspended_until = None;
                self.volume = snapshot.as_ref().map(|snapshot| snapshot.volume);
                self.seen = true;
                Observation::Snapshot(snapshot)
            }
            Err(error) => {
                if error.kind == PortErrorKind::QuotaExceeded {
                    warn!("provider quota exhausted; suspending adaptive polling");
                    self.suspended_until = Some(Instant::now() + QUOTA_SUSPENSION);
                }
                Observation::PollFailed(error.kind)
            }
        };
        let effects = self.turntable.observe(observation, at);
        self.execute(effects).await;
        self.settle();
        self.announce();
    }

    /// Reads the player once to see where the needle landed, and tells the
    /// turntable. The read is no poll: it never touches the volume, what the
    /// driver has seen or the quota pause, and a failed read is only an answer
    /// that says nothing. Only when the turntable asks for something does the
    /// driver run it, plan the next poll again and announce.
    async fn check_landing(&mut self) {
        self.check_at = None;
        if !self.turntable.landing_pending() {
            return;
        }
        let sent = self.clock.monotonic();
        let answer = self.playback.state().await;
        let at = observed_at(sent, self.clock.monotonic());
        let snapshot = match answer {
            Ok(snapshot) => snapshot,
            Err(error) => {
                debug!(kind = ?error.kind, "could not read where the needle landed");
                None
            }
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
                                warn!(kind = ?error.kind, "the player did not start the side");
                                Observation::PlayFailed(error.kind)
                            }
                        };
                    let now = self.clock.monotonic();
                    queue.extend(self.turntable.observe(observation, now));
                }
                Effect::Pause => {
                    if let Err(error) = self.playback.pause().await {
                        warn!(kind = ?error.kind, "the player did not pause");
                        self.urgent = true;
                        self.events
                            .emit(Event::PauseFailed(Fault::from_kind(&error.kind)));
                    }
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
                            warn!(kind = ?error.kind, "the priming request failed; the side plays on");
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
            warn!(kind = ?error.kind, "the player's own settings were not put back");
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
        if !is_pollable(state) {
            self.poll_at = None;
            self.urgent = false;
            return;
        }
        let now = self.clock.monotonic();
        let delay = if self.urgent {
            MIN_POLL
        } else {
            self.turntable.next_poll_delay(now)
        };
        let mut at = Instant::now() + delay;
        if !self.urgent
            && let Some(until) = self.suspended_until
        {
            at = at.max(until);
        }
        self.poll_at = Some(at);
    }

    fn announce(&self) {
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
            polling_suspended: self
                .suspended_until
                .is_some_and(|until| until > Instant::now()),
            volume: self.player_volume(),
        }
    }

    fn player_volume(&self) -> PlayerVolume {
        match (self.seen, self.volume) {
            (false, _) => PlayerVolume::NotSeen,
            (true, None) => PlayerVolume::NoDevice,
            (true, Some(volume)) => PlayerVolume::Device(volume),
        }
    }
}
