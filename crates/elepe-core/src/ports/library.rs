//! The user's saved albums, as exposed by the streaming provider.

use async_trait::async_trait;

use super::PortResult;
use crate::model::Track;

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
    /// Number of tracks the listener can play, as in [`LibraryPort::album_tracks`].
    pub total_tracks: u32,
    /// Cover image URL, when available.
    pub image_url: Option<String>,
}

/// What the list of saved albums says about an album, its tracks apart. A
/// refresh brings these up to date without touching the stored tracks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AlbumDetails {
    /// Provider identifier.
    pub id: String,
    /// Provider URI.
    pub uri: String,
    /// Display title.
    pub title: String,
    /// Credited artists.
    pub artists: Vec<String>,
    /// Cover image URL, when available.
    pub image_url: Option<String>,
}

/// An album as the list of saved albums gives it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedAlbum {
    /// Everything the list says about the album apart from its tracks.
    pub details: AlbumDetails,
    /// The tracks the listener can play, in play order, when they came whole
    /// with the list. Never a partial list: an album with more tracks than came
    /// with it has `None`, so part of it cannot be stored by mistake.
    pub tracks: Option<Vec<Track>>,
}

/// Reads the user's saved albums.
#[async_trait]
pub trait LibraryPort: Send + Sync {
    /// Lists saved albums, one page at a time, with the tracks that come with
    /// the list and nothing more: no request is made for an album's tracks
    /// (see [`SavedAlbum::tracks`]). The list may still show a track the
    /// listener hid, which only [`LibraryPort::album_tracks`] leaves out.
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<SavedAlbum>>;

    /// Lists the album's tracks the listener can play, in play order. A track
    /// the provider reports the listener cannot play is left out; one whose
    /// playability is not stated is kept.
    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>>;
}
