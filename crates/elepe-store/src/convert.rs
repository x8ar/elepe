//! The encryption of a database that has none.
//!
//! 1.0.0 did not encrypt, and who comes from it brings its file by hand. The
//! first start with such a file encrypts it, and nothing readable stays.
//!
//! At every moment the file under the name of the database is whole: the old
//! one until the new one was read back from disk and held the same, and then
//! the new one, in a single rename. A start that is cut short leaves the old
//! one, and the next start does it again.

use std::fs;
use std::io::{self, Read};
use std::path::Path;

use rusqlite::config::DbConfig;
use rusqlite::{Connection, OpenFlags};

use crate::backup::{remove, when_free, whole};
use crate::contents;
use crate::key::DatabaseKey;
use crate::open::{OpenError, OpenFailure, Patience, Stage, beside};

#[cfg(test)]
mod tests;

/// What the first bytes of a file with no encryption say.
const PLAIN: &[u8; 16] = b"SQLite format 3\0";
/// What the name of the new file ends with until it takes the place.
const ENCRYPTED: &str = "-encrypted";

/// What is done so far, for the tests that end the process there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    /// The old file holds every row by itself.
    Folded,
    /// The new file is written.
    Exported,
    /// The new file is on disk and holds the same.
    Checked,
    /// The new file has the name of the database.
    Replaced,
}

/// Whether there is a database with no encryption at `path`. It waits for a
/// program that holds the file, such as a scanner after it was copied.
pub(crate) fn is_plain(path: &Path, patience: Patience) -> Result<bool, OpenError> {
    // A folder is refused later, under its own name.
    if path.is_dir() {
        return Ok(false);
    }
    let mut start = [0; 16];
    let read = when_free(patience, || fs::File::open(path)?.read_exact(&mut start));
    match read {
        Ok(()) => Ok(start == *PLAIN),
        Err(error) => match error.kind() {
            io::ErrorKind::NotFound | io::ErrorKind::UnexpectedEof => Ok(false),
            _ => Err(OpenError::system(&error, Stage::Open)),
        },
    }
}

/// Encrypts the database at `path`, which has no encryption, with `key`.
pub(crate) fn encrypt(path: &Path, key: &DatabaseKey, patience: Patience) -> Result<(), OpenError> {
    encrypt_with(path, key, patience, &|_| {})?;
    tracing::info!("the database was encrypted");
    Ok(())
}

fn encrypt_with(
    path: &Path,
    key: &DatabaseKey,
    patience: Patience,
    reached: &dyn Fn(Step),
) -> Result<(), OpenError> {
    let making = |error: io::Error| OpenError::system(&error, Stage::Copy);
    let new = beside(path, ENCRYPTED);

    let source = fold(path, patience)?;
    reached(Step::Folded);
    // What an earlier try left.
    for file in [&new, &beside(&new, "-journal")] {
        remove(file, patience).map_err(making)?;
    }
    export(&source, &new, key)?;
    reached(Step::Exported);
    when_free(patience, || {
        fs::OpenOptions::new().write(true).open(&new)?.sync_all()
    })
    .map_err(making)?;
    check(&source, &new, key)?;
    reached(Step::Checked);

    drop(source);
    // SQLite would read a write log of the old file as one of the new.
    let log = beside(path, "-wal");
    if fs::metadata(&log).is_ok_and(|log| log.len() > 0) {
        return Err(OpenError::found(OpenFailure::UpdateFailed, "WriteLog"));
    }
    let placing = |error: io::Error| OpenError::system(&error, Stage::Update);
    for file in [&log, &beside(path, "-shm")] {
        remove(file, patience).map_err(placing)?;
    }
    when_free(patience, || fs::rename(&new, path)).map_err(placing)?;
    reached(Step::Replaced);
    Ok(())
}

/// A connection that nobody can read or write beside, to a database that passed
/// its check and has every row in its one file. SQLite folds the write log, and
/// a cut in the middle of that loses nothing.
fn fold(path: &Path, patience: Patience) -> Result<Connection, OpenError> {
    let failed = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Source);
    let conn = Connection::open(path).map_err(failed)?;
    conn.busy_timeout(patience.total).map_err(failed)?;
    // Until the check has passed, closing folds nothing.
    let keep = DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE;
    conn.set_db_config(keep, true).map_err(failed)?;
    conn.pragma_update(Some("main"), "locking_mode", "EXCLUSIVE")
        .map_err(failed)?;
    conn.execute_batch("BEGIN EXCLUSIVE; COMMIT")
        .map_err(failed)?;
    if !whole(&conn).map_err(failed)? {
        return Err(OpenError::found(OpenFailure::Damaged, "Check"));
    }
    let mode: String = conn
        .query_row("PRAGMA main.journal_mode = DELETE", [], |row| row.get(0))
        .map_err(failed)?;
    if mode == "delete" {
        Ok(conn)
    } else {
        Err(OpenError::found(OpenFailure::CopyFailed, "WriteLog"))
    }
}

/// Writes everything `source` holds to a new file that `key` opens.
fn export(source: &Connection, new: &Path, key: &DatabaseKey) -> Result<(), OpenError> {
    let failed = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Copy);
    let name = new
        .to_str()
        .ok_or_else(|| OpenError::found(OpenFailure::CopyFailed, "Path"))?;
    let number: i64 = source
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(failed)?;
    source
        .execute("ATTACH DATABASE ?1 AS new KEY ?2", [name, &key.raw()])
        .map_err(failed)?;
    source
        .query_row("SELECT sqlcipher_export('new')", [], |_| Ok(()))
        .map_err(failed)?;
    // The export leaves the schema number out.
    source
        .pragma_update(Some("new"), "user_version", number)
        .map_err(failed)?;
    source.execute_batch("DETACH DATABASE new").map_err(failed)
}

/// Reads the new file back, which must be whole and hold the same.
fn check(source: &Connection, new: &Path, key: &DatabaseKey) -> Result<(), OpenError> {
    let same = || {
        let written = Connection::open_with_flags(new, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        key.unlock(&written)?;
        Ok(whole(&written)? && contents::same(source, &written)?)
    };
    match same() {
        Ok(true) => Ok(()),
        Ok(false) => Err(OpenError::found(OpenFailure::CopyFailed, "Check")),
        Err(error) => Err(OpenError::sqlite(&error, Stage::Copy)),
    }
}
