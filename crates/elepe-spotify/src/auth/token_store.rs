//! Where the refresh token lives between runs.

use std::fmt;
use std::sync::{Mutex, MutexGuard};

use keyring::Entry;
use thiserror::Error;

/// Keyring service name of the listener's login. Released copies depend on it:
/// never change it.
pub const KEYRING_SERVICE: &str = "elepe";

/// Keyring service name of the login that development copies and the examples
/// use.
pub const DEVELOPMENT_KEYRING_SERVICE: &str = "elepe-dev";

/// Keyring account name of the Spotify refresh token, in both logins.
pub const KEYRING_ACCOUNT: &str = "spotify-refresh-token";

/// Whose login to use. There is no default on purpose.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Login {
    /// The login of the released app.
    Listener,
    /// The login of development copies and of the examples.
    Development,
}

impl Login {
    /// The keyring service name of this login.
    pub const fn service(self) -> &'static str {
        match self {
            Self::Listener => KEYRING_SERVICE,
            Self::Development => DEVELOPMENT_KEYRING_SERVICE,
        }
    }
}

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
    /// The store of `login`: its [`Login::service`], account
    /// [`KEYRING_ACCOUNT`].
    pub fn for_login(login: Login) -> Result<Self, TokenStoreError> {
        Self::with_names(login.service(), KEYRING_ACCOUNT)
    }

    /// A store under custom names, so tests never touch a real login. Private,
    /// so that no caller can spell an entry name by hand.
    fn with_names(service: &str, account: &str) -> Result<Self, TokenStoreError> {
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
    use std::any::Any;
    use std::collections::BTreeMap;

    use keyring::credential::{Credential, CredentialApi, CredentialBuilderApi};

    use super::*;

    /// Secrets of the fake credential store, by service and account.
    static SECRETS: Mutex<BTreeMap<(String, String), Vec<u8>>> = Mutex::new(BTreeMap::new());

    /// An entry of the fake store. The `keyring` mock will not do: it keeps
    /// each secret inside its own entry, so two logins could never collide.
    struct FakeCredential {
        service: String,
        account: String,
    }

    impl FakeCredential {
        fn key(&self) -> (String, String) {
            (self.service.clone(), self.account.clone())
        }
    }

    fn secrets() -> MutexGuard<'static, BTreeMap<(String, String), Vec<u8>>> {
        SECRETS.lock().unwrap()
    }

    impl CredentialApi for FakeCredential {
        fn set_secret(&self, secret: &[u8]) -> keyring::Result<()> {
            secrets().insert(self.key(), secret.to_vec());
            Ok(())
        }

        fn get_secret(&self) -> keyring::Result<Vec<u8>> {
            secrets()
                .get(&self.key())
                .cloned()
                .ok_or(keyring::Error::NoEntry)
        }

        fn delete_credential(&self) -> keyring::Result<()> {
            secrets()
                .remove(&self.key())
                .map(|_| ())
                .ok_or(keyring::Error::NoEntry)
        }

        fn as_any(&self) -> &dyn Any {
            self
        }
    }

    struct FakeBuilder;

    impl CredentialBuilderApi for FakeBuilder {
        fn build(
            &self,
            _target: Option<&str>,
            service: &str,
            account: &str,
        ) -> keyring::Result<Box<Credential>> {
            Ok(Box::new(FakeCredential {
                service: service.to_owned(),
                account: account.to_owned(),
            }))
        }

        fn as_any(&self) -> &dyn Any {
            self
        }
    }

    /// The only way a test builds a keyring store. It installs the fake and
    /// checks that the entry is a fake one before anything can be written.
    ///
    /// The default builder is shared by the whole test binary and is never set
    /// back, so no test running in parallel can fall through to the real store.
    fn on_the_fake(
        build: impl FnOnce() -> Result<KeyringTokenStore, TokenStoreError>,
    ) -> Result<KeyringTokenStore, TokenStoreError> {
        keyring::set_default_credential_builder(Box::new(FakeBuilder));
        let store = build()?;
        assert!(
            store.entry.get_credential().is::<FakeCredential>(),
            "not the fake credential store"
        );
        Ok(store)
    }

    /// The service and account names of the entry behind `store`.
    fn names(store: &KeyringTokenStore) -> (&str, &str) {
        let entry = store.entry.get_credential();
        let fake = entry.downcast_ref::<FakeCredential>().unwrap();
        (&fake.service, &fake.account)
    }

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
    fn the_keyring_store_follows_the_store_contract_on_the_fake_backend()
    -> Result<(), TokenStoreError> {
        exercise(&on_the_fake(|| {
            KeyringTokenStore::with_names("elepe-test", "contract")
        })?)
    }

    /// Released copies depend on these names, so they are written out here.
    #[test]
    fn the_listener_login_keeps_its_entry_names() -> Result<(), TokenStoreError> {
        let store = on_the_fake(|| KeyringTokenStore::for_login(Login::Listener))?;

        assert_eq!(names(&store), ("elepe", "spotify-refresh-token"));
        Ok(())
    }

    #[test]
    fn a_development_copy_has_an_entry_of_its_own() -> Result<(), TokenStoreError> {
        let store = on_the_fake(|| KeyringTokenStore::for_login(Login::Development))?;

        assert_eq!(names(&store), ("elepe-dev", "spotify-refresh-token"));
        Ok(())
    }

    /// Logging out and a rejected token both end in `clear`.
    #[test]
    fn clearing_one_login_leaves_the_other_logged_in() -> Result<(), TokenStoreError> {
        let listener = on_the_fake(|| KeyringTokenStore::for_login(Login::Listener))?;
        let development = on_the_fake(|| KeyringTokenStore::for_login(Login::Development))?;
        listener.save(&RefreshToken::new("rt-listener"))?;
        development.save(&RefreshToken::new("rt-development"))?;

        development.clear()?;
        assert_eq!(development.load()?, None);
        assert_eq!(listener.load()?, Some(RefreshToken::new("rt-listener")));

        development.save(&RefreshToken::new("rt-development"))?;
        listener.clear()?;
        assert_eq!(listener.load()?, None);
        assert_eq!(
            development.load()?,
            Some(RefreshToken::new("rt-development"))
        );
        Ok(())
    }

    /// Talks to the real OS credential store, so it is opt-in:
    /// `cargo test -p elepe-spotify -- --ignored`.
    #[test]
    #[ignore = "uses the operating system credential store"]
    fn the_keyring_store_roundtrips_through_the_operating_system() -> Result<(), TokenStoreError> {
        exercise(&KeyringTokenStore::with_names(
            "elepe-test",
            "os-roundtrip",
        )?)
    }
}
