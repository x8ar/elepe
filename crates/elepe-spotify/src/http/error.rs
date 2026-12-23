//! Typed failures of the HTTP client.

use std::time::Duration;

use elepe_core::ports::{PortError, PortErrorKind};
use thiserror::Error;

use super::token::TokenError;

/// Everything that can go wrong on a Spotify call. Messages never contain
/// tokens: free-form text from the API is passed through
/// [`redact::secrets`](super::redact::secrets) first.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[non_exhaustive]
pub enum HttpError {
    /// The session is missing or Spotify rejected the credentials, even
    /// after one refresh.
    #[error("unauthorized")]
    Unauthorized,
    /// Spotify asked us to slow down and the wait was not worth it, or the
    /// retry budget ran out.
    #[error("rate limited by Spotify (retry after {retry_after:?})")]
    RateLimited {
        /// How long Spotify (or the local limiter) asked us to wait.
        retry_after: Option<Duration>,
    },
    /// The app's Spotify quota is exhausted. Retrying soon will not help.
    #[error("Spotify quota exceeded")]
    QuotaExceeded {
        /// How long Spotify asked us to wait, when it said.
        retry_after: Option<Duration>,
    },
    /// No Spotify Connect device is active.
    #[error("no active playback device")]
    NoActiveDevice,
    /// The account is not Premium.
    #[error("Spotify Premium is required")]
    PremiumRequired,
    /// The device refuses the request for good (a fixed volume, for example).
    #[error("the device does not allow that")]
    Unsupported,
    /// The entity does not exist.
    #[error("not found")]
    NotFound,
    /// Spotify answered with a `5xx` after the retry budget.
    #[error("Spotify server error ({status})")]
    Server {
        /// HTTP status code.
        status: u16,
    },
    /// Any other `4xx` answer.
    #[error("Spotify API error ({status}): {message}")]
    Api {
        /// HTTP status code.
        status: u16,
        /// Redacted, truncated message from the response.
        message: String,
    },
    /// The network was unreachable after the retry budget.
    #[error("network error: {0}")]
    Network(String),
    /// A success response whose body did not have the expected shape.
    #[error("unexpected response body: {0}")]
    Decode(String),
    /// The request could not be built (bad path, bad base URL, client setup).
    #[error("invalid request: {0}")]
    InvalidRequest(String),
    /// The token source failed. It holds the source's code.
    #[error("token source failed: {0}")]
    Token(&'static str),
}

impl HttpError {
    /// The name of the variant, for the log: it carries no data of the error.
    /// A token failure gives the token source's own code.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Unauthorized => "Unauthorized",
            Self::RateLimited { .. } => "RateLimited",
            Self::QuotaExceeded { .. } => "QuotaExceeded",
            Self::NoActiveDevice => "NoActiveDevice",
            Self::PremiumRequired => "PremiumRequired",
            Self::Unsupported => "Unsupported",
            Self::NotFound => "NotFound",
            Self::Server { .. } => "Server",
            Self::Api { .. } => "Api",
            Self::Network(_) => "Network",
            Self::Decode(_) => "Decode",
            Self::InvalidRequest(_) => "InvalidRequest",
            Self::Token(code) => code,
        }
    }

    /// The HTTP status of the answer, for the errors that keep one.
    pub const fn status(&self) -> Option<u16> {
        match self {
            Self::Server { status } | Self::Api { status, .. } => Some(*status),
            Self::Unauthorized
            | Self::RateLimited { .. }
            | Self::QuotaExceeded { .. }
            | Self::NoActiveDevice
            | Self::PremiumRequired
            | Self::Unsupported
            | Self::NotFound
            | Self::Network(_)
            | Self::Decode(_)
            | Self::InvalidRequest(_)
            | Self::Token(_) => None,
        }
    }
}

impl From<TokenError> for HttpError {
    fn from(error: TokenError) -> Self {
        match error {
            TokenError::LoggedOut => Self::Unauthorized,
            TokenError::Unavailable(message) => Self::Token(message),
        }
    }
}

impl From<HttpError> for PortError {
    fn from(error: HttpError) -> Self {
        let message = error.to_string();
        let kind = match error {
            HttpError::Unauthorized => PortErrorKind::Unauthorized,
            HttpError::RateLimited { retry_after } => PortErrorKind::RateLimited { retry_after },
            HttpError::QuotaExceeded { retry_after } => {
                PortErrorKind::QuotaExceeded { retry_after }
            }
            HttpError::NoActiveDevice => PortErrorKind::NoActiveDevice,
            HttpError::PremiumRequired => PortErrorKind::PremiumRequired,
            HttpError::Unsupported => PortErrorKind::Unsupported,
            HttpError::NotFound => PortErrorKind::NotFound,
            HttpError::Server { .. } | HttpError::Network(_) => PortErrorKind::Network,
            HttpError::Api { .. }
            | HttpError::Decode(_)
            | HttpError::InvalidRequest(_)
            | HttpError::Token(_) => PortErrorKind::Unexpected,
        };
        Self::new(kind, message)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_every_actionable_error_to_its_port_kind() {
        let cases = [
            (HttpError::Unauthorized, PortErrorKind::Unauthorized),
            (
                HttpError::QuotaExceeded { retry_after: None },
                PortErrorKind::QuotaExceeded { retry_after: None },
            ),
            (HttpError::NoActiveDevice, PortErrorKind::NoActiveDevice),
            (HttpError::PremiumRequired, PortErrorKind::PremiumRequired),
            (HttpError::NotFound, PortErrorKind::NotFound),
            (HttpError::Unsupported, PortErrorKind::Unsupported),
            (HttpError::Server { status: 503 }, PortErrorKind::Network),
            (HttpError::Network("down".into()), PortErrorKind::Network),
            (HttpError::Decode("bad".into()), PortErrorKind::Unexpected),
        ];

        for (error, expected) in cases {
            assert_eq!(PortError::from(error).kind, expected);
        }
    }

    #[test]
    fn rate_limits_keep_the_retry_delay() {
        let error = HttpError::RateLimited {
            retry_after: Some(Duration::from_secs(7)),
        };

        assert_eq!(
            PortError::from(error).kind,
            PortErrorKind::RateLimited {
                retry_after: Some(Duration::from_secs(7))
            }
        );
    }

    #[test]
    fn a_logged_out_token_source_is_unauthorized() {
        assert_eq!(
            HttpError::from(TokenError::LoggedOut),
            HttpError::Unauthorized
        );
        assert_eq!(
            HttpError::from(TokenError::Unavailable("Store")),
            HttpError::Token("Store")
        );
    }

    #[test]
    fn every_error_has_a_safe_code_and_only_answers_have_a_status() {
        use HttpError as E;
        let planted = || r"C:\Users\planted name\album-7".to_owned();
        let wait = Some(Duration::from_secs(7));
        let cases = [
            (E::Unauthorized, "Unauthorized", None),
            (E::RateLimited { retry_after: None }, "RateLimited", None),
            (E::RateLimited { retry_after: wait }, "RateLimited", None),
            (
                E::QuotaExceeded { retry_after: None },
                "QuotaExceeded",
                None,
            ),
            (
                E::QuotaExceeded { retry_after: wait },
                "QuotaExceeded",
                None,
            ),
            (E::NoActiveDevice, "NoActiveDevice", None),
            (E::PremiumRequired, "PremiumRequired", None),
            (E::Unsupported, "Unsupported", None),
            (E::NotFound, "NotFound", None),
            (E::Server { status: 503 }, "Server", Some(503)),
            (
                E::Api {
                    status: 418,
                    message: planted(),
                },
                "Api",
                Some(418),
            ),
            (E::Network(planted()), "Network", None),
            (E::Decode(planted()), "Decode", None),
            (E::InvalidRequest(planted()), "InvalidRequest", None),
            // The inner code, which the token source made.
            (E::Token("Store"), "Store", None),
            (E::Token("provider_other"), "provider_other", None),
        ];

        for (error, expected, status) in cases {
            let code = error.code();
            assert_eq!(code, expected, "{error:?}");
            assert_eq!(error.status(), status, "{error:?}");
            assert!(code.len() <= 32, "{code}");
            assert!(code.chars().all(|c| c.is_ascii_alphabetic() || c == '_'));
            assert!(!code.contains("planted"), "{code}");
        }
    }
}
