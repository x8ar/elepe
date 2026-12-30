//! The deletion of everything the listener left here.

use std::path::{Path, PathBuf};

use async_trait::async_trait;
use elepe_core::ports::{ListenerData, PortResult};
use rusqlite::Connection;

use crate::backup;
use crate::db::{Database, StoreError};
use crate::open::Patience;

#[cfg(test)]
mod tests;

/// Every table with something of the listener. The quota pauses share
/// `sync_cursors` with the cursor of the plays, and stay.
const ERASE: &str = "DELETE FROM side_listens;
                     DELETE FROM album_listens;
                     DELETE FROM plays;
                     DELETE FROM album_tracks;
                     DELETE FROM albums;
                     DELETE FROM sync_cursors WHERE name NOT GLOB 'quota_pause_*';";

/// [`ListenerData`] over the database file and the copies beside it.
#[derive(Debug, Clone)]
pub struct SqliteListenerData {
    db: Database,
    path: PathBuf,
}

impl SqliteListenerData {
    /// The data of `db`, which was opened from the file at `path`.
    pub fn new(db: Database, path: &Path) -> Self {
        Self {
            db,
            path: path.to_owned(),
        }
    }
}

/// Deletes the rows, and then what SQLite would leave of them in the file: a
/// deleted row stays readable in its free pages and in the write log.
fn erase(conn: &mut Connection) -> Result<(), StoreError> {
    let tx = conn.transaction()?;
    tx.execute_batch(ERASE)?;
    tx.commit()?;
    conn.execute_batch("VACUUM")?;
    let busy: i64 = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| row.get(0))?;
    if busy != 0 {
        return Err(StoreError::NotDeleted("the write log is in use".to_owned()));
    }
    Ok(())
}

#[async_trait]
impl ListenerData for SqliteListenerData {
    async fn erase(&self) -> PortResult<()> {
        let path = self.path.clone();
        Ok(self
            .db
            .run(move |conn| {
                // The copies first: one that is held leaves the shelf whole.
                backup::remove_all(&path, Patience::SHIPPED)
                    .map_err(|error| StoreError::NotDeleted(error.kind().to_string()))?;
                erase(conn)
            })
            .await?)
    }
}
