use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::{env, fs, process};

use rusqlite::{Connection, ErrorCode};
use rusqlite_migration::M;

use super::*;
use crate::migrations;
use crate::open::tests::{
    SHORT, assert_fails_with, connect, connect_unfolded, contents, read, write_log,
};
use crate::open::{OpenFailure, open_with};

/// A database as schema 2 left it, in write-ahead logging. A play and an album
/// heard in full are only in the write log.
fn version_2(dir: &Path) -> PathBuf {
    let path = dir.join("elepe.db");
    let conn = connect(&path);
    conn.execute_batch("PRAGMA journal_mode = WAL").unwrap();
    conn.execute_batch(include_str!("../migrations/001_initial.sql"))
        .unwrap();
    conn.execute_batch(include_str!("../migrations/002_play_details.sql"))
        .unwrap();
    conn.execute_batch(
        "INSERT INTO albums (spotify_id, uri, title, artists, total_tracks)
             VALUES ('a', 'spotify:album:a', 'Old', '[\"X\"]', 1);
         INSERT INTO album_tracks (album_id, position, track_uri, title, duration_ms)
             VALUES ('a', 0, 'spotify:track:1', 'One', 1000);
         PRAGMA user_version = 2;",
    )
    .unwrap();
    drop(conn);
    connect_unfolded(&path)
        .execute_batch(
            "INSERT INTO plays (track_uri, played_at, source)
                 VALUES ('spotify:track:1', '2026-01-01T00:00:00.000Z', 'elepe');
             INSERT INTO album_listens (album_id, started_at, status)
                 VALUES ('a', '2026-01-01T00:00:00.000Z', 'complete');",
        )
        .unwrap();
    assert!(fs::metadata(write_log(&path)).unwrap().len() > 0);
    path
}

fn update_to_shipped(path: &Path) {
    drop(open_with(path, &migrations::all(), SHORT).unwrap());
}

/// The names in `backups`, in order.
fn copies(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir.join("backups")) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// The only file in `backups`, named after `number`, and what it holds.
pub(crate) fn only_copy(dir: &Path, number: i64) -> (i64, Vec<String>) {
    let names = copies(dir);
    let [name] = names.as_slice() else {
        panic!("not one copy: {names:?}");
    };
    assert!(
        name.starts_with(&format!("elepe-schema-{number}-")) && name.ends_with("Z.db"),
        "{name}"
    );
    read(&dir.join("backups").join(name)).unwrap()
}

#[test]
fn a_schema_2_database_is_copied_with_every_row_and_then_updated() {
    let dir = tempfile::tempdir().unwrap();
    let path = version_2(dir.path());
    let found = contents(dir.path()).unwrap();
    for table in ["plays ", "album_listens ", "albums ", "album_tracks "] {
        assert!(found.1.iter().any(|row| row.starts_with(table)), "{table}");
    }

    update_to_shipped(&path);

    assert_eq!(only_copy(dir.path(), 2), found);
    let (number, rows) = contents(dir.path()).unwrap();
    assert_eq!(number, 3);
    // Schema 3 added the disc number at the end of a track, unknown here.
    let rows: Vec<String> = rows.iter().map(|row| row.replace(", Null]", "]")).collect();
    assert_eq!(rows, found.1);
}

/// The next script of an invented program, added to the shipped ones. Its hook
/// runs inside the schema change: a finished copy is there by then, and no
/// other program can read the database.
#[test]
fn the_schema_3_fixture_is_copied_before_an_invented_change_and_stays_held() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    connect(&path)
        .execute_batch(include_str!("../../tests/fixtures/schema-3.sql"))
        .unwrap();
    let found = contents(dir.path()).unwrap();
    let folder = dir.path().to_owned();
    let mut scripts = migrations::scripts();
    scripts.push(M::up_with_hook(
        "CREATE TABLE added (number INTEGER);",
        move |_: &rusqlite::Transaction<'_>| {
            let other = Connection::open(folder.join("elepe.db"))?;
            other.busy_timeout(std::time::Duration::ZERO)?;
            let read = other.query_row("SELECT count(*) FROM albums", [], |row| {
                row.get::<_, i64>(0)
            });
            let held =
                read.is_err_and(|error| error.sqlite_error_code() == Some(ErrorCode::DatabaseBusy));
            if held
                && copies(&folder)
                    .iter()
                    .any(|name| name.starts_with("elepe-schema-3-"))
            {
                Ok(())
            } else {
                Err(rusqlite_migration::HookError::Hook("not safe".to_owned()))
            }
        },
    ));

    drop(open_with(&path, &Migrations::new(scripts), SHORT).unwrap());

    assert_eq!(only_copy(dir.path(), 3), found);
    assert_eq!(contents(dir.path()).unwrap().0, 4);
}

#[test]
fn a_current_and_a_new_database_make_no_copy() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");

    update_to_shipped(&path);
    update_to_shipped(&path);
    // The number is read again under the hold: another program may have
    // updated the database, to ours or past it.
    update(&path, &migrations::all(), SHORT).unwrap();
    connect(&path)
        .execute_batch("PRAGMA user_version = 99")
        .unwrap();
    update(&path, &migrations::all(), SHORT).unwrap();

    assert!(!dir.path().join("backups").exists());
}

/// 2027-01-10T10:15:00.123Z.
const NOW: UtcMillis = UtcMillis(1_799_576_100_123);

#[test]
fn a_copy_is_named_after_its_schema_and_time_and_replaces_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let unfinished = dir.path().join("elepe-unfinished.db");

    for content in ["first", "second", "third"] {
        fs::write(&unfinished, content).unwrap();
        keep(Checked(unfinished.clone()), dir.path(), 3, NOW, SHORT).unwrap();
    }

    assert!(!unfinished.exists());
    for (name, content) in [
        ("elepe-schema-3-20270110T101500Z.db", "first"),
        ("elepe-schema-3-20270110T101500Z-2.db", "second"),
        ("elepe-schema-3-20270110T101500Z-3.db", "third"),
    ] {
        assert_eq!(fs::read_to_string(dir.path().join(name)).unwrap(), content);
    }
}

#[test]
fn an_unfinished_copy_is_replaced_and_every_other_file_stays() {
    let dir = tempfile::tempdir().unwrap();
    let path = version_2(dir.path());
    let found = contents(dir.path()).unwrap();
    let backups = dir.path().join("backups");
    fs::create_dir(&backups).unwrap();
    for name in ["elepe-unfinished.db", "elepe-unfinished.db-journal"] {
        fs::write(backups.join(name), "cut short").unwrap();
    }
    let others = [
        "elepe-schema-1-20260101T000000Z.db",
        "elepe-schema-2-20260101T000000Z.db",
        "elepe-unfinished.db-journal2",
        "elepe-unfinished.db.old",
    ];
    for name in others {
        fs::write(backups.join(name), name).unwrap();
    }

    update_to_shipped(&path);

    let names = copies(dir.path());
    assert_eq!(names.len(), others.len() + 1, "{names:?}");
    for name in others {
        assert_eq!(fs::read_to_string(backups.join(name)).unwrap(), name);
    }
    let new = names.iter().find(|name| !others.contains(&name.as_str()));
    assert!(new.unwrap().starts_with("elepe-schema-2-2"), "{names:?}");
    assert_eq!(read(&backups.join(new.unwrap())).unwrap(), found);
    assert_eq!(contents(dir.path()).unwrap().0, 3);
}

/// A scanner may hold a file that was just written.
#[cfg(windows)]
#[test]
fn an_unfinished_copy_held_for_a_moment_is_retried() {
    use std::os::windows::fs::OpenOptionsExt;

    let dir = tempfile::tempdir().unwrap();
    let path = version_2(dir.path());
    let unfinished = dir.path().join("backups/elepe-unfinished.db");
    fs::create_dir(dir.path().join("backups")).unwrap();
    fs::write(&unfinished, "cut short").unwrap();
    let holder = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&unfinished)
        .unwrap();
    let release = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        drop(holder);
    });

    let opened = open_with(&path, &migrations::all(), Patience::SHIPPED);

    release.join().unwrap();
    assert!(opened.is_ok(), "{opened:?}");
    assert_eq!(only_copy(dir.path(), 2).0, 2);
}

#[test]
fn a_copy_that_cannot_be_written_stops_the_update() {
    // A file where the folder should be, and a folder where the unfinished
    // copy should be.
    for blocker in ["backups", "backups/elepe-unfinished.db"] {
        let dir = tempfile::tempdir().unwrap();
        version_2(dir.path());
        if blocker == "backups" {
            fs::write(dir.path().join(blocker), "in the way").unwrap();
        } else {
            fs::create_dir_all(dir.path().join(blocker)).unwrap();
        }

        assert_fails_with(dir.path(), &migrations::all(), OpenFailure::CopyFailed);
    }
}

/// Breaks a rule that only damage or another tool can break.
fn break_a_check(path: &Path) {
    connect(path)
        .execute_batch(
            "PRAGMA ignore_check_constraints = ON;
             UPDATE plays SET source = 'other';",
        )
        .unwrap();
}

/// Ruins the page of a table that an ordinary open does not read.
fn ruin_a_page(path: &Path) {
    let conn = connect(path);
    let number = |sql: &str| {
        let found: i64 = conn.query_row(sql, [], |row| row.get(0)).unwrap();
        usize::try_from(found).unwrap()
    };
    let size = number("PRAGMA page_size");
    let page = number("SELECT rootpage FROM sqlite_schema WHERE name = 'plays'");
    drop(conn);
    let mut bytes = fs::read(path).unwrap();
    bytes[(page - 1) * size..page * size].fill(0x5a);
    fs::write(path, bytes).unwrap();
}

#[test]
fn damage_found_before_a_schema_change_stops_it_with_no_copy() {
    for damage in [break_a_check, ruin_a_page] {
        let dir = tempfile::tempdir().unwrap();
        let path = version_2(dir.path());
        damage(&path);
        let bytes = fs::read(&path).unwrap();

        assert_fails_with(dir.path(), &migrations::all(), OpenFailure::Damaged);

        assert_eq!(fs::read(&path).unwrap(), bytes);
        assert_eq!(
            connect(&path)
                .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert!(!dir.path().join("backups").exists());
    }
}

/// Another program that only reads lets an ordinary open through, and not the
/// hold that the copy needs.
#[test]
fn another_program_that_reads_stops_the_hold() {
    let dir = tempfile::tempdir().unwrap();
    let path = version_2(dir.path());
    let reader = connect(&path);
    let albums: i64 = reader
        .query_row("SELECT count(*) FROM albums", [], |row| row.get(0))
        .unwrap();
    assert_eq!(albums, 1);

    assert_fails_with(dir.path(), &migrations::all(), OpenFailure::Locked);
    assert!(!dir.path().join("backups").exists());

    drop(reader);
    update_to_shipped(&path);
}

#[test]
fn only_a_whole_copy_with_the_same_number_passes_the_check() {
    let dir = tempfile::tempdir().unwrap();
    let path = version_2(dir.path());
    check_copy(path.clone(), 2, SHORT).unwrap();

    let refused = |number| {
        let error = check_copy(path.clone(), number, SHORT).unwrap_err();
        assert_eq!(error.failure(), OpenFailure::CopyFailed, "{}", error.kind());
    };
    refused(3);
    ruin_a_page(&path);
    refused(2);
    fs::write(&path, [0x5a; 8192]).unwrap();
    refused(2);
    // Nothing is made in place of a file that is not there.
    fs::remove_file(&path).unwrap();
    refused(2);
    assert!(!path.exists());
}

/// A program whose next change fails, after the copy.
fn fail_an_update(path: &Path) {
    let mut scripts = migrations::scripts();
    scripts.push(M::up("NONSENSE;"));
    let error = open_with(path, &Migrations::new(scripts), SHORT).unwrap_err();
    assert_eq!(
        error.failure(),
        OpenFailure::UpdateFailed,
        "{}",
        error.kind()
    );
}

/// Every copy with its bytes. A folder has none.
fn kept(dir: &Path) -> Vec<(String, Option<Vec<u8>>)> {
    copies(dir)
        .into_iter()
        .map(|name| {
            let bytes = fs::read(dir.join("backups").join(&name)).ok();
            (name, bytes)
        })
        .collect()
}

/// A database whose update failed once, and the copy that left.
fn failed_once(dir: &Path) -> (PathBuf, PathBuf) {
    let path = version_2(dir);
    fail_an_update(&path);
    let [name] = copies(dir).try_into().unwrap();
    (path, dir.join("backups").join(name))
}

#[test]
fn failed_updates_of_the_same_database_leave_one_copy() {
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = failed_once(dir.path());
    let first = kept(dir.path());

    fail_an_update(&path);
    fail_an_update(&path);

    assert_eq!(kept(dir.path()), first);
}

#[test]
fn a_copy_with_other_bytes_is_kept_and_a_new_one_is_made() {
    let dir = tempfile::tempdir().unwrap();
    let (path, copy) = failed_once(dir.path());
    let mut bytes = fs::read(&copy).unwrap();
    // The same number and length, and one other byte at the very end.
    *bytes.last_mut().unwrap() ^= 1;
    fs::write(&copy, &bytes).unwrap();

    fail_an_update(&path);

    assert_eq!(copies(dir.path()).len(), 2);
    assert_eq!(fs::read(&copy).unwrap(), bytes);
}

#[test]
fn only_a_finished_copy_of_the_same_schema_is_reused() {
    // Equal bytes under a name that is not a finished copy of schema 2.
    for name in [
        "elepe-schema-20-20260101T000000Z.db",
        "elepe-schema-2-20260101T000000Z.db.old",
    ] {
        let dir = tempfile::tempdir().unwrap();
        let (path, copy) = failed_once(dir.path());
        fs::rename(&copy, dir.path().join("backups").join(name)).unwrap();

        fail_an_update(&path);

        assert_eq!(copies(dir.path()).len(), 2, "{name}");
    }
}

#[test]
fn the_name_of_a_finished_copy_is_matched_as_a_whole() {
    for name in [
        "elepe-schema-3-20270110T101500Z.db",
        "elepe-schema-3-20270110T101500Z-2.db",
        "elepe-schema-3-20270110T101500Z-12.db",
    ] {
        assert!(is_finished_copy(name, 3), "{name}");
        assert!(!is_finished_copy(name, 30), "{name}");
    }
    for name in [
        "elepe-schema-30-20270110T101500Z.db",
        "elepe-schema-3-20270110T101500Z.db-journal",
        "elepe-schema-3-20270110T101500Z-.db",
        "elepe-schema-3-20270110T101500Z-old.db",
        "elepe-schema-3-20270110T101500Z (1).db",
        "elepe-schema-3-20270110-101500Z.db",
        "elepe-schema-3-old.db",
        "elepe-unfinished.db",
    ] {
        assert!(!is_finished_copy(name, 3), "{name}");
    }
}

#[test]
fn two_files_are_the_same_only_to_their_last_byte() {
    let dir = tempfile::tempdir().unwrap();
    let (one, other) = (dir.path().join("one"), dir.path().join("other"));
    // Longer than one block of the comparison.
    let mut bytes = vec![7_u8; 200_000];
    fs::write(&one, &bytes).unwrap();
    fs::write(&other, &bytes).unwrap();
    assert!(same_bytes(&one, &other).unwrap());

    bytes[199_999] = 8;
    fs::write(&other, &bytes).unwrap();
    assert!(!same_bytes(&one, &other).unwrap());

    fs::write(&other, &bytes[..100_000]).unwrap();
    assert!(!same_bytes(&one, &other).unwrap());
}

/// A folder under the name of a copy, and on Windows a copy that another
/// program holds: the new copy is kept, and neither is touched.
#[test]
fn a_finished_copy_that_cannot_be_read_does_not_stop_the_update() {
    let dir = tempfile::tempdir().unwrap();
    let (path, copy) = failed_once(dir.path());
    let folder = "elepe-schema-2-20260101T000000Z.db";
    fs::create_dir(dir.path().join("backups").join(folder)).unwrap();
    let bytes = fs::read(&copy).unwrap();
    #[cfg(windows)]
    let holder = {
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&copy)
            .unwrap()
    };

    update_to_shipped(&path);

    #[cfg(windows)]
    drop(holder);
    // Where nothing holds the first copy, it is equal and serves.
    let expected = if cfg!(windows) { 3 } else { 2 };
    assert_eq!(copies(dir.path()).len(), expected);
    assert_eq!(fs::read(&copy).unwrap(), bytes);
    assert!(dir.path().join("backups").join(folder).is_dir());
}

/// Where the child process ends, and in which folder.
const ABORT_AT: &str = "ELEPE_TEST_ABORT_AT";
const ABORT_IN: &str = "ELEPE_TEST_ABORT_IN";

/// Ends the process at one of the lines an update logs: the first comes when
/// the copy is finished and nothing has changed, the second when the change is
/// made.
struct AbortAtLine {
    line: usize,
    seen: AtomicUsize,
}

impl tracing::Subscriber for AbortAtLine {
    fn enabled(&self, _: &tracing::Metadata<'_>) -> bool {
        true
    }
    fn event(&self, _: &tracing::Event<'_>) {
        if self.seen.fetch_add(1, Ordering::SeqCst) + 1 == self.line {
            process::abort();
        }
    }
    fn new_span(&self, _: &tracing::span::Attributes<'_>) -> tracing::span::Id {
        tracing::span::Id::from_u64(1)
    }
    fn record(&self, _: &tracing::span::Id, _: &tracing::span::Record<'_>) {}
    fn record_follows_from(&self, _: &tracing::span::Id, _: &tracing::span::Id) {}
    fn enter(&self, _: &tracing::span::Id) {}
    fn exit(&self, _: &tracing::span::Id) {}
}

/// What the child processes of the next test run. An ordinary test run gives it
/// no folder, and it does nothing.
#[test]
fn a_child_process_that_aborts() {
    let (Ok(at), Some(dir)) = (env::var(ABORT_AT), env::var_os(ABORT_IN)) else {
        return;
    };
    let mut scripts = migrations::scripts();
    if at == "during the change" {
        // More than SQLite keeps in memory, so part of the change is on disk.
        scripts.push(M::up_with_hook(
            "CREATE TABLE added (bytes BLOB);
             INSERT INTO added VALUES (zeroblob(4000000));
             DELETE FROM plays;",
            |_: &rusqlite::Transaction<'_>| -> rusqlite_migration::HookResult { process::abort() },
        ));
    } else {
        tracing::subscriber::set_global_default(AbortAtLine {
            line: if at == "after the copy" { 1 } else { 2 },
            seen: AtomicUsize::new(0),
        })
        .unwrap();
    }
    let path = PathBuf::from(dir).join("elepe.db");
    drop(open_with(&path, &Migrations::new(scripts), SHORT));
}

#[test]
fn a_process_that_ends_during_an_update_leaves_it_for_the_next_start() {
    for (at, left) in [
        ("after the copy", 2),
        ("during the change", 2),
        ("after the change", 3),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let path = version_2(dir.path());
        let found = contents(dir.path()).unwrap();

        let status = Command::new(env::current_exe().unwrap())
            .args(["--exact", "backup::tests::a_child_process_that_aborts"])
            .env(ABORT_AT, at)
            .env(ABORT_IN, dir.path())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();

        // A failed test ends with 101: the child must have been aborted.
        assert!(
            !status.success() && status.code() != Some(101),
            "{at}: {status}"
        );
        assert_eq!(contents(dir.path()).unwrap().0, left, "{at}");
        if left == 2 {
            assert_eq!(contents(dir.path()).unwrap(), found, "{at}");
        }
        if at == "during the change" {
            let log = fs::metadata(write_log(&path)).unwrap().len();
            assert!(log > 1_000_000, "no part of the change was on disk: {log}");
        }
        assert_eq!(only_copy(dir.path(), 2), found, "{at}");
        let copy = kept(dir.path());

        // The next start finishes the update and makes no other copy.
        update_to_shipped(&path);
        assert_eq!(contents(dir.path()).unwrap().0, 3, "{at}");
        assert_eq!(kept(dir.path()), copy, "{at}");
    }
}

/// Adds invented plays until the database file has at least `bytes`.
fn grow(path: &Path, bytes: u64) {
    let mut from = 0;
    while fs::metadata(path).unwrap().len() < bytes {
        connect(path)
            .execute(
                "WITH RECURSIVE n(i) AS
                     (SELECT ?1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1 + 4999)
                 INSERT INTO plays (track_uri, played_at, source, track_title, artists)
                 SELECT 'spotify:track:' || hex(randomblob(11)), 'invented ' || i, 'elepe',
                        hex(randomblob(20)), '[\"' || hex(randomblob(10)) || '\"]'
                 FROM n",
                [from],
            )
            .unwrap();
        from += 5000;
    }
}

/// How long the screen stays empty while an update runs. By hand:
/// `cargo test -p elepe-store --release --lib timing -- --ignored --nocapture`.
#[test]
#[ignore = "builds databases of 5 and 50 MB and prints times"]
fn timing_of_the_check_the_copy_and_the_update() {
    for megabytes in [5, 50] {
        let dir = tempfile::tempdir().unwrap();
        let path = version_2(dir.path());
        grow(&path, megabytes * 1_000_000);
        let size = fs::metadata(&path).unwrap().len();

        let conn = hold(&path, SHORT).unwrap();
        let started = Instant::now();
        assert!(whole(&conn).unwrap());
        let check = started.elapsed();
        // With the check of the copy, the save to disk and the name.
        let started = Instant::now();
        copy(&conn, &path, 2, SHORT).unwrap();
        let copied = started.elapsed();
        drop(conn);

        // The same database again, with no copy to reuse.
        fs::remove_dir_all(dir.path().join("backups")).unwrap();
        let started = Instant::now();
        update_to_shipped(&path);
        let update = started.elapsed();

        println!("{size} bytes: check {check:?}, copy {copied:?}, whole update {update:?}");
    }
}
