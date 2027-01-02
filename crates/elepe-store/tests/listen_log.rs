//! Album listens, their sides and the log of albums heard in full.

mod common;

use common::{connect, key};
use elepe_core::model::UtcMillis;
use elepe_core::ports::{
    AlbumListenStatus, HeardAlbum, ListenId, ListenLog, PortErrorKind, SideListen,
};
use elepe_store::{Database, SqliteListenLog};

type TestResult = Result<(), Box<dyn std::error::Error>>;

fn side(label: char, completed: bool, skipped: bool) -> SideListen {
    SideListen {
        side_label: label,
        started_at: UtcMillis(1_700_000_000_000),
        ended_at: UtcMillis(1_700_000_001_500),
        completed,
        skipped,
    }
}

fn log() -> Result<SqliteListenLog, Box<dyn std::error::Error>> {
    Ok(SqliteListenLog::new(Database::open_in_memory()?))
}

/// Starts a listen of `album` and finishes it as `status` at `at`.
async fn finished(
    log: &SqliteListenLog,
    album: &str,
    status: AlbumListenStatus,
    at: i64,
) -> Result<ListenId, Box<dyn std::error::Error>> {
    let id = log.start_album(album, UtcMillis(1)).await?;
    log.finish_album(id, status, UtcMillis(at)).await?;
    Ok(id)
}

#[tokio::test]
async fn each_listen_gets_its_own_id() -> TestResult {
    let log = log()?;

    let first = log.start_album("a", UtcMillis(1_000)).await?;
    let second = log.start_album("a", UtcMillis(2_000)).await?;

    assert_ne!(first, second);
    Ok(())
}

#[tokio::test]
async fn sides_are_stored_under_the_one_listen_they_belong_to() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let log = SqliteListenLog::new(Database::open(&path, &key())?);
    let first = log.start_album("a", UtcMillis(1_000)).await?;
    let other = log.start_album("b", UtcMillis(1_000)).await?;

    log.record_side(first, side('A', true, false)).await?;
    log.record_side(first, side('B', false, true)).await?;
    log.record_side(other, side('A', true, false)).await?;

    let conn = connect(&path)?;
    let rows: Vec<(i64, String, String, String, bool, bool)> = conn
        .prepare(
            "SELECT album_listen_id, side_label, started_at, ended_at, completed, skipped
             FROM side_listens ORDER BY id",
        )?
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
            ))
        })?
        .collect::<Result<_, _>>()?;
    assert_eq!(
        rows,
        [
            (
                first.0,
                "A".into(),
                "2023-11-14T22:13:20.000Z".into(),
                "2023-11-14T22:13:21.500Z".into(),
                true,
                false
            ),
            (
                first.0,
                "B".into(),
                "2023-11-14T22:13:20.000Z".into(),
                "2023-11-14T22:13:21.500Z".into(),
                false,
                true
            ),
            (
                other.0,
                "A".into(),
                "2023-11-14T22:13:20.000Z".into(),
                "2023-11-14T22:13:21.500Z".into(),
                true,
                false
            ),
        ]
    );
    Ok(())
}

#[tokio::test]
async fn only_completed_listens_count_as_heard_in_full_newest_first() -> TestResult {
    let log = log()?;
    finished(&log, "old", AlbumListenStatus::Complete, 10_000).await?;
    finished(&log, "dropped", AlbumListenStatus::Abandoned, 30_000).await?;
    finished(&log, "new", AlbumListenStatus::Complete, 20_000).await?;
    log.start_album("open", UtcMillis(40_000)).await?;

    let heard = log.heard_in_full(10).await?;

    assert_eq!(
        heard,
        [
            HeardAlbum {
                album_id: "new".into(),
                completed_at: UtcMillis(20_000)
            },
            HeardAlbum {
                album_id: "old".into(),
                completed_at: UtcMillis(10_000)
            },
        ]
    );
    assert_eq!(log.heard_in_full(1).await?, heard[..1]);
    Ok(())
}

#[tokio::test]
async fn an_album_heard_twice_appears_twice() -> TestResult {
    let log = log()?;
    finished(&log, "a", AlbumListenStatus::Complete, 10_000).await?;
    finished(&log, "a", AlbumListenStatus::Complete, 20_000).await?;

    let heard = log.heard_in_full(10).await?;

    assert_eq!(
        heard.iter().map(|h| h.completed_at.0).collect::<Vec<_>>(),
        [20_000, 10_000]
    );
    Ok(())
}

#[tokio::test]
async fn an_abandoned_listen_keeps_no_completion_time() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let log = SqliteListenLog::new(Database::open(&path, &key())?);
    let id = finished(&log, "a", AlbumListenStatus::Abandoned, 5_000).await?;

    let conn = connect(&path)?;
    let (status, completed_at): (String, Option<String>) = conn.query_row(
        "SELECT status, completed_at FROM album_listens WHERE id = ?1",
        [id.0],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    assert_eq!((status.as_str(), completed_at), ("abandoned", None));
    Ok(())
}

#[tokio::test]
async fn a_listen_that_does_not_exist_is_not_found() -> TestResult {
    let log = log()?;

    let side_error = log.record_side(ListenId(99), side('A', true, false)).await;
    let finish_error = log
        .finish_album(ListenId(99), AlbumListenStatus::Complete, UtcMillis(1))
        .await;

    assert_eq!(side_error.unwrap_err().kind, PortErrorKind::NotFound);
    assert_eq!(finish_error.unwrap_err().kind, PortErrorKind::NotFound);
    Ok(())
}

/// A write that failed is written again later, so a failure after the row was
/// already changed must leave nothing of it behind.
#[tokio::test]
async fn a_write_that_fails_part_way_leaves_nothing_and_can_be_made_again() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let log = SqliteListenLog::new(Database::open(&path, &key())?);
    let conn = connect(&path)?;
    let count = |sql: &str| conn.query_row(sql, [], |row| row.get::<_, i64>(0));
    // Each trigger fails its statement once the row is in place.
    conn.execute_batch(
        "CREATE TRIGGER no_listen AFTER INSERT ON album_listens
             BEGIN SELECT RAISE(ABORT, 'planted'); END;",
    )?;

    assert!(log.start_album("a", UtcMillis(1_000)).await.is_err());
    assert_eq!(count("SELECT COUNT(*) FROM album_listens")?, 0);
    conn.execute_batch("DROP TRIGGER no_listen")?;
    let id = log.start_album("a", UtcMillis(1_000)).await?;

    conn.execute_batch(
        "CREATE TRIGGER no_side AFTER INSERT ON side_listens
             BEGIN SELECT RAISE(ABORT, 'planted'); END;
         CREATE TRIGGER no_finish AFTER UPDATE ON album_listens
             BEGIN SELECT RAISE(ABORT, 'planted'); END;",
    )?;
    let abandon = log.finish_album(id, AlbumListenStatus::Abandoned, UtcMillis(2_000));
    assert!(abandon.await.is_err());
    assert!(log.record_side(id, side('A', true, false)).await.is_err());
    assert_eq!(count("SELECT COUNT(*) FROM side_listens")?, 0);
    let open = "SELECT COUNT(*) FROM album_listens WHERE status = 'in_progress'";
    assert_eq!(count(open)?, 1);

    conn.execute_batch("DROP TRIGGER no_side; DROP TRIGGER no_finish;")?;
    log.record_side(id, side('A', true, false)).await?;
    assert_eq!(count("SELECT COUNT(*) FROM side_listens")?, 1);
    assert_eq!(count("SELECT COUNT(*) FROM album_listens")?, 1);
    Ok(())
}

#[tokio::test]
async fn the_log_of_albums_heard_in_full_survives_a_restart() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let before = SqliteListenLog::new(Database::open(&path, &key())?);
    finished(&before, "a", AlbumListenStatus::Complete, 1_700_000_000_123).await?;
    drop(before);

    let after = SqliteListenLog::new(Database::open(&path, &key())?);

    assert_eq!(
        after.heard_in_full(10).await?,
        [HeardAlbum {
            album_id: "a".into(),
            completed_at: UtcMillis(1_700_000_000_123)
        }]
    );
    Ok(())
}
