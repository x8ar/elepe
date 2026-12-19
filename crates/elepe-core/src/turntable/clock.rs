//! The side-position clock, adaptive polling and runout detection.

use std::time::Duration;

use super::layout::SideLayout;
use crate::ports::PlaybackSnapshot;

/// A jump bigger than this between the local clock and the measured position
/// means the listener moved the needle (or the player did).
pub const DRIFT_TOLERANCE_MS: u64 = 3_000;
/// The last track counts as ended when this close to its end.
pub const RUNOUT_MARGIN_MS: u64 = 1_500;
/// How long after the expected end of a side a confirming poll is forced.
pub const FINAL_CHECK_DELAY: Duration = Duration::from_millis(750);
/// Shortest poll interval while playing.
pub const MIN_POLL: Duration = Duration::from_secs(1);
/// Longest poll interval while playing.
pub const MAX_POLL: Duration = Duration::from_secs(10);
/// Poll interval while paused or idle.
pub const IDLE_POLL: Duration = Duration::from_secs(30);
/// After asking the player to start, snapshots are ignored for this long: the
/// player may still report what it was doing before.
pub const SETTLE: Duration = Duration::from_secs(2);

/// A running or frozen estimate of the position within a side.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SideClock {
    anchor_ms: u64,
    anchor_at: Duration,
    running: bool,
}

impl SideClock {
    /// A clock frozen at `position_ms`.
    pub const fn stopped(position_ms: u64) -> Self {
        Self {
            anchor_ms: position_ms,
            anchor_at: Duration::ZERO,
            running: false,
        }
    }

    /// A clock that is at `position_ms` at the monotonic instant `at` and runs.
    pub const fn running(position_ms: u64, at: Duration) -> Self {
        Self {
            anchor_ms: position_ms,
            anchor_at: at,
            running: true,
        }
    }

    /// Whether the clock is advancing.
    pub const fn is_running(&self) -> bool {
        self.running
    }

    /// The estimated position at the monotonic instant `now`.
    pub fn position_ms(&self, now: Duration) -> u64 {
        if !self.running {
            return self.anchor_ms;
        }
        let elapsed = now.saturating_sub(self.anchor_at);
        let elapsed_ms = u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX);
        self.anchor_ms.saturating_add(elapsed_ms)
    }

    /// Freezes the clock where it is.
    pub fn stop(&mut self, now: Duration) {
        self.anchor_ms = self.position_ms(now);
        self.anchor_at = now;
        self.running = false;
    }

    /// Lets a frozen clock run on from where it stopped.
    pub fn start(&mut self, now: Duration) {
        self.anchor_at = now;
        self.running = true;
    }

    /// Re-anchors on a measured position and returns the drift: measured
    /// minus estimated, in milliseconds.
    pub fn correct(&mut self, observed_ms: u64, now: Duration) -> i64 {
        let drift = drift_ms(observed_ms, self.position_ms(now));
        self.anchor_ms = observed_ms;
        self.anchor_at = now;
        drift
    }

    /// The monotonic instant at which a side of `duration_ms` will end.
    pub fn expected_end(&self, duration_ms: u64, now: Duration) -> Duration {
        let remaining = duration_ms.saturating_sub(self.position_ms(now));
        now + Duration::from_millis(remaining)
    }
}

/// Measured minus estimated position, in milliseconds.
pub fn drift_ms(measured_ms: u64, estimated_ms: u64) -> i64 {
    let signed = |ms: u64| i64::try_from(ms).unwrap_or(i64::MAX);
    signed(measured_ms).saturating_sub(signed(estimated_ms))
}

/// Whether the player is ahead of the local clock by more than the tolerance,
/// which means the listener (or the player) jumped forward.
pub fn jumped_forward(drift: i64) -> bool {
    drift > i64::try_from(DRIFT_TOLERANCE_MS).unwrap_or(i64::MAX)
}

/// How often to poll while playing, given the time left on the side: half of
/// it, but never faster than [`MIN_POLL`] nor slower than [`MAX_POLL`].
pub fn poll_interval(remaining_ms: u64) -> Duration {
    Duration::from_millis(remaining_ms / 2).clamp(MIN_POLL, MAX_POLL)
}

/// Why the side is over.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunoutCause {
    /// The player stopped by itself, or is gone, or is on nothing, at the end.
    Ended,
    /// The player kept reporting the end of the last track as playing past the
    /// grace.
    Stuck,
    /// The last track is within the runout margin of its end.
    LastTrackEnding,
    /// The player stopped on the last track.
    LastTrackStopped,
    /// The player is on an item that is not on this side, or on nothing.
    OffSide,
}

/// What a polled snapshot says about the side being played.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reading {
    /// Still on the side and playing.
    Playing {
        /// Measured position within the side.
        side_ms: u64,
    },
    /// The player is paused before the last track.
    Paused {
        /// Measured position within the side.
        side_ms: u64,
    },
    /// The side is over.
    Runout {
        /// Why.
        cause: RunoutCause,
        /// Position within the side when it ended.
        side_ms: u64,
    },
    /// There is no player to read.
    NoPlayer,
}

impl Reading {
    /// The measured position within the side, whatever the verdict, or `None`
    /// without a player.
    pub const fn side_ms(self) -> Option<u64> {
        match self {
            Self::Playing { side_ms } | Self::Paused { side_ms } | Self::Runout { side_ms, .. } => {
                Some(side_ms)
            }
            Self::NoPlayer => None,
        }
    }
}

/// Interprets a snapshot against the side being played.
///
/// `estimated_ms` is what the local clock believed just before the snapshot;
/// it picks between repeated URIs and measures the drift.
pub fn read(
    layout: &SideLayout,
    estimated_ms: u64,
    snapshot: Option<&PlaybackSnapshot>,
) -> Reading {
    let Some(snapshot) = snapshot else {
        return Reading::NoPlayer;
    };
    let off_side = Reading::Runout {
        cause: RunoutCause::OffSide,
        side_ms: estimated_ms.min(layout.duration_ms()),
    };
    let expected_track = layout.locate(estimated_ms).map_or(0, |(track, _)| track);
    let found = snapshot
        .track_uri
        .as_deref()
        .and_then(|uri| layout.index_of(uri, expected_track));
    let Some(track) = found else {
        return off_side;
    };
    let (Some(start), Some(length)) = (
        layout.track_start_ms(track),
        layout.track_duration_ms(track),
    ) else {
        return off_side;
    };

    let progress = u64::from(snapshot.progress_ms);
    let side_ms = start + progress;
    let is_last = track + 1 == layout.track_count();
    let runout = |cause| Reading::Runout { cause, side_ms };

    if is_last && progress + RUNOUT_MARGIN_MS >= length {
        runout(RunoutCause::LastTrackEnding)
    } else if is_last && !snapshot.is_playing {
        runout(RunoutCause::LastTrackStopped)
    } else if !snapshot.is_playing {
        Reading::Paused { side_ms }
    } else {
        Reading::Playing { side_ms }
    }
}

#[cfg(test)]
mod properties;
#[cfg(test)]
mod tests;
