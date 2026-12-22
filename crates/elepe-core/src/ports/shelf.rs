//! Local copy of the user's shelf.

use async_trait::async_trait;

use super::{AlbumDetails, AlbumSummary, PortResult};
use crate::model::{Album, Track};

/// Persistent cache of saved albums and their tracks.
#[async_trait]
pub trait ShelfRepo: Send + Sync {
    /// Albums on the shelf, in a stable order.
    async fn list(&self) -> PortResult<Vec<AlbumSummary>>;

    /// A full album with tracks, if cached.
    async fn get(&self, album_id: &str) -> PortResult<Option<Album>>;

    /// Inserts or updates albums.
    async fn upsert(&self, albums: &[Album]) -> PortResult<()>;

    /// Updates the title, artists, cover and read time of stored albums and
    /// nothing else: their tracks, count and place in time stand. An album that
    /// is not stored is left out.
    async fn update_details(&self, albums: &[AlbumDetails]) -> PortResult<()>;

    /// Replaces the track list and track count of one stored album and nothing
    /// else. Returns `false`, writing nothing, when the album is not stored: an
    /// answer that arrives after a removal must not bring the album back.
    async fn replace_tracks(&self, album_id: &str, tracks: &[Track]) -> PortResult<bool>;

    /// Removes every album whose id is not in `keep`.
    async fn retain_only(&self, keep: &[String]) -> PortResult<()>;
}
