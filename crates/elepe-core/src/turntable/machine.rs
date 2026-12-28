//! The turntable state machine.

use std::time::Duration;

use super::clock::{
    DRIFT_TOLERANCE_MS, MAX_POLL, MAX_UNREAD_GAP, MIN_POLL, PAUSE_RETRY_WAIT, RUNOUT_GRACE_MS,
    Reading, RunoutCause, SEEN_PLAYING, SETTLE, SideClock, UNREAD_LIMIT, WATCH_LIMIT, WATCH_POLL,
    drift_ms, fell_back, jumped_forward, poll_interval, read,
};
use super::landing::{FIRST_READ, Landing, PRIME_FIRST_READ, Step, Verdict, landed_on};
use super::layout::SideLayout;
use super::owed::{Owed, Step as OwedStep, asked_wait};
use super::record::{Outcome, Record};
use super::types::{Command, Effect, Fault, Observation, Position, SideListen, State, Unpaused};
use crate::error::DomainError;
use crate::model::{Album, SidePlan};
use crate::ports::{PlaybackSnapshot, PortErrorKind};

/// A record player as a pure state machine.
///
/// Time is an argument, never read: every method that depends on it takes a
/// monotonic `now` (see [`crate::ports::Clock::monotonic`]).
#[derive(Debug, Clone)]
pub struct Turntable {
    state: State,
    record: Option<Record>,
    clock: SideClock,
    /// The index on the side of the track on display, which means something
    /// only while `Playing`. It is stored, and not worked out from the clock,
    /// because the answer to a read tells of a moment already past.
    shown: usize,
    /// The run in progress started anywhere but the first track of the side,
    /// or had a forward jump.
    skipped: bool,
    /// Where the side was when the needle last went down.
    started_from_ms: u64,
    /// When the needle last went down, for the settle window.
    started_at: Duration,
    /// When the side was last seen playing: the drop of the needle, or a later
    /// read of it playing.
    seen_playing_at: Duration,
    /// The end of the run in progress was not seen, so it does not count.
    unseen: bool,
    /// When a sleep was last noticed: reads get their time after it, so that
    /// the network can come back.
    woke_at: Duration,
    /// Until when the runout is watched; `None` when the watch was already
    /// over as the side ran out.
    watch_until: Option<Duration>,
    /// A pause at the runout that did not arrive is not sent again before
    /// this instant.
    pause_not_before: Duration,
    /// What became of the latest pause at the runout, when it did not arrive.
    runout_unpaused: Option<Unpaused>,
    /// The provider asked us not to poll before this instant.
    backoff_until: Option<Duration>,
    fault: Option<Fault>,
    /// How many times a record has been put on the platter.
    placement: u64,
    /// The check of where the last start landed. It lives until it settles or
    /// the needle leaves the side, and a new start replaces it.
    landing: Option<Landing>,
    /// The pause of a lift or an eject that has not reached the player. It is
    /// not part of the record on the platter.
    owed: Option<Owed>,
}

impl Default for Turntable {
    fn default() -> Self {
        Self::new()
    }
}

impl Turntable {
    /// An empty turntable. It never starts anything by itself.
    pub fn new() -> Self {
        Self {
            state: State::Idle,
            record: None,
            clock: SideClock::stopped(0),
            shown: 0,
            skipped: false,
            started_from_ms: 0,
            started_at: Duration::ZERO,
            seen_playing_at: Duration::ZERO,
            unseen: false,
            woke_at: Duration::ZERO,
            watch_until: None,
            pause_not_before: Duration::ZERO,
            runout_unpaused: None,
            backoff_until: None,
            fault: None,
            placement: 0,
            landing: None,
            owed: None,
        }
    }

    /// The current state.
    pub fn state(&self) -> State {
        self.state
    }

    /// The problem the listener should be told about, if any.
    pub fn fault(&self) -> Option<Fault> {
        self.fault
    }

    /// A landing read is expected: a side was started and its landing is not
    /// settled yet. The driver drops its landing timer otherwise.
    pub fn landing_pending(&self) -> bool {
        self.landing.is_some()
    }

    /// The album on the platter.
    pub fn album_id(&self) -> Option<&str> {
        self.record.as_ref().map(Record::album_id)
    }

    /// The album on the platter and the plan it was pressed with: its sides,
    /// whatever has been learned about the album since.
    pub fn pressing(&self) -> Option<(&Album, &SidePlan)> {
        self.record.as_ref().map(Record::pressing)
    }

    /// Which time the record on the platter was put on (1 for the first load
    /// of this turntable), or `None` when the platter is empty. It is the
    /// number carried by [`SideListen::placement`] and
    /// [`Effect::LogAlbumComplete`].
    pub fn placement(&self) -> Option<u64> {
        self.record.as_ref().map(|_| self.placement)
    }

    /// Whether a playable side follows the one on the platter.
    pub fn has_next_side(&self) -> bool {
        match (&self.record, self.state.side()) {
            (Some(record), Some(side)) => record.next_playable(side).is_some(),
            _ => false,
        }
    }

    /// Where the needle is at the monotonic instant `now`, if a record is on.
    pub fn position(&self, now: Duration) -> Option<Position> {
        let side = self.state.side()?;
        let layout = self.record.as_ref()?.side(side).ok()?;
        let side_ms = self.clock.position_ms(now).min(layout.duration_ms());
        let (track, track_ms) = match self.state {
            State::Playing { .. } => {
                let start = layout.track_start_ms(self.shown)?;
                (self.shown, side_ms.saturating_sub(start))
            }
            _ => layout.locate(side_ms)?,
        };
        Some(Position {
            side,
            track,
            track_ms,
            side_ms,
        })
    }

    /// When the track after the one shown begins, by the side's clock: `None`
    /// unless a side plays, while its landing is checked and on the last track.
    /// The instant may be past.
    pub fn next_track_at(&self) -> Option<Duration> {
        let State::Playing { side } = self.state else {
            return None;
        };
        if self.landing.is_some() {
            return None;
        }
        let layout = self.record.as_ref()?.side(side).ok()?;
        let start = layout.next_start_ms(self.shown)?;
        Some(self.clock.ends_at(start))
    }

    /// Moves the track shown on to the clock's, once [`Self::next_track_at`]
    /// has come. It needs no read, and asks nothing of the player.
    pub fn show_track(&mut self, now: Duration) {
        let State::Playing { side } = self.state else {
            return;
        };
        if self.next_track_at().is_some_and(|at| at <= now)
            && let Some(track) = self.track_at(side, self.clock.position_ms(now))
        {
            self.shown = track;
        }
    }

    /// Whether a read of the player made at `at` has something to tell the
    /// turntable: only a side that plays, and a runout inside its watch, do.
    pub fn may_read(&self, at: Duration) -> bool {
        match self.state {
            State::Playing { .. } => true,
            State::Runout { .. } => self.watch_until.is_some_and(|until| at <= until),
            _ => false,
        }
    }

    /// How long to wait before polling the player again, or `None` when no
    /// poll is to be made: see [`Self::may_read`]. At the runout a poll is
    /// planned only when it falls inside the watch.
    ///
    /// While playing it is half of what is left on the side, between 1 s and
    /// 30 s; past the side's end, or a wake if that was later, it is as long
    /// as has passed since, between 1 s and 30 s, so that reads that fail are
    /// spaced out. At the runout it is 30 s. A rate-limit back-off can only
    /// lengthen it.
    pub fn next_poll_delay(&self, now: Duration) -> Option<Duration> {
        let base = match (self.state, &self.record) {
            (State::Playing { side }, Some(record)) => record.side(side).map_or(MAX_POLL, |s| {
                match now.checked_sub(self.unread_since(s.duration_ms())) {
                    Some(past) => past.clamp(MIN_POLL, MAX_UNREAD_GAP),
                    None => {
                        poll_interval(s.duration_ms().saturating_sub(self.clock.position_ms(now)))
                    }
                }
            }),
            (State::Playing { .. } | State::Runout { .. }, _) => WATCH_POLL,
            _ => return None,
        };
        let delay = match self.backoff_until {
            Some(until) => base.max(until.saturating_sub(now)),
            None => base,
        };
        self.may_read(now.saturating_add(delay)).then_some(delay)
    }

    /// The instant at which the driver must send
    /// [`Observation::DeadlineReached`], without a read: a `Retry-After` or the
    /// quota pause can outlast it. It is when a side that cannot be read is
    /// given up, when the side owed a pause would have ended, or when the watch
    /// that could still send a failed runout pause is over, just after its last
    /// instant, whichever comes first.
    pub fn deadline(&self) -> Option<Duration> {
        let owed = self.owed.as_ref().map(Owed::ends_at);
        let watch = self
            .watch_until
            .filter(|_| self.runout_unpaused == Some(Unpaused::WillRetry))
            .map(|until| until.saturating_add(Duration::from_millis(1)));
        [self.unread_deadline(), owed, watch]
            .into_iter()
            .flatten()
            .min()
    }

    /// The instant at which to read the player for the pause still owed, to be
    /// reported as [`Observation::OwedRead`]. `None` when nothing is owed, when
    /// the pause has not answered, or when it is not to be tried again.
    pub fn owed_read_at(&self) -> Option<Duration> {
        self.owed.as_ref()?.read_at()
    }

    /// When a playing side that cannot be read is given up.
    fn unread_deadline(&self) -> Option<Duration> {
        let State::Playing { side } = self.state else {
            return None;
        };
        let length = self.record.as_ref()?.side(side).ok()?.duration_ms();
        Some(self.unread_since(length).saturating_add(UNREAD_LIMIT))
    }

    /// From when a side of `length_ms` that cannot be read is waited for: its
    /// end, or the last wake if that was later.
    fn unread_since(&self, length_ms: u64) -> Duration {
        self.clock.ends_at(length_ms).max(self.woke_at)
    }

    /// What became of a pause that did not arrive, for the display: the owed
    /// pause of a lift or an eject, or one sent at the runout. `None` when no
    /// pause has failed, or nothing is left to say of it.
    pub fn unpaused(&self) -> Option<Unpaused> {
        self.owed
            .as_ref()
            .and_then(Owed::unpaused)
            .or(self.runout_unpaused)
    }

    /// Applies a listener command and returns what the driver must do.
    ///
    /// # Errors
    ///
    /// A [`DomainError`] when the command makes no sense in the current state
    /// or names a side or track that cannot be played. The turntable is left
    /// as it was.
    pub fn handle(&mut self, command: Command, now: Duration) -> Result<Vec<Effect>, DomainError> {
        let refused = DomainError::InvalidTransition {
            state: self.state.name(),
            command: command.name(),
        };
        let effects = match (self.state, command) {
            (State::Idle, Command::Load { album, plan }) => self.load(&album, &plan)?,
            (
                State::Cued { .. } | State::NeedleUp { .. } | State::Runout { .. },
                Command::SelectSide(side),
            ) => self.select_side(side)?,
            (State::Cued { side } | State::NeedleUp { side }, Command::SelectTrack(track)) => {
                self.select_track(side, track)?
            }
            (State::Cued { side }, Command::DropNeedle { track }) => {
                self.drop_cued(side, track, now)?
            }
            (State::NeedleUp { side }, Command::DropNeedle { track: None }) => {
                self.resume(side, now)?
            }
            (State::NeedleUp { side }, Command::DropNeedle { track: Some(track) }) => {
                self.drop_on_track(side, track, now)?
            }
            (State::Playing { side }, Command::LiftNeedle) => self.lift(side, now),
            (State::Runout { side }, Command::Flip) => self.flip(side).ok_or(refused)?,
            (_, Command::Eject)
            | (
                State::Idle | State::Cued { .. } | State::NeedleUp { .. } | State::Runout { .. },
                Command::PutAway,
            ) => self.eject(now),
            _ => return Err(refused),
        };
        self.fault = None;
        self.runout_unpaused = None;
        Ok(effects)
    }

    /// Takes in something the driver saw in the outside world.
    ///
    /// `now` is the instant the observation describes: for a poll, the time
    /// of the response minus half the round trip.
    pub fn observe(&mut self, observation: Observation, now: Duration) -> Vec<Effect> {
        self.tend_owed(&observation, now);
        match (self.state, observation) {
            (_, Observation::OwedRead(read)) => self.on_owed_read(read, now),
            (_, Observation::PauseReturned(result))
                if self.owed.as_ref().is_some_and(Owed::awaits_answer) =>
            {
                self.owed.take_if(|owed| !owed.answered(result, now));
                Vec::new()
            }
            (State::Playing { side }, Observation::Snapshot(snapshot)) => {
                self.on_snapshot(side, snapshot.as_ref(), now)
            }
            (State::Playing { side }, Observation::PlayFailed(kind)) => {
                self.clock = SideClock::stopped(self.started_from_ms);
                self.needle_up(side, Fault::from_kind(&kind));
                Vec::new()
            }
            (State::Playing { side }, Observation::PollFailed(kind)) => {
                self.on_poll_failed(side, &kind, now);
                Vec::new()
            }
            (State::Playing { side }, Observation::Landed(snapshot)) => {
                self.on_landed(side, snapshot.as_ref(), now)
            }
            (State::Playing { .. }, Observation::RequestReturned) => {
                self.on_request_returned(now);
                Vec::new()
            }
            // A rejected priming request is not a fault: the side plays on as
            // the player started it, and nothing more is asked for.
            (State::Playing { .. }, Observation::PrimeFailed(_)) => {
                self.landing = None;
                Vec::new()
            }
            // The player could not be read: nothing is known and nothing sent.
            (State::Playing { side }, Observation::DeadlineReached)
                if self.unread_deadline().is_some_and(|at| at <= now) =>
            {
                self.unseen = true;
                let side_ms = self.clock.position_ms(now);
                self.run_out(side, side_ms, side_ms, RunoutCause::Ended, false, now)
            }
            (State::Playing { side }, Observation::Slept { uncounted }) => {
                self.on_slept(side, uncounted, now)
            }
            // The side is over; if the player carries on inside the watch, stop
            // it again. Later it is the listener's own.
            (State::Runout { .. }, Observation::Snapshot(Some(snapshot)))
                if snapshot.is_playing && self.may_read(now) && now >= self.pause_not_before =>
            {
                vec![Effect::Pause]
            }
            // A read that shows nothing playing: there is no pause to speak of.
            (State::Runout { .. }, Observation::Snapshot(snapshot))
                if !snapshot.as_ref().is_some_and(|s| s.is_playing) =>
            {
                self.runout_unpaused = None;
                Vec::new()
            }
            (State::Runout { .. }, Observation::PauseReturned(result)) => {
                self.on_runout_pause(result, now);
                Vec::new()
            }
            (State::Runout { .. }, Observation::DeadlineReached) => {
                if self.watch_until.is_some_and(|until| until < now) {
                    self.give_up_runout_pause();
                }
                Vec::new()
            }
            // Time slept counts against the watch.
            (State::Runout { .. }, Observation::Slept { uncounted }) => {
                self.watch_until = self
                    .watch_until
                    .and_then(|until| until.checked_sub(uncounted));
                if !self.watch_reaches(self.pause_not_before) {
                    self.give_up_runout_pause();
                }
                Vec::new()
            }
            _ => Vec::new(),
        }
    }

    // --- the owed pause ---

    /// What an observation means for the owed pause, whatever it means for the
    /// record on the platter: a drop that reached the player cancels it, the
    /// end of its side gives it up, and a sleep brings every instant nearer.
    fn tend_owed(&mut self, observation: &Observation, now: Duration) {
        match observation {
            Observation::RequestReturned if matches!(self.state, State::Playing { .. }) => {
                self.owed = None;
            }
            Observation::DeadlineReached => {
                self.owed.take_if(|owed| owed.ends_at() <= now);
            }
            Observation::Slept { uncounted } => {
                if let Some(owed) = self.owed.as_mut() {
                    owed.slept(*uncounted);
                }
            }
            _ => {}
        }
    }

    /// Notes that the pause about to be sent is for `side`, from where the
    /// needle is.
    fn owe(&mut self, side: usize, now: Duration) {
        let Some(layout) = self.record.as_ref().and_then(|r| r.side(side).ok()) else {
            return;
        };
        let ends_at = self.clock.expected_end(layout.duration_ms(), now);
        self.owed = Some(Owed::new(layout.uris().to_vec(), ends_at));
    }

    fn on_owed_read(
        &mut self,
        read: Result<Option<PlaybackSnapshot>, PortErrorKind>,
        now: Duration,
    ) -> Vec<Effect> {
        let Some(owed) = self.owed.as_mut() else {
            return Vec::new();
        };
        match owed.read(read, now) {
            OwedStep::Pause => vec![Effect::Pause],
            OwedStep::Keep => Vec::new(),
            OwedStep::Gone => {
                self.owed = None;
                Vec::new()
            }
        }
    }

    // --- the pause at the runout ---

    /// The pause sent at the runout answered. One that failed is not sent again
    /// before its wait, and only inside the watch. No active device means that
    /// nothing is sounding, so there is nothing to say of it.
    fn on_runout_pause(&mut self, result: Result<(), PortErrorKind>, now: Duration) {
        let Err(kind) = result else {
            self.pause_not_before = Duration::ZERO;
            self.runout_unpaused = None;
            return;
        };
        self.pause_not_before = now.saturating_add(pause_wait(&kind));
        self.runout_unpaused = (kind != PortErrorKind::NoActiveDevice).then_some(
            if self.watch_reaches(self.pause_not_before) {
                Unpaused::WillRetry
            } else {
                Unpaused::GivenUp
            },
        );
    }

    /// Whether the watch still runs at `at`.
    fn watch_reaches(&self, at: Duration) -> bool {
        self.watch_until.is_some_and(|until| at <= until)
    }

    /// The failed runout pause, if there is one, is not to be sent again.
    fn give_up_runout_pause(&mut self) {
        self.runout_unpaused = self.runout_unpaused.map(|_| Unpaused::GivenUp);
    }

    // --- commands ---

    fn load(&mut self, album: &Album, plan: &SidePlan) -> Result<Vec<Effect>, DomainError> {
        let record = Record::new(album, plan)?;
        let first = record.first_playable().ok_or(DomainError::EmptyAlbum)?;
        self.record = Some(record);
        self.placement += 1;
        self.cue(first);
        Ok(Vec::new())
    }

    /// Puts `side` on the platter, cued at its first track. A run that was
    /// under way (the needle lifted mid-side) is abandoned: moving the arm
    /// loses the place.
    fn select_side(&mut self, side: usize) -> Result<Vec<Effect>, DomainError> {
        self.record()?.playable(side)?;
        let effects = self.abandon_run();
        self.cue(side);
        Ok(effects)
    }

    /// Cues the needle at `track` of `side`, which stays on the platter.
    fn select_track(&mut self, side: usize, track: usize) -> Result<Vec<Effect>, DomainError> {
        let start = self
            .record()?
            .playable(side)?
            .track_start_ms(track)
            .ok_or(DomainError::UnknownTrack(track))?;
        let effects = self.abandon_run();
        self.cue_at(side, start);
        Ok(effects)
    }

    /// Lowers the needle on a cued side: at `track` if given, otherwise where
    /// it was cued.
    fn drop_cued(
        &mut self,
        side: usize,
        track: Option<usize>,
        now: Duration,
    ) -> Result<Vec<Effect>, DomainError> {
        let cued = self
            .record()?
            .playable(side)?
            .locate(self.clock.position_ms(now))
            .map_or(0, |(track, _)| track);
        self.drop_on_track(side, track.unwrap_or(cued), now)
    }

    /// Starts a new run at `track` of `side`. It only counts as played through
    /// when it starts on the first track of the side.
    fn drop_on_track(
        &mut self,
        side: usize,
        track: usize,
        now: Duration,
    ) -> Result<Vec<Effect>, DomainError> {
        let layout = self.record()?.playable(side)?;
        let target = layout
            .track_start_ms(track)
            .ok_or(DomainError::UnknownTrack(track))?;
        let effects = self.start(side, track, 0, now)?;
        self.skipped = target != 0;
        Ok(effects)
    }

    fn resume(&mut self, side: usize, now: Duration) -> Result<Vec<Effect>, DomainError> {
        let layout = self.record()?.playable(side)?;
        let (track, offset) = layout
            .locate(self.clock.position_ms(now))
            .ok_or(DomainError::UnknownSide(side))?;
        self.start(side, track, offset, now)
    }

    fn lift(&mut self, side: usize, now: Duration) -> Vec<Effect> {
        self.owe(side, now);
        self.landing = None;
        self.clock.stop(now);
        self.state = State::NeedleUp { side };
        vec![Effect::Pause]
    }

    /// Turns to the next playable side. On the last one there is nothing to
    /// turn to: putting the record back is an eject.
    fn flip(&mut self, side: usize) -> Option<Vec<Effect>> {
        let next = self.record.as_ref()?.next_playable(side)?;
        self.cue(next);
        Some(Vec::new())
    }

    fn eject(&mut self, now: Duration) -> Vec<Effect> {
        if let State::Playing { side } = self.state {
            self.owe(side, now);
        } else if let Some(owed) = self.owed.as_mut() {
            owed.eject(now);
        }
        let mut effects = Vec::new();
        match self.state {
            State::Playing { side } => {
                effects.push(Effect::Pause);
                effects.extend(self.listen(side, false));
            }
            State::NeedleUp { side } => effects.extend(self.listen(side, false)),
            _ => {}
        }
        self.put_away();
        effects
    }

    // --- observations ---

    fn on_snapshot(
        &mut self,
        side: usize,
        snapshot: Option<&PlaybackSnapshot>,
        now: Duration,
    ) -> Vec<Effect> {
        // Right after a play request the player may still report its old state.
        if now.saturating_sub(self.started_at) < SETTLE {
            return Vec::new();
        }
        // While a priming request is in flight the player may still show the
        // wrong track, and reading it now would take the correction for the
        // listener moving the needle.
        if self
            .landing
            .as_ref()
            .is_some_and(|landing| landing.holds_polls(now))
        {
            return Vec::new();
        }
        self.backoff_until = None;
        let Some(layout) = self.record.as_ref().and_then(|r| r.side(side).ok()) else {
            return Vec::new();
        };
        let estimated = self.clock.position_ms(now);
        let reading = read(layout, estimated, snapshot);
        let Some(side_ms) = reading.side_ms() else {
            self.stop_clock_and_lift(side, Fault::NoDevice, now);
            return Vec::new();
        };
        let drift = drift_ms(side_ms, estimated);
        if jumped_forward(drift) {
            self.skipped = true;
        }
        self.fault = None;
        self.clock.correct(side_ms, now);
        // The hold: the title does not go back for a small correction. That
        // includes an answer a little ahead of the clock of its own instant,
        // which can still tell of a moment before the start already shown.
        if let Some(track) = self.track_at(side, side_ms)
            && (track >= self.shown || fell_back(drift))
        {
            self.shown = track;
        }
        match reading {
            Reading::Playing { .. } => {
                self.seen_playing_at = now;
                self.unseen = false;
                self.tick_after(side, now).into_iter().collect()
            }
            Reading::Paused { .. } => {
                self.landing = None;
                self.clock.stop(now);
                self.state = State::NeedleUp { side };
                Vec::new()
            }
            Reading::Runout { cause, .. } => {
                let playing = snapshot.is_some_and(|s| s.is_playing);
                // Without a stop or a stuck player on the side to show the
                // end, only a recent sighting tells it from a pause nobody saw.
                let shown = snapshot
                    .and_then(|s| s.track_uri.as_ref())
                    .is_some_and(|uri| layout.uris().contains(uri));
                self.unseen |= !shown && now.saturating_sub(self.seen_playing_at) > SEEN_PLAYING;
                self.run_out(side, side_ms, estimated, cause, playing, now)
            }
            // Handled above: no player lifts the needle.
            Reading::NoPlayer => Vec::new(),
        }
    }

    /// A request that starts the player returned: the settle window and the
    /// landing bounds count from here, not from when it was sent.
    fn on_request_returned(&mut self, now: Duration) {
        self.started_at = now;
        if let Some(landing) = self.landing.as_mut() {
            landing.request_returned(now);
        }
    }

    /// Judges a landing read and does what the landing asks for next.
    fn on_landed(
        &mut self,
        side: usize,
        snapshot: Option<&PlaybackSnapshot>,
        now: Duration,
    ) -> Vec<Effect> {
        let Some(layout) = self.record.as_ref().and_then(|r| r.side(side).ok()) else {
            return Vec::new();
        };
        let Some(landing) = self.landing.as_mut() else {
            return Vec::new();
        };
        let (track, position_ms) = (landing.track(), landing.position_ms());
        let label = layout.label();
        let track_start_ms = layout.track_start_ms(track);
        let verdict = landed_on(layout, track, snapshot);
        if verdict == Verdict::Right
            && let Some(snapshot) = snapshot
        {
            landing.note_progress(snapshot.progress_ms, now);
        }
        let resend_ms = landing.resend_position_ms(now);
        match landing.step(verdict, now) {
            Step::Settled => {
                self.landing = None;
                Vec::new()
            }
            Step::ReadAgain(after) => vec![Effect::CheckLanding { after }],
            Step::Prime => self.prime(side, track, position_ms),
            Step::Resend => {
                // The same track, from where the primed one has got to: the
                // clock starts there too, or the next poll would read the
                // difference as a jump.
                self.started_from_ms = track_start_ms.unwrap_or_default() + u64::from(resend_ms);
                self.send_side(side, track, resend_ms, now)
            }
            Step::Accept { found } => {
                self.landing = None;
                vec![Effect::Mislanded {
                    side: label,
                    requested: track,
                    found,
                }]
            }
        }
    }

    /// Asks the player to start the album at the requested track, as a
    /// context, and to be read again shortly after.
    fn prime(&self, side: usize, track: usize, position_ms: u32) -> Vec<Effect> {
        let Some(record) = self.record.as_ref() else {
            return Vec::new();
        };
        let Some(track_uri) = record
            .side(side)
            .ok()
            .and_then(|layout| layout.uris().get(track))
        else {
            return Vec::new();
        };
        vec![
            Effect::Prime {
                context_uri: record.album_uri().to_owned(),
                track_uri: track_uri.clone(),
                position_ms,
            },
            Effect::CheckLanding {
                after: PRIME_FIRST_READ,
            },
        ]
    }

    /// The computer slept while the side played: the clock catches up, and the
    /// end does not count unless a read still shows the side. A landing check
    /// is dropped, so that nothing is started after a wake.
    fn on_slept(&mut self, side: usize, uncounted: Duration, now: Duration) -> Vec<Effect> {
        self.clock.skip(uncounted);
        self.unseen = true;
        self.woke_at = now;
        self.landing = None;
        self.tick_after(side, now).into_iter().collect()
    }

    fn on_poll_failed(&mut self, side: usize, kind: &PortErrorKind, now: Duration) {
        if let PortErrorKind::RateLimited { retry_after } = kind {
            self.backoff_until = Some(now + retry_after.unwrap_or(MAX_POLL));
            return;
        }
        let fault = Fault::from_kind(kind);
        if fault.stops_playback() {
            self.stop_clock_and_lift(side, fault, now);
        } else {
            self.fault = Some(fault);
        }
    }

    /// The side is over: start its watch, pause a player that still plays, and
    /// record how it went. `side_ms` is the verdict position, not whatever
    /// progress the player reports after it stops; `estimated_ms` is where the
    /// clock had got to, past the side's end when this is seen late. A side
    /// whose end went unseen does not count as played through.
    fn run_out(
        &mut self,
        side: usize,
        side_ms: u64,
        estimated_ms: u64,
        cause: RunoutCause,
        playing: bool,
        now: Duration,
    ) -> Vec<Effect> {
        let Some(length) = self
            .record
            .as_ref()
            .map(|r| r.side(side).map_or(0, SideLayout::duration_ms))
        else {
            return Vec::new();
        };
        // Within the drift tolerance of the end counts as the end.
        let completed = !self.unseen && side_ms + DRIFT_TOLERANCE_MS >= length;
        self.landing = None;
        self.clock.stop(now);
        self.state = State::Runout { side };
        // From the end of the side, or from now if the clock is not there yet.
        let past = Duration::from_millis(estimated_ms.saturating_sub(length));
        self.watch_until = WATCH_LIMIT.checked_sub(past).map(|left| now + left);
        self.pause_not_before = Duration::ZERO;
        self.runout_unpaused = None;

        let mut effects = Vec::new();
        // A stuck player is still sounding the side, however late it is seen.
        if playing && (cause == RunoutCause::Stuck || self.may_read(now)) {
            effects.push(Effect::Pause);
        }
        let logged = self.listen(side, completed);
        if cause == RunoutCause::Stuck
            && let Some(Effect::LogSide(listen)) = &logged
        {
            effects.push(Effect::StuckAtEnd { side: listen.side });
        }
        effects.extend(logged);
        let placement = self.placement;
        if let Some(record) = self.record.as_mut()
            && record.claim_heard_in_full()
        {
            effects.push(Effect::LogAlbumComplete {
                album_id: record.album_id().to_owned(),
                placement,
            });
        }
        effects
    }

    // --- shared steps ---

    /// The track to show `side_ms` into `side`. The very end belongs to the
    /// last track that has a length: an empty one there is never shown.
    fn track_at(&self, side: usize, side_ms: u64) -> Option<usize> {
        let layout = self.record.as_ref()?.side(side).ok()?;
        let inside = side_ms.min(layout.duration_ms().saturating_sub(1));
        layout.locate(inside).map(|(track, _)| track)
    }

    fn record(&self) -> Result<&Record, DomainError> {
        self.record.as_ref().ok_or(DomainError::EmptyAlbum)
    }

    /// Puts `side` face up, needle up at its first track.
    fn cue(&mut self, side: usize) {
        self.cue_at(side, 0);
    }

    /// Puts `side` face up with the needle up, `at_ms` into the side.
    fn cue_at(&mut self, side: usize, at_ms: u64) {
        self.state = State::Cued { side };
        self.clock = SideClock::stopped(at_ms);
        self.skipped = false;
        self.backoff_until = None;
    }

    /// Reports the run a lifted needle leaves behind when the arm moves.
    fn abandon_run(&mut self) -> Vec<Effect> {
        match self.state {
            State::NeedleUp { side } => self.listen(side, false).into_iter().collect(),
            _ => Vec::new(),
        }
    }

    /// Takes the record off.
    fn put_away(&mut self) {
        self.state = State::Idle;
        self.landing = None;
        self.record = None;
        self.clock = SideClock::stopped(0);
        self.skipped = false;
        self.backoff_until = None;
    }

    /// Lowers the needle on `track` of `side`, `offset_ms` into the track. The
    /// start is checked once it is requested: see [`Landing`].
    fn start(
        &mut self,
        side: usize,
        track: usize,
        offset_ms: u64,
        now: Duration,
    ) -> Result<Vec<Effect>, DomainError> {
        let layout = self.record()?.playable(side)?;
        let start = layout
            .track_start_ms(track)
            .ok_or(DomainError::UnknownTrack(track))?;
        let position_ms = u32::try_from(offset_ms).unwrap_or(u32::MAX);

        self.started_from_ms = start + offset_ms;
        self.seen_playing_at = now;
        self.unseen = false;
        self.landing = Some(Landing::new(track, position_ms, now));
        self.state = State::Playing { side };
        Ok(self.send_side(side, track, position_ms, now))
    }

    /// Requests the side's own URIs from `track`, `position_ms` into it, and
    /// starts the clock from `now` at the place the needle went down. The same
    /// request starts a side and sends it again after a correction.
    fn send_side(
        &mut self,
        side: usize,
        track: usize,
        position_ms: u32,
        now: Duration,
    ) -> Vec<Effect> {
        let Some(uris) = self
            .record
            .as_ref()
            .and_then(|r| r.side(side).ok())
            .map(|layout| layout.uris().to_vec())
        else {
            return Vec::new();
        };
        self.started_at = now;
        self.clock = SideClock::running(self.started_from_ms, now);
        // Where the needle goes down, which is not `track` when that one has
        // no length.
        if let Some(shown) = self.track_at(side, self.started_from_ms) {
            self.shown = shown;
        }
        let mut effects = vec![Effect::PlaySide {
            uris,
            offset: track,
            position_ms,
        }];
        effects.extend(self.tick_after(side, now));
        effects.push(Effect::CheckLanding { after: FIRST_READ });
        effects
    }

    /// The forced check: the instant the clock reaches the end of the side plus
    /// the grace. It lands exactly when a player stuck at the end becomes a
    /// runout, and a clock held in the tail does not push it later.
    fn tick_after(&self, side: usize, now: Duration) -> Option<Effect> {
        let length = self.record.as_ref()?.side(side).ok()?.duration_ms();
        Some(Effect::ScheduleTick {
            at: self
                .clock
                .expected_end(length.saturating_add(RUNOUT_GRACE_MS), now),
        })
    }

    fn stop_clock_and_lift(&mut self, side: usize, fault: Fault, now: Duration) {
        self.clock.stop(now);
        self.needle_up(side, fault);
    }

    fn needle_up(&mut self, side: usize, fault: Fault) {
        self.landing = None;
        self.state = State::NeedleUp { side };
        self.fault = Some(fault);
    }

    /// Notes how `side` went and reports it.
    fn listen(&mut self, side: usize, completed: bool) -> Option<Effect> {
        let skipped = self.skipped;
        let placement = self.placement;
        let record = self.record.as_mut()?;
        let label = record.side(side).ok()?.label();
        record.finish(side, Outcome { completed, skipped });
        Some(Effect::LogSide(SideListen {
            album_id: record.album_id().to_owned(),
            placement,
            side: label,
            completed,
            skipped,
        }))
    }
}

/// How long a pause that failed with `kind` waits before it is sent again.
fn pause_wait(kind: &PortErrorKind) -> Duration {
    asked_wait(kind).unwrap_or_default().max(PAUSE_RETRY_WAIT)
}
