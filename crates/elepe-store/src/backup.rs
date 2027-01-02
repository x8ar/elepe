//! The checked copy made before a schema change, and the change itself.
//!
//! One connection holds the database from before the copy until the change
//! ends, so the copy is of exactly what is changed. A file gets the name of a
//! finished copy only after it was read back, checked and saved to disk. That
//! removes only our own unfinished copy and its journal. The finished copies go
//! when the listener deletes everything ([`remove_all`]), and never otherwise.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use std::{fs, io, thread};

use elepe_core::model::UtcMillis;
use rusqlite::{Connection, OpenFlags};
use rusqlite_migration::Migrations;

use crate::key::DatabaseKey;
use crate::open::{self, OpenError, OpenFailure, Patience, Stage};
use crate::{contents, convert};

#[cfg(test)]
pub(crate) mod tests;

/// The folder of the copies, beside the database.
const FOLDER: &str = "backups";
/// The name a copy has until it is checked. SQLite may keep a journal beside
/// it.
const UNFINISHED: &str = "elepe-unfinished.db";
const UNFINISHED_JOURNAL: &str = "elepe-unfinished.db-journal";

/// A copy that was read back, checked and saved to disk. Only [`check_copy`]
/// makes one, and only one of these can get a finished name.
#[derive(Debug)]
struct Checked(PathBuf);

/// Copies the database and brings it up to the newest schema of `migrations`.
///
/// It does nothing when, under the hold, the database is no longer an older
/// one: the ordinary open then says what it is.
pub(crate) fn update(
    path: &Path,
    key: &DatabaseKey,
    migrations: &Migrations<'_>,
    patience: Patience,
) -> Result<(), OpenError> {
    let source = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Source);
    let changing = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Update);

    let mut conn = hold(path, key, patience).map_err(source)?;
    // Another program may have changed the database before the hold.
    let number = user_version(&conn).map_err(source)?;
    if number < 0
        || migrations
            .pending_migrations(&conn)
            .map_err(|error| OpenError::migration(&error, Stage::Source))?
            <= 0
    {
        return Ok(());
    }
    // A copy of a damaged database would look like a safe one.
    if !whole(&conn).map_err(source)? {
        return Err(OpenError::found(OpenFailure::Damaged, "Check"));
    }
    let outcome = copy(&conn, path, key, number, patience)?;
    tracing::info!(
        outcome,
        "a copy of the database was made before a schema change"
    );

    conn.pragma_update(None, "foreign_keys", true)
        .map_err(changing)?;
    migrations
        .to_latest(&mut conn)
        .map_err(|error| OpenError::migration(&error, Stage::Update))?;
    tracing::info!("the database schema was updated");
    Ok(())
}

/// A connection that no other program can read or write beside until it
/// closes. Closing it does not fold the write log.
fn hold(path: &Path, key: &DatabaseKey, patience: Patience) -> rusqlite::Result<Connection> {
    let conn = open::connect(path, key, patience.total)?;
    // Before the first read, and only for this file: not for the copy that is
    // attached to the connection while it is made.
    conn.pragma_update(Some("main"), "locking_mode", "EXCLUSIVE")?;
    conn.execute_batch("BEGIN EXCLUSIVE; COMMIT")?;
    Ok(conn)
}

fn user_version(conn: &Connection) -> rusqlite::Result<i64> {
    conn.pragma_query_value(None, "user_version", |row| row.get(0))
}

/// Whether the whole file passes SQLite's check.
pub(crate) fn whole(conn: &Connection) -> rusqlite::Result<bool> {
    let answer: String = conn.query_row("PRAGMA quick_check(1)", [], |row| row.get(0))?;
    Ok(answer == "ok")
}

/// Puts a checked copy of the held database in the folder of the copies, unless
/// one that holds the same is there. It gives the word for the log: `New` or `Reused`.
fn copy(
    conn: &Connection,
    path: &Path,
    key: &DatabaseKey,
    number: i64,
    patience: Patience,
) -> Result<&'static str, OpenError> {
    let system = |error: io::Error| OpenError::system(&error, Stage::Copy);
    let folder = path.with_file_name(FOLDER);
    fs::create_dir_all(&folder).map_err(system)?;
    // What an earlier try left.
    for name in [UNFINISHED, UNFINISHED_JOURNAL] {
        remove(&folder.join(name), patience).map_err(system)?;
    }

    let unfinished = folder.join(UNFINISHED);
    let target = unfinished
        .to_str()
        .ok_or_else(|| OpenError::found(OpenFailure::CopyFailed, "Path"))?;
    // It reads through SQLite, so rows that are only in the write log are in
    // the copy too, and it gives the copy the same key.
    conn.execute("VACUUM INTO ?1", [target])
        .map_err(|error| OpenError::sqlite(&error, Stage::Copy))?;
    let checked = check_copy(unfinished, key, number, patience)?;
    // A change that fails on every start must not fill the disk.
    if kept_already(&folder, &checked, key, number) {
        remove(&checked.0, patience).map_err(system)?;
        return Ok("Reused");
    }
    keep(checked, &folder, number, now(), patience)?;
    Ok("New")
}

/// Removes one file of our own, such as an unfinished copy. It may be missing.
pub(crate) fn remove(file: &Path, patience: Patience) -> io::Result<()> {
    when_free(patience, || match fs::remove_file(file) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        removed => removed,
    })
}

/// Reads the copy back, which must be whole and have the number it was made
/// from, and saves it to disk. SQLite does not load `CHECK` rules on a database
/// opened read only, so those are judged on the source alone.
fn check_copy(
    copy: PathBuf,
    key: &DatabaseKey,
    number: i64,
    patience: Patience,
) -> Result<Checked, OpenError> {
    let failed = |error: rusqlite::Error| OpenError::sqlite(&error, Stage::Copy);
    let conn = read_only(&copy, key).map_err(failed)?;
    if !(whole(&conn).map_err(failed)? && user_version(&conn).map_err(failed)? == number) {
        return Err(OpenError::found(OpenFailure::CopyFailed, "Check"));
    }
    drop(conn);
    when_free(patience, || {
        fs::OpenOptions::new().write(true).open(&copy)?.sync_all()
    })
    .map_err(|error| OpenError::system(&error, Stage::Copy))?;
    Ok(Checked(copy))
}

/// Opens a copy so that reading it changes nothing.
fn read_only(copy: &Path, key: &DatabaseKey) -> rusqlite::Result<Connection> {
    let conn = Connection::open_with_flags(copy, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    key.unlock(&conn)?;
    Ok(conn)
}

/// Gives the checked copy a finished name that says its schema and the time,
/// and that no file has yet.
fn keep(
    checked: Checked,
    folder: &Path,
    number: i64,
    now: UtcMillis,
    patience: Patience,
) -> Result<(), OpenError> {
    let system = |error: io::Error| OpenError::system(&error, Stage::Copy);
    // `2027-01-10T10:15:00.123Z` is written `20270110T101500Z`.
    let written = now.to_rfc3339();
    let seconds: String = written
        .chars()
        .take_while(|&c| c != '.')
        .filter(|&c| c != '-' && c != ':')
        .collect();
    let Checked(unfinished) = checked;
    let stem = format!("elepe-schema-{number}-{seconds}Z");
    let mut finished = folder.join(format!("{stem}.db"));
    let mut next = 2;
    // A rename replaces the file in its way on Windows too, so the name is
    // looked up first. One copy of the program runs, and it holds the database.
    while taken(&finished).map_err(system)? {
        finished = folder.join(format!("{stem}-{next}.db"));
        next += 1;
    }
    when_free(patience, || fs::rename(&unfinished, &finished)).map_err(system)
}

/// Whether a finished copy of this schema holds the same, to the last row. A copy
/// that cannot be read is left alone and does not count.
fn kept_already(folder: &Path, checked: &Checked, key: &DatabaseKey, number: i64) -> bool {
    let (Ok(entries), Ok(new)) = (fs::read_dir(folder), read_only(&checked.0, key)) else {
        return false;
    };
    let same = |copy: &Path| contents::same(&read_only(copy, key)?, &new);
    entries.flatten().any(|entry| {
        let name = entry.file_name();
        name.to_str()
            .is_some_and(|name| is_finished_copy(name, number))
            // Not a folder, and not a link to a file somewhere else.
            && entry.file_type().is_ok_and(|kind| kind.is_file())
            && same(&entry.path()).unwrap_or(false)
    })
}

/// Whether `name` is one that [`keep`] gives to a copy of schema `number`.
fn is_finished_copy(name: &str, number: i64) -> bool {
    let digits = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    let Some((time, again)) = name
        .strip_prefix(&format!("elepe-schema-{number}-"))
        .and_then(|rest| rest.strip_suffix(".db"))
        .and_then(|rest| rest.split_once('Z'))
    else {
        return false;
    };
    let timed = time.split_once('T').is_some_and(|(date, clock)| {
        date.len() == 8 && clock.len() == 6 && digits(date) && digits(clock)
    });
    timed && (again.is_empty() || again.strip_prefix('-').is_some_and(digits))
}

/// Whether `name` is one that this module gives to a file: a finished copy of
/// any schema, the unfinished one, or what SQLite keeps beside either.
fn is_ours(name: &str) -> bool {
    let name = ["-journal", "-wal", "-shm"]
        .iter()
        .find_map(|end| name.strip_suffix(end))
        .unwrap_or(name);
    let number = || {
        let (number, _) = name.strip_prefix("elepe-schema-")?.split_once('-')?;
        number.parse::<i64>().ok()
    };
    name == UNFINISHED || number().is_some_and(|number| is_finished_copy(name, number))
}

/// Whether the database at `path` has a finished copy that is encrypted. One
/// that cannot be read counts.
pub(crate) fn any_encrypted(path: &Path) -> bool {
    let Ok(entries) = fs::read_dir(path.with_file_name(FOLDER)) else {
        return false;
    };
    let at_once = Patience {
        total: Duration::ZERO,
        step: Duration::ZERO,
    };
    entries.flatten().any(|entry| {
        let name = entry.file_name();
        name.to_str()
            .is_some_and(|name| name != UNFINISHED && is_ours(name))
            // Not what SQLite keeps beside a copy.
            && entry.path().extension().is_some_and(|end| end == "db")
            && open::holds_something(&entry.path())
            && !convert::is_plain(&entry.path(), at_once).unwrap_or(false)
    })
}

/// Removes every copy of the database at `path`. A file that is not ours stays,
/// and then so does the folder.
pub(crate) fn remove_all(path: &Path, patience: Patience) -> io::Result<()> {
    let folder = path.with_file_name(FOLDER);
    let entries = match fs::read_dir(&folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        entries => entries?,
    };
    for entry in entries {
        let entry = entry?;
        if entry.file_name().to_str().is_some_and(is_ours) && !entry.file_type()?.is_dir() {
            remove(&entry.path(), patience)?;
        }
    }
    // Refused while anything is left in it, which is then not ours.
    let _ = fs::remove_dir(&folder);
    Ok(())
}

/// Whether anything has this name. A name that cannot be looked up is an
/// error, never free.
fn taken(file: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(file) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

/// Does `work` again while another program holds the file: a scanner may hold
/// one that was just written for a moment.
pub(crate) fn when_free(
    patience: Patience,
    mut work: impl FnMut() -> io::Result<()>,
) -> io::Result<()> {
    let deadline = Instant::now() + patience.total;
    loop {
        match work() {
            Err(error)
                if OpenError::system(&error, Stage::Open).failure() == OpenFailure::Held
                    && Instant::now() < deadline =>
            {
                thread::sleep(patience.step);
            }
            done => return done,
        }
    }
}

fn now() -> UtcMillis {
    let since_1970 = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    UtcMillis(i64::try_from(since_1970.as_millis()).unwrap_or_default())
}
