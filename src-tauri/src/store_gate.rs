//! Keeps what comes from Spotify from being stored after a deletion.
//!
//! A read of Spotify takes seconds, and what it brings is stored at its end. A
//! deletion in between would be undone by it. So whoever reads in order to
//! store does both inside [`StoreGate::storing`], and asks for the session
//! inside it too; a deletion waits for them in [`StoreGate::erasing`] and holds
//! the next ones back until the listener is logged out.

use std::sync::Arc;

use tokio::sync::{OwnedRwLockReadGuard, OwnedRwLockWriteGuard, RwLock};

/// Shared by everyone who stores what Spotify says. Cloning shares it.
#[derive(Debug, Clone, Default)]
pub struct StoreGate(Arc<RwLock<()>>);

impl StoreGate {
    /// To be kept from before the session is asked for until all is stored.
    pub async fn storing(&self) -> OwnedRwLockReadGuard<()> {
        self.0.clone().read_owned().await
    }

    /// Answers once nobody is storing. Nobody begins while it is kept, nor
    /// while it is waited for.
    pub async fn erasing(&self) -> OwnedRwLockWriteGuard<()> {
        self.0.clone().write_owned().await
    }
}
