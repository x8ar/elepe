//! Connection handling.

use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};

use elepe_core::ports::{PortError, PortErrorKind};
use rusqlite::Connection;
use thiserror::Error;

use crate::key::DatabaseKey;
use crate::migrations;
use crate::open::{self, OpenError, Patience};
use crate::{backup, convert};

/// What can go wrong in the store. The text is not safe to log: a SQLite
/// diagnostic can hold the path of the database file, and a row that is not
/// found is named. The log takes [`code`](StoreError::code) instead.
#[derive(Debug, Error)]
pub enum StoreError {
    /// SQLite failed.
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// The schema could not be brought up to date.
    #[error("migration failed: {0}")]
    Migration(#[from] rusqlite_migration::Error),
    /// A stored value did not have the expected shape.
    #[error("corrupt data: {0}")]
    Corrupt(String),
    /// A row the caller named does not exist.
    #[error("not found: {0}")]
    NotFound(String),
    /// Something of the listener is still on disk after a deletion.
    #[error("not deleted: {0}")]
    NotDeleted(String),
    /// The blocking task running the query died.
    #[error("storage task failed: {0}")]
    Task(String),
}

impl StoreError {
    /// The name of the variant, for the log: it carries no data of the error.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Sqlite(_) => "Sqlite",
            Self::Migration(_) => "Migration",
            Self::Corrupt(_) => "Corrupt",
            Self::NotFound(_) => "NotFound",
            Self::NotDeleted(_) => "NotDeleted",
            Self::Task(_) => "Task",
        }
    }
}

impl From<StoreError> for PortError {
    fn from(error: StoreError) -> Self {
        let kind = match error {
            StoreError::NotFound(_) => PortErrorKind::NotFound,
            _ => PortErrorKind::Storage,
        };
        Self::new(kind, error.to_string())
    }
}

/// A migrated SQLite database. Cloning shares the connection.
#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl std::fmt::Debug for Database {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Database").finish_non_exhaustive()
    }
}

impl Database {
    /// Opens (creating if needed) the database file with `key` and applies pending
    /// migrations, after a checked copy of an existing database. A failure says
    /// which case it is and changes no row.
    pub fn open(path: &Path, key: &DatabaseKey) -> Result<Self, OpenError> {
        // Write-ahead logging: readers never block the writer, and a crash
        // cannot corrupt the file.
        open::open_with(path, key, &migrations::all(), Patience::SHIPPED)
    }

    /// Whether something at `path` or among its copies can only be opened with
    /// the key it was made with. A database with no encryption, as 1.0.0 left
    /// it, takes any key: [`open`](Self::open) encrypts it.
    pub fn needs_key(path: &Path) -> Result<bool, OpenError> {
        if convert::is_plain(path, Patience::SHIPPED)? {
            return Ok(false);
        }
        Ok(open::holds_something(path)
            || open::holds_something(&open::beside(path, "-wal"))
            || backup::any_encrypted(path))
    }

    /// A private in-memory database, for tests.
    pub fn open_in_memory() -> Result<Self, StoreError> {
        Self::configure(Connection::open_in_memory()?)
    }

    fn configure(mut conn: Connection) -> Result<Self, StoreError> {
        conn.pragma_update(None, "foreign_keys", true)?;
        conn.pragma_update(None, "busy_timeout", 5_000)?;
        migrations::all().to_latest(&mut conn)?;
        Ok(Self::from_connection(conn))
    }

    /// Wraps a connection that is open and migrated.
    pub(crate) fn from_connection(conn: Connection) -> Self {
        Self {
            conn: Arc::new(Mutex::new(conn)),
        }
    }

    /// Runs `work` on the blocking pool with exclusive use of the connection.
    pub(crate) async fn run<T, F>(&self, work: F) -> Result<T, StoreError>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, StoreError> + Send + 'static,
    {
        let conn = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            // A panic in an earlier query must not wedge the app: SQLite
            // rolled that transaction back, so the connection is still sound.
            let mut guard = conn.lock().unwrap_or_else(PoisonError::into_inner);
            work(&mut guard)
        })
        .await
        .map_err(|error| StoreError::Task(error.to_string()))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_store_error_has_a_safe_code() {
        let planted = || r"C:\Users\planted name\elepe-7.db".to_owned();
        let cases = [
            (
                StoreError::Sqlite(rusqlite::Error::InvalidPath(planted().into())),
                "Sqlite",
            ),
            (
                StoreError::Migration(rusqlite_migration::Error::Hook(planted())),
                "Migration",
            ),
            (StoreError::Corrupt(planted()), "Corrupt"),
            (StoreError::NotFound(planted()), "NotFound"),
            (StoreError::Task(planted()), "Task"),
        ];

        for (error, expected) in cases {
            let code = error.code();
            assert_eq!(code, expected, "{error:?}");
            assert!(code.len() <= 32, "{code}");
            assert!(code.chars().all(|c| c.is_ascii_alphabetic() || c == '_'));
            assert!(!code.contains("planted"), "{code}");
        }
    }
}
