//! Typed domain errors.
//!
//! Errors never carry secrets or raw provider responses.

use thiserror::Error;

/// A violation of a domain rule.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[non_exhaustive]
pub enum DomainError {
    /// The side duration limit must be strictly positive.
    #[error("side limit must be greater than zero")]
    InvalidSideLimit,
    /// A side plan refers to tracks the album does not have.
    #[error("the side plan does not match the album's tracks")]
    PlanMismatch,
    /// There is nothing to play: the album has no tracks.
    #[error("the album has no tracks to play")]
    EmptyAlbum,
    /// The record has no such side.
    #[error("the record has no side number {0}")]
    UnknownSide(usize),
    /// A blank side cannot be played.
    #[error("side {0} is blank and cannot be played")]
    BlankSide(char),
    /// The side has no such track.
    #[error("the side has no track number {0}")]
    UnknownTrack(usize),
    /// The turntable cannot do that in its current state.
    #[error("cannot {command} while {state}")]
    InvalidTransition {
        /// The state the turntable was in.
        state: &'static str,
        /// The command that was refused.
        command: &'static str,
    },
}
