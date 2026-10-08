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
}
