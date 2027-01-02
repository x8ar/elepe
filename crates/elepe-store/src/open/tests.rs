use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Instant;

use elepe_core::ports::PlayLog;
use rusqlite::config::DbConfig;
use rusqlite::ffi;
use rusqlite::types::Value;
use rusqlite_migration::M;

use super::*;
use crate::backup::tests::only_copy;
use crate::key::tests::key;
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
        CopyFailed, Damaged, DiskFull, Held, Locked, Newer, NoKey, NoPermission, Other,
        UpdateFailed,
    };
    let cases = [
        Newer,
        Locked,
        Held,
        Damaged,
        NoKey,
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
pub(crate) const SHORT: Patience = Patience {
    total: Duration::from_millis(500),
    step: Duration::from_millis(50),
};

/// Rows for a database of the shipped schema.
const ROWS: &str = "INSERT INTO sync_cursors (name, value, updated_at)
    VALUES ('invented', 'one', '2026-01-01T00:00:00.000Z');
    INSERT INTO plays (track_uri, played_at, source)
    VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'elepe');";

fn open(path: &Path) -> Result<Database, OpenError> {
    open_with(path, &key(), &migrations::all(), SHORT)
}

/// A second connection, as another program would have.
pub(crate) fn connect(path: &Path) -> Connection {
    let conn = Connection::open(path).unwrap();
    key().unlock(&conn).unwrap();
    conn
}

/// A connection that leaves the write log unfolded when it closes, as a
/// program that died would.
pub(crate) fn connect_unfolded(path: &Path) -> Connection {
    let conn = connect(path);
    conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
        .unwrap();
    conn
}

/// A current database with rows in it, and the number it says.
fn database(dir: &Path) -> PathBuf {
    let path = dir.join("elepe.db");
    drop(Database::open(&path, &key()).unwrap());
    connect(&path).execute_batch(ROWS).unwrap();
    path
}

pub(crate) fn write_log(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push("-wal");
    PathBuf::from(name)
}

/// What a failed start must leave as it found: the files, the schema number
/// and every row.
#[derive(Debug, PartialEq)]
pub(crate) struct Before {
    /// Every file of the folder. The bytes of the database and its write log
    /// are left out, because their rows are compared. SQLite's index of the
    /// write log and an empty write log hold no data, so they may appear.
    pub(crate) files: BTreeMap<String, Option<Vec<u8>>>,
    /// `None` when the database cannot be read at all.
    pub(crate) contents: Option<(i64, Vec<String>)>,
}

pub(crate) fn before(dir: &Path) -> Before {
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
pub(crate) fn contents(dir: &Path) -> rusqlite::Result<(i64, Vec<String>)> {
    let scratch = tempfile::tempdir().unwrap();
    for name in ["elepe.db", "elepe.db-wal"] {
        if let Ok(bytes) = fs::read(dir.join(name)) {
            fs::write(scratch.path().join(name), bytes).unwrap();
        }
    }
    read(&scratch.path().join("elepe.db"))
}

/// The schema number and every row of one database file.
pub(crate) fn read(file: &Path) -> rusqlite::Result<(i64, Vec<String>)> {
    let conn = Connection::open(file)?;
    key().unlock(&conn)?;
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
    assert_fails_with(dir, &migrations::all(), expected)
}

/// The same, for a program with the history of `migrations`.
pub(crate) fn assert_fails_with(
    dir: &Path,
    migrations: &Migrations<'_>,
    expected: OpenFailure,
) -> OpenError {
    let found = before(dir);

    let error = open_with(&dir.join("elepe.db"), &key(), migrations, SHORT).unwrap_err();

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

    let opened = open_with(&path, &key(), &migrations::all(), Patience::SHIPPED);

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

pub(crate) const FIRST: &str = "CREATE TABLE kept (number INTEGER);";

/// A database at schema 1 of an invented history, with a row.
pub(crate) fn older(dir: &Path) -> PathBuf {
    let path = dir.join("elepe.db");
    let first = Migrations::new(vec![M::up(FIRST)]);
    drop(open_with(&path, &key(), &first, SHORT).unwrap());
    connect(&path)
        .execute_batch("INSERT INTO kept VALUES (7)")
        .unwrap();
    path
}

#[test]
fn a_full_disk_while_making_a_new_database_is_full_disk() {
    let dir = tempfile::tempdir().unwrap();
    let new = Migrations::new(vec![M::up(NO_ROOM)]);

    let error = open_with(&dir.path().join("elepe.db"), &key(), &new, SHORT).unwrap_err();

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

        let error = open_with(&path, &key(), &next, SHORT).unwrap_err();

        assert_eq!(
            error.failure(),
            OpenFailure::UpdateFailed,
            "{}",
            error.kind()
        );
        // The finished copy is kept.
        let rows = found.contents.unwrap();
        assert_eq!(contents(dir.path()).unwrap(), rows);
        assert_eq!(only_copy(dir.path(), 1), rows);
        assert_eq!(rows.0, 1);
    }
}

/// Tables with no schema number are not a new database: making ours over them
/// is a change of an existing one, so they are copied first.
#[test]
fn tables_with_no_schema_number_are_an_existing_database() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    connect(&path)
        .execute_batch("CREATE TABLE albums (name TEXT)")
        .unwrap();

    let found = contents(dir.path()).unwrap();

    let error = open(&path).unwrap_err();

    assert_eq!(error.failure(), OpenFailure::UpdateFailed);
    assert_eq!(contents(dir.path()).unwrap(), found);
    assert_eq!(only_copy(dir.path(), 0), found);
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
    // What `SQLCipher` uses; it gives the number as a text.
    let size = 4096;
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

/// SQLite says `CannotOpen` or read only also when the files looked right.
#[test]
fn a_clean_second_look_leaves_other_or_no_permission() {
    for (code, expected) in [
        (ffi::SQLITE_CANTOPEN, OpenFailure::Other),
        (ffi::SQLITE_READONLY, OpenFailure::NoPermission),
    ] {
        let error = OpenError::sqlite(&sqlite(code), Stage::Open);
        assert!(error.asks_for_a_second_look(), "{code}");

        assert_eq!(after_a_clean_look(error).failure(), expected, "{code}");
    }
    // Nothing else is looked at again, and no failed update is renamed.
    for error in [
        OpenError::sqlite(&sqlite(ffi::SQLITE_BUSY), Stage::Open),
        OpenError::sqlite(&sqlite(ffi::SQLITE_CANTOPEN), Stage::Update),
    ] {
        assert!(!error.asks_for_a_second_look(), "{}", error.kind());
    }
}

#[test]
fn only_the_second_look_makes_a_missing_write_log() {
    for (content, made) in [("", false), ("content", true)] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("elepe.db");
        fs::write(&path, content).unwrap();
        let deadline = Instant::now() + SHORT.total;

        look(&path, Look::First, deadline, SHORT.step).unwrap();
        assert!(!write_log(&path).exists());
        look(&path, Look::Again, deadline, SHORT.step).unwrap();

        assert_eq!(write_log(&path).exists(), made, "{content:?}");
    }
}

#[test]
fn a_folder_in_place_of_a_file_is_other() {
    for name in ["elepe.db", "elepe.db-wal", "elepe.db-shm"] {
        let dir = tempfile::tempdir().unwrap();
        if name != "elepe.db" {
            database(dir.path());
        }
        fs::create_dir(dir.path().join(name)).unwrap();

        let error = assert_fails(dir.path(), OpenFailure::Other);

        assert_eq!(error.kind(), "IsADirectory", "{name}");
    }
}

/// Where the system lets a test take away its own right to write.
#[cfg(unix)]
#[test]
fn a_folder_or_a_file_with_no_write_permission_is_no_permission() {
    use std::os::unix::fs::PermissionsExt;

    let mode = |path: &Path, mode: u32| {
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    };
    for (name, allowed, refused) in [("", 0o700, 0o500), ("elepe.db", 0o600, 0o400)] {
        let dir = tempfile::tempdir().unwrap();
        let path = database(dir.path());
        let found = before(dir.path());
        let taken = if name.is_empty() {
            dir.path().to_owned()
        } else {
            path.clone()
        };
        mode(&taken, refused);
        // Root writes whatever the mode says, so there is nothing to test.
        let probe = if name.is_empty() {
            fs::write(dir.path().join("probe"), "").is_ok()
        } else {
            fs::OpenOptions::new().write(true).open(&path).is_ok()
        };
        if probe {
            mode(&taken, allowed);
            return;
        }

        let result = open(&path);
        mode(&taken, allowed);

        assert_eq!(result.unwrap_err().failure(), OpenFailure::NoPermission);
        assert_eq!(before(dir.path()), found);
    }
}

/// What Windows does with a file another program holds, or one that is marked
/// read only.
#[cfg(windows)]
mod windows {
    use std::os::windows::fs::OpenOptionsExt;

    use super::*;

    const FILES: [&str; 3] = ["elepe.db", "elepe.db-wal", "elepe.db-shm"];
    /// Windows' `FILE_SHARE_READ`; 0 shares with no one.
    const NOBODY: u32 = 0;
    const READERS: u32 = 1;

    /// A current database with its write log and the index of it on disk.
    fn with_working_files(dir: &Path) -> PathBuf {
        let path = database(dir);
        connect_unfolded(&path)
            .execute_batch(
                "INSERT INTO sync_cursors (name, value, updated_at)
                 VALUES ('late', 'two', '2026-01-02T00:00:00.000Z');",
            )
            .unwrap();
        for name in FILES {
            assert!(dir.join(name).is_file(), "{name}");
        }
        path
    }

    fn hold(file: &Path, share: u32) -> fs::File {
        fs::OpenOptions::new()
            .read(true)
            .share_mode(share)
            .open(file)
            .unwrap()
    }

    fn set_read_only(file: &Path, read_only: bool) {
        let mut permissions = fs::metadata(file).unwrap().permissions();
        permissions.set_readonly(read_only);
        fs::set_permissions(file, permissions).unwrap();
    }

    #[test]
    fn a_file_another_program_keeps_is_held() {
        for name in FILES {
            for share in [NOBODY, READERS] {
                let dir = tempfile::tempdir().unwrap();
                let path = with_working_files(dir.path());
                let found = before(dir.path());
                let holder = hold(&dir.path().join(name), share);
                let started = Instant::now();

                let error = open(&path).unwrap_err();
                let waited = started.elapsed();
                drop(holder);

                assert_eq!(error.failure(), OpenFailure::Held, "{name} {share}");
                assert_eq!(error.kind(), "Sharing", "{name} {share}");
                assert!(waited >= SHORT.total, "{name} {share}: {waited:?}");
                assert_eq!(before(dir.path()), found, "{name} {share}");
            }
        }
    }

    #[test]
    fn a_file_held_for_a_moment_opens() {
        for name in FILES {
            let dir = tempfile::tempdir().unwrap();
            let path = with_working_files(dir.path());
            let holder = hold(&dir.path().join(name), NOBODY);
            let release = thread::spawn(move || {
                thread::sleep(Duration::from_millis(300));
                drop(holder);
            });

            let opened = open_with(&path, &key(), &migrations::all(), Patience::SHIPPED);

            release.join().unwrap();
            assert!(opened.is_ok(), "{name}: {opened:?}");
        }
    }

    #[test]
    fn a_read_only_file_is_no_permission_at_once() {
        let patient = Patience {
            total: Duration::from_secs(30),
            step: Duration::from_millis(50),
        };
        for name in FILES {
            let dir = tempfile::tempdir().unwrap();
            let path = with_working_files(dir.path());
            let found = before(dir.path());
            set_read_only(&dir.path().join(name), true);
            let started = Instant::now();

            let error = open_with(&path, &key(), &migrations::all(), patient).unwrap_err();
            let waited = started.elapsed();
            let after = before(dir.path());
            set_read_only(&dir.path().join(name), false);

            assert_eq!(error.failure(), OpenFailure::NoPermission, "{name}");
            assert!(waited < Duration::from_secs(10), "{name}: {waited:?}");
            assert_eq!(after, found, "{name}");
        }
    }

    #[test]
    fn a_newer_database_that_can_only_be_read_is_newer() {
        // The number in the database itself, and only in its write log.
        for unfolded in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let path = database(dir.path());
            let conn = if unfolded {
                connect_unfolded(&path)
            } else {
                connect(&path)
            };
            conn.execute_batch("PRAGMA user_version = 99").unwrap();
            drop(conn);
            let found = before(dir.path());
            set_read_only(&path, true);

            let error = open(&path).unwrap_err();
            let after = before(dir.path());
            set_read_only(&path, false);

            assert_eq!(error.failure(), OpenFailure::Newer, "{unfolded}");
            assert_eq!(after, found, "{unfolded}");
        }
    }
}

/// What the database, its write log and a copy hold is nowhere in their bytes,
/// nor is the line that starts every SQLite file.
#[test]
fn no_file_shows_what_it_holds() {
    let dir = tempfile::tempdir().unwrap();
    let path = older(dir.path());
    connect_unfolded(&path)
        .execute_batch("CREATE TABLE planted (word TEXT); INSERT INTO planted VALUES ('planted');")
        .unwrap();
    let next = Migrations::new(vec![M::up(FIRST), M::up("NONSENSE;")]);
    open_with(&path, &key(), &next, SHORT).unwrap_err();
    let copy = fs::read_dir(dir.path().join("backups")).unwrap().next();

    for file in [write_log(&path), copy.unwrap().unwrap().path(), path] {
        let bytes = fs::read(&file).unwrap();
        assert!(bytes.len() > 4096, "{file:?}");
        for word in ["planted", "CREATE TABLE", "SQLite format 3"] {
            let shown = bytes
                .windows(word.len())
                .any(|part| part == word.as_bytes());
            assert!(!shown, "{word} in {file:?}");
        }
    }
}

/// SQLite gives the same answer for a broken file, one that another key made
/// and one with no encryption. None of them is changed.
#[test]
fn a_file_that_the_key_does_not_open_is_damaged_and_keeps_its_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let path = database(dir.path());
    let plain = dir.path().join("plain.db");
    Connection::open(&plain)
        .unwrap()
        .execute_batch(FIRST)
        .unwrap();

    for (file, key) in [(path, DatabaseKey::new([1; 32])), (plain, key())] {
        let bytes = fs::read(&file).unwrap();

        let error = open_with(&file, &key, &migrations::all(), SHORT).unwrap_err();

        assert_eq!(error.failure(), OpenFailure::Damaged);
        assert_eq!(fs::read(&file).unwrap(), bytes);
    }
}
