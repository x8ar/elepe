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

impl PortErrorKind {
    /// The name of the variant, for the log. A wait is left out.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Unauthorized => "Unauthorized",
            Self::NoActiveDevice => "NoActiveDevice",
            Self::PremiumRequired => "PremiumRequired",
            Self::RateLimited { .. } => "RateLimited",
            Self::QuotaExceeded { .. } => "QuotaExceeded",
            Self::Network => "Network",
            Self::Unsupported => "Unsupported",
            Self::NotFound => "NotFound",
            Self::Storage => "Storage",
            Self::Unexpected => "Unexpected",
        }
    }
}

/// An error returned by a port. The message holds no secrets, but it is not
/// safe to log: it can quote a path, an ID or a reply. The log takes the
/// kind's [`code`](PortErrorKind::code) instead.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("{kind:?}: {message}")]
pub struct PortError {
    /// Machine-readable category.
    pub kind: PortErrorKind,
    /// Human-readable detail without secrets, not for the log.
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_port_error_kind_has_a_safe_code() {
        use PortErrorKind as K;
        let wait = Some(Duration::from_secs(7));
        let cases = [
            (K::Unauthorized, "Unauthorized"),
            (K::NoActiveDevice, "NoActiveDevice"),
            (K::PremiumRequired, "PremiumRequired"),
            (K::RateLimited { retry_after: None }, "RateLimited"),
            (K::RateLimited { retry_after: wait }, "RateLimited"),
            (K::QuotaExceeded { retry_after: None }, "QuotaExceeded"),
            (K::QuotaExceeded { retry_after: wait }, "QuotaExceeded"),
            (K::Network, "Network"),
            (K::Unsupported, "Unsupported"),
            (K::NotFound, "NotFound"),
            (K::Storage, "Storage"),
            (K::Unexpected, "Unexpected"),
        ];

        for (kind, expected) in cases {
            let code = kind.code();
            assert_eq!(code, expected, "{kind:?}");
            assert!(code.len() <= 32, "{code}");
            assert!(code.chars().all(|c| c.is_ascii_alphabetic() || c == '_'));
        }
    }
}
