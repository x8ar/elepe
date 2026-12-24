use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread;

use elepe_core::ports::PlayLog;
use rusqlite::config::DbConfig;
use rusqlite::ffi;
use rusqlite::types::Value;
use rusqlite_migration::M;

use super::*;
use crate::{SqlitePlayLog, migrations};

/// Stands for what an error may carry: a path and a statement.
const PLANTED: &str = r"C:\Users\planted name\elepe.db: SELECT secret FROM saved_albums";

fn sqlite(code: std::ffi::c_int) -> rusqlite::Error {
    rusqlite::Error::SqliteFailure(ffi::Error::new(code), Some(PLANTED.to_owned()))
}

fn system(kind: io::ErrorKind) -> io::Error {
    io::Error::new(kind, PLANTED)
}

fn assert_letters(word: &str) {
    assert!(!word.is_empty() && word.len() <= 32, "{word}");
    assert!(word.chars().all(|c| c.is_ascii_alphabetic()), "{word}");
}

/// Each cause of the design's table, with its case in the ordinary open, in
/// the copy (first on the database itself, then on the copy) and in the
/// update.
#[test]
fn each_cause_has_its_case_in_each_stage() {
    use OpenFailure::{CopyFailed, Damaged, DiskFull, Locked, NoPermission, Other, UpdateFailed};

    let sqlite_causes = [
        (ffi::SQLITE_BUSY, [Locked, Locked, CopyFailed, UpdateFailed]),
        (
            ffi::SQLITE_LOCKED,
            [Locked, Locked, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_NOTADB,
            [Damaged, Damaged, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_CORRUPT,
            [Damaged, Damaged, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_FULL,
            [DiskFull, DiskFull, DiskFull, UpdateFailed],
        ),
        // Until the files are looked at, these two have no better name.
        (
            ffi::SQLITE_READONLY,
            [Other, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_CANTOPEN,
            [Other, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_PERM,
            [NoPermission, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_ERROR,
            [Other, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            ffi::SQLITE_IOERR,
            [Other, CopyFailed, CopyFailed, UpdateFailed],
        ),
    ];
    let system_causes = [
        (
            io::ErrorKind::StorageFull,
            [DiskFull, DiskFull, DiskFull, UpdateFailed],
        ),
        (
            io::ErrorKind::PermissionDenied,
            [NoPermission, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            io::ErrorKind::ReadOnlyFilesystem,
            [NoPermission, CopyFailed, CopyFailed, UpdateFailed],
        ),
        (
            io::ErrorKind::Other,
            [Other, CopyFailed, CopyFailed, UpdateFailed],
        ),
    ];
    let stages = [Stage::Open, Stage::Source, Stage::Copy, Stage::Update];

    for (code, expected) in sqlite_causes {
        for (stage, expected) in stages.into_iter().zip(expected) {
            let error = OpenError::sqlite(&sqlite(code), stage);
            assert_eq!(error.failure(), expected, "{code} {stage:?}");
            assert_letters(error.kind());

            // The same cause, as a migration reports it.
            let migration = rusqlite_migration::Error::with_sql(sqlite(code), PLANTED);
            let error = OpenError::migration(&migration, stage);
            assert_eq!(error.failure(), expected, "{code} {stage:?}");
            assert_letters(error.kind());
        }
    }
    for (kind, expected) in system_causes {
        for (stage, expected) in stages.into_iter().zip(expected) {
            let error = OpenError::system(&system(kind), stage);
            assert_eq!(error.failure(), expected, "{kind:?} {stage:?}");
            assert_letters(error.kind());
        }
    }
}

/// Windows answers 32 or 33 when another program holds the file. On other
/// systems those numbers mean something else.
#[cfg(windows)]
#[test]
fn a_file_another_program_holds_is_held() {
    for code in [32, 33] {
        let error = io::Error::from_raw_os_error(code);

        let open = OpenError::system(&error, Stage::Open);
        assert_eq!(open.failure(), OpenFailure::Held, "{code}");
        assert_eq!(open.kind(), "Sharing");
        assert_eq!(
            OpenError::system(&error, Stage::Copy).failure(),
            OpenFailure::CopyFailed
        );
    }
}

#[test]
fn every_case_has_its_own_word() {
    use OpenFailure::{
        CopyFailed, Damaged, DiskFull, Held, Locked, Newer, NoPermission, Other, UpdateFailed,
    };
    let cases = [
        Newer,
        Locked,
        Held,
        Damaged,
        NoPermission,
        DiskFull,
        CopyFailed,
        UpdateFailed,
        Other,
    ];

    let words: BTreeSet<&str> = cases.into_iter().map(OpenFailure::code).collect();

    assert_eq!(words.len(), cases.len(), "{words:?}");
    for word in words {
        assert_letters(word);
    }
}

/// Neither the words nor the printed error can carry what a cause held.
#[test]
fn an_open_error_keeps_nothing_of_its_cause() {
    let errors = [
        OpenError::sqlite(&sqlite(ffi::SQLITE_CORRUPT), Stage::Open),
        OpenError::sqlite(&rusqlite::Error::InvalidPath(PLANTED.into()), Stage::Open),
        OpenError::migration(
            &rusqlite_migration::Error::Hook(PLANTED.into()),
            Stage::Update,
        ),
        OpenError::from_folder(&system(io::ErrorKind::Other)),
    ];

    for error in errors {
        assert_letters(error.kind());
        let printed = format!("{error} {error:?}");
        assert!(!printed.contains("planted"), "{printed}");
        assert!(!printed.contains("secret"), "{printed}");
        assert!(std::error::Error::source(&error).is_none());
    }
}

#[test]
fn a_folder_error_is_no_permission_full_disk_or_other() {
    for (kind, expected) in [
        (io::ErrorKind::PermissionDenied, OpenFailure::NoPermission),
        (io::ErrorKind::StorageFull, OpenFailure::DiskFull),
        (io::ErrorKind::AlreadyExists, OpenFailure::Other),
    ] {
        let error = OpenError::from_folder(&system(kind));

        assert_eq!(error.failure(), expected, "{kind:?}");
        assert_eq!(error.kind(), format!("{kind:?}"));
    }
}

/// The wait of a test that expects it to run out.
const SHORT: Patience = Patience {
    total: Duration::from_millis(500),
};

/// Rows for a database of the shipped schema.
const ROWS: &str = "INSERT INTO sync_cursors (name, value, updated_at)
    VALUES ('invented', 'one', '2026-01-01T00:00:00.000Z');
    INSERT INTO plays (track_uri, played_at, source)
    VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'elepe');";

fn open(path: &Path) -> Result<Database, OpenError> {
    open_with(path, &migrations::all(), SHORT)
}

/// A second connection, as another program would have.
fn connect(path: &Path) -> Connection {
    Connection::open(path).unwrap()
}

/// A connection that leaves the write log unfolded when it closes, as a
/// program that died would.
fn connect_unfolded(path: &Path) -> Connection {
    let conn = connect(path);
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
        .unwrap();
    conn
}

/// A current database with rows in it, and the number it says.
fn database(dir: &Path) -> PathBuf {
    let path = dir.join("elepe.db");
    drop(Database::open(&path).unwrap());
    connect(&path).execute_batch(ROWS).unwrap();
    path
}

fn write_log(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push("-wal");
    PathBuf::from(name)
}

/// What a failed start must leave as it found: the files, the schema number
/// and every row.
#[derive(Debug, PartialEq)]
struct Before {
    /// Every file of the folder. The bytes of the database and its write log
    /// are left out, because their rows are compared. SQLite's index of the
    /// write log and an empty write log hold no data, so they may appear.
    files: BTreeMap<String, Option<Vec<u8>>>,
    /// `None` when the database cannot be read at all.
    contents: Option<(i64, Vec<String>)>,
}

fn before(dir: &Path) -> Before {
    let mut files = BTreeMap::new();
    list(dir, "", &mut files);
    Before {
        files,
        contents: contents(dir).ok(),
    }
}

fn list(dir: &Path, prefix: &str, files: &mut BTreeMap<String, Option<Vec<u8>>>) {
    for entry in fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        let name = format!("{prefix}{}", entry.file_name().to_string_lossy());
        if entry.file_type().unwrap().is_dir() {
            files.insert(format!("{name}/"), None);
            list(&entry.path(), &format!("{name}/"), files);
            continue;
        }
        let working = name == "elepe.db-shm"
            || (name == "elepe.db-wal" && entry.metadata().unwrap().len() == 0);
        if working {
            continue;
        }
        let database = name == "elepe.db" || name == "elepe.db-wal";
        files.insert(name, (!database).then(|| fs::read(entry.path()).unwrap()));
    }
}

/// The schema number and every row, read from a copy of the files, so that
/// looking changes nothing.
fn contents(dir: &Path) -> rusqlite::Result<(i64, Vec<String>)> {
    let scratch = tempfile::tempdir().unwrap();
    for name in ["elepe.db", "elepe.db-wal"] {
        if let Ok(bytes) = fs::read(dir.join(name)) {
            fs::write(scratch.path().join(name), bytes).unwrap();
        }
    }
    let conn = Connection::open(scratch.path().join("elepe.db"))?;
    let number = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")?
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let mut rows = Vec::new();
    for table in tables {
        let mut statement = conn.prepare(&format!("SELECT * FROM {table}"))?;
        let columns = statement.column_count();
        let mut found = statement.query([])?;
        while let Some(row) = found.next()? {
            let values: rusqlite::Result<Vec<Value>> =
                (0..columns).map(|column| row.get(column)).collect();
            rows.push(format!("{table} {:?}", values?));
        }
    }
    Ok((number, rows))
}

/// A start in `dir` that fails as `expected`, with its files as before.
fn assert_fails(dir: &Path, expected: OpenFailure) -> OpenError {
    let found = before(dir);

    let error = open(&dir.join("elepe.db")).unwrap_err();

    assert_eq!(error.failure(), expected, "{}", error.kind());
    assert_eq!(before(dir), found);
    error
}

#[test]
fn a_newer_database_keeps_its_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    connect(&path)
        .execute_batch("PRAGMA user_version = 99")
        .unwrap();
    let bytes = fs::read(&path).unwrap();

    let error = assert_fails(dir.path(), OpenFailure::Newer);

    assert_eq!(error.kind(), "Version");
    assert_eq!(fs::read(&path).unwrap(), bytes);
}

/// The newer number and the last rows are only in the write log, which must
/// not be folded into the database.
#[test]
fn a_newer_write_log_is_left_as_it_was() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    connect_unfolded(&path)
        .execute_batch(
            "INSERT INTO sync_cursors (name, value, updated_at)
             VALUES ('late', 'two', '2026-01-02T00:00:00.000Z');
             PRAGMA user_version = 99;",
        )
        .unwrap();
    let bytes = fs::read(&path).unwrap();
    let log = fs::read(write_log(&path)).unwrap();
    assert_ne!(log.len(), 0);

    assert_fails(dir.path(), OpenFailure::Newer);

    assert_eq!(fs::read(&path).unwrap(), bytes);
    assert_eq!(fs::read(write_log(&path)).unwrap(), log);
}

#[test]
fn a_file_that_cannot_be_used_is_damaged_and_keeps_its_bytes() {
    type Damage<'a> = &'a dyn Fn(&Path);

    let below_zero = |path: &Path| {
        connect(path)
            .execute_batch("PRAGMA user_version = -1")
            .unwrap();
    };
    let random = |path: &Path| fs::write(path, [0x5a; 8192]).unwrap();
    let header = |path: &Path| {
        let mut bytes = fs::read(path).unwrap();
        bytes[..16].fill(0);
        fs::write(path, bytes).unwrap();
    };
    let schema = |path: &Path| {
        connect(path)
            .execute_batch(
                "PRAGMA writable_schema = ON;
                 UPDATE sqlite_schema SET sql = 'CREATE TABLE plays (' WHERE name = 'plays';",
            )
            .unwrap();
    };
    let cases: [(&str, Damage); 4] = [
        ("a number below zero", &below_zero),
        ("random bytes", &random),
        ("a broken header", &header),
        ("a broken schema", &schema),
    ];

    for (case, damage) in cases {
        let dir = tempfile::tempdir().unwrap();
        let path = database(dir.path());
        damage(&path);
        let bytes = fs::read(&path).unwrap();

        assert_fails(dir.path(), OpenFailure::Damaged);

        assert_eq!(fs::read(&path).unwrap(), bytes, "{case}");
    }
}

#[test]
fn a_write_log_with_no_database_is_damaged_and_stays() {
    for empty_database in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("elepe.db");
        if empty_database {
            fs::write(&path, "").unwrap();
        }
        fs::write(write_log(&path), "rows that were never folded").unwrap();

        let error = assert_fails(dir.path(), OpenFailure::Damaged);

        assert_eq!(error.kind(), "Check");
        assert_eq!(path.exists(), empty_database);
        assert_eq!(
            fs::read(write_log(&path)).unwrap(),
            b"rows that were never folded"
        );
    }
}

/// A first start, also one that was cut short.
#[test]
fn no_database_and_an_empty_one_open_as_new() {
    for (database, log) in [(false, false), (true, false), (true, true), (false, true)] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("elepe.db");
        if database {
            fs::write(&path, "").unwrap();
        }
        if log {
            fs::write(write_log(&path), "").unwrap();
        }

        drop(open(&path).unwrap());

        let (number, rows) = contents(dir.path()).unwrap();
        assert_eq!((number, rows.len()), (3, 0), "{database} {log}");
    }
}

/// A connection that nothing else can read beside.
fn lock(path: &Path) -> Connection {
    let conn = connect(path);
    conn.execute_batch("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;")
        .unwrap();
    conn
}

#[test]
fn a_lock_that_stays_is_locked_and_nothing_is_lost() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    let found = before(dir.path());
    let holder = lock(&path);

    let error = open(&path).unwrap_err();
    drop(holder);

    assert_eq!(error.failure(), OpenFailure::Locked);
    assert_eq!(error.kind(), "DatabaseBusy");
    assert_eq!(before(dir.path()), found);
    // The next start reads the same rows.
    drop(open(&path).unwrap());
    assert_eq!(contents(dir.path()).ok(), found.contents);
}

#[test]
fn a_lock_that_ends_in_time_opens() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    let holder = lock(&path);
    let release = thread::spawn(move || {
        thread::sleep(Duration::from_millis(300));
        drop(holder);
    });

    let opened = open_with(&path, &migrations::all(), Patience::SHIPPED);

    release.join().unwrap();
    opened.unwrap();
}

#[test]
fn a_failure_removes_no_copy_and_no_preferences() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    connect(&path)
        .execute_batch("PRAGMA user_version = 99")
        .unwrap();
    fs::create_dir(dir.path().join("backups")).unwrap();
    fs::write(
        dir.path()
            .join("backups/elepe-schema-2-20260101T000000Z.db"),
        "a finished copy",
    )
    .unwrap();
    fs::write(dir.path().join("preferences.json"), "{}").unwrap();

    assert_fails(dir.path(), OpenFailure::Newer);

    assert_eq!(before(dir.path()).files.len(), 4);
}

/// Fills more pages than the database is let have, so SQLite itself says that
/// it is full.
const NO_ROOM: &str = "PRAGMA max_page_count = 8;
    CREATE TABLE filled (bytes BLOB);
    INSERT INTO filled VALUES (zeroblob(100000));";

const FIRST: &str = "CREATE TABLE kept (number INTEGER);";

/// A database at schema 1 of an invented history, with a row.
fn older(dir: &Path) -> PathBuf {
    let path = dir.join("elepe.db");
    let first = Migrations::new(vec![M::up(FIRST)]);
    drop(open_with(&path, &first, SHORT).unwrap());
    connect(&path)
        .execute_batch("INSERT INTO kept VALUES (7)")
        .unwrap();
    path
}

#[test]
fn a_full_disk_while_making_a_new_database_is_full_disk() {
    let dir = tempfile::tempdir().unwrap();
    let new = Migrations::new(vec![M::up(NO_ROOM)]);

    let error = open_with(&dir.path().join("elepe.db"), &new, SHORT).unwrap_err();

    assert_eq!(error.failure(), OpenFailure::DiskFull);
    assert_eq!(error.kind(), "DiskFull");
}

#[test]
fn a_schema_change_that_fails_is_update_failed_and_keeps_every_row() {
    // A bad statement after a good one, and no room to make the change.
    for bad in ["INSERT INTO kept VALUES (8); NONSENSE;", NO_ROOM] {
        let dir = tempfile::tempdir().unwrap();
        let path = older(dir.path());
        let found = before(dir.path());
        let next = Migrations::new(vec![M::up(FIRST), M::up(bad)]);

        let error = open_with(&path, &next, SHORT).unwrap_err();

        assert_eq!(
            error.failure(),
            OpenFailure::UpdateFailed,
            "{}",
            error.kind()
        );
        assert_eq!(before(dir.path()), found);
        assert_eq!(found.contents.unwrap().0, 1);
    }
}

/// Tables with no schema number are not a new database: making ours over them
/// is a change of an existing one.
#[test]
fn tables_with_no_schema_number_are_an_existing_database() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    connect(&path)
        .execute_batch("CREATE TABLE albums (name TEXT)")
        .unwrap();

    assert_fails(dir.path(), OpenFailure::UpdateFailed);
}

/// A start does not check the whole database, so damage in a table it does
/// not read shows later, as it did before.
#[tokio::test]
async fn a_damaged_page_that_the_start_does_not_read_fails_later() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    let conn = connect(&path);
    let number = |sql: &str| {
        let found: i64 = conn.query_row(sql, [], |row| row.get(0)).unwrap();
        usize::try_from(found).unwrap()
    };
    let size = number("PRAGMA page_size");
    let page = number("SELECT rootpage FROM sqlite_schema WHERE name = 'plays'");
    drop(conn);
    let mut bytes = fs::read(&path).unwrap();
    bytes[(page - 1) * size..page * size].fill(0x5a);
    fs::write(&path, bytes).unwrap();

    let database = open(&path).unwrap();
    let error = SqlitePlayLog::new(database).recent(10).await.unwrap_err();

    assert_eq!(error.kind, elepe_core::ports::PortErrorKind::Storage);
    assert!(path.is_file());
}
