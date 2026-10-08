//! Local copy of the user's shelf.

use async_trait::async_trait;

use super::{AlbumSummary, PortResult};
use crate::model::Album;

/// Persistent cache of saved albums and their tracks.
#[async_trait]
pub trait ShelfRepo: Send + Sync {
    /// Albums on the shelf, in a stable order.
    async fn list(&self) -> PortResult<Vec<AlbumSummary>>;

    /// A full album with tracks, if cached.
    async fn get(&self, album_id: &str) -> PortResult<Option<Album>>;

    /// Inserts or updates albums.
    async fn upsert(&self, albums: &[Album]) -> PortResult<()>;

    /// Removes every album whose id is not in `keep`.
    async fn retain_only(&self, keep: &[String]) -> PortResult<()>;
}
