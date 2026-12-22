//! Keeping the local shelf in step with the user's saved albums.

use std::collections::HashSet;

use crate::model::Album;
use crate::ports::{LibraryPort, PortResult, SavedAlbum, ShelfRepo};

/// What a sync changed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SyncReport {
    /// Albums on the shelf after the sync.
    pub total: usize,
    /// Albums that were not on the shelf before.
    pub added: usize,
    /// Albums that left the shelf because they are no longer saved.
    pub removed: usize,
    /// New albums left for the next refresh because their tracks could not be
    /// read.
    pub waiting: usize,
}

/// Brings `repo` in line with `library`: new albums are added, the title,
/// artists and cover of stored ones are updated, and albums that are no longer
/// saved are removed.
///
/// The tracks of a stored album are never read or replaced here: they belong to
/// the check at use, and the list still shows a track the listener hid. A new
/// album takes the tracks that came with the list; one that came without is
/// read on its own, and left for the next refresh if that read fails.
///
/// Each page is stored as it arrives, so a failure part-way (a throttled
/// request, a dropped connection) keeps the pages already stored. Albums are
/// removed only after the last page, so it removes nothing.
///
/// # Errors
///
/// The first error of a page or of the repository. Play history lives
/// elsewhere and is never affected.
pub async fn sync_shelf(library: &dyn LibraryPort, repo: &dyn ShelfRepo) -> PortResult<SyncReport> {
    let stored: HashSet<String> = repo.list().await?.into_iter().map(|a| a.id).collect();
    // Every id the list gave, a waiting one too: it is still saved.
    let mut saved: HashSet<String> = HashSet::new();
    let mut added = 0;
    let mut waiting = 0;
    let mut cursor = None;
    loop {
        let page = library.saved_albums(cursor).await?;
        let mut known = Vec::new();
        let mut new = Vec::new();
        for SavedAlbum { details, tracks } in page.items {
            // Pages can shift while the user saves albums; keep the first copy.
            if !saved.insert(details.id.clone()) {
                continue;
            }
            if stored.contains(&details.id) {
                known.push(details);
                continue;
            }
            let tracks = if let Some(tracks) = tracks {
                tracks
            } else if let Ok(tracks) = library.album_tracks(&details.id).await {
                tracks
            } else {
                // One album must not stop the others: it is read again next
                // time.
                waiting += 1;
                continue;
            };
            new.push(Album {
                id: details.id,
                uri: details.uri,
                title: details.title,
                artists: details.artists,
                image_url: details.image_url,
                tracks,
            });
        }
        repo.update_details(&known).await?;
        repo.upsert(&new).await?;
        added += new.len();
        match page.next_cursor {
            Some(next) => cursor = Some(next),
            None => break,
        }
    }

    let removed = stored.difference(&saved).count();
    let total = saved.len() - waiting;
    let keep: Vec<String> = saved.into_iter().collect();
    repo.retain_only(&keep).await?;

    Ok(SyncReport {
        total,
        added,
        removed,
        waiting,
    })
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use async_trait::async_trait;
    use futures::executor::block_on;

    use super::*;
    use crate::model::{Album, Track};
    use crate::ports::{Page, PortError, PortErrorKind, SavedAlbum};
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

    /// A library that records what the sync asks of it and what the shelf held
    /// at each page, and can fail a page or an album's tracks.
    struct Watched<'a> {
        inner: FakeLibrary,
        shelf: &'a InMemoryShelf,
        /// The cursor whose page is refused.
        refused_page: Option<&'static str>,
        /// The album whose tracks cannot be read.
        unreadable: Option<&'static str>,
        /// Albums whose tracks were asked for.
        reads: Mutex<Vec<String>>,
        /// The ids on the shelf each time a page was asked for.
        stored_at_each_page: Mutex<Vec<Vec<String>>>,
    }

    impl<'a> Watched<'a> {
        fn new(inner: FakeLibrary, shelf: &'a InMemoryShelf) -> Self {
            Self {
                inner,
                shelf,
                refused_page: None,
                unreadable: None,
                reads: Mutex::default(),
                stored_at_each_page: Mutex::default(),
            }
        }

        fn reads(&self) -> Vec<String> {
            self.reads.lock().unwrap().clone()
        }
    }

    #[async_trait]
    impl LibraryPort for Watched<'_> {
        async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
            let stored = self.shelf.list().await?.into_iter().map(|a| a.id);
            self.stored_at_each_page
                .lock()
                .unwrap()
                .push(stored.collect());
            if cursor.is_some() && cursor.as_deref() == self.refused_page {
                return Err(PortError::new(
                    PortErrorKind::RateLimited { retry_after: None },
                    "slow down",
                ));
            }
            self.inner.saved_albums(cursor).await
        }

        async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
            self.reads.lock().unwrap().push(album_id.to_owned());
            if self.unreadable == Some(album_id) {
                return Err(PortError::new(PortErrorKind::Network, "down"));
            }
            self.inner.album_tracks(album_id).await
        }
    }

    fn stored(shelf: &InMemoryShelf, id: &str) -> Album {
        block_on(shelf.get(id)).unwrap().unwrap()
    }

    /// `album` with a second track, as if nothing were hidden from it.
    fn with_two_tracks(mut album: Album) -> Album {
        let mut second = album.tracks[0].clone();
        second.uri.push_str("-2");
        album.tracks.push(second);
        album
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
                removed: 0,
                waiting: 0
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
                removed: 1,
                waiting: 0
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
                removed: 0,
                waiting: 0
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
    fn each_page_is_stored_as_it_arrives() {
        let shelf = InMemoryShelf::default();
        let inner = FakeLibrary::new(1)
            .with_album(album("a", "A"))
            .with_album(album("b", "B"))
            .with_album(album("c", "C"));
        let library = Watched::new(inner, &shelf);

        block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(
            *library.stored_at_each_page.lock().unwrap(),
            [vec![], vec!["a".to_owned()], vec!["a".into(), "b".into()]]
        );
    }

    #[test]
    fn a_failed_page_keeps_the_earlier_pages_and_removes_nothing() {
        let shelf = InMemoryShelf::default();
        block_on(shelf.upsert(&[album("cached", "Cached")])).unwrap();
        let inner = FakeLibrary::new(1)
            .with_album(album("x", "X"))
            .with_album(album("y", "Y"))
            .with_album(album("z", "Z"));
        let mut library = Watched::new(inner, &shelf);
        library.refused_page = Some("2");

        let error = block_on(sync_shelf(&library, &shelf)).unwrap_err();

        assert_eq!(error.kind, PortErrorKind::RateLimited { retry_after: None });
        assert_eq!(ids(&shelf), ["cached", "x", "y"]);
    }

    #[test]
    fn a_stored_album_is_not_read_and_keeps_its_tracks_while_its_details_change() {
        let shelf = InMemoryShelf::default();
        let before = album("a", "Old title");
        block_on(shelf.upsert(std::slice::from_ref(&before))).unwrap();
        let mut saved = with_two_tracks(album("a", "New title"));
        saved.artists = vec!["New artist".into()];
        saved.image_url = Some("https://img.example/new.jpg".into());
        let library = Watched::new(FakeLibrary::new(10).with_long_album(saved.clone()), &shelf);

        let report = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(library.reads(), Vec::<String>::new());
        let expected = Album {
            tracks: before.tracks,
            ..saved
        };
        assert_eq!(stored(&shelf, "a"), expected);
        assert_eq!((report.total, report.added), (1, 0));
    }

    #[test]
    fn a_refresh_does_not_bring_a_hidden_track_back() {
        let shelf = InMemoryShelf::default();
        // Checked at use: one track was left out of the stored album.
        block_on(shelf.upsert(&[album("a", "A")])).unwrap();
        // The inline list still shows it.
        let library = FakeLibrary::new(10).with_album(with_two_tracks(album("a", "A")));

        block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(stored(&shelf, "a"), album("a", "A"));
    }

    #[test]
    fn a_new_album_is_stored_with_the_tracks_of_the_list_without_a_read() {
        let shelf = InMemoryShelf::default();
        let new = with_two_tracks(album("a", "A"));
        let library = Watched::new(FakeLibrary::new(10).with_album(new.clone()), &shelf);

        block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(library.reads(), Vec::<String>::new());
        assert_eq!(stored(&shelf, "a"), new);
    }

    #[test]
    fn a_new_long_album_is_read_and_a_repeated_entry_is_read_once() {
        let shelf = InMemoryShelf::default();
        let long = with_two_tracks(album("long", "Long"));
        let inner = FakeLibrary::new(1)
            .with_long_album(long.clone())
            .with_long_album(long.clone());
        let library = Watched::new(inner, &shelf);

        let report = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(library.reads(), ["long"]);
        assert_eq!(stored(&shelf, "long"), long);
        assert_eq!((report.total, report.added), (1, 1));
    }

    #[test]
    fn a_new_long_album_that_cannot_be_read_waits_for_the_next_refresh() {
        let shelf = InMemoryShelf::default();
        block_on(shelf.upsert(&[album("gone", "Gone")])).unwrap();
        let inner = FakeLibrary::new(1)
            .with_long_album(album("long", "Long"))
            .with_album(album("short", "Short"));
        let mut library = Watched::new(inner, &shelf);
        library.unreadable = Some("long");

        let report = block_on(sync_shelf(&library, &shelf)).unwrap();

        // Not even part of it is on the shelf, and the rest went on.
        assert_eq!(ids(&shelf), ["short"]);
        assert_eq!(
            report,
            SyncReport {
                total: 1,
                added: 1,
                removed: 1,
                waiting: 1
            }
        );

        library.unreadable = None;
        let next = block_on(sync_shelf(&library, &shelf)).unwrap();

        assert_eq!(library.reads(), ["long", "long"]);
        assert_eq!(ids(&shelf), ["short", "long"]);
        assert_eq!((next.total, next.added, next.waiting), (2, 1, 0));
    }
}
