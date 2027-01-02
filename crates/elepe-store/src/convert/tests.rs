use std::collections::BTreeMap;

use super::*;
use crate::Database;
use crate::key::tests::key;

const LATE: &str = "INSERT INTO sync_cursors (name, value, updated_at)
    VALUES ('late', 'only in the write log', '2026-01-02T00:00:00.000Z')";

fn plain(path: &Path) -> Connection {
    let conn = Connection::open(path).unwrap();
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
        .unwrap();
    conn
}

/// The fixture with no encryption, and a row that is only in its write log.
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

#[test]
fn the_new_file_holds_every_row_and_the_old_one_stays_beside_it() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    let before = files(dir.path());

    let old = encrypt(&path, &key()).unwrap();

    assert_eq!(old, dir.path().join("elepe.db-plain"));
    let after = files(dir.path());
    assert_eq!(after["elepe.db-plain"], before["elepe.db"]);
    assert_eq!(after["elepe.db-plain-wal"], before["elepe.db-wal"]);
    assert_ne!(&after["elepe.db"][..16], PLAIN);

    drop(Database::open(&path, &key()).unwrap());
    let new = Connection::open(&path).unwrap();
    key().unlock(&new).unwrap();
    assert!(contents::same(&plain(&old), &new).unwrap());
    let late: i64 = new
        .query_row(
            "SELECT count(*) FROM sync_cursors WHERE name = 'late'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(late, 1);
}

#[test]
fn a_file_that_is_not_plain_or_a_name_in_use_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    let refused = |expected: &str| {
        let before = files(dir.path());
        let error = encrypt(&path, &key()).unwrap_err();
        assert!(format!("{error:?}").starts_with(expected), "{error:?}");
        assert_eq!(files(dir.path()), before);
    };

    refused("NotPlain");
    drop(Database::open(&path, &key()).unwrap());
    refused("NotPlain");
    fs::remove_file(&path).unwrap();
    old_database(dir.path());
    for name in ["elepe.db-plain", "elepe.db-plain-wal", "elepe.db-encrypted"] {
        fs::write(dir.path().join(name), "in the way").unwrap();
        refused("Taken");
        fs::remove_file(dir.path().join(name)).unwrap();
    }
}

#[test]
fn a_database_that_is_open_or_damaged_stays_as_it_was() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    let user = plain(&path);
    user.query_row("SELECT count(*) FROM plays", [], |_| Ok(()))
        .unwrap();
    let before = files(dir.path());

    assert!(matches!(
        encrypt(&path, &key()),
        Err(ConvertError::Sqlite(_))
    ));
    assert_eq!(files(dir.path()), before);

    user.execute_batch("PRAGMA ignore_check_constraints = ON; UPDATE plays SET source = 'other'")
        .unwrap();
    drop(user);
    let before = files(dir.path());

    assert!(matches!(encrypt(&path, &key()), Err(ConvertError::Damaged)));
    assert_eq!(files(dir.path()), before);
}

/// The last name cannot be given, because what it names is gone.
#[test]
fn names_that_were_given_go_back_when_a_later_one_fails() {
    let dir = tempfile::tempdir().unwrap();
    let path = old_database(dir.path());
    let before = files(dir.path());

    let error = replace(
        &path,
        &dir.path().join("missing"),
        &dir.path().join("elepe.db-plain"),
    );

    assert_eq!(error.unwrap_err().kind(), io::ErrorKind::NotFound);
    assert_eq!(files(dir.path()), before);
}
