//! Typed failures of the authentication flow.

use thiserror::Error;

use super::client_id::ClientIdRefused;
use super::token_store::TokenStoreError;

/// The moment of a connection the listener cancelled.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoginStep {
    /// Spotify is being asked about the Client ID.
    Checking,
    /// The stored login is being tried.
    Trying,
    /// The browser is open and has not answered.
    Waiting,
    /// The browser answered and the login is being completed.
    Finishing,
}

/// Why a login, refresh or logout did not complete. Messages never contain
/// tokens, authorization codes or raw provider response bodies.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[non_exhaustive]
pub enum AuthError {
    /// No Spotify client ID is configured.
    #[error("no Spotify client ID is set")]
    MissingClientId,
    /// The entered client ID is nothing but spaces.
    #[error("the client ID is empty")]
    ClientIdEmpty,
    /// The entered text is not 32 hexadecimal characters.
    #[error("the client ID is not 32 letters and numbers")]
    ClientIdShape,
    /// The client ID could not be written to its file.
    #[error("the client ID could not be saved")]
    ClientIdNotSaved,
    /// Spotify does not know the client ID.
    #[error("Spotify does not know the client ID")]
    ClientIdUnknown,
    /// A configuration value could not be used.
    #[error("invalid auth configuration: {0}")]
    InvalidConfig(String),
    /// The listener cancelled the login.
    #[error("the login was cancelled")]
    Cancelled(LoginStep),
    /// Another login is already running.
    #[error("a login is already in progress")]
    LoginInProgress,
    /// The loopback listener could not be bound.
    #[error("could not listen for the Spotify redirect: {0}")]
    Bind(String),
    /// The system browser could not be opened.
    #[error("could not open the system browser: {0}")]
    Browser(String),
    /// The browser never came back before the login timeout.
    #[error("the login timed out before the browser returned")]
    Timeout,
    /// The user declined consent.
    #[error("access was denied in the browser")]
    Denied,
    /// The redirect was not a usable authorization response.
    #[error("the redirect was not a valid authorization response")]
    InvalidCallback,
    /// Spotify rejected the request with an OAuth error code.
    #[error("Spotify rejected the request: {0}")]
    Provider(String),
    /// There is no session, or Spotify no longer accepts the stored refresh
    /// token.
    #[error("no valid Spotify session")]
    LoggedOut,
    /// The operating system could not provide random bytes.
    #[error("{0}")]
    Entropy(String),
    /// The accounts service was unreachable or failed.
    #[error("could not reach Spotify accounts: {0}")]
    Network(String),
    /// The accounts service answered with an unexpected body.
    #[error("unexpected response from Spotify accounts: {0}")]
    Decode(String),
    /// The credential store failed.
    #[error(transparent)]
    Store(#[from] TokenStoreError),
}

impl From<ClientIdRefused> for AuthError {
    fn from(refused: ClientIdRefused) -> Self {
        match refused {
            ClientIdRefused::Empty => Self::ClientIdEmpty,
            ClientIdRefused::Shape => Self::ClientIdShape,
        }
    }
}

impl AuthError {
    /// The name of the variant, for the log: it carries no data of the error.
    /// A provider error gives its OAuth code of RFC 6749 section 5.2, or
    /// `provider_other`, so Spotify's text is never copied.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::MissingClientId => "MissingClientId",
            Self::ClientIdUnknown => "ClientIdUnknown",
            Self::ClientIdEmpty => "ClientIdEmpty",
            Self::ClientIdShape => "ClientIdShape",
            Self::ClientIdNotSaved => "ClientIdNotSaved",
            Self::InvalidConfig(_) => "InvalidConfig",
            Self::Cancelled(_) => "Cancelled",
            Self::LoginInProgress => "LoginInProgress",
            Self::Bind(_) => "Bind",
            Self::Browser(_) => "Browser",
            Self::Timeout => "Timeout",
            Self::Denied => "Denied",
            Self::InvalidCallback => "InvalidCallback",
            // Bytes, because a `const fn` cannot match on text.
            Self::Provider(code) => match code.as_bytes() {
                b"invalid_request" => "invalid_request",
                b"invalid_client" => "invalid_client",
                b"invalid_grant" => "invalid_grant",
                b"unauthorized_client" => "unauthorized_client",
                b"unsupported_grant_type" => "unsupported_grant_type",
                b"invalid_scope" => "invalid_scope",
                _ => "provider_other",
            },
            Self::LoggedOut => "LoggedOut",
            Self::Entropy(_) => "Entropy",
            Self::Network(_) => "Network",
            Self::Decode(_) => "Decode",
            Self::Store(_) => "Store",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http::TokenError;

    /// Text that must never come out of a code.
    const PLANTED: &str = r"C:\Users\planted name\token-7";

    fn text() -> String {
        PLANTED.to_owned()
    }

    fn assert_safe(code: &str) {
        assert!(!code.is_empty() && code.len() <= 32, "{code}");
        assert!(
            code.chars().all(|c| c.is_ascii_alphabetic() || c == '_'),
            "{code}"
        );
        assert!(!code.contains("planted"), "{code}");
    }

    /// A release copy shows its own words, but no error of the login names a
    /// variable even so.
    #[test]
    fn no_error_names_a_variable() {
        for error in [
            AuthError::MissingClientId,
            AuthError::ClientIdUnknown,
            AuthError::ClientIdShape,
            AuthError::LoggedOut,
        ] {
            assert!(!error.to_string().contains("ELEPE_"), "{error}");
        }
    }

    #[test]
    fn every_auth_error_has_a_safe_code() {
        use AuthError as E;
        let cases = [
            (E::MissingClientId, "MissingClientId"),
            (E::ClientIdUnknown, "ClientIdUnknown"),
            (E::ClientIdEmpty, "ClientIdEmpty"),
            (E::ClientIdShape, "ClientIdShape"),
            (E::ClientIdNotSaved, "ClientIdNotSaved"),
            (E::InvalidConfig(text()), "InvalidConfig"),
            (E::Cancelled(LoginStep::Waiting), "Cancelled"),
            (E::LoginInProgress, "LoginInProgress"),
            (E::Bind(text()), "Bind"),
            (E::Browser(text()), "Browser"),
            (E::Timeout, "Timeout"),
            (E::Denied, "Denied"),
            (E::InvalidCallback, "InvalidCallback"),
            (E::Provider(text()), "provider_other"),
            (E::LoggedOut, "LoggedOut"),
            (E::Entropy(text()), "Entropy"),
            (E::Network(text()), "Network"),
            (E::Decode(text()), "Decode"),
            (E::Store(TokenStoreError(text())), "Store"),
        ];

        for (error, expected) in cases {
            assert_eq!(error.code(), expected, "{error:?}");
            assert_safe(error.code());
        }
    }

    /// The codes of RFC 6749 section 5.2 are kept; anything else Spotify sends
    /// is its own text and is not copied.
    #[test]
    fn a_provider_error_keeps_only_the_oauth_codes() {
        for known in [
            "invalid_request",
            "invalid_client",
            "invalid_grant",
            "unauthorized_client",
            "unsupported_grant_type",
            "invalid_scope",
        ] {
            let error = AuthError::Provider(known.to_owned());

            assert_eq!(error.code(), known);
            assert_safe(error.code());
        }

        for other in ["", "server_error", "Invalid_Grant", "invalid_grant7"] {
            let error = AuthError::Provider(other.to_owned());

            assert_eq!(error.code(), "provider_other", "{other}");
        }
    }

    #[test]
    fn the_token_source_gets_the_code_and_not_the_text() {
        assert_eq!(
            TokenError::from(AuthError::Network(text())),
            TokenError::Unavailable("Network")
        );
        assert_eq!(
            TokenError::from(AuthError::Store(TokenStoreError(text()))),
            TokenError::Unavailable("Store")
        );
        assert_eq!(
            TokenError::from(AuthError::LoggedOut),
            TokenError::LoggedOut
        );
    }
}
