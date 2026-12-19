//! Which track a started side landed on, and what to do when it is the wrong
//! one.
//!
//! The player sometimes starts another track of the side than the one asked
//! for. After every start (a drop, a resume, or the side sent again by a
//! correction) the turntable reads the player, judges the read with
//! [`landed_on`], and lets a [`Landing`] decide the next step. Everything here
//! is pure: the module never reads a clock, the caller passes `now` (a
//! monotonic instant, like the rest of the turntable) with every read.
//!
//! # Schedule
//!
//! ```text
//!   Checking --wrong--> Priming --right, or no later than RESEND_BY--> Verifying
//!      |                   |                                              |
//!   right, or              +-- reads again every REREAD                right: settled
//!   gave up: settled          while there is time                      wrong: accepted
//!      |                                                               gave up: settled
//!      +-- reads again every REREAD until GIVE_UP
//! ```
//!
//! - The first read comes [`FIRST_READ`] after the request that started the
//!   side returns, and a read that cannot tell ([`Verdict::Inconclusive`]) is
//!   repeated every [`REREAD`] until [`GIVE_UP`] after that request returned.
//!   Another read is made only if it still falls before the bound, so `now +
//!   REREAD < since + GIVE_UP`.
//! - A wrong read asks for one priming request ([`Step::Prime`]). Its first
//!   read comes [`PRIME_FIRST_READ`] after it returns, and then every
//!   [`REREAD`]. The side is sent again ([`Step::Resend`]) on the first read
//!   that shows the requested track, or on the last read that fits before
//!   [`RESEND_BY`] after the priming request returned, shown or not. It is
//!   sent from where the latest right read puts the track
//!   ([`Landing::resend_position_ms`]), so the listener does not hear the
//!   track restart; with no right read it is sent from the position of the
//!   start.
//! - After the second send of the side one last read follows. A wrong track
//!   there is accepted ([`Step::Accept`]): nothing more is sent. There is no
//!   way back from there to priming, so a start primes at most once and sends
//!   the side at most twice.
//!
//! `since` is the instant the latest request of the start returned. The caller
//! reports it with [`Landing::request_returned`], because a request takes a
//! while (the live ones took 1.2 to 1.7 s) and the player only starts to show
//! the track once it has answered. Until then [`Step::Prime`] and
//! [`Step::Resend`] have moved it to the instant of the read that asked for the
//! request, so a caller that never reports a return still gets bounds that
//! count from the request it belongs to.
//!
//! # Tunable
//!
//! Every constant is a first estimate from a probe of the player, and is
//! confirmed or tuned by the live gate of the change (a maintainer task). A
//! tuning change touches only the constants and the tests that pin them.

use std::time::Duration;

use super::clock::SETTLE;
use super::layout::SideLayout;
use crate::ports::PlaybackSnapshot;

/// First landing read, after the request that started the side returns.
pub const FIRST_READ: Duration = Duration::from_millis(300);
/// How long to wait before reading again while a read is inconclusive.
pub const REREAD: Duration = Duration::from_millis(250);
/// The landing is given up this long after the request that started the side
/// returned. The live requests took 1.2 to 1.7 s, so counting from when the
/// request was sent left too few reads.
pub const GIVE_UP: Duration = Duration::from_secs(2);
/// First read after a priming request returns.
pub const PRIME_FIRST_READ: Duration = Duration::from_millis(300);
/// The side is sent again at the latest this long after the priming request
/// returned.
pub const RESEND_BY: Duration = Duration::from_millis(1_500);

// While a landing is being checked or verified, the settle window after the
// request (`SETTLE`, which also counts from the return of the request) is what
// keeps polls out. The landing must give up inside it, or a poll could read the
// player before it settled.
const _: () = assert!(GIVE_UP.as_millis() <= SETTLE.as_millis());

/// What one read of the player says about the landing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    /// The requested track is playing.
    Right,
    /// Another track of the same side is playing, the one at index `found`.
    Wrong {
        /// Index of that track on the side.
        found: usize,
    },
    /// The read cannot tell: nothing is playing the side yet, or the read
    /// failed.
    Inconclusive,
}

/// Judges one read of the player against the track `requested` of `layout`.
///
/// Only a track of the side that is playing counts. A paused player, no
/// track, no player, or a track that is not on the side (usually the item
/// that played before the drop) is inconclusive. A URI that appears more than
/// once on the side is judged by URI, so any of its positions is right.
pub fn landed_on(
    layout: &SideLayout,
    requested: usize,
    snapshot: Option<&PlaybackSnapshot>,
) -> Verdict {
    let Some(wanted) = layout.uris().get(requested) else {
        return Verdict::Inconclusive;
    };
    let Some(snapshot) = snapshot.filter(|snapshot| snapshot.is_playing) else {
        return Verdict::Inconclusive;
    };
    let Some(uri) = snapshot.track_uri.as_deref() else {
        return Verdict::Inconclusive;
    };
    if uri == wanted {
        return Verdict::Right;
    }
    layout
        .index_of(uri, requested)
        .map_or(Verdict::Inconclusive, |found| Verdict::Wrong { found })
}

/// Where a start is in its landing check.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stage {
    /// Reading the player after the side's own request.
    Checking,
    /// The priming request went out: waiting to see the requested track.
    Priming,
    /// The side was sent again: one last look, and nothing more is sent.
    Verifying,
}

/// What to do after one read of the player.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// The landing is over and nothing more is sent.
    Settled,
    /// Read the player again after this long.
    ReadAgain(Duration),
    /// Make the priming request for the requested track.
    Prime,
    /// Send the side again, from the same track and position.
    Resend,
    /// The correction did not take: the side plays on from track `found`.
    Accept {
        /// Index of the track that plays.
        found: usize,
    },
}

/// The landing check of one start of a side.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Landing {
    track: usize,
    position_ms: u32,
    /// The instant the latest request of this start returned: the side
    /// request, then the priming request, then the side request again. Until
    /// it is reported, the instant the request was asked for.
    since: Duration,
    stage: Stage,
    /// How far into the requested track the latest right read found the
    /// player, and the instant of that read.
    right_read: Option<(u32, Duration)>,
}

impl Landing {
    /// The check of a side started at `now` on `track`, `position_ms` into it.
    pub fn new(track: usize, position_ms: u32, now: Duration) -> Self {
        Self {
            track,
            position_ms,
            since: now,
            stage: Stage::Checking,
            right_read: None,
        }
    }

    /// The track the listener asked for.
    pub fn track(&self) -> usize {
        self.track
    }

    /// How far into that track the start was asked to be.
    pub fn position_ms(&self) -> u32 {
        self.position_ms
    }

    /// The request that started this stage (the side, the priming request, or
    /// the side again) returned at `now`: every bound counts from here.
    pub fn request_returned(&mut self, now: Duration) {
        self.since = now;
    }

    /// The requested track was read playing, `progress_ms` into it, at `at`.
    pub fn note_progress(&mut self, progress_ms: u32, at: Duration) {
        self.right_read = Some((progress_ms, at));
    }

    /// Where to send the side again at `now`: where the latest right read puts
    /// the requested track (its progress plus the time since that read), so
    /// the listener does not hear it start over. With no right read, the
    /// position the start was asked for.
    pub fn resend_position_ms(&self, now: Duration) -> u32 {
        self.right_read
            .map_or(self.position_ms, |(progress_ms, at)| {
                let elapsed = u32::try_from(now.saturating_sub(at).as_millis()).unwrap_or(u32::MAX);
                progress_ms.saturating_add(elapsed)
            })
    }

    /// Takes one read at `now` and says what comes next.
    ///
    /// `Prime` and `Resend` re-anchor the bounds on `now`, which is the instant
    /// of the request they ask for.
    pub fn step(&mut self, verdict: Verdict, now: Duration) -> Step {
        match (self.stage, verdict) {
            (Stage::Priming, Verdict::Right) => self.resend(now),
            (Stage::Priming, _) if self.fits(now, RESEND_BY) => Step::ReadAgain(REREAD),
            (Stage::Priming, _) => self.resend(now),
            (Stage::Checking, Verdict::Wrong { .. }) => {
                self.stage = Stage::Priming;
                self.since = now;
                Step::Prime
            }
            (Stage::Verifying, Verdict::Wrong { found }) => Step::Accept { found },
            (_, Verdict::Inconclusive) if self.fits(now, GIVE_UP) => Step::ReadAgain(REREAD),
            (_, Verdict::Right | Verdict::Inconclusive) => Step::Settled,
        }
    }

    /// Whether the normal poll should be ignored at `now`: while a priming
    /// request is in flight the player may still show the wrong track, and a
    /// poll then would read it as the listener moving the needle. Bounded, so
    /// a landing whose reads stop arriving cannot block polling for long.
    pub fn holds_polls(&self, now: Duration) -> bool {
        self.stage == Stage::Priming && now < self.since.saturating_add(RESEND_BY)
    }

    fn resend(&mut self, now: Duration) -> Step {
        self.stage = Stage::Verifying;
        self.since = now;
        Step::Resend
    }

    /// Whether one more read, `REREAD` from `now`, still falls before `bound`
    /// after the latest request.
    fn fits(&self, now: Duration, bound: Duration) -> bool {
        now.saturating_add(REREAD) < self.since.saturating_add(bound)
    }
}

#[cfg(test)]
mod tests;
