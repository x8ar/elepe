//! Keeping the local shelf in step with the user's saved albums.

use std::collections::HashSet;

use crate::model::Album;
use crate::ports::{LibraryPort, PortResult, ShelfRepo};

/// What a sync changed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SyncReport {
    /// Albums on the shelf after the sync.
    pub total: usize,
    /// Albums that were not on the shelf before.
    pub added: usize,
    /// Albums that left the shelf because they are no longer saved.
    pub removed: usize,
}

/// Brings `repo` in line with `library`: new albums are added, changed ones
/// updated, and albums that are no longer saved are removed.
///
/// Every page is fetched before the shelf is touched, so a failure part-way
/// (a throttled request, a dropped connection) leaves the cached shelf exactly
/// as it was. Calling it again with an unchanged library changes nothing.
///
/// # Errors
///
/// The first error of the library or the repository. Play history lives
/// elsewhere and is never affected.
pub async fn sync_shelf(library: &dyn LibraryPort, repo: &dyn ShelfRepo) -> PortResult<SyncReport> {
    let mut saved: Vec<Album> = Vec::new();
    let mut cursor = None;
    loop {
        let page = library.saved_albums(cursor).await?;
        for album in page.items {
            // Pages can shift while the user saves albums; keep the first copy.
            if !saved.iter().any(|a| a.id == album.id) {
                saved.push(album);
            }
        }
        match page.next_cursor {
            Some(next) => cursor = Some(next),
            None => break,
        }
    }

    let before: HashSet<String> = repo.list().await?.into_iter().map(|a| a.id).collect();
    let keep: Vec<String> = saved.iter().map(|a| a.id.clone()).collect();
    repo.upsert(&saved).await?;
    repo.retain_only(&keep).await?;

    Ok(SyncReport {
        total: saved.len(),
        added: keep.iter().filter(|id| !before.contains(*id)).count(),
        removed: before.iter().filter(|id| !keep.contains(id)).count(),
    })
}

#[cfg(test)]
mod tests {
    use async_trait::async_trait;
    use futures::executor::block_on;

    use super::*;
    use crate::model::{Album, Track};
    use crate::ports::{Page, PortError, PortErrorKind};
    use crate::testing::{FakeLibrary, InMemoryShelf};

    fn album(id: &str, title: &str) -> Album {
        Album {
            id: id.into(),
            uri: format!("spotify:album:{id}"),
            title: title.into(),
            artists: vec!["Artist".into()],
            image_url: None,
            tracks: vec![Track {
                uri: format!("spotify:track:{id}"),
                title: "T".into(),
                duration_ms: 1_000,
                disc_number: None,
            }],
        }
    }

    fn ids(shelf: &InMemoryShelf) -> Vec<String> {
        block_on(shelf.list())
            .unwrap()
            .into_iter()
            .map(|a| a.id)
            .collect()
    }

    /// Serves the first page, then fails, like a throttled second request.
    struct FailsOnSecondPage(FakeLibrary);

    #[async_trait]
    impl LibraryPort for FailsOnSecondPage {
        async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<Album>> {
            if cursor.is_some() {
                return Err(PortError::new(
                    PortErrorKind::RateLimited { retry_after: None },
                    "slow down",
                ));
            }
            self.0.saved_albums(None).await
        }

        async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
            self.0.album_tracks(album_id).await
        }
    }

    #[test]
    fn collects_every_page() {
        let library = FakeLibrary::new(2)
            .with_album(album("a", "A"))
            .with_album(album("b", "B"))
            .with_album(album("c", "C"))
            .with_album(album("d", "D"))
            .with_album(album("e", "E"));
        let shelf = InMemoryShelf::default();

        let report = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(ids(&shelf), ["a", "b", "c", "d", "e"]);
        assert_eq!(
            report,
            SyncReport {
                total: 5,
                added: 5,
                removed: 0
            }
        );
    }

    #[test]
    fn an_album_listed_twice_is_kept_once() {
        let library = FakeLibrary::new(1)
            .with_album(album("a", "A"))
            .with_album(album("b", "B"))
            .with_album(album("a", "A"));
        let shelf = InMemoryShelf::default();

        let report = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(ids(&shelf), ["a", "b"]);
        assert_eq!((report.total, report.added), (2, 2));
    }

    #[test]
    fn removes_albums_that_are_no_longer_saved() {
        let shelf = InMemoryShelf::default();
        block_on(shelf.upsert(&[album("gone", "Gone"), album("kept", "Kept")])).unwrap();
        let library = FakeLibrary::new(10)
            .with_album(album("kept", "Kept"))
            .with_album(album("new", "New"));

        let report = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(ids(&shelf), ["kept", "new"]);
        assert_eq!(
            report,
            SyncReport {
                total: 2,
                added: 1,
                removed: 1
            }
        );
    }

    #[test]
    fn an_empty_library_empties_the_shelf() {
        let shelf = InMemoryShelf::default();
        block_on(shelf.upsert(&[album("a", "A")])).unwrap();

        let report = block_on(sync_shelf(&FakeLibrary::new(10), &shelf)).unwrap();

        assert_eq!(ids(&shelf), Vec::<String>::new());
        assert_eq!(report.removed, 1);
    }

    #[test]
    fn syncing_twice_changes_nothing_the_second_time() {
        let library = FakeLibrary::new(10)
            .with_album(album("a", "A"))
            .with_album(album("b", "B"));
        let shelf = InMemoryShelf::default();
        block_on(sync_shelf(&library, &shelf)).unwrap();

        let second = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(ids(&shelf), ["a", "b"]);
        assert_eq!(
            second,
            SyncReport {
                total: 2,
                added: 0,
                removed: 0
            }
        );
    }

    #[test]
    fn updates_albums_whose_details_changed() {
        let shelf = InMemoryShelf::default();
        block_on(shelf.upsert(&[album("a", "Old title")])).unwrap();
        let library = FakeLibrary::new(10).with_album(album("a", "New title"));

        block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(
            block_on(shelf.get("a")).unwrap().unwrap().title,
            "New title"
        );
    }

    #[test]
    fn a_failed_page_leaves_the_cached_shelf_untouched() {
        let shelf = InMemoryShelf::default();
        block_on(shelf.upsert(&[album("cached", "Cached")])).unwrap();
        let library = FailsOnSecondPage(
            FakeLibrary::new(1)
                .with_album(album("x", "X"))
                .with_album(album("y", "Y")),
        );

        let error = block_on(sync_shelf(&library, &shelf)).unwrap_err();

        assert_eq!(error.kind, PortErrorKind::RateLimited { retry_after: None });
        assert_eq!(ids(&shelf), ["cached"]);
    }
}
