//! The provider session, seen from the domain.
//!
//! Tokens are an adapter detail: the domain only learns whether a session
//! exists, so credentials can never leak through this boundary.

use async_trait::async_trait;

use super::PortResult;

/// Whether the user is connected to the provider.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionStatus {
    /// No valid session.
    LoggedOut,
    /// A session is active.
    LoggedIn,
}

/// Login lifecycle.
#[async_trait]
pub trait SessionPort: Send + Sync {
    /// Current status.
    async fn status(&self) -> PortResult<SessionStatus>;

    /// Runs the interactive login flow.
    async fn login(&self) -> PortResult<()>;

    /// Forgets the session.
    async fn logout(&self) -> PortResult<()>;
}
