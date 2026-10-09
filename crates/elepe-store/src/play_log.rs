//! The local play history and the recently-played sync cursor.

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PlayLog, PlayRecord, PlaySource, PortResult};
use rusqlite::{Connection, OptionalExtension, params};

use crate::db::{Database, StoreError};
use crate::time;

/// The `sync_cursors` row of the recently-played poller.
const CURSOR: &str = "recently_played_after";

/// A play is identified by its track and the time it finished, so asking the
/// provider for the same play again stores nothing new.
const INSERT: &str = "INSERT OR IGNORE INTO plays
                          (track_uri, track_title, artists, played_at, context_uri, source)
                      VALUES (?1, ?2, ?3, ?4, ?5, ?6)";

const RECENT: &str = "SELECT track_uri, track_title, artists, played_at, context_uri, source
                      FROM plays
                      ORDER BY played_at DESC, id DESC
                      LIMIT ?1";

const SET_CURSOR: &str = "INSERT INTO sync_cursors (name, value, updated_at)
                          VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
                          ON CONFLICT (name) DO UPDATE SET
                              value = excluded.value,
                              updated_at = excluded.updated_at";

/// [`PlayLog`] over SQLite.
#[derive(Debug, Clone)]
pub struct SqlitePlayLog {
    db: Database,
}

impl SqlitePlayLog {
    /// Wraps a migrated database.
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

const fn source_text(source: PlaySource) -> &'static str {
    match source {
        PlaySource::RecentlyPlayed => "recently_played",
        PlaySource::Elepe => "elepe",
    }
}

fn source_from(text: &str) -> Result<PlaySource, StoreError> {
    match text {
        "recently_played" => Ok(PlaySource::RecentlyPlayed),
        "elepe" => Ok(PlaySource::Elepe),
        _ => Err(StoreError::Corrupt("play source".to_owned())),
    }
}

fn artists_to_json(artists: &[String]) -> Result<String, StoreError> {
    serde_json::to_string(artists).map_err(|_| StoreError::Corrupt("play artists".to_owned()))
}

fn artists_from_json(raw: &str) -> Result<Vec<String>, StoreError> {
    serde_json::from_str(raw).map_err(|_| StoreError::Corrupt("play artists".to_owned()))
}

fn insert(conn: &mut Connection, plays: &[PlayRecord]) -> Result<usize, StoreError> {
    let tx = conn.transaction()?;
    let mut added = 0;
    {
        let mut statement = tx.prepare(INSERT)?;
        for play in plays {
            added += statement.execute(params![
                play.track_uri,
                play.title,
                artists_to_json(&play.artists)?,
                play.played_at.to_rfc3339(),
                play.context_uri,
                source_text(play.source),
            ])?;
        }
    }
    tx.commit()?;
    Ok(added)
}

fn recent(conn: &Connection, limit: usize) -> Result<Vec<PlayRecord>, StoreError> {
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let rows = conn
        .prepare(RECENT)?
        .query_map([limit], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter()
        .map(
            |(track_uri, title, artists, played_at, context_uri, source)| {
                Ok(PlayRecord {
                    track_uri,
                    title,
                    artists: artists_from_json(&artists)?,
                    played_at: time::read(&played_at, "play time")?,
                    context_uri,
                    source: source_from(&source)?,
                })
            },
        )
        .collect()
}

fn cursor(conn: &Connection) -> Result<Option<UtcMillis>, StoreError> {
    conn.query_row(
        "SELECT value FROM sync_cursors WHERE name = ?1",
        [CURSOR],
        |row| row.get::<_, String>(0),
    )
    .optional()?
    .map(|value| time::read(&value, "sync cursor"))
    .transpose()
}

#[async_trait]
impl PlayLog for SqlitePlayLog {
    async fn insert(&self, plays: &[PlayRecord]) -> PortResult<usize> {
        let plays = plays.to_vec();
        Ok(self.db.run(move |conn| insert(conn, &plays)).await?)
    }

    async fn recent(&self, limit: usize) -> PortResult<Vec<PlayRecord>> {
        Ok(self.db.run(move |conn| recent(conn, limit)).await?)
    }

    async fn cursor(&self) -> PortResult<Option<UtcMillis>> {
        Ok(self.db.run(|conn| cursor(conn)).await?)
    }

    async fn set_cursor(&self, cursor: UtcMillis) -> PortResult<()> {
        Ok(self
            .db
            .run(move |conn| {
                conn.execute(SET_CURSOR, params![CURSOR, cursor.to_rfc3339()])?;
                Ok(())
            })
            .await?)
    }
}
