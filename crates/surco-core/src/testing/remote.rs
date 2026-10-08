//! Fakes of the read-only provider ports and the session.

use std::collections::HashMap;
use std::sync::Mutex;

use async_trait::async_trait;

use super::lock;
use crate::model::{Track, UtcMillis};
use crate::ports::{
    AlbumSummary, LibraryPort, Page, PlayRecord, PortError, PortErrorKind, PortResult,
    RecentPlaysPort, SessionPort, SessionStatus,
};

/// [`LibraryPort`] serving a fixed list of albums in pages.
///
/// The cursor is the decimal offset of the next item.
#[derive(Debug, Default)]
pub struct FakeLibrary {
    albums: Vec<AlbumSummary>,
    tracks: HashMap<String, Vec<Track>>,
    page_size: usize,
}

impl FakeLibrary {
    /// Creates a library with the given page size (at least 1).
    pub fn new(page_size: usize) -> Self {
        Self {
            page_size: page_size.max(1),
            ..Self::default()
        }
    }

    /// Adds an album with its tracks.
    #[must_use]
    pub fn with_album(mut self, summary: AlbumSummary, tracks: Vec<Track>) -> Self {
        self.tracks.insert(summary.id.clone(), tracks);
        self.albums.push(summary);
        self
    }
}

#[async_trait]
impl LibraryPort for FakeLibrary {
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<AlbumSummary>> {
        let start = match cursor {
            None => 0,
            Some(raw) => raw
                .parse::<usize>()
                .map_err(|_| PortError::new(PortErrorKind::Unexpected, "invalid cursor"))?,
        };
        let end = start.saturating_add(self.page_size).min(self.albums.len());
        let items = self.albums.get(start..end).unwrap_or_default().to_vec();
        let next_cursor = (end < self.albums.len()).then(|| end.to_string());
        Ok(Page { items, next_cursor })
    }

    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
        self.tracks
            .get(album_id)
            .cloned()
            .ok_or_else(|| PortError::new(PortErrorKind::NotFound, "unknown album"))
    }
}

/// [`RecentPlaysPort`] returning the plays strictly after the cursor.
#[derive(Debug, Default)]
pub struct FakeRecentPlays {
    plays: Vec<PlayRecord>,
}

impl FakeRecentPlays {
    /// Creates the fake with the plays the "provider" knows about.
    pub fn new(plays: Vec<PlayRecord>) -> Self {
        Self { plays }
    }
}

#[async_trait]
impl RecentPlaysPort for FakeRecentPlays {
    async fn recently_played(&self, after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
        Ok(self
            .plays
            .iter()
            .filter(|p| after.is_none_or(|a| p.played_at > a))
            .cloned()
            .collect())
    }
}

/// [`SessionPort`] whose login always succeeds.
#[derive(Debug)]
pub struct FakeSession {
    status: Mutex<SessionStatus>,
}

impl FakeSession {
    /// Starts logged out.
    pub fn logged_out() -> Self {
        Self {
            status: Mutex::new(SessionStatus::LoggedOut),
        }
    }

    /// Starts logged in.
    pub fn logged_in() -> Self {
        Self {
            status: Mutex::new(SessionStatus::LoggedIn),
        }
    }
}

#[async_trait]
impl SessionPort for FakeSession {
    async fn status(&self) -> PortResult<SessionStatus> {
        Ok(*lock(&self.status))
    }

    async fn login(&self) -> PortResult<()> {
        *lock(&self.status) = SessionStatus::LoggedIn;
        Ok(())
    }

    async fn logout(&self) -> PortResult<()> {
        *lock(&self.status) = SessionStatus::LoggedOut;
        Ok(())
    }
}
