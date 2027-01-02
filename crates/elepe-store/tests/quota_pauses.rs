//! The quota pauses against SQLite: they outlive a restart, in rows of
//! `sync_cursors` that older builds do not read.

mod common;

use common::{connect, key};
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PlayLog, QuotaPause, QuotaPauseRepo, RequestKind};
use elepe_store::{Database, SqlitePlayLog, SqliteQuotaPauses};

type TestResult = Result<(), Box<dyn std::error::Error>>;

const OWNER: &str = "0123456789abcdef";

/// 2026-12-21T12:00:00.000Z.
const NOON: i64 = 1_797_854_400_000;

fn pause(kind: RequestKind, hours: i64) -> QuotaPause {
    QuotaPause {
        kind,
        from: UtcMillis(NOON),
        until: UtcMillis(NOON + hours * 3_600_000),
    }
}

/// The pauses in a fixed order, whatever order the repository gives.
async fn loaded(
    pauses: &SqliteQuotaPauses,
    owner: &str,
) -> Result<Vec<QuotaPause>, Box<dyn std::error::Error>> {
    let mut loaded = pauses.load(owner).await?;
    loaded.sort_by_key(|pause| pause.until);
    Ok(loaded)
}

#[tokio::test]
async fn a_pause_of_each_kind_survives_a_reopened_database() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let saved = [
        pause(RequestKind::SavedAlbums, 1),
        pause(RequestKind::AlbumTracks, 2),
        pause(RequestKind::RecentPlays, 3),
        pause(RequestKind::Account, 4),
    ];
    let pauses = SqliteQuotaPauses::new(Database::open(&path, &key())?);
    for pause in &saved {
        pauses.save(OWNER, pause).await?;
    }

    let reopened = SqliteQuotaPauses::new(Database::open(&path, &key())?);

    assert_eq!(loaded(&reopened, OWNER).await?, saved);
    let rows: Vec<(String, String)> = connect(&path)?
        .prepare("SELECT name, value FROM sync_cursors ORDER BY name")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let names: Vec<&str> = rows.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(
        names,
        [
            "quota_pause_account",
            "quota_pause_album_tracks",
            "quota_pause_recent_plays",
            "quota_pause_saved_albums",
        ]
    );
    assert_eq!(
        rows[3].1,
        "2026-12-21T12:00:00.000Z 2026-12-21T13:00:00.000Z 0123456789abcdef"
    );
    Ok(())
}

#[tokio::test]
async fn a_later_pause_of_a_kind_takes_the_place_of_the_earlier_one() -> TestResult {
    let pauses = SqliteQuotaPauses::new(Database::open_in_memory()?);

    pauses
        .save(OWNER, &pause(RequestKind::AlbumTracks, 1))
        .await?;
    pauses
        .save(OWNER, &pause(RequestKind::AlbumTracks, 6))
        .await?;

    assert_eq!(
        loaded(&pauses, OWNER).await?,
        [pause(RequestKind::AlbumTracks, 6)]
    );
    Ok(())
}

#[tokio::test]
async fn another_owner_gets_no_pause() -> TestResult {
    let pauses = SqliteQuotaPauses::new(Database::open_in_memory()?);
    pauses
        .save(OWNER, &pause(RequestKind::SavedAlbums, 1))
        .await?;

    assert_eq!(loaded(&pauses, "fedcba9876543210").await?, []);
    assert_eq!(loaded(&pauses, OWNER).await?.len(), 1);
    Ok(())
}

#[tokio::test]
async fn a_value_that_cannot_be_read_is_left_out_and_the_others_are_kept() -> TestResult {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("elepe.db");
    let pauses = SqliteQuotaPauses::new(Database::open(&path, &key())?);
    pauses.save(OWNER, &pause(RequestKind::Account, 1)).await?;
    let conn = connect(&path)?;
    let at = "2026-12-21T12:00:00.000Z";

    for value in [
        String::new(),
        "soon".to_owned(),
        format!("{at} {at}"),
        format!("{at} later {OWNER}"),
        format!("then {at} {OWNER}"),
        format!("{at} {at} {OWNER} more"),
    ] {
        conn.execute(
            "INSERT OR REPLACE INTO sync_cursors (name, value, updated_at)
             VALUES ('quota_pause_album_tracks', ?1, 'now')",
            [&value],
        )?;

        assert_eq!(
            loaded(&pauses, OWNER).await?,
            [pause(RequestKind::Account, 1)],
            "{value:?}"
        );
    }
    Ok(())
}

#[tokio::test]
async fn the_recently_played_cursor_is_not_touched() -> TestResult {
    let db = Database::open_in_memory()?;
    let plays = SqlitePlayLog::new(db.clone());
    let pauses = SqliteQuotaPauses::new(db);
    plays.set_cursor(UtcMillis(NOON)).await?;

    pauses
        .save(OWNER, &pause(RequestKind::RecentPlays, 1))
        .await?;

    assert_eq!(plays.cursor().await?, Some(UtcMillis(NOON)));
    assert_eq!(loaded(&pauses, OWNER).await?.len(), 1);
    Ok(())
}
