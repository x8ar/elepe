//! The turntable state machine.

use std::time::Duration;

use super::clock::{
    DRIFT_TOLERANCE_MS, FINAL_CHECK_DELAY, IDLE_POLL, MAX_POLL, Reading, SETTLE, SideClock,
    drift_ms, jumped_forward, poll_interval, read,
};
use super::layout::SideLayout;
use super::record::{Outcome, Record};
use super::types::{Command, Effect, Fault, Observation, Position, SideListen, State};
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
    /// The side in progress had a forward jump or an unexpected restart.
    skipped: bool,
    /// Where the side was when the needle last went down.
    started_from_ms: u64,
    /// When the needle last went down, for the settle window.
    started_at: Duration,
    /// The provider asked us not to poll before this instant.
    backoff_until: Option<Duration>,
    fault: Option<Fault>,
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
            skipped: false,
            started_from_ms: 0,
            started_at: Duration::ZERO,
            backoff_until: None,
            fault: None,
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

    /// The album on the platter.
    pub fn album_id(&self) -> Option<&str> {
        self.record.as_ref().map(Record::album_id)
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
        let (track, track_ms) = layout.locate(side_ms)?;
        Some(Position {
            side,
            track,
            track_ms,
            side_ms,
        })
    }

    /// How long to wait before polling the player again.
    ///
    /// While playing it is half of what is left on the side, between 1 s and
    /// 10 s; otherwise 30 s. A rate-limit back-off can only lengthen it.
    pub fn next_poll_delay(&self, now: Duration) -> Duration {
        let base = match (self.state, &self.record) {
            (State::Playing { side }, Some(record)) => record.side(side).map_or(IDLE_POLL, |s| {
                poll_interval(s.duration_ms().saturating_sub(self.clock.position_ms(now)))
            }),
            _ => IDLE_POLL,
        };
        match self.backoff_until {
            Some(until) => base.max(until.saturating_sub(now)),
            None => base,
        }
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
            (State::Cued { .. }, Command::SelectSide(side)) => self.select_side(side)?,
            (State::Cued { side }, Command::DropNeedle { track }) => {
                let track = track.unwrap_or(0);
                self.drop_on_track(side, track, now)?
            }
            (State::NeedleUp { side }, Command::DropNeedle { track: None }) => {
                self.resume(side, now)?
            }
            (State::NeedleUp { side }, Command::DropNeedle { track: Some(track) }) => {
                self.drop_on_track(side, track, now)?
            }
            (State::Playing { side }, Command::LiftNeedle) => self.lift(side, now),
            (State::Runout { side }, Command::Flip) => self.flip(side),
            (_, Command::Eject) => self.eject(),
            _ => return Err(refused),
        };
        self.fault = None;
        Ok(effects)
    }

    /// Takes in something the driver saw in the outside world.
    ///
    /// `now` is the instant the observation describes: for a poll, the time
    /// of the response minus half the round trip.
    pub fn observe(&mut self, observation: Observation, now: Duration) -> Vec<Effect> {
        match (self.state, observation) {
            (State::Playing { side }, Observation::Snapshot(snapshot)) => {
                self.on_snapshot(side, snapshot, now)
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
            // The side is over; if the player carries on anyway, stop it again.
            (State::Runout { .. }, Observation::Snapshot(Some(snapshot)))
                if snapshot.is_playing =>
            {
                vec![Effect::Pause]
            }
            _ => Vec::new(),
        }
    }

    // --- commands ---

    fn load(&mut self, album: &Album, plan: &SidePlan) -> Result<Vec<Effect>, DomainError> {
        let record = Record::new(album, plan)?;
        let first = record.first_playable().ok_or(DomainError::EmptyAlbum)?;
        self.record = Some(record);
        self.cue(first);
        Ok(Vec::new())
    }

    fn select_side(&mut self, side: usize) -> Result<Vec<Effect>, DomainError> {
        self.record()?.playable(side)?;
        self.cue(side);
        Ok(Vec::new())
    }

    /// Plays `track` of `side` from its start. Counts as a skip unless the
    /// needle is landing exactly where it already was.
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
        if target != self.clock.position_ms(now) {
            self.skipped = true;
        }
        self.start(side, track, 0, now)
    }

    fn resume(&mut self, side: usize, now: Duration) -> Result<Vec<Effect>, DomainError> {
        let layout = self.record()?.playable(side)?;
        let (track, offset) = layout
            .locate(self.clock.position_ms(now))
            .ok_or(DomainError::UnknownSide(side))?;
        self.start(side, track, offset, now)
    }

    fn lift(&mut self, side: usize, now: Duration) -> Vec<Effect> {
        self.clock.stop(now);
        self.state = State::NeedleUp { side };
        vec![Effect::Pause]
    }

    fn flip(&mut self, side: usize) -> Vec<Effect> {
        match self.record.as_ref().and_then(|r| r.next_playable(side)) {
            Some(next) => self.cue(next),
            None => self.put_away(),
        }
        Vec::new()
    }

    fn eject(&mut self) -> Vec<Effect> {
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
        snapshot: Option<PlaybackSnapshot>,
        now: Duration,
    ) -> Vec<Effect> {
        // Right after a play request the player may still report its old state.
        if now.saturating_sub(self.started_at) < SETTLE {
            return Vec::new();
        }
        self.backoff_until = None;
        let Some(snapshot) = snapshot else {
            self.stop_clock_and_lift(side, Fault::NoDevice, now);
            return Vec::new();
        };
        let Some(layout) = self.record.as_ref().and_then(|r| r.side(side).ok()) else {
            return Vec::new();
        };
        let estimated = self.clock.position_ms(now);
        let reading = read(layout, estimated, &snapshot);
        let side_ms = reading.side_ms();
        if jumped_forward(drift_ms(side_ms, estimated)) {
            self.skipped = true;
        }
        self.fault = None;
        self.clock.correct(side_ms, now);
        match reading {
            Reading::Playing { .. } => self.tick_after(side, now).into_iter().collect(),
            Reading::Paused { .. } => {
                self.clock.stop(now);
                self.state = State::NeedleUp { side };
                Vec::new()
            }
            Reading::Runout { .. } => self.run_out(side, side_ms, now),
        }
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

    /// The side is over: pause, and record how it went.
    fn run_out(&mut self, side: usize, side_ms: u64, now: Duration) -> Vec<Effect> {
        let Some(length) = self
            .record
            .as_ref()
            .map(|r| r.side(side).map_or(0, SideLayout::duration_ms))
        else {
            return Vec::new();
        };
        // Within the drift tolerance of the end counts as the end.
        let completed = side_ms + DRIFT_TOLERANCE_MS >= length;
        self.clock.stop(now);
        self.state = State::Runout { side };

        let mut effects = vec![Effect::Pause];
        effects.extend(self.listen(side, completed));
        if let Some(record) = &self.record
            && record.next_playable(side).is_none()
            && record.heard_in_full()
        {
            effects.push(Effect::LogAlbumComplete {
                album_id: record.album_id().to_owned(),
            });
        }
        effects
    }

    // --- shared steps ---

    fn record(&self) -> Result<&Record, DomainError> {
        self.record.as_ref().ok_or(DomainError::EmptyAlbum)
    }

    /// Puts `side` face up, needle up, nothing heard yet.
    fn cue(&mut self, side: usize) {
        self.state = State::Cued { side };
        self.clock = SideClock::stopped(0);
        self.skipped = false;
        self.backoff_until = None;
    }

    /// Takes the record off.
    fn put_away(&mut self) {
        self.state = State::Idle;
        self.record = None;
        self.clock = SideClock::stopped(0);
        self.skipped = false;
        self.backoff_until = None;
    }

    /// Lowers the needle on `track` of `side`, `offset_ms` into the track.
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
        let uris = layout.uris().to_vec();
        let position_ms = u32::try_from(offset_ms).unwrap_or(u32::MAX);

        self.started_from_ms = start + offset_ms;
        self.started_at = now;
        self.clock = SideClock::running(self.started_from_ms, now);
        self.state = State::Playing { side };
        let mut effects = vec![Effect::PlaySide {
            uris,
            offset: track,
            position_ms,
        }];
        effects.extend(self.tick_after(side, now));
        Ok(effects)
    }

    /// The forced check: shortly after the side should have ended.
    fn tick_after(&self, side: usize, now: Duration) -> Option<Effect> {
        let length = self.record.as_ref()?.side(side).ok()?.duration_ms();
        Some(Effect::ScheduleTick {
            at: self.clock.expected_end(length, now) + FINAL_CHECK_DELAY,
        })
    }

    fn stop_clock_and_lift(&mut self, side: usize, fault: Fault, now: Duration) {
        self.clock.stop(now);
        self.needle_up(side, fault);
    }

    fn needle_up(&mut self, side: usize, fault: Fault) {
        self.state = State::NeedleUp { side };
        self.fault = Some(fault);
    }

    /// Notes how `side` went and reports it.
    fn listen(&mut self, side: usize, completed: bool) -> Option<Effect> {
        let skipped = self.skipped;
        let record = self.record.as_mut()?;
        let label = record.side(side).ok()?.label();
        record.finish(side, Outcome { completed, skipped });
        Some(Effect::LogSide(SideListen {
            album_id: record.album_id().to_owned(),
            side: label,
            completed,
            skipped,
        }))
    }
}
