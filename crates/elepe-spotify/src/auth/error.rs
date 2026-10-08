//! Typed failures of the authentication flow.

use thiserror::Error;

use super::token_store::TokenStoreError;

/// Why a login, refresh or logout did not complete. Messages never contain
/// tokens, authorization codes or raw provider response bodies.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[non_exhaustive]
pub enum AuthError {
    /// No Spotify client ID is configured.
    #[error("Spotify client ID is not configured: set ELEPE_SPOTIFY_CLIENT_ID")]
    MissingClientId,
    /// A configuration value could not be used.
    #[error("invalid auth configuration: {0}")]
    InvalidConfig(String),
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
    /// The redirect carried a `state` that does not match this login.
    #[error("the redirect did not match this login attempt")]
    StateMismatch,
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
