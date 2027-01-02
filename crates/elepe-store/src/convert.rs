//! The conversion of a database that was made before the encryption.
//!
//! It is for the files of who built Elepé before 1.1.0. No released version
//! left one in a folder that Elepé reads, so the program does not hold this.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::config::DbConfig;
use rusqlite::{Connection, OpenFlags};
use thiserror::Error;

use crate::contents;
use crate::key::DatabaseKey;

#[cfg(test)]
mod tests;

/// What the first bytes of a file with no encryption say.
const PLAIN: &[u8; 16] = b"SQLite format 3\0";

/// Why a database was not converted. It is as it was.
#[derive(Debug, Error)]
pub enum ConvertError {
    /// There is no such file, or it has encryption already.
    #[error("the file is not a database without encryption")]
    NotPlain,
    /// It is damaged.
    #[error("the database does not pass its check")]
    Damaged,
    /// The file that was made does not hold the same.
    #[error("the new file does not hold the same as the old one")]
    NotTheSame,
    /// A name that the conversion needs is in use.
    #[error("there is already a file {0}")]
    Taken(PathBuf),
    /// SQLite failed, also because Elepé is open.
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// A file could not be read, saved or renamed.
    #[error("file error: {0}")]
    Io(#[from] io::Error),
}

/// Whether there is a database with no encryption at `path`.
pub fn is_plain(path: &Path) -> bool {
    let mut start = [0; 16];
    let read = fs::File::open(path).and_then(|mut file| file.read_exact(&mut start));
    read.is_ok() && start == *PLAIN
}

/// Puts a database encrypted with `key` in the place of the one at `path`. The
/// old one, which no step writes to, stays beside it under the name it returns.
///
/// The new file takes the place only after it was read back from disk and held
/// the same. Nobody may open the database meanwhile.
pub fn encrypt(path: &Path, key: &DatabaseKey) -> Result<PathBuf, ConvertError> {
    if !is_plain(path) {
        return Err(ConvertError::NotPlain);
    }
    let (new, old) = (beside(path, "-encrypted"), beside(path, "-plain"));
    for file in [&new, &old, &beside(&old, "-wal"), &beside(&old, "-shm")] {
        if fs::symlink_metadata(file).is_ok() {
            return Err(ConvertError::Taken(file.clone()));
        }
    }

    if let Err(error) = write(path, &new, key) {
        let _ = fs::remove_file(&new);
        return Err(error);
    }
    replace(path, &new, &old)?;
    Ok(old)
}

/// Writes the encrypted file and compares it with its source.
fn write(path: &Path, new: &Path, key: &DatabaseKey) -> Result<(), ConvertError> {
    // The attached file is made only if this connection may make one.
    let source = Connection::open(path)?;
    source.busy_timeout(Duration::from_secs(1))?;
    // The rows that are only in the write log stay there.
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
    source.pragma_update(Some("main"), "locking_mode", "EXCLUSIVE")?;
    source.execute_batch("BEGIN EXCLUSIVE; COMMIT")?;
    if !whole(&source)? {
        return Err(ConvertError::Damaged);
    }

    let number: i64 = source.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let name = new
        .to_str()
        .ok_or_else(|| rusqlite::Error::InvalidPath(new.to_owned()))?;
    source.execute("ATTACH DATABASE ?1 AS new KEY ?2", [name, &key.raw()])?;
    source.query_row("SELECT sqlcipher_export('new')", [], |_| Ok(()))?;
    // The export leaves the schema number out.
    source.pragma_update(Some("new"), "user_version", number)?;
    source.execute_batch("DETACH DATABASE new")?;

    fs::OpenOptions::new().write(true).open(new)?.sync_all()?;
    let written = Connection::open_with_flags(new, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    key.unlock(&written)?;
    if whole(&written)? && contents::same(&source, &written)? {
        Ok(())
    } else {
        Err(ConvertError::NotTheSame)
    }
}

/// Gives the old files their new name and the new one theirs. What was renamed
/// goes back when a later name fails.
fn replace(path: &Path, new: &Path, old: &Path) -> io::Result<()> {
    let mut done: Vec<(PathBuf, PathBuf)> = Vec::new();
    let steps = [
        (beside(path, "-shm"), beside(old, "-shm")),
        (beside(path, "-wal"), beside(old, "-wal")),
        (path.to_owned(), old.to_owned()),
        (new.to_owned(), path.to_owned()),
    ];
    for (from, to) in steps {
        match fs::rename(&from, &to) {
            Ok(()) => done.push((from, to)),
            // SQLite does not always leave its working files.
            Err(error) if error.kind() == io::ErrorKind::NotFound && working(&from) => {}
            Err(error) => {
                // Every one is tried, and the first failure is what is told.
                for (from, to) in done.iter().rev() {
                    let _ = fs::rename(to, from);
                }
                return Err(error);
            }
        }
    }
    Ok(())
}

fn working(file: &Path) -> bool {
    let name = file.as_os_str().to_string_lossy();
    name.ends_with("-shm") || name.ends_with("-wal")
}

fn whole(conn: &Connection) -> rusqlite::Result<bool> {
    let answer: String = conn.query_row("PRAGMA integrity_check(1)", [], |row| row.get(0))?;
    Ok(answer == "ok")
}

/// The path with `suffix` at its very end, as SQLite names its working files.
fn beside(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    name.into()
}
