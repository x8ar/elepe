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

impl DomainError {
    /// The name of the variant, for the log: it carries no data of the error.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::InvalidSideLimit => "InvalidSideLimit",
            Self::PlanMismatch => "PlanMismatch",
            Self::EmptyAlbum => "EmptyAlbum",
            Self::UnknownSide(_) => "UnknownSide",
            Self::BlankSide(_) => "BlankSide",
            Self::UnknownTrack(_) => "UnknownTrack",
            Self::InvalidTransition { .. } => "InvalidTransition",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_domain_error_has_a_safe_code() {
        let cases = [
            (DomainError::InvalidSideLimit, "InvalidSideLimit"),
            (DomainError::PlanMismatch, "PlanMismatch"),
            (DomainError::EmptyAlbum, "EmptyAlbum"),
            (DomainError::UnknownSide(7), "UnknownSide"),
            (DomainError::BlankSide('7'), "BlankSide"),
            (DomainError::UnknownTrack(7), "UnknownTrack"),
            (
                DomainError::InvalidTransition {
                    state: "planted state 7",
                    command: "planted command 7",
                },
                "InvalidTransition",
            ),
        ];

        for (error, expected) in cases {
            let code = error.code();
            assert_eq!(code, expected, "{error:?}");
            assert!(code.len() <= 32, "{code}");
            assert!(code.chars().all(|c| c.is_ascii_alphabetic() || c == '_'));
            assert!(!code.contains("planted"), "{code}");
        }
    }
}
