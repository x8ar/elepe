//! Where the shelf and the listening history live on disk.

use std::io;
use std::path::Path;
use std::sync::Arc;

use elepe_core::ports::{ListenLog, ListenerData, PlayLog, QuotaPauseRepo, ShelfRepo};
use elepe_store::{
    Database, OpenError, OpenFailure, SqliteListenLog, SqliteListenerData, SqlitePlayLog,
    SqliteQuotaPauses, SqliteShelf,
};

use crate::database_key::{self, KeyStore};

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
    /// All of it but the pauses, to be deleted, with the copies.
    pub data: Arc<dyn ListenerData>,
}

/// Opens the database under `dir` with the key in `keys`. When it cannot be opened it gives the case,
/// after writing it to the log, and the start must not go on.
pub fn open(dir: &Path, keys: &dyn KeyStore) -> Result<Storage, OpenFailure> {
    let db = open_database(dir, keys).map_err(|error| {
        tracing::error!(
            code = error.failure().code(),
            kind = error.kind(),
            "the database could not be opened"
        );
        error.failure()
    })?;
    Ok(Storage {
        shelf: Arc::new(SqliteShelf::new(db.clone())),
        listens: Arc::new(SqliteListenLog::new(db.clone())),
        plays: Arc::new(SqlitePlayLog::new(db.clone())),
        pauses: Arc::new(SqliteQuotaPauses::new(db.clone())),
        data: Arc::new(SqliteListenerData::new(db, &dir.join(DATABASE_FILE))),
    })
}

/// Whether another program holds the file: Windows' sharing and lock
/// violations. The same numbers mean other things elsewhere.
pub(crate) fn in_use(error: &io::Error) -> bool {
    cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33))
}

/// The word the log gets for an I/O error: `InUse` when another program holds
/// the file, otherwise the name of its kind. Its text can hold a path.
pub(crate) fn io_code(error: &io::Error) -> String {
    if in_use(error) {
        return "InUse".to_owned();
    }
    format!("{:?}", error.kind())
}

fn open_database(dir: &Path, keys: &dyn KeyStore) -> Result<Database, OpenError> {
    std::fs::create_dir_all(dir).map_err(|error| OpenError::from_folder(&error))?;
    let file = dir.join(DATABASE_FILE);
    let exists = Database::needs_key(&file)?;
    Database::open(&file, &database_key::find_or_make(keys, exists)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database_key::MemoryKeyStore;
    use elepe_core::model::{Album, Track, UtcMillis};
    use elepe_core::ports::{
        AlbumListenStatus, HeardAlbum, PlayRecord, PlaySource, QuotaPause, RequestKind,
    };

    /// A store with the same key every time, as the one of the system.
    fn keys() -> MemoryKeyStore {
        MemoryKeyStore::with(7)
    }

    /// The storage of a folder that can be used.
    fn opened(dir: &Path) -> Storage {
        open(dir, &keys()).unwrap_or_else(|failure| panic!("{failure:?}"))
    }

    /// A folder name that stands for the listener's user name.
    const PLANTED: &str = "planted name";

    fn assert_holds_no_path(error: &OpenError) {
        for word in [error.failure().code(), error.kind()] {
            assert!(!word.is_empty() && word.len() <= 32, "{word}");
            assert!(word.chars().all(|c| c.is_ascii_alphabetic()), "{word}");
        }
    }

    #[test]
    fn a_folder_that_cannot_be_created_gives_its_case_with_no_path() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join(PLANTED);
        std::fs::write(&blocker, "x").unwrap();
        let folder = blocker.join("elepe");
        let expected = io_code(&std::fs::create_dir_all(&folder).unwrap_err());

        let error = open_database(&folder, &keys()).unwrap_err();

        assert_eq!(error.failure(), OpenFailure::Other);
        assert_eq!(error.kind(), expected);
        assert_holds_no_path(&error);
    }

    #[test]
    fn a_database_that_cannot_be_opened_gives_its_case_with_no_path() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join(PLANTED);
        // A folder where the database file should be.
        std::fs::create_dir_all(folder.join(DATABASE_FILE)).unwrap();

        let error = open_database(&folder, &keys()).unwrap_err();

        assert_eq!(error.failure(), OpenFailure::Other);
        assert_eq!(error.kind(), "IsADirectory");
        assert_holds_no_path(&error);
    }

    #[test]
    fn an_io_code_is_the_kind_and_never_the_text() {
        let error = io::Error::new(io::ErrorKind::PermissionDenied, PLANTED);

        assert_eq!(io_code(&error), "PermissionDenied");
    }

    /// Windows' sharing and lock violations. The same numbers mean other
    /// things elsewhere.
    #[test]
    fn a_file_another_program_holds_is_named_on_windows_only() {
        for number in [32, 33] {
            let error = io::Error::from_raw_os_error(number);
            let kind = format!("{:?}", error.kind());

            let expected = if cfg!(windows) { "InUse" } else { &kind };
            assert_eq!(io_code(&error), expected, "{number}");
        }
        let denied = io::Error::from_raw_os_error(5);
        assert_eq!(io_code(&denied), format!("{:?}", denied.kind()));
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

        opened(&data_dir).shelf.upsert(&[album()]).await.unwrap();
        let reopened = opened(&data_dir);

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
        let first = opened(dir.path()).plays;
        first.insert(&[play()]).await.unwrap();
        first.set_cursor(UtcMillis(5_000)).await.unwrap();

        let reopened = opened(dir.path()).plays;

        assert_eq!(reopened.recent(10).await.unwrap(), [play()]);
        assert_eq!(reopened.cursor().await.unwrap(), Some(UtcMillis(5_000)));
    }

    #[tokio::test]
    async fn the_albums_heard_in_full_survive_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let first = opened(dir.path()).listens;
        let listen = first.start_album("lp", UtcMillis(1_000)).await.unwrap();
        first
            .finish_album(listen, AlbumListenStatus::Complete, UtcMillis(2_000))
            .await
            .unwrap();

        let heard = opened(dir.path()).listens.heard_in_full(10).await.unwrap();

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
        opened(dir.path())
            .pauses
            .save("owner", &pause())
            .await
            .unwrap();

        let reopened = opened(dir.path()).pauses;

        assert_eq!(reopened.load("owner").await.unwrap(), [pause()]);
    }

    #[test]
    fn a_folder_that_cannot_be_created_gives_no_storage_but_the_case() {
        let dir = tempfile::tempdir().unwrap();
        // A file where the data directory should be makes creating it fail.
        let blocker = dir.path().join("not-a-directory");
        std::fs::write(&blocker, "x").unwrap();

        let failure = open(&blocker.join("elepe"), &keys()).err();

        assert_eq!(failure, Some(OpenFailure::Other));
    }

    #[test]
    fn a_database_that_cannot_be_opened_gives_no_storage_but_the_case() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(DATABASE_FILE), [0x5a; 4096]).unwrap();

        let failure = open(dir.path(), &keys()).err();

        assert_eq!(failure, Some(OpenFailure::Damaged));
    }

    /// What who comes from 1.0.0 brings by hand: no key was ever made for it.
    #[tokio::test]
    async fn a_database_with_no_encryption_gets_a_key_and_keeps_its_rows() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(DATABASE_FILE);
        rusqlite::Connection::open(&file)
            .unwrap()
            .execute_batch(include_str!(
                "../../crates/elepe-store/tests/fixtures/schema-3.sql"
            ))
            .unwrap();
        let first = MemoryKeyStore::default();

        for _ in 0..2 {
            let opened = open(dir.path(), &first).ok().unwrap();
            assert_ne!(opened.plays.recent(10).await.unwrap().len(), 0);
        }

        assert!(first.load().unwrap().is_some());
        assert!(Database::needs_key(&file).unwrap());
    }

    #[test]
    fn copies_with_no_database_get_no_other_key_either() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("backups")).unwrap();
        std::fs::write(
            dir.path()
                .join("backups")
                .join("elepe-schema-3-20270110T101500Z.db"),
            "x",
        )
        .unwrap();
        let empty = MemoryKeyStore::default();

        let failure = open(dir.path(), &empty).err();

        assert_eq!(failure, Some(OpenFailure::NoKey));
        assert_eq!(empty.load(), Ok(None));
    }

    /// A first start makes the key before the database, and a start with no key
    /// changes nothing beside a database, or the write log of one.
    #[test]
    fn a_database_whose_key_is_gone_stays_as_it_was_and_gets_no_other_key() {
        for name in [DATABASE_FILE, "elepe.db-wal"] {
            let dir = tempfile::tempdir().unwrap();
            let first = MemoryKeyStore::default();
            drop(open(dir.path(), &first).ok().unwrap());
            assert!(first.load().unwrap().is_some());
            let file = dir.path().join(name);
            if name != DATABASE_FILE {
                std::fs::rename(dir.path().join(DATABASE_FILE), &file).unwrap();
            }
            let bytes = std::fs::read(&file).unwrap();
            let empty = MemoryKeyStore::default();

            let failure = open(dir.path(), &empty).err();

            assert_eq!(failure, Some(OpenFailure::NoKey), "{name}");
            assert_eq!(empty.load(), Ok(None), "{name}");
            assert_eq!(std::fs::read(&file).unwrap(), bytes, "{name}");
            assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1, "{name}");
        }
    }
}
