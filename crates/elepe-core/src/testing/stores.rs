//! In-memory persistence fakes.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use async_trait::async_trait;

use super::lock;
use crate::model::{Album, Track, UtcMillis};
use crate::ports::{
    AlbumDetails, AlbumListenStatus, AlbumSummary, HeardAlbum, ListenId, ListenLog, ListenerData,
    PlayLog, PlayRecord, PortError, PortErrorKind, PortResult, QuotaPause, QuotaPauseRepo,
    RequestKind, ShelfRepo, SideListen,
};

/// [`ListenerData`] that counts its erasures, or refuses them.
#[derive(Debug, Default)]
pub struct FakeListenerData {
    erased: AtomicUsize,
    failing: AtomicBool,
}

impl FakeListenerData {
    /// How many times it was erased.
    pub fn erased(&self) -> usize {
        self.erased.load(Ordering::SeqCst)
    }

    /// Makes the next erasures fail, or work again.
    pub fn fail(&self, failing: bool) {
        self.failing.store(failing, Ordering::SeqCst);
    }
}

#[async_trait]
impl ListenerData for FakeListenerData {
    async fn erase(&self) -> PortResult<()> {
        if self.failing.load(Ordering::SeqCst) {
            return Err(PortError::new(PortErrorKind::Storage, "held"));
        }
        self.erased.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

/// [`ShelfRepo`] keeping albums in insertion order.
#[derive(Debug, Default)]
pub struct InMemoryShelf {
    albums: Mutex<Vec<Album>>,
}

#[async_trait]
impl ShelfRepo for InMemoryShelf {
    async fn list(&self) -> PortResult<Vec<AlbumSummary>> {
        Ok(lock(&self.albums)
            .iter()
            .map(|a| AlbumSummary {
                id: a.id.clone(),
                uri: a.uri.clone(),
                title: a.title.clone(),
                artists: a.artists.clone(),
                total_tracks: u32::try_from(a.tracks.len()).unwrap_or(u32::MAX),
                image_url: a.image_url.clone(),
            })
            .collect())
    }

    async fn get(&self, album_id: &str) -> PortResult<Option<Album>> {
        Ok(lock(&self.albums)
            .iter()
            .find(|a| a.id == album_id)
            .cloned())
    }

    async fn upsert(&self, albums: &[Album]) -> PortResult<()> {
        let mut stored = lock(&self.albums);
        for album in albums {
            match stored.iter_mut().find(|a| a.id == album.id) {
                Some(existing) => *existing = album.clone(),
                None => stored.push(album.clone()),
            }
        }
        Ok(())
    }

    async fn update_details(&self, albums: &[AlbumDetails]) -> PortResult<()> {
        let mut stored = lock(&self.albums);
        for details in albums {
            if let Some(album) = stored.iter_mut().find(|a| a.id == details.id) {
                album.title.clone_from(&details.title);
                album.artists.clone_from(&details.artists);
                album.image_url.clone_from(&details.image_url);
            }
        }
        Ok(())
    }

    async fn replace_tracks(&self, album_id: &str, tracks: &[Track]) -> PortResult<bool> {
        let mut stored = lock(&self.albums);
        let Some(album) = stored.iter_mut().find(|a| a.id == album_id) else {
            return Ok(false);
        };
        album.tracks = tracks.to_vec();
        Ok(true)
    }

    async fn retain_only(&self, keep: &[String]) -> PortResult<()> {
        lock(&self.albums).retain(|a| keep.contains(&a.id));
        Ok(())
    }
}

#[derive(Debug, Default)]
struct PlayState {
    plays: Vec<PlayRecord>,
    seen: HashSet<(String, UtcMillis)>,
    cursor: Option<UtcMillis>,
}

/// [`PlayLog`] that ignores duplicate `(track_uri, played_at)` pairs.
#[derive(Debug, Default)]
pub struct InMemoryPlayLog {
    state: Mutex<PlayState>,
}

#[async_trait]
impl PlayLog for InMemoryPlayLog {
    async fn insert(&self, plays: &[PlayRecord]) -> PortResult<usize> {
        let mut state = lock(&self.state);
        let mut inserted = 0;
        for play in plays {
            if state.seen.insert((play.track_uri.clone(), play.played_at)) {
                state.plays.push(play.clone());
                inserted += 1;
            }
        }
        Ok(inserted)
    }

    async fn recent(&self, limit: usize) -> PortResult<Vec<PlayRecord>> {
        let mut plays = lock(&self.state).plays.clone();
        plays.sort_by_key(|p| std::cmp::Reverse(p.played_at));
        plays.truncate(limit);
        Ok(plays)
    }

    async fn cursor(&self) -> PortResult<Option<UtcMillis>> {
        Ok(lock(&self.state).cursor)
    }

    async fn set_cursor(&self, cursor: UtcMillis) -> PortResult<()> {
        lock(&self.state).cursor = Some(cursor);
        Ok(())
    }
}

/// An album listen as stored by [`InMemoryListenLog`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredListen {
    /// Album that was listened to.
    pub album_id: String,
    /// When the listen began.
    pub started_at: UtcMillis,
    /// Current status.
    pub status: AlbumListenStatus,
    /// When the listen was completed, if it was.
    pub completed_at: Option<UtcMillis>,
    /// Finished sides, in order.
    pub sides: Vec<SideListen>,
}

/// [`ListenLog`] keeping listens in memory.
#[derive(Debug, Default)]
pub struct InMemoryListenLog {
    listens: Mutex<Vec<StoredListen>>,
}

impl InMemoryListenLog {
    /// Snapshot of every listen, for assertions.
    pub fn listens(&self) -> Vec<StoredListen> {
        lock(&self.listens).clone()
    }
}

fn unknown_listen() -> PortError {
    PortError::new(PortErrorKind::NotFound, "unknown listen")
}

fn index_of(id: ListenId) -> Option<usize> {
    usize::try_from(id.0).ok()
}

#[async_trait]
impl ListenLog for InMemoryListenLog {
    async fn start_album(&self, album_id: &str, at: UtcMillis) -> PortResult<ListenId> {
        let mut listens = lock(&self.listens);
        listens.push(StoredListen {
            album_id: album_id.to_owned(),
            started_at: at,
            status: AlbumListenStatus::InProgress,
            completed_at: None,
            sides: Vec::new(),
        });
        Ok(ListenId(
            i64::try_from(listens.len() - 1).unwrap_or(i64::MAX),
        ))
    }

    async fn record_side(&self, listen: ListenId, side: SideListen) -> PortResult<()> {
        let mut listens = lock(&self.listens);
        let stored = index_of(listen)
            .and_then(|i| listens.get_mut(i))
            .ok_or_else(unknown_listen)?;
        stored.sides.push(side);
        Ok(())
    }

    async fn finish_album(
        &self,
        listen: ListenId,
        status: AlbumListenStatus,
        at: UtcMillis,
    ) -> PortResult<()> {
        let mut listens = lock(&self.listens);
        let stored = index_of(listen)
            .and_then(|i| listens.get_mut(i))
            .ok_or_else(unknown_listen)?;
        stored.status = status;
        stored.completed_at = (status == AlbumListenStatus::Complete).then_some(at);
        Ok(())
    }

    async fn heard_in_full(&self, limit: usize) -> PortResult<Vec<HeardAlbum>> {
        let mut heard: Vec<HeardAlbum> = lock(&self.listens)
            .iter()
            .filter_map(|listen| {
                Some(HeardAlbum {
                    album_id: listen.album_id.clone(),
                    completed_at: listen.completed_at?,
                })
            })
            .collect();
        heard.sort_by_key(|album| std::cmp::Reverse(album.completed_at));
        heard.truncate(limit);
        Ok(heard)
    }
}

/// [`QuotaPauseRepo`] keeping one pause for each kind, which counts its loads
/// and can be made to fail.
#[derive(Debug, Default)]
pub struct InMemoryQuotaPauses {
    rows: Mutex<HashMap<RequestKind, (String, QuotaPause)>>,
    loads: AtomicUsize,
    failing: bool,
}

impl InMemoryQuotaPauses {
    /// A repository whose every call fails.
    pub fn failing() -> Self {
        Self {
            failing: true,
            ..Self::default()
        }
    }

    /// How many times the pauses were asked for.
    pub fn loads(&self) -> usize {
        self.loads.load(Ordering::SeqCst)
    }

    /// Every saved pause with its owner, in the order their ends come.
    pub fn saved(&self) -> Vec<(String, QuotaPause)> {
        let mut saved: Vec<_> = lock(&self.rows).values().cloned().collect();
        saved.sort_by_key(|(_, pause)| pause.until);
        saved
    }

    fn check(&self) -> PortResult<()> {
        if self.failing {
            return Err(PortError::new(PortErrorKind::Storage, "scripted failure"));
        }
        Ok(())
    }
}

#[async_trait]
impl QuotaPauseRepo for InMemoryQuotaPauses {
    async fn load(&self, owner: &str) -> PortResult<Vec<QuotaPause>> {
        self.loads.fetch_add(1, Ordering::SeqCst);
        self.check()?;
        Ok(lock(&self.rows)
            .values()
            .filter(|(of, _)| of == owner)
            .map(|(_, pause)| *pause)
            .collect())
    }

    async fn save(&self, owner: &str, pause: &QuotaPause) -> PortResult<()> {
        self.check()?;
        lock(&self.rows).insert(pause.kind, (owner.to_owned(), *pause));
        Ok(())
    }
}
