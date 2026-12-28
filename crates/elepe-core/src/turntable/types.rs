//! The vocabulary of the turntable: states, commands, observations, effects.

use std::time::Duration;

use crate::model::{Album, SidePlan};
use crate::ports::{PlaybackSnapshot, PortErrorKind};

/// Where the turntable is. Sides are indices into the album's [`SidePlan`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    /// Nothing on the platter.
    Idle,
    /// A record is on the platter with the needle up, ready to drop on `side`.
    Cued {
        /// The side facing up.
        side: usize,
    },
    /// The needle is down and the side is playing.
    Playing {
        /// The side being played.
        side: usize,
    },
    /// The needle is lifted: paused, with the position remembered.
    NeedleUp {
        /// The side being played.
        side: usize,
    },
    /// The side ended. The player is paused and waits for a flip.
    Runout {
        /// The side that ended.
        side: usize,
    },
}

impl State {
    /// A stable name, used in errors and logs.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Cued { .. } => "cued",
            Self::Playing { .. } => "playing",
            Self::NeedleUp { .. } => "needle-up",
            Self::Runout { .. } => "runout",
        }
    }

    /// The side on the platter, if any.
    pub const fn side(self) -> Option<usize> {
        match self {
            Self::Idle => None,
            Self::Cued { side }
            | Self::Playing { side }
            | Self::NeedleUp { side }
            | Self::Runout { side } => Some(side),
        }
    }
}

/// What the listener asks the turntable to do.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    /// Put a record on the platter. Starts nothing.
    Load {
        /// The album being loaded.
        album: Album,
        /// Its sides, as packed.
        plan: SidePlan,
    },
    /// Put another side (or the same one again) on the platter, cued at its
    /// first track. Needs the needle up: cued, lifted or at a runout.
    SelectSide(usize),
    /// Cue the needle at a track of the side on the platter. Needs the needle
    /// up: cued or lifted. Plays nothing.
    SelectTrack(usize),
    /// Lower the needle. From cued it starts the side at the cued track (or at
    /// `track`, if given); from needle up, `None` resumes and `Some` plays that
    /// track of the side.
    DropNeedle {
        /// Index of the track within the side.
        track: Option<usize>,
    },
    /// Lift the needle: pause.
    LiftNeedle,
    /// Turn the record over after a runout. Refused on the last side: putting
    /// the record back is [`Command::Eject`].
    Flip,
    /// Take the record off the platter, from anywhere.
    Eject,
    /// Take the record off unless its side plays: the check and the eject as
    /// one step, so that no needle drop fits between them. Refused while
    /// playing; anywhere else it is [`Command::Eject`].
    PutAway,
}

impl Command {
    /// A stable name, used in errors and logs.
    pub const fn name(&self) -> &'static str {
        match self {
            Self::Load { .. } => "load",
            Self::SelectSide(_) => "select-side",
            Self::SelectTrack(_) => "select-track",
            Self::DropNeedle { .. } => "drop-needle",
            Self::LiftNeedle => "lift-needle",
            Self::Flip => "flip",
            Self::Eject => "eject",
            Self::PutAway => "put-away",
        }
    }
}

/// Something the driver saw in the outside world.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Observation {
    /// A poll answered: what the device is doing, or `None` without a device.
    Snapshot(Option<PlaybackSnapshot>),
    /// The request to start playing failed.
    PlayFailed(PortErrorKind),
    /// A poll failed.
    PollFailed(PortErrorKind),
    /// A landing read answered, after an [`Effect::CheckLanding`]. A failed
    /// read is `None`, like no device: both are inconclusive for a landing.
    Landed(Option<PlaybackSnapshot>),
    /// The priming request ([`Effect::Prime`]) failed.
    PrimeFailed(PortErrorKind),
    /// A request that starts the player on a track ([`Effect::PlaySide`] or
    /// [`Effect::Prime`]) returned. The instant is the `now` of the call. The
    /// request can take a second or more, and the landing bounds and the settle
    /// window count from its return, not from when it was sent.
    RequestReturned,
    /// The request to pause ([`Effect::Pause`]) returned, whether it arrived
    /// or not. The instant is the `now` of the call.
    PauseReturned(Result<(), PortErrorKind>),
    /// [`Turntable::deadline`](super::Turntable::deadline) has passed: the
    /// player could not be read for too long after the side's end.
    DeadlineReached,
    /// The read for a pause still owed answered: see
    /// [`Turntable::owed_read_at`](super::Turntable::owed_read_at). It says
    /// nothing about the record on the platter.
    OwedRead(Result<Option<PlaybackSnapshot>, PortErrorKind>),
    /// The computer slept. See [`sleep::slept`](super::sleep::slept).
    Slept {
        /// The time asleep that the monotonic clock did not count.
        uncounted: Duration,
    },
}

/// Why playback is not going as the listener asked, in terms the UI can show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fault {
    /// No Spotify device is available.
    NoDevice,
    /// The account needs Premium.
    PremiumRequired,
    /// The session is gone; log in again.
    Unauthorized,
    /// Spotify asked us to slow down.
    RateLimited,
    /// The provider quota is exhausted.
    QuotaExceeded,
    /// The player or the network cannot be reached.
    Unreachable,
    /// The device has a fixed volume that cannot be changed from here.
    VolumeUnsupported,
    /// Anything else.
    Unexpected,
}

impl Fault {
    /// Classifies a port error.
    pub fn from_kind(kind: &PortErrorKind) -> Self {
        match kind {
            PortErrorKind::NoActiveDevice => Self::NoDevice,
            PortErrorKind::PremiumRequired => Self::PremiumRequired,
            PortErrorKind::Unauthorized => Self::Unauthorized,
            PortErrorKind::RateLimited { .. } => Self::RateLimited,
            PortErrorKind::QuotaExceeded { .. } => Self::QuotaExceeded,
            PortErrorKind::Network => Self::Unreachable,
            PortErrorKind::Unsupported => Self::VolumeUnsupported,
            _ => Self::Unexpected,
        }
    }

    /// Whether playback cannot go on until the listener fixes something.
    pub const fn stops_playback(self) -> bool {
        matches!(
            self,
            Self::NoDevice | Self::PremiumRequired | Self::Unauthorized
        )
    }
}

/// What became of a pause that did not arrive, for the display. See
/// [`Turntable::unpaused`](super::Turntable::unpaused).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unpaused {
    /// It will be sent again.
    WillRetry,
    /// It will not: only the listener can pause the player now.
    GivenUp,
}

/// How one side of an album was listened to. The raw material of the
/// "heard in full" log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SideListen {
    /// The album on the platter.
    pub album_id: String,
    /// Which time the record went on the platter (1 for the first load of
    /// this turntable), so the sides heard in one go can be grouped.
    pub placement: u64,
    /// The side's letter.
    pub side: char,
    /// The side ran to its end.
    pub completed: bool,
    /// The needle jumped forward, or was dropped somewhere other than the
    /// start of the side.
    pub skipped: bool,
}

/// What the driver must do. The turntable never touches a port itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    /// Play exactly these URIs (no context), from track `offset` and
    /// `position_ms` into it. Resuming is the same call at the lifted position.
    PlaySide {
        /// The side's tracks, in order.
        uris: Vec<String>,
        /// Index of the first track to play.
        offset: usize,
        /// Position within that track.
        position_ms: u32,
    },
    /// Pause the player now.
    Pause,
    /// Poll once at this monotonic instant (the side should have ended).
    /// Replaces any tick scheduled earlier.
    ScheduleTick {
        /// When to poll.
        at: Duration,
    },
    /// Start the album as a context at one track, to prime it. Never the
    /// side's queue: a [`Effect::PlaySide`] always follows.
    Prime {
        /// The album the track belongs to.
        context_uri: String,
        /// The track to start.
        track_uri: String,
        /// Position within that track.
        position_ms: u32,
    },
    /// Read the player once, `after` from when the request before this effect
    /// returned, and report it as [`Observation::Landed`]. Replaces any landing
    /// read scheduled earlier.
    CheckLanding {
        /// How long to wait before reading.
        after: Duration,
    },
    /// The correction did not take: the side plays on from track `found`. For
    /// the log only.
    Mislanded {
        /// The side's letter.
        side: char,
        /// Index of the track that was asked for, within the side.
        requested: usize,
        /// Index of the track that plays, within the side.
        found: usize,
    },
    /// The player kept "playing" the end of the side past the grace and was
    /// asked to pause (Spotify can do this with crossfade on). For the log only.
    StuckAtEnd {
        /// The side's letter.
        side: char,
    },
    /// Record how a side was listened to.
    LogSide(SideListen),
    /// Every playable side was played through, in any order, with no skips.
    /// Emitted once per placement of the record.
    LogAlbumComplete {
        /// The album that was heard in full.
        album_id: String,
        /// The placement it was heard in.
        placement: u64,
    },
}

/// Where the needle is, for display.
///
/// While a side plays, `track` is the track shown, which follows the side's
/// clock: it moves on at the next start, and does not go back for a small
/// correction of the clock. `track_ms` goes with it and is never under zero, so
/// the start of `track` plus `track_ms` is not always `side_ms`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Position {
    /// The side.
    pub side: usize,
    /// Index of the track within the side.
    pub track: usize,
    /// Position within that track.
    pub track_ms: u64,
    /// Position within the side.
    pub side_ms: u64,
}
