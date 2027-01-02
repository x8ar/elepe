//! Opening the database file, and the name of what went wrong.
//!
//! A database that cannot be used is given one of ten names, so that the
//! listener is told what happened and the log says which it was. Neither ever
//! holds the text of an error: it can hold the path of the file, or a
//! statement.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use std::{fs, io, thread};

use rusqlite::config::DbConfig;
use rusqlite::{Connection, ErrorCode, MAIN_DB};
use rusqlite_migration::Migrations;
use thiserror::Error;

use crate::backup;
use crate::convert;
use crate::db::Database;
use crate::key::DatabaseKey;

#[cfg(test)]
pub(crate) mod tests;

/// Why the database cannot be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenFailure {
    /// A newer program made it.
    Newer,
    /// Another program's lock did not end.
    Locked,
    /// Another program has the file open and does not let us write to it.
    Held,
    /// The file is not a database, it is broken, or another key made it: SQLite
    /// does not tell them apart.
    Damaged,
    /// Its key is not on this computer, or was not given.
    NoKey,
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
            Self::NoKey => "NoKey",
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

    /// Why there is no key for the database. `kind` is letters only.
    pub fn no_key(kind: &'static str) -> Self {
        Self::found(OpenFailure::NoKey, kind)
    }

    /// A failure with the name of its cause.
    pub(crate) fn found(failure: OpenFailure, kind: impl Into<String>) -> Self {
        Self {
            failure,
            kind: kind.into(),
        }
    }

    /// Whether SQLite refused in a way that another look at the files may
    /// explain.
    fn asks_for_a_second_look(&self) -> bool {
        self.failure == OpenFailure::Other
            && matches!(self.kind.as_str(), "CannotOpen" | "ReadOnly")
    }

    pub(crate) fn sqlite(error: &rusqlite::Error, stage: Stage) -> Self {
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

    pub(crate) fn migration(error: &rusqlite_migration::Error, stage: Stage) -> Self {
        match error {
            rusqlite_migration::Error::RusqliteError { err, .. } => Self::sqlite(err, stage),
            _ => Self::found(classify(Cause::Other, stage), "Migration"),
        }
    }

    pub(crate) fn system(error: &io::Error, stage: Stage) -> Self {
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
pub(crate) enum Stage {
    /// The ordinary open, which also makes the tables of a new database.
    Open,
    /// Before a schema change: holding the database and checking it.
    Source,
    /// Before a schema change: writing and checking the copy.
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
    /// The longest wait, for a lock and for a file that is held.
    pub(crate) total: Duration,
    /// The pause between two tries of a held file.
    pub(crate) step: Duration,
}

impl Patience {
    pub(crate) const SHIPPED: Self = Self {
        total: Duration::from_secs(5),
        step: Duration::from_millis(250),
    };
}

/// Opens (creating if needed) the database file and brings it up to date.
///
/// The order matters. The files are looked at before SQLite opens them,
/// because SQLite does not say whether another program holds a file or the
/// system refuses it. The schema number is read before anything can change the
/// file, so a database of a newer program stays as it was. Until the open has
/// succeeded, closing the connection does not fold the write log into the
/// database, so no failed start folds or removes it.
///
/// A database with no encryption gets it first, in [`convert::encrypt`].
///
/// An existing database with an older schema is copied and updated by
/// [`backup::update`], and then opened from the start again.
pub(crate) fn open_with(
    path: &Path,
    key: &DatabaseKey,
    migrations: &Migrations<'_>,
    patience: Patience,
) -> Result<Database, OpenError> {
    if convert::is_plain(path, patience)? {
        // Who holds the files, or refuses them, has a better name from here.
        look(
            path,
            Look::First,
            Instant::now() + patience.total,
            patience.step,
        )?;
        convert::encrypt(path, key, patience)?;
    }
    if let Some(database) = ordinary_open(path, key, migrations, patience)? {
        return Ok(database);
    }
    backup::update(path, key, migrations, patience)?;
    // Still older: another program has put an old database back meanwhile.
    ordinary_open(path, key, migrations, patience)?
        .ok_or_else(|| OpenError::found(OpenFailure::UpdateFailed, "Version"))
}

/// The open without a schema change. `None` is an existing database with an
/// older schema, left as it was found.
fn ordinary_open(
    path: &Path,
    key: &DatabaseKey,
    migrations: &Migrations<'_>,
    patience: Patience,
) -> Result<Option<Database>, OpenError> {
    if leftover_write_log(path) {
        return Err(OpenError::found(OpenFailure::Damaged, "Check"));
    }
    let deadline = Instant::now() + patience.total;
    let looked = look(path, Look::First, deadline, patience.step);
    match open_sqlite(path, key, migrations, patience.total, looked) {
        // The first look was clean, or its answer would have come back.
        Err(error) if error.asks_for_a_second_look() => {
            look(path, Look::Again, deadline, patience.step)?;
            Err(after_a_clean_look(error))
        }
        opened => opened,
    }
}

/// The part of the open that goes through SQLite, with what the look found.
fn open_sqlite(
    path: &Path,
    key: &DatabaseKey,
    migrations: &Migrations<'_>,
    busy_wait: Duration,
    looked: Result<(), OpenError>,
) -> Result<Option<Database>, OpenError> {
    let opened = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Open);
    // A bad look still lets SQLite read the number: a database of a newer
    // program is called newer, also when it can only be read.
    let (mut conn, number) = match read_number(path, key, busy_wait) {
        Ok(read) => read,
        Err(error) => return Err(looked.err().unwrap_or_else(|| opened(error))),
    };
    let pending = (number >= 0).then(|| migrations.pending_migrations(&conn));
    if matches!(pending, Some(Ok(pending)) if pending < 0) {
        return Err(OpenError::found(OpenFailure::Newer, "Version"));
    }
    looked?;
    if conn.is_readonly(MAIN_DB).map_err(opened)? {
        let failure = classify(Cause::ReadOnly, Stage::Open);
        return Err(OpenError::found(failure, "ReadOnly"));
    }
    let Some(pending) = pending else {
        return Err(OpenError::found(OpenFailure::Damaged, "Check"));
    };
    let pending = pending.map_err(|error| OpenError::migration(&error, Stage::Open))?;
    // Reading the schema also finds a broken one.
    let objects: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_schema", [], |row| row.get(0))
        .map_err(opened)?;
    // Making the tables of a new database is part of an ordinary open: there
    // is no old file that a failure could leave behind.
    let existing = number > 0 || objects > 0;
    if existing && pending > 0 {
        return Ok(None);
    }

    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(opened)?;
    conn.pragma_update(None, "foreign_keys", true)
        .map_err(opened)?;
    migrations
        .to_latest(&mut conn)
        .map_err(|error| OpenError::migration(&error, Stage::Open))?;
    // From here on a normal close folds the write log, as it always did.
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, false)
        .map_err(opened)?;
    Ok(Some(Database::from_connection(conn)))
}

/// Opens a connection that never folds the write log when it closes.
pub(crate) fn connect(
    path: &Path,
    key: &DatabaseKey,
    busy_wait: Duration,
) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    key.unlock(&conn)?;
    conn.busy_timeout(busy_wait)?;
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
    Ok(conn)
}

/// Connects and reads the schema number.
fn read_number(
    path: &Path,
    key: &DatabaseKey,
    busy_wait: Duration,
) -> rusqlite::Result<(Connection, i64)> {
    let conn = connect(path, key, busy_wait)?;
    let number = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    Ok((conn, number))
}

/// Which of the two looks at the files this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Look {
    /// Before SQLite opens anything.
    First,
    /// After SQLite refused although the first look was clean.
    Again,
}

/// Opens each file of the database for reading and writing and closes it at
/// once, so that no handle of ours is open when SQLite opens them. The database
/// is made when it is missing, as SQLite does. The second look also makes a
/// missing write log beside a database with content: a folder that refuses new
/// files stops SQLite there.
fn look(path: &Path, look: Look, deadline: Instant, step: Duration) -> Result<(), OpenError> {
    look_at(path, true, deadline, step)?;
    let make_log =
        look == Look::Again && fs::metadata(path).is_ok_and(|database| database.len() > 0);
    look_at(&beside(path, "-wal"), make_log, deadline, step)?;
    look_at(&beside(path, "-shm"), false, deadline, step)
}

/// Looks at one file, and waits while another program holds it.
fn look_at(file: &Path, make: bool, deadline: Instant, step: Duration) -> Result<(), OpenError> {
    loop {
        let refused = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(make)
            .truncate(false)
            .open(file);
        let Err(error) = refused else {
            return Ok(());
        };
        if !make && error.kind() == io::ErrorKind::NotFound {
            return Ok(());
        }
        // Windows answers "access denied" for a folder, so it is asked apart.
        if file.is_dir() {
            return Err(OpenError::found(OpenFailure::Other, "IsADirectory"));
        }
        let error = OpenError::system(&error, Stage::Open);
        if error.failure != OpenFailure::Held || Instant::now() >= deadline {
            return Err(error);
        }
        thread::sleep(step);
    }
}

/// What SQLite's refusal means when a second look finds nothing wrong.
fn after_a_clean_look(error: OpenError) -> OpenError {
    if error.kind == "ReadOnly" {
        OpenError::found(OpenFailure::NoPermission, error.kind)
    } else {
        error
    }
}

/// Whether there is a file with something in it. One that cannot be looked at
/// counts, and a folder, which the open refuses by itself, does not.
pub(crate) fn holds_something(file: &Path) -> bool {
    match fs::metadata(file) {
        Ok(found) => found.is_file() && found.len() > 0,
        Err(error) => error.kind() != io::ErrorKind::NotFound,
    }
}

/// The path of a working file that SQLite keeps beside the database.
pub(crate) fn beside(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    name.into()
}

/// Whether there are rows in a write log with no database to hold them.
/// Opening SQLite would throw that log away.
fn leftover_write_log(path: &Path) -> bool {
    let no_database = match fs::metadata(path) {
        Ok(found) => found.is_file() && found.len() == 0,
        Err(error) => error.kind() == io::ErrorKind::NotFound,
    };
    no_database
        && fs::metadata(beside(path, "-wal")).is_ok_and(|log| log.is_file() && log.len() > 0)
}
