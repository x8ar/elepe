//! The side-position clock, adaptive polling and runout detection.

use std::time::Duration;

use super::layout::SideLayout;
use crate::ports::PlaybackSnapshot;

/// A jump bigger than this between the local clock and the measured position
/// means the listener moved the needle (or the player did).
pub const DRIFT_TOLERANCE_MS: u64 = 3_000;
/// The last stretch of a side. A stop here is the end of the side, and a
/// reading of the last track here that would pull the clock back is how the
/// player reports its tail, not a seek.
pub const RUNOUT_TAIL_MS: u64 = 2_000;
/// How long past the end of a side a player that still reports the last track
/// playing, inside the tail, is given before it counts as stuck and is paused.
pub const RUNOUT_GRACE_MS: u64 = 1_500;
/// How long after the expected end of a side a confirming poll is forced: the
/// instant the grace runs out ([`RUNOUT_GRACE_MS`]). By then a player that
/// stopped by itself has said so, and one that is stuck is paused.
pub const FINAL_CHECK_DELAY: Duration = Duration::from_millis(RUNOUT_GRACE_MS);
/// Shortest poll interval while playing.
pub const MIN_POLL: Duration = Duration::from_secs(1);
/// Longest poll interval while playing.
pub const MAX_POLL: Duration = Duration::from_secs(30);
/// Poll interval at the runout, while it is watched.
pub const WATCH_POLL: Duration = Duration::from_secs(30);
/// How long a runout is watched, from the end of the side: what starts to play
/// inside it is Spotify carrying on, and is paused.
pub const WATCH_LIMIT: Duration = Duration::from_mins(5);
/// The shortest wait before a pause that did not arrive at the runout is sent
/// again.
pub const PAUSE_RETRY_WAIT: Duration = Duration::from_secs(30);
/// The wait after a pause refused for the provider quota with no wait given.
pub const QUOTA_PAUSE_WAIT: Duration = Duration::from_hours(1);
/// After asking the player to start, snapshots are ignored for this long: the
/// player may still report what it was doing before.
pub const SETTLE: Duration = Duration::from_secs(2);
/// How recently a side must have been seen playing for an end that Spotify does
/// not show on the side to count. Spotify drops a paused player after a while,
/// so no player, or nothing of the side, may also be a pause nobody saw. With
/// reads [`MAX_POLL`] apart it leaves room for one refused read and a slow
/// answer.
pub const SEEN_PLAYING: Duration = Duration::from_secs(90);
/// Longest wait between reads that fail after the side's end. Until then each
/// wait is as long as the time passed since the end, so it doubles.
pub const MAX_UNREAD_GAP: Duration = Duration::from_secs(30);
/// How long after the side's end a player that cannot be read is given up.
pub const UNREAD_LIMIT: Duration = Duration::from_mins(5);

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

    /// Moves a running clock on by time the monotonic clock did not count.
    pub fn skip(&mut self, uncounted: Duration) {
        let skipped_ms = u64::try_from(uncounted.as_millis()).unwrap_or(u64::MAX);
        self.anchor_ms = self.anchor_ms.saturating_add(skipped_ms);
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

    /// The monotonic instant at which a running clock reaches `duration_ms`,
    /// also once that instant is past.
    pub fn ends_at(&self, duration_ms: u64) -> Duration {
        self.anchor_at
            .saturating_add(Duration::from_millis(duration_ms))
            .saturating_sub(Duration::from_millis(self.anchor_ms))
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

/// Whether the player is behind the local clock by more than the tolerance,
/// which means the listener (or the player) went back, and not that an answer
/// was slow.
pub fn fell_back(drift: i64) -> bool {
    drift < -i64::try_from(DRIFT_TOLERANCE_MS).unwrap_or(i64::MAX)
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
    /// The player kept reporting the tail of the last track as playing past
    /// the grace.
    Stuck,
    /// The player is on an item that is not on this side, or on one before
    /// the tail.
    OffSide,
}

/// What a polled snapshot says about the side being played.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reading {
    /// Still on the side and playing.
    Playing {
        /// Where the clock goes: the measured position, or the clock itself
        /// when the player reports the tail of the last track behind it.
        side_ms: u64,
    },
    /// The player is paused before the tail, on any track.
    Paused {
        /// Measured position within the side.
        side_ms: u64,
    },
    /// The side is over.
    Runout {
        /// Why.
        cause: RunoutCause,
        /// The verdict position within the side, capped at its end.
        side_ms: u64,
    },
    /// There is no player to read, and the side is not about to end.
    NoPlayer,
}

impl Reading {
    /// The position within the side the verdict puts the needle at, or `None`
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

/// Interprets a poll against the side being played.
///
/// `estimated_ms` is what the local clock believed just before the snapshot.
/// A player that plays is judged from the clock, raised to a position the
/// snapshot measures ahead of it on the side, and never from a progress that
/// went back.
///
/// A player that stopped on the side is judged by where it says it stopped, so
/// that a pause seen late stays a pause. It is the end only when that place is
/// in the tail, or when it is the clean stop (the side's first URI at 0, which
/// says nothing about where the needle is) and the clock is in the tail or
/// past it. Without a player, or without an item of the side, the clock alone
/// decides that the side is over; whether such an end counts depends on how
/// recently the side was seen playing ([`SEEN_PLAYING`]).
pub fn read(
    layout: &SideLayout,
    estimated_ms: u64,
    snapshot: Option<&PlaybackSnapshot>,
) -> Reading {
    let length = layout.duration_ms();
    let in_tail = |ms: u64| ms.saturating_add(RUNOUT_TAIL_MS) >= length;
    let end = |cause, at: u64| Reading::Runout {
        cause,
        side_ms: at.min(length),
    };

    let Some(snapshot) = snapshot else {
        return if in_tail(estimated_ms) {
            end(RunoutCause::Ended, estimated_ms)
        } else {
            Reading::NoPlayer
        };
    };
    let expected_track = layout.locate(estimated_ms).map_or(0, |(track, _)| track);
    let on_side = snapshot
        .track_uri
        .as_deref()
        .and_then(|uri| layout.index_of(uri, expected_track))
        .and_then(|track| Some((track, layout.track_start_ms(track)?)));
    let Some((track, start)) = on_side else {
        // Something else is playing, or nothing: it is the end only when it
        // has stopped by itself in the tail.
        let cause = if snapshot.is_playing || !in_tail(estimated_ms) {
            RunoutCause::OffSide
        } else {
            RunoutCause::Ended
        };
        return end(cause, estimated_ms);
    };

    let progress = u64::from(snapshot.progress_ms);
    let measured = start + progress;
    let at = estimated_ms.max(measured);
    if !snapshot.is_playing {
        // By URI, not by index: a side may repeat its first track.
        let clean_stop = progress == 0
            && in_tail(estimated_ms)
            && snapshot.track_uri.as_ref() == layout.uris().first();
        return if in_tail(measured) || clean_stop {
            end(RunoutCause::Ended, at)
        } else {
            Reading::Paused { side_ms: measured }
        };
    }
    if track + 1 == layout.track_count() && in_tail(measured) {
        if at >= length.saturating_add(RUNOUT_GRACE_MS) {
            return end(RunoutCause::Stuck, at);
        }
        if measured < estimated_ms {
            // The player reports its tail frozen or dipping: not a seek.
            return Reading::Playing {
                side_ms: estimated_ms,
            };
        }
    }
    Reading::Playing { side_ms: measured }
}

#[cfg(test)]
mod properties;
#[cfg(test)]
mod tests;
