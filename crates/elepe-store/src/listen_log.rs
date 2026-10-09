//! Album listens, their sides and the log of albums heard in full.

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{
    AlbumListenStatus, HeardAlbum, ListenId, ListenLog, PortResult, SideListen,
};
use rusqlite::{Connection, params};

use crate::db::{Database, StoreError};
use crate::time;

/// [`ListenLog`] over SQLite.
#[derive(Debug, Clone)]
pub struct SqliteListenLog {
    db: Database,
}

impl SqliteListenLog {
    /// Wraps a migrated database.
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

const fn status_text(status: AlbumListenStatus) -> &'static str {
    match status {
        AlbumListenStatus::InProgress => "in_progress",
        AlbumListenStatus::Complete => "complete",
        AlbumListenStatus::Abandoned => "abandoned",
    }
}

fn unknown_listen(listen: ListenId) -> StoreError {
    StoreError::NotFound(format!("album listen {}", listen.0))
}

fn start_album(conn: &Connection, album_id: &str, at: UtcMillis) -> Result<ListenId, StoreError> {
    conn.execute(
        "INSERT INTO album_listens (album_id, started_at, status) VALUES (?1, ?2, ?3)",
        params![
            album_id,
            at.to_rfc3339(),
            status_text(AlbumListenStatus::InProgress)
        ],
    )?;
    Ok(ListenId(conn.last_insert_rowid()))
}

fn record_side(conn: &Connection, listen: ListenId, side: &SideListen) -> Result<(), StoreError> {
    // The foreign key would also refuse a missing listen, but as a generic
    // constraint failure; the caller deserves to know which row is unknown.
    let known = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM album_listens WHERE id = ?1)",
        [listen.0],
        |row| row.get::<_, bool>(0),
    )?;
    if !known {
        return Err(unknown_listen(listen));
    }
    conn.execute(
        "INSERT INTO side_listens
             (album_listen_id, side_label, started_at, ended_at, completed, skipped)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            listen.0,
            side.side_label.to_string(),
            side.started_at.to_rfc3339(),
            side.ended_at.to_rfc3339(),
            side.completed,
            side.skipped,
        ],
    )?;
    Ok(())
}

fn finish_album(
    conn: &Connection,
    listen: ListenId,
    status: AlbumListenStatus,
    at: UtcMillis,
) -> Result<(), StoreError> {
    // Only a complete listen has a completion time.
    let completed_at = (status == AlbumListenStatus::Complete).then(|| at.to_rfc3339());
    let changed = conn.execute(
        "UPDATE album_listens SET status = ?2, completed_at = ?3 WHERE id = ?1",
        params![listen.0, status_text(status), completed_at],
    )?;
    if changed == 0 {
        return Err(unknown_listen(listen));
    }
    Ok(())
}

fn heard_in_full(conn: &Connection, limit: usize) -> Result<Vec<HeardAlbum>, StoreError> {
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let rows = conn
        .prepare(
            "SELECT album_id, completed_at FROM album_listens
             WHERE status = 'complete' AND completed_at IS NOT NULL
             ORDER BY completed_at DESC, id DESC
             LIMIT ?1",
        )?
        .query_map([limit], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter()
        .map(|(album_id, completed_at)| {
            Ok(HeardAlbum {
                album_id,
                completed_at: time::read(&completed_at, "completion time")?,
            })
        })
        .collect()
}

#[async_trait]
impl ListenLog for SqliteListenLog {
    async fn start_album(&self, album_id: &str, at: UtcMillis) -> PortResult<ListenId> {
        let album_id = album_id.to_owned();
        Ok(self
            .db
            .run(move |conn| start_album(conn, &album_id, at))
            .await?)
    }

    async fn record_side(&self, listen: ListenId, side: SideListen) -> PortResult<()> {
        Ok(self
            .db
            .run(move |conn| record_side(conn, listen, &side))
            .await?)
    }

    async fn finish_album(
        &self,
        listen: ListenId,
        status: AlbumListenStatus,
        at: UtcMillis,
    ) -> PortResult<()> {
        Ok(self
            .db
            .run(move |conn| finish_album(conn, listen, status, at))
            .await?)
    }

    async fn heard_in_full(&self, limit: usize) -> PortResult<Vec<HeardAlbum>> {
        Ok(self.db.run(move |conn| heard_in_full(conn, limit)).await?)
    }
}
