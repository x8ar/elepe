//! The play log and its cursor against SQLite.

mod common;

use common::{connect, key};
use elepe_core::history::sync_recent_plays;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PlayLog, PlayRecord, PlaySource, PortErrorKind};
use elepe_core::testing::FakeRecentPlays;
use elepe_store::{Database, SqlitePlayLog};

type TestResult = Result<(), Box<dyn std::error::Error>>;

fn play(uri: &str, at: i64) -> PlayRecord {
    PlayRecord {
        track_uri: format!("spotify:track:{uri}"),
        title: format!("Track {uri}"),
        artists: vec!["Ana, the Band".into(), "Zoe".into()],
        played_at: UtcMillis(at),
        context_uri: Some("spotify:album:x".into()),
        source: PlaySource::RecentlyPlayed,
    }
}

fn log() -> Result<SqlitePlayLog, Box<dyn std::error::Error>> {
    Ok(SqlitePlayLog::new(Database::open_in_memory()?))
}

#[tokio::test]
async fn a_play_round_trips_with_its_title_artists_and_context() -> TestResult {
    let log = log()?;
    let original = play("a", 1_700_000_000_123);
    let from_elepe = PlayRecord {
        context_uri: None,
        source: PlaySource::Elepe,
        ..play("b", 1_700_000_000_456)
    };

    log.insert(&[original.clone(), from_elepe.clone()]).await?;

    assert_eq!(log.recent(10).await?, [from_elepe, original]);
    Ok(())
}

#[tokio::test]
async fn inserting_counts_only_new_plays_and_a_repeat_adds_nothing() -> TestResult {
    let log = log()?;

    let first = log.insert(&[play("a", 1_000), play("b", 2_000)]).await?;
    let repeat = log.insert(&[play("a", 1_000), play("a", 3_000)]).await?;

    assert_eq!((first, repeat), (2, 1));
    assert_eq!(log.recent(10).await?.len(), 3);
    Ok(())
}

#[tokio::test]
async fn recent_gives_the_newest_first_up_to_the_limit() -> TestResult {
    let log = log()?;
    log.insert(&[play("old", 1_000), play("new", 3_000), play("mid", 2_000)])
        .await?;

    let two = log.recent(2).await?;

    assert_eq!(
        two.iter().map(|p| p.played_at.0).collect::<Vec<_>>(),
        [3_000, 2_000]
    );
    assert_eq!(log.recent(0).await?.len(), 0);
    Ok(())
}

#[tokio::test]
async fn the_cursor_starts_empty_and_is_replaced_by_the_latest_value() -> TestResult {
    let log = log()?;
    assert_eq!(log.cursor().await?, None);

    log.set_cursor(UtcMillis(5_000)).await?;
    log.set_cursor(UtcMillis(9_000)).await?;

    assert_eq!(log.cursor().await?, Some(UtcMillis(9_000)));
    Ok(())
}

#[tokio::test]
async fn plays_and_the_cursor_survive_a_restart() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let before = SqlitePlayLog::new(Database::open(&path, &key())?);
    before.insert(&[play("a", 1_000)]).await?;
    before.set_cursor(UtcMillis(1_000)).await?;
    drop(before);

    let after = SqlitePlayLog::new(Database::open(&path, &key())?);

    assert_eq!(after.recent(10).await?, [play("a", 1_000)]);
    assert_eq!(after.cursor().await?, Some(UtcMillis(1_000)));
    Ok(())
}

#[tokio::test]
async fn times_are_stored_as_utc_text_under_the_documented_cursor_name() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let log = SqlitePlayLog::new(Database::open(&path, &key())?);
    log.insert(&[play("a", 1_700_000_000_123)]).await?;
    log.set_cursor(UtcMillis(1_700_000_000_123)).await?;

    let conn = connect(&path)?;
    let played_at: String = conn.query_row("SELECT played_at FROM plays", [], |row| row.get(0))?;
    let cursor: String = conn.query_row(
        "SELECT value FROM sync_cursors WHERE name = 'recently_played_after'",
        [],
        |row| row.get(0),
    )?;

    assert_eq!(played_at, "2023-11-14T22:13:20.123Z");
    assert_eq!(cursor, "2023-11-14T22:13:20.123Z");
    Ok(())
}

#[tokio::test]
async fn a_cursor_that_is_not_a_time_is_reported_as_a_storage_error() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let log = SqlitePlayLog::new(Database::open(&path, &key())?);
    connect(&path)?.execute(
        "INSERT INTO sync_cursors (name, value, updated_at) VALUES ('recently_played_after', 'later', 'now')",
        [],
    )?;

    let error = log.cursor().await.unwrap_err();

    assert_eq!(error.kind, PortErrorKind::Storage);
    Ok(())
}

#[tokio::test]
async fn polling_over_the_real_log_resumes_from_the_cursor_and_stores_each_play_once() -> TestResult
{
    let log = log()?;
    let provider = FakeRecentPlays::new(vec![play("a", 1_000), play("b", 2_000)]);

    let first = sync_recent_plays(&provider, &log).await?;
    let again = sync_recent_plays(&provider, &log).await?;

    assert_eq!((first.fetched, first.added), (2, 2));
    assert_eq!((again.fetched, again.added), (0, 0));
    assert_eq!(again.cursor, Some(UtcMillis(2_000)));
    assert_eq!(log.recent(10).await?.len(), 2);
    Ok(())
}

#[tokio::test]
async fn a_full_page_of_fifty_advances_the_cursor_without_error() -> TestResult {
    let log = log()?;
    let plays = (0..50)
        .map(|n| play(&format!("t{n}"), 10_000 + n))
        .collect();
    let provider = FakeRecentPlays::new(plays);

    let report = sync_recent_plays(&provider, &log).await?;

    assert_eq!(report.added, 50);
    assert_eq!(log.cursor().await?, Some(UtcMillis(10_049)));
    Ok(())
}
