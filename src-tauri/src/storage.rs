//! Where the shelf and the listening history live on disk.

use std::io;
use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::ports::{
    AlbumDetails, AlbumListenStatus, AlbumSummary, HeardAlbum, ListenId, ListenLog, PlayLog,
    PlayRecord, PortError, PortErrorKind, PortResult, QuotaPause, QuotaPauseRepo, ShelfRepo,
    SideListen,
};
use elepe_store::{Database, SqliteListenLog, SqlitePlayLog, SqliteQuotaPauses, SqliteShelf};

/// The database file inside the listener's folder (see
/// [`crate::identity::data_dir`]).
pub const DATABASE_FILE: &str = "elepe.db";

/// What the app keeps on disk, behind its ports.
pub struct Storage {
    /// The shelf cache.
    pub shelf: Arc<dyn ShelfRepo>,
    /// The log of album listens and their sides.
    pub listens: Arc<dyn ListenLog>,
    /// The copy of Spotify's recently-played, with its sync cursor.
    pub plays: Arc<dyn PlayLog>,
    /// The quota pauses that outlive a restart.
    pub pauses: Arc<dyn QuotaPauseRepo>,
}

/// Opens the database under `dir`. When it cannot be opened the app still
/// starts: every call then reports the typed storage error.
pub fn open(dir: &Path) -> Storage {
    match open_database(dir) {
        Ok(db) => Storage {
            shelf: Arc::new(SqliteShelf::new(db.clone())),
            listens: Arc::new(SqliteListenLog::new(db.clone())),
            plays: Arc::new(SqlitePlayLog::new(db.clone())),
            pauses: Arc::new(SqliteQuotaPauses::new(db)),
        },
        Err(error) => {
            tracing::error!(
                code = error.code().as_str(),
                "the database could not be opened"
            );
            Storage {
                shelf: Arc::new(UnavailableShelf),
                listens: Arc::new(UnavailableListens),
                plays: Arc::new(UnavailablePlays),
                pauses: Arc::new(UnavailablePauses),
            }
        }
    }
}

/// Why the database could not be opened. Its text is never logged, because it
/// holds the path of the file; [`OpenError::code`] is.
#[derive(Debug)]
enum OpenError {
    /// The folder could not be created.
    Folder(io::Error),
    /// The database file could not be opened or brought up to date.
    Database(elepe_store::OpenError),
}

impl OpenError {
    fn code(&self) -> String {
        match self {
            Self::Folder(error) => io_code(error),
            Self::Database(error) => error.failure().code().to_owned(),
        }
    }
}

/// The word the log gets for an I/O error: the name of its kind. Its text can
/// hold a path.
pub(crate) fn io_code(error: &io::Error) -> String {
    format!("{:?}", error.kind())
}

fn open_database(dir: &Path) -> Result<Database, OpenError> {
    std::fs::create_dir_all(dir).map_err(OpenError::Folder)?;
    Database::open(&dir.join(DATABASE_FILE)).map_err(OpenError::Database)
}

fn unavailable() -> PortError {
    PortError::new(PortErrorKind::Storage, "the database is unavailable")
}

/// A shelf that fails every call, used when the database cannot be opened.
struct UnavailableShelf;

impl UnavailableShelf {
    fn error() -> PortError {
        unavailable()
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

    async fn update_details(&self, _albums: &[AlbumDetails]) -> PortResult<()> {
        Err(Self::error())
    }

    async fn replace_tracks(&self, _album_id: &str, _tracks: &[Track]) -> PortResult<bool> {
        Err(Self::error())
    }

    async fn retain_only(&self, _keep: &[String]) -> PortResult<()> {
        Err(Self::error())
    }
}

/// A listen log that fails every call, used when the database cannot be
/// opened.
struct UnavailableListens;

#[async_trait]
impl ListenLog for UnavailableListens {
    async fn start_album(&self, _album_id: &str, _at: UtcMillis) -> PortResult<ListenId> {
        Err(unavailable())
    }

    async fn record_side(&self, _listen: ListenId, _side: SideListen) -> PortResult<()> {
        Err(unavailable())
    }

    async fn finish_album(
        &self,
        _listen: ListenId,
        _status: AlbumListenStatus,
        _at: UtcMillis,
    ) -> PortResult<()> {
        Err(unavailable())
    }

    async fn heard_in_full(&self, _limit: usize) -> PortResult<Vec<HeardAlbum>> {
        Err(unavailable())
    }
}

/// A play log that fails every call, used when the database cannot be
/// opened.
struct UnavailablePlays;

#[async_trait]
impl PlayLog for UnavailablePlays {
    async fn insert(&self, _plays: &[PlayRecord]) -> PortResult<usize> {
        Err(unavailable())
    }

    async fn recent(&self, _limit: usize) -> PortResult<Vec<PlayRecord>> {
        Err(unavailable())
    }

    async fn cursor(&self) -> PortResult<Option<UtcMillis>> {
        Err(unavailable())
    }

    async fn set_cursor(&self, _cursor: UtcMillis) -> PortResult<()> {
        Err(unavailable())
    }
}

/// A store of quota pauses that fails every call, used when the database cannot
/// be opened.
struct UnavailablePauses;

#[async_trait]
impl QuotaPauseRepo for UnavailablePauses {
    async fn load(&self, _owner: &str) -> PortResult<Vec<QuotaPause>> {
        Err(unavailable())
    }

    async fn save(&self, _owner: &str, _pause: &QuotaPause) -> PortResult<()> {
        Err(unavailable())
    }
}

#[cfg(test)]
mod tests {
    use elepe_core::model::Track;
    use elepe_core::ports::{PlaySource, RequestKind};

    use super::*;

    /// A folder name that stands for the listener's user name.
    const PLANTED: &str = "planted name";

    fn assert_holds_no_path(code: &str) {
        assert_ne!(code, "");
        assert!(code.len() <= 32, "{code}");
        assert!(code.chars().all(|c| c.is_ascii_alphabetic()), "{code}");
    }

    #[test]
    fn a_folder_that_cannot_be_created_is_a_typed_error_with_no_path() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join(PLANTED);
        std::fs::write(&blocker, "x").unwrap();
        let folder = blocker.join("elepe");
        let expected = io_code(&std::fs::create_dir_all(&folder).unwrap_err());

        let error = open_database(&folder).unwrap_err();

        assert!(matches!(error, OpenError::Folder(_)), "{error:?}");
        assert_eq!(error.code(), expected);
        assert_holds_no_path(&error.code());
    }

    #[test]
    fn a_database_that_cannot_be_opened_is_a_typed_error_with_no_path() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join(PLANTED);
        // A folder where the database file should be.
        std::fs::create_dir_all(folder.join(DATABASE_FILE)).unwrap();

        let error = open_database(&folder).unwrap_err();

        assert!(matches!(error, OpenError::Database(_)), "{error:?}");
        assert_eq!(error.code(), "Other");
        assert_holds_no_path(&error.code());
    }

    #[test]
    fn an_io_code_is_the_kind_and_never_the_text() {
        let error = io::Error::new(io::ErrorKind::PermissionDenied, PLANTED);

        assert_eq!(io_code(&error), "PermissionDenied");
    }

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
                disc_number: None,
            }],
        }
    }

    #[tokio::test]
    async fn the_shelf_is_stored_in_a_file_that_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        // The app data directory may not exist yet on a first run.
        let data_dir = dir.path().join("fresh").join("elepe");

        open(&data_dir).shelf.upsert(&[album()]).await.unwrap();
        let reopened = open(&data_dir);

        assert_eq!(reopened.shelf.get("a").await.unwrap(), Some(album()));
        assert!(data_dir.join(DATABASE_FILE).is_file());
    }

    fn play() -> PlayRecord {
        PlayRecord {
            track_uri: "spotify:track:1".into(),
            title: "One".into(),
            artists: vec!["Artist".into()],
            played_at: UtcMillis(5_000),
            context_uri: None,
            source: PlaySource::RecentlyPlayed,
        }
    }

    #[tokio::test]
    async fn the_play_history_and_its_cursor_survive_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let first = open(dir.path()).plays;
        first.insert(&[play()]).await.unwrap();
        first.set_cursor(UtcMillis(5_000)).await.unwrap();

        let reopened = open(dir.path()).plays;

        assert_eq!(reopened.recent(10).await.unwrap(), [play()]);
        assert_eq!(reopened.cursor().await.unwrap(), Some(UtcMillis(5_000)));
    }

    #[tokio::test]
    async fn the_albums_heard_in_full_survive_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let first = open(dir.path()).listens;
        let listen = first.start_album("lp", UtcMillis(1_000)).await.unwrap();
        first
            .finish_album(listen, AlbumListenStatus::Complete, UtcMillis(2_000))
            .await
            .unwrap();

        let heard = open(dir.path()).listens.heard_in_full(10).await.unwrap();

        assert_eq!(
            heard,
            [HeardAlbum {
                album_id: "lp".into(),
                completed_at: UtcMillis(2_000),
            }]
        );
    }

    fn pause() -> QuotaPause {
        QuotaPause {
            kind: RequestKind::SavedAlbums,
            from: UtcMillis(1_000),
            until: UtcMillis(2_000),
        }
    }

    #[tokio::test]
    async fn a_quota_pause_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        open(dir.path())
            .pauses
            .save("owner", &pause())
            .await
            .unwrap();

        let reopened = open(dir.path()).pauses;

        assert_eq!(reopened.load("owner").await.unwrap(), [pause()]);
    }

    #[tokio::test]
    async fn an_unusable_location_reports_storage_errors_instead_of_stopping_the_app() {
        let dir = tempfile::tempdir().unwrap();
        // A file where the data directory should be makes creating it fail.
        let blocker = dir.path().join("not-a-directory");
        std::fs::write(&blocker, "x").unwrap();

        let Storage {
            shelf,
            listens,
            plays,
            pauses,
        } = open(&blocker.join("elepe"));

        for error in [
            shelf.list().await.unwrap_err(),
            shelf.get("a").await.unwrap_err(),
            shelf.upsert(&[album()]).await.unwrap_err(),
            shelf.retain_only(&[]).await.unwrap_err(),
        ] {
            assert_eq!(error.kind, PortErrorKind::Storage);
        }
        for error in [
            listens.start_album("a", UtcMillis(0)).await.unwrap_err(),
            listens.heard_in_full(10).await.unwrap_err(),
            plays.insert(&[play()]).await.unwrap_err(),
            plays.recent(10).await.unwrap_err(),
            plays.cursor().await.unwrap_err(),
            plays.set_cursor(UtcMillis(0)).await.unwrap_err(),
            pauses.load("owner").await.unwrap_err(),
            pauses.save("owner", &pause()).await.unwrap_err(),
        ] {
            assert_eq!(error.kind, PortErrorKind::Storage);
        }
    }
}
