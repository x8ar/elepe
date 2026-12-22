//! The quota pauses that outlive a restart.
//!
//! One row of `sync_cursors` for each kind of request, so that no migration is
//! needed: a build without pauses reads its cursor by name and never sees
//! them. The value is `<from> <until> <owner>`.

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PortResult, QuotaPause, QuotaPauseRepo, RequestKind};
use rusqlite::{Connection, OptionalExtension, params};

use crate::db::{Database, StoreError};

/// The row of each kind.
const ROWS: [(RequestKind, &str); 4] = [
    (RequestKind::SavedAlbums, "quota_pause_saved_albums"),
    (RequestKind::AlbumTracks, "quota_pause_album_tracks"),
    (RequestKind::RecentPlays, "quota_pause_recent_plays"),
    (RequestKind::Account, "quota_pause_account"),
];

const SAVE: &str = "INSERT INTO sync_cursors (name, value, updated_at)
                    VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
                    ON CONFLICT (name) DO UPDATE SET
                        value = excluded.value,
                        updated_at = excluded.updated_at";

/// [`QuotaPauseRepo`] over SQLite.
#[derive(Debug, Clone)]
pub struct SqliteQuotaPauses {
    db: Database,
}

impl SqliteQuotaPauses {
    /// Wraps a migrated database.
    pub fn new(db: Database) -> Self {
        Self { db }
    }
}

const fn row_of(kind: RequestKind) -> &'static str {
    match kind {
        RequestKind::SavedAlbums => ROWS[0].1,
        RequestKind::AlbumTracks => ROWS[1].1,
        RequestKind::RecentPlays => ROWS[2].1,
        RequestKind::Account => ROWS[3].1,
    }
}

/// The pause in a stored value, or nothing when it cannot be read or belongs to
/// someone else.
fn pause_from(kind: RequestKind, value: &str, owner: &str) -> Option<QuotaPause> {
    let mut parts = value.split(' ');
    let from = UtcMillis::parse_rfc3339(parts.next()?)?;
    let until = UtcMillis::parse_rfc3339(parts.next()?)?;
    (parts.next()? == owner && parts.next().is_none()).then_some(QuotaPause { kind, from, until })
}

fn load(conn: &Connection, owner: &str) -> Result<Vec<QuotaPause>, StoreError> {
    let mut statement = conn.prepare("SELECT value FROM sync_cursors WHERE name = ?1")?;
    let mut pauses = Vec::new();
    for (kind, name) in ROWS {
        let value = statement
            .query_row([name], |row| row.get::<_, String>(0))
            .optional()?;
        pauses.extend(value.and_then(|value| pause_from(kind, &value, owner)));
    }
    Ok(pauses)
}

#[async_trait]
impl QuotaPauseRepo for SqliteQuotaPauses {
    async fn load(&self, owner: &str) -> PortResult<Vec<QuotaPause>> {
        let owner = owner.to_owned();
        Ok(self.db.run(move |conn| load(conn, &owner)).await?)
    }

    async fn save(&self, owner: &str, pause: &QuotaPause) -> PortResult<()> {
        let name = row_of(pause.kind);
        let value = format!(
            "{} {} {owner}",
            pause.from.to_rfc3339(),
            pause.until.to_rfc3339()
        );
        Ok(self
            .db
            .run(move |conn| {
                conn.execute(SAVE, params![name, value])?;
                Ok(())
            })
            .await?)
    }
}
