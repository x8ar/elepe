//! Errors crossing the port boundary.

use std::time::Duration;

use thiserror::Error;

/// What went wrong, in terms the application can act on.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum PortErrorKind {
    /// The session is missing, expired or revoked.
    Unauthorized,
    /// No playback device is active.
    NoActiveDevice,
    /// The account lacks the required subscription.
    PremiumRequired,
    /// The provider asked us to slow down.
    RateLimited {
        /// How long to wait before retrying, when the provider says.
        retry_after: Option<Duration>,
    },
    /// The provider quota is exhausted; retrying soon will not help.
    QuotaExceeded {
        /// How long the provider asks to wait, when it says.
        retry_after: Option<Duration>,
    },
    /// The network or provider is unreachable.
    Network,
    /// The device cannot do what was asked, and asking again will not help
    /// (for example, a device with a fixed volume).
    Unsupported,
    /// The requested entity does not exist.
    NotFound,
    /// Local persistence failed.
    Storage,
    /// Anything else.
    Unexpected,
}

/// An error returned by a port. The message is safe to log and display.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{kind:?}: {message}")]
pub struct PortError {
    /// Machine-readable category.
    pub kind: PortErrorKind,
    /// Human-readable detail without secrets.
    pub message: String,
}

impl PortError {
    /// Creates an error of the given kind.
    pub fn new(kind: PortErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }

    /// Whether retrying the same call later may succeed.
    pub fn is_retryable(&self) -> bool {
        matches!(
            self.kind,
            PortErrorKind::RateLimited { .. } | PortErrorKind::Network
        )
    }
}
