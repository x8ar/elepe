//! The pause of a lift, or of an eject, that has not reached the player.
//!
//! It is kept beside the record on the platter, not in it, so that taking the
//! record off or putting on another leaves it alone. It is tried again after a
//! read that shows its side still playing, and given up when that side would
//! have ended.

use std::time::Duration;

use super::clock::QUOTA_PAUSE_WAIT;
use super::types::Unpaused;
use crate::ports::{PlaybackSnapshot, PortErrorKind};

/// How long after a pause that failed with no wait the first new try is made.
const FIRST_RETRY: Duration = Duration::from_secs(5);
/// The wait between the tries after the first, when Spotify gives none.
const RETRY: Duration = Duration::from_secs(30);

/// The wait a refusal asks for, if it asks for one. A provider quota refusal
/// that names none counts as an hour. A wait of zero is none: taken at its
/// word, the pause would be tried again at once, over and over.
pub(super) fn asked_wait(kind: &PortErrorKind) -> Option<Duration> {
    match kind {
        PortErrorKind::RateLimited {
            retry_after: Some(wait),
        }
        | PortErrorKind::QuotaExceeded {
            retry_after: Some(wait),
        } if !wait.is_zero() => Some(*wait),
        PortErrorKind::QuotaExceeded { .. } => Some(QUOTA_PAUSE_WAIT),
        _ => None,
    }
}

/// What comes next for an owed pause.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Next {
    /// The pause is out and has not answered.
    Sent,
    /// Read the player at this instant.
    At(Duration),
    /// It will not be tried again; it is still owed until the side would have
    /// ended.
    Never,
}

/// What is to be done after a read for the owed pause.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Step {
    /// The side still plays: send the pause.
    Pause,
    /// Nothing is to be sent, and it is still owed.
    Keep,
    /// The side is no longer playing: nothing is owed.
    Gone,
}

/// A pause that is still owed to the side it was meant to stop.
#[derive(Debug, Clone)]
pub(super) struct Owed {
    /// The tracks of that side.
    uris: Vec<String>,
    /// When that side would have ended, counted from where the needle was.
    ends_at: Duration,
    next: Next,
    /// A try has failed, so there is something to say.
    failed: bool,
    /// The short first retry has been used.
    tried: bool,
    /// Until when Spotify asked to wait: an eject cannot shorten it.
    wait_until: Option<Duration>,
}

impl Owed {
    /// A pause just sent to the side of `uris`, which would end at `ends_at`.
    pub(super) fn new(uris: Vec<String>, ends_at: Duration) -> Self {
        Self {
            uris,
            ends_at,
            next: Next::Sent,
            failed: false,
            tried: false,
            wait_until: None,
        }
    }

    pub(super) fn ends_at(&self) -> Duration {
        self.ends_at
    }

    pub(super) fn read_at(&self) -> Option<Duration> {
        match self.next {
            Next::At(at) if at < self.ends_at => Some(at),
            _ => None,
        }
    }

    /// What to say of it: nothing until a try has failed.
    pub(super) fn unpaused(&self) -> Option<Unpaused> {
        self.failed.then_some(match self.next {
            Next::Never => Unpaused::GivenUp,
            Next::Sent | Next::At(_) => Unpaused::WillRetry,
        })
    }

    /// The pause is out, so the next answer to a pause is its own.
    pub(super) fn awaits_answer(&self) -> bool {
        self.next == Next::Sent
    }

    /// The pause answered. `false` when nothing is owed any more: it arrived,
    /// or no device is active and so nothing is sounding.
    pub(super) fn answered(&mut self, result: Result<(), PortErrorKind>, now: Duration) -> bool {
        let Err(kind) = result else {
            return false;
        };
        if kind == PortErrorKind::NoActiveDevice {
            return false;
        }
        let unasked = if self.tried { RETRY } else { FIRST_RETRY };
        self.tried |= asked_wait(&kind).is_none();
        self.retry_after(&kind, unasked, now);
        true
    }

    /// The player was read before a new try.
    pub(super) fn read(
        &mut self,
        read: Result<Option<PlaybackSnapshot>, PortErrorKind>,
        now: Duration,
    ) -> Step {
        if !matches!(self.next, Next::At(_)) {
            return Step::Keep;
        }
        if now >= self.ends_at {
            return Step::Gone;
        }
        match read {
            Err(kind) => {
                self.tried = true;
                self.retry_after(&kind, RETRY, now);
                Step::Keep
            }
            Ok(snapshot) => {
                let on_the_side = snapshot
                    .filter(|snapshot| snapshot.is_playing)
                    .and_then(|snapshot| snapshot.track_uri)
                    .is_some_and(|uri| self.uris.contains(&uri));
                if on_the_side {
                    self.next = Next::Sent;
                    Step::Pause
                } else {
                    Step::Gone
                }
            }
        }
    }

    /// The record was taken off: the next try is due now, unless Spotify has
    /// asked to wait or there is to be none.
    pub(super) fn eject(&mut self, now: Duration) {
        let free = self.wait_until.is_none_or(|until| until <= now);
        if matches!(self.next, Next::At(_)) && free {
            self.plan(now);
        }
    }

    /// The computer slept: every instant is that much nearer.
    pub(super) fn slept(&mut self, uncounted: Duration) {
        let moved = |at: Duration| at.saturating_sub(uncounted);
        self.ends_at = moved(self.ends_at);
        self.wait_until = self.wait_until.map(moved);
        if let Next::At(at) = self.next {
            self.next = Next::At(moved(at));
        }
    }

    /// Plans the try after a failure: after the wait asked for, else after
    /// `unasked`. Without a login or Premium there is to be none.
    fn retry_after(&mut self, kind: &PortErrorKind, unasked: Duration, now: Duration) {
        self.failed = true;
        if matches!(
            kind,
            PortErrorKind::Unauthorized | PortErrorKind::PremiumRequired
        ) {
            self.next = Next::Never;
            return;
        }
        let asked = asked_wait(kind);
        self.wait_until = asked.map(|wait| now.saturating_add(wait));
        self.plan(now.saturating_add(asked.unwrap_or(unasked)));
    }

    /// A try at `at`, or none once the side would have ended.
    fn plan(&mut self, at: Duration) {
        self.next = if at < self.ends_at {
            Next::At(at)
        } else {
            Next::Never
        };
    }
}
