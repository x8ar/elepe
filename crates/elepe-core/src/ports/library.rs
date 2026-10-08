//! The user's saved albums, as exposed by the streaming provider.

use async_trait::async_trait;

use super::PortResult;
use crate::model::{Album, Track};

/// One page of results with an opaque continuation cursor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page<T> {
    /// Items of this page.
    pub items: Vec<T>,
    /// Cursor for the next page, `None` on the last one.
    pub next_cursor: Option<String>,
}

/// An album as listed on the shelf, without its tracks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AlbumSummary {
    /// Provider identifier.
    pub id: String,
    /// Provider URI.
    pub uri: String,
    /// Display title.
    pub title: String,
    /// Credited artists.
    pub artists: Vec<String>,
    /// Number of tracks.
    pub total_tracks: u32,
    /// Cover image URL, when available.
    pub image_url: Option<String>,
}

/// Reads the user's saved albums.
#[async_trait]
pub trait LibraryPort: Send + Sync {
    /// Lists saved albums with their complete track lists, one page at a
    /// time. Providers that return tracks separately are completed by the
    /// adapter, so a page never carries a partial album.
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<Album>>;

    /// Lists an album's tracks in play order.
    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>>;
}
