//! The key of the shelf and history, in the OS credential store.
//!
//! Each copy of Elepé has one, in an entry of its own beside the login. It is
//! made once, before the database is, and nothing in Elepé replaces or deletes
//! it: without it the database and its copies cannot be read by anyone. Only
//! the uninstaller does, when the listener asks it to delete everything.

use std::sync::{Mutex, PoisonError};

use elepe_spotify::auth::Login;
use elepe_store::{DatabaseKey, OpenError};
use keyring::Entry;

/// Keyring account name of the key. Released copies depend on it: with another
/// one they would not find their key.
pub const KEY_ACCOUNT: &str = "database-key";

/// Why the key could not be read or saved. The name of the case is its word in
/// the log. It keeps no source error on purpose.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyError {
    /// The credential store does not answer, or refuses.
    Store,
    /// What the entry holds is not a key.
    Shape,
}

impl KeyError {
    const fn code(self) -> &'static str {
        match self {
            Self::Store => "Store",
            Self::Shape => "Shape",
        }
    }
}

/// Where the key is between runs.
pub trait KeyStore {
    /// The stored key, if there is one.
    fn load(&self) -> Result<Option<DatabaseKey>, KeyError>;

    /// Stores the key.
    fn save(&self, key: &DatabaseKey) -> Result<(), KeyError>;
}

/// The OS credential store.
#[derive(Debug, Clone, Copy)]
pub struct KeyringKeyStore {
    service: &'static str,
}

impl KeyringKeyStore {
    /// The entry of the copy of Elepé that uses `login`.
    pub const fn beside(login: Login) -> Self {
        Self {
            service: login.service(),
        }
    }

    fn entry(self) -> Result<Entry, KeyError> {
        Entry::new(self.service, KEY_ACCOUNT).map_err(|_| KeyError::Store)
    }
}

impl KeyStore for KeyringKeyStore {
    fn load(&self) -> Result<Option<DatabaseKey>, KeyError> {
        match self.entry()?.get_password() {
            Ok(text) => DatabaseKey::parse(&text).map(Some).ok_or(KeyError::Shape),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(keyring::Error::BadEncoding(_)) => Err(KeyError::Shape),
            Err(_) => Err(KeyError::Store),
        }
    }

    fn save(&self, key: &DatabaseKey) -> Result<(), KeyError> {
        self.entry()?
            .set_password(key.expose())
            .map_err(|_| KeyError::Store)
    }
}

/// A store that lives in memory only: the fake for tests.
#[derive(Debug, Default)]
pub struct MemoryKeyStore {
    key: Mutex<Option<DatabaseKey>>,
}

impl KeyStore for MemoryKeyStore {
    fn load(&self) -> Result<Option<DatabaseKey>, KeyError> {
        Ok(self
            .key
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone())
    }

    fn save(&self, key: &DatabaseKey) -> Result<(), KeyError> {
        *self.key.lock().unwrap_or_else(PoisonError::into_inner) = Some(key.clone());
        Ok(())
    }
}

impl MemoryKeyStore {
    /// A store that already holds the key made of 32 times `byte`.
    pub fn with(byte: u8) -> Self {
        Self {
            key: Mutex::new(Some(DatabaseKey::new([byte; 32]))),
        }
    }
}

/// The key in `keys`. When there is none, and no database `exists` that one
/// must open, it makes one, stores it and reads it back, so that no database is
/// ever made with a key that was lost.
pub fn find_or_make(keys: &dyn KeyStore, exists: bool) -> Result<DatabaseKey, OpenError> {
    let refused = |error: KeyError| OpenError::no_key(error.code());
    if let Some(key) = keys.load().map_err(refused)? {
        return Ok(key);
    }
    if exists {
        return Err(OpenError::no_key("Missing"));
    }
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| OpenError::no_key("Random"))?;
    let key = DatabaseKey::new(bytes);
    keys.save(&key).map_err(refused)?;
    if keys.load().map_err(refused)?.as_ref() != Some(&key) {
        return Err(OpenError::no_key("NotKept"));
    }
    tracing::info!("the key of the database was made");
    Ok(key)
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use elepe_store::OpenFailure;

    use super::*;

    /// A store that answers as told and counts what it was asked to save.
    struct Scripted {
        answer: Result<Option<DatabaseKey>, KeyError>,
        saves: Result<(), KeyError>,
        asked: Cell<usize>,
    }

    impl KeyStore for Scripted {
        fn load(&self) -> Result<Option<DatabaseKey>, KeyError> {
            self.answer.clone()
        }

        fn save(&self, _: &DatabaseKey) -> Result<(), KeyError> {
            self.asked.set(self.asked.get() + 1);
            self.saves
        }
    }

    #[test]
    fn a_first_start_makes_a_key_of_its_own_and_every_other_finds_it() {
        let (one, other) = (MemoryKeyStore::default(), MemoryKeyStore::default());

        let key = find_or_make(&one, false).unwrap();

        assert_eq!(one.load(), Ok(Some(key.clone())));
        assert_eq!(find_or_make(&one, false).unwrap(), key);
        assert_eq!(find_or_make(&one, true).unwrap(), key);
        assert_ne!(find_or_make(&other, false).unwrap(), key);
    }

    #[test]
    fn no_key_is_made_for_a_database_that_has_one_or_when_the_store_fails() {
        for (answer, exists, kind) in [
            (Ok(None), true, "Missing"),
            (Err(KeyError::Store), false, "Store"),
            (Err(KeyError::Store), true, "Store"),
            (Err(KeyError::Shape), false, "Shape"),
        ] {
            let keys = Scripted {
                answer,
                saves: Ok(()),
                asked: Cell::new(0),
            };

            let error = find_or_make(&keys, exists).unwrap_err();

            assert_eq!(error.failure(), OpenFailure::NoKey, "{kind}");
            assert_eq!(error.kind(), kind);
            assert_eq!(keys.asked.get(), 0, "{kind}");
        }
    }

    #[test]
    fn a_key_that_was_not_kept_is_not_used() {
        for (saves, kind) in [(Ok(()), "NotKept"), (Err(KeyError::Store), "Store")] {
            let keys = Scripted {
                answer: Ok(None),
                saves,
                asked: Cell::new(0),
            };

            let error = find_or_make(&keys, false).unwrap_err();

            assert_eq!(error.failure(), OpenFailure::NoKey, "{kind}");
            assert_eq!(error.kind(), kind);
            assert_eq!(keys.asked.get(), 1);
        }
    }

    /// Released copies depend on these names, so they are written out here.
    /// Nothing is read or written.
    #[test]
    fn each_copy_has_an_entry_of_its_own() {
        assert_eq!(KEY_ACCOUNT, "database-key");
        for (login, service) in [
            (Login::Listener, "elepe"),
            (Login::Development, "elepe-dev"),
        ] {
            assert_eq!(KeyringKeyStore::beside(login).service, service);
        }
    }
}
