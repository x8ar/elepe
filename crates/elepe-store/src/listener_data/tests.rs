use std::fs;
use std::path::PathBuf;

use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::ports::{
    AlbumListenStatus, ListenLog, PlayLog, PlayRecord, PlaySource, QuotaPause, QuotaPauseRepo,
    RequestKind, ShelfRepo, SideListen,
};
use tempfile::TempDir;

use super::*;
use crate::{SqliteListenLog, SqlitePlayLog, SqliteQuotaPauses, SqliteShelf};

/// A word in every kind of row, to look for in the bytes of the files.
const PLANTED: &str = "Planted-by-the-test";

const PAUSE: QuotaPause = QuotaPause {
    kind: RequestKind::SavedAlbums,
    from: UtcMillis(1_000),
    until: UtcMillis(2_000),
};

/// A database as the app opens it but for the encryption, which would hide from
/// these tests what a deletion leaves in the files.
fn readable(path: &Path) -> Connection {
    let mut conn = Connection::open(path).unwrap();
    conn.pragma_update(None, "journal_mode", "WAL").unwrap();
    conn.pragma_update(None, "foreign_keys", true).unwrap();
    crate::migrations::all().to_latest(&mut conn).unwrap();
    conn
}

struct Bench {
    dir: TempDir,
    db: Database,
    data: SqliteListenerData,
}

impl Bench {
    /// A database with a row in every table, and an empty folder of copies.
    async fn filled() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("elepe.db");
        let db = Database::from_connection(readable(&path));
        let bench = Self {
            data: SqliteListenerData::new(db.clone(), &path),
            db,
            dir,
        };
        bench.fill().await;
        fs::create_dir(bench.copies()).unwrap();
        bench
    }

    async fn fill(&self) {
        let album = Album {
            id: "lp".into(),
            uri: format!("spotify:album:{PLANTED}"),
            title: PLANTED.into(),
            artists: vec![PLANTED.into()],
            image_url: None,
            tracks: vec![Track {
                uri: "spotify:track:1".into(),
                title: PLANTED.into(),
                duration_ms: 1_000,
                disc_number: None,
            }],
        };
        let cache = SqliteShelf::new(self.db.clone());
        cache.upsert(&[album]).await.unwrap();
        let play_log = SqlitePlayLog::new(self.db.clone());
        let play = PlayRecord {
            track_uri: "spotify:track:1".into(),
            title: PLANTED.into(),
            artists: vec![PLANTED.into()],
            played_at: UtcMillis(5_000),
            context_uri: None,
            source: PlaySource::RecentlyPlayed,
        };
        play_log.insert(&[play]).await.unwrap();
        play_log.set_cursor(UtcMillis(5_000)).await.unwrap();
        let log = SqliteListenLog::new(self.db.clone());
        let listen = log.start_album(PLANTED, UtcMillis(1_000)).await.unwrap();
        let side = SideListen {
            side_label: 'A',
            started_at: UtcMillis(1_000),
            ended_at: UtcMillis(2_000),
            completed: true,
            skipped: false,
        };
        log.record_side(listen, side).await.unwrap();
        let complete = AlbumListenStatus::Complete;
        log.finish_album(listen, complete, UtcMillis(2_000))
            .await
            .unwrap();
        let pauses = SqliteQuotaPauses::new(self.db.clone());
        pauses.save("owner", &PAUSE).await.unwrap();
    }

    fn copies(&self) -> PathBuf {
        self.dir.path().join("backups")
    }

    fn plant(&self, name: &str) -> PathBuf {
        let file = self.copies().join(name);
        fs::write(&file, PLANTED).unwrap();
        file
    }

    /// Whether a file beside the copies still has the word in its bytes.
    fn holds_a_word(&self) -> bool {
        fs::read_dir(self.dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|file| file.is_file())
            .any(|file| {
                let bytes = fs::read(file).unwrap_or_default();
                bytes
                    .windows(PLANTED.len())
                    .any(|part| part == PLANTED.as_bytes())
            })
    }

    /// How many rows each table of the schema has, whatever tables there are.
    async fn rows(&self) -> Vec<(String, i64)> {
        let count = |conn: &mut Connection| {
            let tables = conn
                .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")?
                .query_map([], |row| row.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            let mut rows = Vec::new();
            for table in tables {
                let count = format!("SELECT count(*) FROM {table}");
                rows.push((table, conn.query_row(&count, [], |row| row.get(0))?));
            }
            Ok(rows)
        };
        self.db.run(count).await.unwrap()
    }
}

/// It counts the tables the schema has, so a table added later fails here until
/// someone decides whether it is the listener's.
#[tokio::test]
async fn every_table_is_emptied_but_for_the_quota_pauses() {
    let bench = Bench::filled().await;
    let before = bench.rows().await;
    assert!(before.iter().all(|(_, rows)| *rows > 0), "{before:?}");

    bench.data.erase().await.unwrap();

    for (table, rows) in bench.rows().await {
        assert_eq!(rows, i64::from(table == "sync_cursors"), "{table}");
    }
    let plays = SqlitePlayLog::new(bench.db.clone());
    assert_eq!(plays.cursor().await, Ok(None));
    let pauses = SqliteQuotaPauses::new(bench.db.clone());
    assert_eq!(pauses.load("owner").await, Ok(vec![PAUSE]));
}

#[tokio::test]
async fn no_file_holds_a_word_of_it_while_elepe_is_still_open() {
    let bench = Bench::filled().await;
    assert!(bench.holds_a_word());

    bench.data.erase().await.unwrap();

    assert!(!bench.holds_a_word());
}

#[tokio::test]
async fn a_close_between_the_rows_and_the_file_is_made_good_by_the_next_try() {
    let bench = Bench::filled().await;
    let rows_only = |conn: &mut Connection| Ok(conn.execute_batch(ERASE)?);
    bench.db.run(rows_only).await.unwrap();
    assert!(bench.holds_a_word());

    bench.data.erase().await.unwrap();

    assert!(!bench.holds_a_word());
}

/// The same deletion on a database as the app opens it, encryption included.
#[tokio::test]
async fn an_encrypted_database_is_emptied_and_opens_again() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("elepe.db");
    let open = || Database::open(&path, &crate::key::tests::key()).unwrap();
    let db = open();
    let bench = Bench {
        data: SqliteListenerData::new(db.clone(), &path),
        db,
        dir,
    };
    bench.fill().await;

    bench.data.erase().await.unwrap();

    let log = fs::metadata(bench.dir.path().join("elepe.db-wal")).unwrap();
    assert_eq!(log.len(), 0);
    let Bench { dir, db, data } = bench;
    drop((db, data));
    let db = open();
    let bench = Bench {
        data: SqliteListenerData::new(db.clone(), &path),
        db,
        dir,
    };
    for (table, rows) in bench.rows().await {
        assert_eq!(rows, i64::from(table == "sync_cursors"), "{table}");
    }
}

#[tokio::test]
async fn every_copy_goes_with_its_folder() {
    let bench = Bench::filled().await;
    for name in [
        "elepe-schema-2-20270110T101500Z.db",
        "elepe-schema-2-20270110T101500Z-2.db",
        "elepe-schema-13-20270110T101500Z.db",
        "elepe-schema-13-20270110T101500Z.db-wal",
        "elepe-unfinished.db",
        "elepe-unfinished.db-journal",
    ] {
        bench.plant(name);
    }

    bench.data.erase().await.unwrap();

    assert!(!bench.copies().exists());
}

#[tokio::test]
async fn a_file_that_is_not_a_copy_of_ours_stays() {
    let bench = Bench::filled().await;
    let ours = bench.plant("elepe-schema-2-20270110T101500Z.db");
    let others = ["notes.txt", "elepe-schema-2-mine.db", "elepe.db"].map(|name| bench.plant(name));
    let folder = bench.copies().join("elepe-schema-3-20270110T101500Z.db");
    fs::create_dir(&folder).unwrap();

    bench.data.erase().await.unwrap();

    assert!(!ours.exists());
    assert!(others.iter().all(|file| file.exists()));
    assert!(folder.is_dir());
}

#[tokio::test]
async fn it_works_with_no_copies_and_a_second_time_and_the_database_goes_on() {
    let bench = Bench::filled().await;
    fs::remove_dir(bench.copies()).unwrap();

    bench.data.erase().await.unwrap();
    bench.data.erase().await.unwrap();
    bench.fill().await;

    assert!(bench.rows().await.iter().all(|(_, rows)| *rows > 0));
}

/// Windows does not remove a file that is open without leave to delete it.
#[cfg(windows)]
#[tokio::test]
async fn a_copy_that_is_held_fails_with_the_shelf_whole_and_can_be_tried_again() {
    use std::os::windows::fs::OpenOptionsExt;

    let bench = Bench::filled().await;
    let copy = bench.plant("elepe-schema-2-20270110T101500Z.db");
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(&copy)
        .unwrap();
    let before = bench.rows().await;

    assert!(bench.data.erase().await.is_err());
    assert_eq!(bench.rows().await, before);

    drop(held);
    bench.data.erase().await.unwrap();
    assert!(!copy.exists());
}
