//! The access-token port of the HTTP client.
//!
//! The client does not know how tokens are obtained (that is the PKCE flow
//! and the keyring, arriving in the auth slice). It only needs a way to read
//! the current token and to ask for a fresh one after a `401`.

use std::fmt;

use async_trait::async_trait;
use thiserror::Error;

/// A bearer token. Its [`Debug`] output never shows the value, so it cannot
/// leak through `{:?}` formatting or `tracing` fields.
#[derive(Clone, PartialEq, Eq)]
pub struct AccessToken(String);

impl AccessToken {
    /// Wraps a raw token.
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    /// The raw token. Call this only when building the `Authorization`
    /// header.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for AccessToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("AccessToken([REDACTED])")
    }
}

/// Why a token could not be provided.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum TokenError {
    /// There is no session, or Spotify rejected the refresh token.
    #[error("no valid session")]
    LoggedOut,
    /// The token source failed for another reason (storage, network). It
    /// holds the source's code and none of its text.
    #[error("token source failed: {0}")]
    Unavailable(&'static str),
}

/// Source of access tokens, implemented by the auth module.
#[async_trait]
pub trait AccessTokenProvider: Send + Sync {
    /// The current access token, refreshing it first if it is about to
    /// expire.
    async fn access_token(&self) -> Result<AccessToken, TokenError>;

    /// Forces a refresh, called once after the API answered `401`.
    async fn refresh(&self) -> Result<AccessToken, TokenError>;
}
