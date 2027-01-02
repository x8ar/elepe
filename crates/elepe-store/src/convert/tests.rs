use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::{env, process};

use super::*;
use crate::Database;
use crate::key::tests::key;
use crate::migrations;
use crate::open::open_with;
use crate::open::tests::SHORT;

const LATE: &str = "INSERT INTO sync_cursors (name, value, updated_at)
    VALUES ('late', 'only in the write log', '2026-01-02T00:00:00.000Z')";

fn plain(path: &Path) -> Connection {
    let conn = Connection::open(path).unwrap();
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
        .unwrap();
    conn
}

/// The database of 1.0.0, with no encryption and a row that is only in its
/// write log.
fn old_database(dir: &Path) -> PathBuf {
    let path = dir.join("elepe.db");
    plain(&path)
        .execute_batch(include_str!("../../tests/fixtures/schema-3.sql"))
        .unwrap();
    let conn = plain(&path);
    conn.pragma_update(None, "journal_mode", "WAL").unwrap();
    conn.execute_batch(LATE).unwrap();
    path
}

/// What the old database must hold after the conversion.
fn expected() -> Connection {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch(include_str!("../../tests/fixtures/schema-3.sql"))
        .unwrap();
    conn.execute_batch(LATE).unwrap();
    conn
}

/// Every file with its bytes, but for SQLite's index of the write log.
fn files(dir: &Path) -> BTreeMap<String, Vec<u8>> {
    fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap())
        .map(|entry| (entry.file_name().into_string().unwrap(), entry.path()))
        .filter(|(name, _)| !name.ends_with("-shm"))
        .map(|(name, path)| (name, fs::read(path).unwrap()))
        .collect()
}

fn start(path: &Path) -> Result<(), OpenError> {
    open_with(path, &key(), &migrations::all(), SHORT).map(drop)
}

/// The database opens with the key, holds every row, and nothing of the old one
/// is left beside it.
fn assert_converted(path: &Path) {
    let conn = Connection::open(path).unwrap();
    key().unlock(&conn).unwrap();
    assert!(contents::same(&conn, &expected()).unwrap());
    drop(conn);
    let left = files(path.parent().unwrap());
    assert_eq!(left.keys().collect::<Vec<_>>(), ["elepe.db"]);
    for bytes in left.values() {
        assert_ne!(&bytes[..16], PLAIN);
    }
}

#[test]
fn a_start_encrypts_an_old_database_with_every_row() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    assert!(files(dir.path())["elepe.db-wal"].len() > 1000);

    start(&path).unwrap();
    assert_converted(&path);

    start(&path).unwrap();
    assert_converted(&path);
}

/// An old schema is converted first, so the copy made before its change is
/// encrypted too.
#[test]
fn the_copy_of_an_old_schema_is_encrypted_as_well() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    let conn = plain(&path);
    for script in [
        include_str!("../migrations/001_initial.sql"),
        include_str!("../migrations/002_play_details.sql"),
        "PRAGMA user_version = 2",
    ] {
        conn.execute_batch(script).unwrap();
    }
    drop(conn);

    start(&path).unwrap();

    assert_eq!(crate::backup::tests::only_copy(dir.path(), 2).0, 2);
}

#[test]
fn a_file_that_an_earlier_try_left_is_made_again() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    fs::write(beside(&path, ENCRYPTED), "cut short").unwrap();
    fs::write(beside(&path, "-encrypted-journal"), "cut short").unwrap();

    start(&path).unwrap();

    assert_converted(&path);
}

#[test]
fn a_database_in_use_or_damaged_stays_as_it_was() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    let user = plain(&path);
    user.query_row("SELECT count(*) FROM plays", [], |_| Ok(()))
        .unwrap();
    let before = files(dir.path());

    assert_eq!(start(&path).unwrap_err().failure(), OpenFailure::Locked);
    assert_eq!(files(dir.path()), before);

    user.execute_batch("PRAGMA ignore_check_constraints = ON; UPDATE plays SET source = 'other'")
        .unwrap();
    drop(user);
    let before = files(dir.path());

    assert_eq!(start(&path).unwrap_err().failure(), OpenFailure::Damaged);
    assert_eq!(files(dir.path()), before);
}

/// The new file cannot be made, so the old one stays the database, whole.
#[test]
fn a_new_file_that_cannot_be_written_leaves_the_old_one() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    fs::create_dir(beside(&path, ENCRYPTED)).unwrap();

    assert_eq!(start(&path).unwrap_err().failure(), OpenFailure::CopyFailed);

    assert!(is_plain(&path, SHORT).unwrap());
    assert!(contents::same(&plain(&path), &expected()).unwrap());
}

const ABORT_AT: &str = "ELEPE_TEST_CONVERT_ABORT_AT";
const ABORT_IN: &str = "ELEPE_TEST_CONVERT_ABORT_IN";

/// What the child processes of the next test run. An ordinary test run gives it
/// no folder, and it does nothing.
#[test]
fn a_child_process_that_aborts() {
    let (Ok(at), Some(dir)) = (env::var(ABORT_AT), env::var_os(ABORT_IN)) else {
        return;
    };
    let path = PathBuf::from(dir).join("elepe.db");
    let result = encrypt_with(&path, &key(), SHORT, &|step| {
        if format!("{step:?}") == at {
            process::abort();
        }
    });
    drop(result);
}

#[test]
fn a_process_that_ends_at_any_step_leaves_it_for_the_next_start() {
    for (step, still_plain) in [
        (Step::Folded, true),
        (Step::Exported, true),
        (Step::Checked, true),
        (Step::Replaced, false),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let path = old_database(dir.path());

        let status = Command::new(env::current_exe().unwrap())
            .args(["--exact", "convert::tests::a_child_process_that_aborts"])
            .env(ABORT_AT, format!("{step:?}"))
            .env(ABORT_IN, dir.path())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();

        // A failed test ends with 101: the child must have been aborted.
        assert!(!status.success() && status.code() != Some(101), "{step:?}");
        assert_eq!(is_plain(&path, SHORT).unwrap(), still_plain, "{step:?}");
        start(&path).unwrap();
        assert_converted(&path);
    }
}

/// A scanner may hold a file that was just copied. It is not taken for one that
/// needs a key.
#[cfg(windows)]
#[test]
fn a_file_that_is_held_is_waited_for_and_then_called_held() {
    use std::os::windows::fs::OpenOptionsExt;

    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    let hold = || {
        fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap()
    };

    let holder = hold();
    let error = is_plain(&path, SHORT).unwrap_err();
    assert_eq!(error.failure(), OpenFailure::Held);

    let release = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(200));
        drop(holder);
    });
    assert!(is_plain(&path, Patience::SHIPPED).unwrap());
    release.join().unwrap();
}

#[test]
fn only_what_a_key_opens_needs_one() {
    let needs = |dir: &Path| Database::needs_key(&dir.join("elepe.db")).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    assert!(!needs(dir.path()));
    fs::write(&path, "").unwrap();
    assert!(!needs(dir.path()));

    // A plain one, a stranger's file and a copy with no encryption.
    fs::remove_file(&path).unwrap();
    old_database(dir.path());
    assert!(!needs(dir.path()));
    let backups = dir.path().join("backups");
    fs::create_dir(&backups).unwrap();
    fs::copy(&path, backups.join("elepe-schema-3-20270110T101500Z.db")).unwrap();
    fs::write(backups.join("desktop.ini"), "a stranger's").unwrap();
    for name in ["elepe.db", "elepe.db-wal"] {
        fs::remove_file(dir.path().join(name)).unwrap();
    }
    assert!(!needs(dir.path()));

    let copy = backups.join("elepe-schema-3-20270110T101500Z-2.db");
    fs::write(&copy, [0x5a; 4096]).unwrap();
    assert!(needs(dir.path()));
    fs::remove_file(copy).unwrap();
    for name in ["elepe.db", "elepe.db-wal"] {
        let file = dir.path().join(name);
        fs::write(&file, [0x5a; 4096]).unwrap();
        assert!(needs(dir.path()), "{name}");
        fs::remove_file(file).unwrap();
    }
}
