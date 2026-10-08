//! Where the refresh token lives between runs.

use std::fmt;
use std::sync::{Mutex, MutexGuard};

use keyring::Entry;
use thiserror::Error;

/// Keyring service name under which Surco stores credentials.
pub const KEYRING_SERVICE: &str = "surco";

/// Keyring account name of the Spotify refresh token.
pub const KEYRING_ACCOUNT: &str = "spotify-refresh-token";

/// A long-lived refresh token. Its [`Debug`] output never shows the value.
#[derive(Clone, PartialEq, Eq)]
pub struct RefreshToken(String);

impl RefreshToken {
    /// Wraps a raw token.
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    /// The raw token. Call this only to build a token request or to persist
    /// it.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for RefreshToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("RefreshToken([REDACTED])")
    }
}

/// The credential store failed.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("credential store failed: {0}")]
pub struct TokenStoreError(pub String);

/// Persistence for the refresh token. Implementations are local and fast, so
/// the trait is synchronous.
pub trait TokenStore: Send + Sync {
    /// The stored token, if any.
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError>;

    /// Replaces the stored token.
    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError>;

    /// Removes the stored token. Succeeds when there is none.
    fn clear(&self) -> Result<(), TokenStoreError>;
}

/// The OS credential store: Windows Credential Manager, the macOS Keychain
/// or the Linux kernel keyring.
pub struct KeyringTokenStore {
    entry: Entry,
}

impl KeyringTokenStore {
    /// The store Surco uses: service [`KEYRING_SERVICE`], account
    /// [`KEYRING_ACCOUNT`].
    pub fn new() -> Result<Self, TokenStoreError> {
        Self::with_names(KEYRING_SERVICE, KEYRING_ACCOUNT)
    }

    /// A store under custom names, so tests never touch the real entry.
    pub fn with_names(service: &str, account: &str) -> Result<Self, TokenStoreError> {
        Entry::new(service, account)
            .map(|entry| Self { entry })
            .map_err(|e| TokenStoreError(e.to_string()))
    }
}

impl TokenStore for KeyringTokenStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        match self.entry.get_password() {
            Ok(secret) => Ok(Some(RefreshToken::new(secret))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(TokenStoreError(e.to_string())),
        }
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        self.entry
            .set_password(token.expose())
            .map_err(|e| TokenStoreError(e.to_string()))
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        match self.entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(TokenStoreError(e.to_string())),
        }
    }
}

/// A store that lives in memory only: the fake for tests.
#[derive(Debug, Default)]
pub struct MemoryTokenStore {
    token: Mutex<Option<RefreshToken>>,
}

impl MemoryTokenStore {
    /// An empty store.
    pub fn new() -> Self {
        Self::default()
    }

    /// A store that already holds a token.
    pub fn with_token(token: &str) -> Self {
        Self {
            token: Mutex::new(Some(RefreshToken::new(token))),
        }
    }

    fn slot(&self) -> Result<MutexGuard<'_, Option<RefreshToken>>, TokenStoreError> {
        self.token
            .lock()
            .map_err(|_| TokenStoreError("memory store poisoned".into()))
    }
}

impl TokenStore for MemoryTokenStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        Ok(self.slot()?.clone())
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        *self.slot()? = Some(token.clone());
        Ok(())
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        *self.slot()? = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exercise(store: &dyn TokenStore) -> Result<(), TokenStoreError> {
        assert_eq!(store.load()?, None);

        store.save(&RefreshToken::new("rt-1"))?;
        assert_eq!(store.load()?, Some(RefreshToken::new("rt-1")));

        store.save(&RefreshToken::new("rt-2"))?;
        assert_eq!(store.load()?, Some(RefreshToken::new("rt-2")));

        store.clear()?;
        assert_eq!(store.load()?, None);
        store.clear()
    }

    #[test]
    fn the_memory_store_follows_the_store_contract() -> Result<(), TokenStoreError> {
        exercise(&MemoryTokenStore::new())
    }

    #[test]
    fn the_keyring_store_follows_the_store_contract_on_the_mock_backend()
    -> Result<(), TokenStoreError> {
        keyring::set_default_credential_builder(keyring::mock::default_credential_builder());
        exercise(&KeyringTokenStore::with_names("surco-test", "contract")?)
    }

    /// Talks to the real OS credential store, so it is opt-in:
    /// `cargo test -p surco-spotify -- --ignored`.
    #[test]
    #[ignore = "uses the operating system credential store"]
    fn the_keyring_store_roundtrips_through_the_operating_system() -> Result<(), TokenStoreError> {
        exercise(&KeyringTokenStore::with_names(
            "surco-test",
            "os-roundtrip",
        )?)
    }
}
