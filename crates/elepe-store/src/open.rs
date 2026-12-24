//! Opening the database file, and the name of what went wrong.
//!
//! A database that cannot be used is given one of nine names, so that the
//! listener is told what happened and the log says which it was. Neither ever
//! holds the text of an error: it can hold the path of the file, or a
//! statement.

use std::path::Path;
use std::time::Duration;
use std::{fs, io};

use rusqlite::config::DbConfig;
use rusqlite::{Connection, ErrorCode};
use rusqlite_migration::Migrations;
use thiserror::Error;

use crate::db::Database;

#[cfg(test)]
mod tests;

/// Why the database cannot be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenFailure {
    /// A newer program made it.
    Newer,
    /// Another program's lock did not end.
    Locked,
    /// Another program has the file open and does not let us write to it.
    Held,
    /// The file is not a database, or it is broken.
    Damaged,
    /// The system does not let us read or change it.
    NoPermission,
    /// There is no space left.
    DiskFull,
    /// The copy made before a schema change failed.
    CopyFailed,
    /// The schema change itself failed.
    UpdateFailed,
    /// Every other failure.
    Other,
}

impl OpenFailure {
    /// The word for the log.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Newer => "Newer",
            Self::Locked => "Locked",
            Self::Held => "Held",
            Self::Damaged => "Damaged",
            Self::NoPermission => "NoPermission",
            Self::DiskFull => "DiskFull",
            Self::CopyFailed => "CopyFailed",
            Self::UpdateFailed => "UpdateFailed",
            Self::Other => "Other",
        }
    }
}

/// A database that could not be opened. It keeps no source error on purpose.
#[derive(Debug, Error)]
#[error("the database could not be opened")]
pub struct OpenError {
    failure: OpenFailure,
    kind: String,
}

impl OpenError {
    /// Which of the cases this is.
    pub fn failure(&self) -> OpenFailure {
        self.failure
    }

    /// The name of the cause, such as `CannotOpen` or `PermissionDenied`:
    /// letters only, never a path.
    pub fn kind(&self) -> &str {
        &self.kind
    }

    /// Why the folder of the database could not be made.
    pub fn from_folder(error: &io::Error) -> Self {
        Self::system(error, Stage::Open)
    }

    /// A failure with the name of its cause.
    fn found(failure: OpenFailure, kind: impl Into<String>) -> Self {
        Self {
            failure,
            kind: kind.into(),
        }
    }

    fn sqlite(error: &rusqlite::Error, stage: Stage) -> Self {
        let code = match error {
            rusqlite::Error::SqliteFailure(error, _)
            | rusqlite::Error::SqlInputError { error, .. } => Some(error.code),
            _ => None,
        };
        let cause = match code {
            Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked) => Cause::Busy,
            Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt) => Cause::Damage,
            Some(ErrorCode::DiskFull) => Cause::Full,
            Some(ErrorCode::ReadOnly) => Cause::ReadOnly,
            Some(ErrorCode::CannotOpen) => Cause::CannotOpen,
            Some(ErrorCode::PermissionDenied) => Cause::Denied,
            _ => Cause::Other,
        };
        let kind = code.map_or_else(|| "Rusqlite".to_owned(), |code| format!("{code:?}"));
        Self::found(classify(cause, stage), kind)
    }

    fn migration(error: &rusqlite_migration::Error, stage: Stage) -> Self {
        match error {
            rusqlite_migration::Error::RusqliteError { err, .. } => Self::sqlite(err, stage),
            _ => Self::found(classify(Cause::Other, stage), "Migration"),
        }
    }

    fn system(error: &io::Error, stage: Stage) -> Self {
        // `ERROR_SHARING_VIOLATION` and `ERROR_LOCK_VIOLATION`.
        if cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33)) {
            return Self::found(classify(Cause::Sharing, stage), "Sharing");
        }
        let cause = match error.kind() {
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => Cause::Denied,
            io::ErrorKind::StorageFull => Cause::Full,
            _ => Cause::Other,
        };
        Self::found(classify(cause, stage), format!("{:?}", error.kind()))
    }
}

/// The part of the open that failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stage {
    /// The ordinary open, which also makes the tables of a new database.
    Open,
    /// Before a schema change: holding the database and checking it.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "the copy before a schema change is not made yet")
    )]
    Source,
    /// Before a schema change: writing and checking the copy.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "the copy before a schema change is not made yet")
    )]
    Copy,
    /// The schema change of an existing database.
    Update,
}

/// What a SQLite or system error says, as far as the cases care.
#[derive(Debug, Clone, Copy)]
enum Cause {
    Busy,
    Damage,
    Full,
    ReadOnly,
    CannotOpen,
    Sharing,
    Denied,
    Other,
}

const fn classify(cause: Cause, stage: Stage) -> OpenFailure {
    match (stage, cause) {
        (Stage::Update, _) => OpenFailure::UpdateFailed,
        (_, Cause::Full) => OpenFailure::DiskFull,
        (Stage::Open | Stage::Source, Cause::Busy) => OpenFailure::Locked,
        (Stage::Open | Stage::Source, Cause::Damage) => OpenFailure::Damaged,
        (Stage::Source | Stage::Copy, _) => OpenFailure::CopyFailed,
        (Stage::Open, Cause::Sharing) => OpenFailure::Held,
        (Stage::Open, Cause::Denied) => OpenFailure::NoPermission,
        (Stage::Open, Cause::ReadOnly | Cause::CannotOpen | Cause::Other) => OpenFailure::Other,
    }
}

/// How long the open waits for another program.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Patience {
    pub(crate) total: Duration,
}

impl Patience {
    pub(crate) const SHIPPED: Self = Self {
        total: Duration::from_secs(5),
    };
}

/// Opens (creating if needed) the database file and brings it up to date.
///
/// The order matters. The schema number is read before anything can change
/// the file, so a database of a newer program stays as it was. Until the open
/// has succeeded, closing the connection does not fold the write log into the
/// database, so no failed start folds or removes it.
pub(crate) fn open_with(
    path: &Path,
    migrations: &Migrations<'_>,
    patience: Patience,
) -> Result<Database, OpenError> {
    if leftover_write_log(path) {
        return Err(OpenError::found(OpenFailure::Damaged, "Check"));
    }
    let opened = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Open);
    let mut conn = Connection::open(path).map_err(opened)?;
    conn.busy_timeout(patience.total).map_err(opened)?;
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
        .map_err(opened)?;
    let number: i64 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(opened)?;
    if number < 0 {
        return Err(OpenError::found(OpenFailure::Damaged, "Check"));
    }
    let pending = migrations
        .pending_migrations(&conn)
        .map_err(|error| OpenError::migration(&error, Stage::Open))?;
    if pending < 0 {
        return Err(OpenError::found(OpenFailure::Newer, "Version"));
    }
    // Reading the schema also finds a broken one.
    let objects: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_schema", [], |row| row.get(0))
        .map_err(opened)?;
    // Making the tables of a new database is part of an ordinary open: there
    // is no old file that a failure could leave behind.
    let existing = number > 0 || objects > 0;
    let stage = if existing && pending > 0 {
        Stage::Update
    } else {
        Stage::Open
    };

    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(opened)?;
    conn.pragma_update(None, "foreign_keys", true)
        .map_err(opened)?;
    migrations
        .to_latest(&mut conn)
        .map_err(|error| OpenError::migration(&error, stage))?;
    // From here on a normal close folds the write log, as it always did.
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, false)
        .map_err(opened)?;
    Ok(Database::from_connection(conn))
}

/// Whether there are rows in a write log with no database to hold them.
/// Opening SQLite would throw that log away.
fn leftover_write_log(path: &Path) -> bool {
    let no_database = match fs::metadata(path) {
        Ok(found) => found.is_file() && found.len() == 0,
        Err(error) => error.kind() == io::ErrorKind::NotFound,
    };
    let mut log = path.as_os_str().to_owned();
    log.push("-wal");
    no_database && fs::metadata(log).is_ok_and(|log| log.is_file() && log.len() > 0)
}
