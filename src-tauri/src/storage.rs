//! Where the shelf lives on disk.

use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::Album;
use elepe_core::ports::{AlbumSummary, PortError, PortErrorKind, PortResult, ShelfRepo};
use elepe_store::{Database, SqliteShelf};

/// The database file inside the app data directory.
pub const DATABASE_FILE: &str = "elepe.db";

/// Opens the shelf database under `dir`. When it cannot be opened the app
/// still starts: every shelf command then reports the typed storage error.
pub fn open_shelf(dir: &Path) -> Arc<dyn ShelfRepo> {
    match open(dir) {
        Ok(db) => Arc::new(SqliteShelf::new(db)),
        Err(reason) => {
            tracing::error!(%reason, "the shelf database could not be opened");
            Arc::new(UnavailableShelf)
        }
    }
}

fn open(dir: &Path) -> Result<Database, String> {
    std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    Database::open(&dir.join(DATABASE_FILE)).map_err(|error| error.to_string())
}

/// A shelf that fails every call, used when the database cannot be opened.
struct UnavailableShelf;

impl UnavailableShelf {
    fn error() -> PortError {
        PortError::new(PortErrorKind::Storage, "the shelf database is unavailable")
    }
}

#[async_trait]
impl ShelfRepo for UnavailableShelf {
    async fn list(&self) -> PortResult<Vec<AlbumSummary>> {
        Err(Self::error())
    }

    async fn get(&self, _album_id: &str) -> PortResult<Option<Album>> {
        Err(Self::error())
    }

    async fn upsert(&self, _albums: &[Album]) -> PortResult<()> {
        Err(Self::error())
    }

    async fn retain_only(&self, _keep: &[String]) -> PortResult<()> {
        Err(Self::error())
    }
}

#[cfg(test)]
mod tests {
    use elepe_core::model::Track;

    use super::*;

    fn album() -> Album {
        Album {
            id: "a".into(),
            uri: "spotify:album:a".into(),
            title: "Alpha".into(),
            artists: vec!["Artist".into()],
            image_url: None,
            tracks: vec![Track {
                uri: "spotify:track:1".into(),
                title: "One".into(),
                duration_ms: 1_000,
            }],
        }
    }

    #[tokio::test]
    async fn the_shelf_is_stored_in_a_file_that_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        // The app data directory may not exist yet on a first run.
        let data_dir = dir.path().join("fresh").join("elepe");

        open_shelf(&data_dir).upsert(&[album()]).await.unwrap();
        let reopened = open_shelf(&data_dir);

        assert_eq!(reopened.get("a").await.unwrap(), Some(album()));
        assert!(data_dir.join(DATABASE_FILE).is_file());
    }

    #[tokio::test]
    async fn an_unusable_location_reports_storage_errors_instead_of_stopping_the_app() {
        let dir = tempfile::tempdir().unwrap();
        // A file where the data directory should be makes creating it fail.
        let blocker = dir.path().join("not-a-directory");
        std::fs::write(&blocker, "x").unwrap();

        let shelf = open_shelf(&blocker.join("elepe"));

        for error in [
            shelf.list().await.unwrap_err(),
            shelf.get("a").await.unwrap_err(),
            shelf.upsert(&[album()]).await.unwrap_err(),
            shelf.retain_only(&[]).await.unwrap_err(),
        ] {
            assert_eq!(error.kind, PortErrorKind::Storage);
        }
    }
}
