//! Album and side listens: what was heard, and whether in full.

use async_trait::async_trait;

use super::PortResult;
use crate::model::UtcMillis;

/// Identifier of an album listen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ListenId(pub i64);

/// Lifecycle of an album listen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AlbumListenStatus {
    /// Started and not finished.
    InProgress,
    /// Every side was heard in full.
    Complete,
    /// Ended early.
    Abandoned,
}

/// One side of an album listen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SideListen {
    /// Side letter.
    pub side_label: char,
    /// When the needle dropped.
    pub started_at: UtcMillis,
    /// When the side ended or was lifted.
    pub ended_at: UtcMillis,
    /// Every track played to the end.
    pub completed: bool,
    /// The listener jumped over at least one track.
    pub skipped: bool,
}

/// Records album listens and their sides.
#[async_trait]
pub trait ListenLog: Send + Sync {
    /// Opens a listen of an album.
    async fn start_album(&self, album_id: &str, at: UtcMillis) -> PortResult<ListenId>;

    /// Appends a finished side to a listen.
    async fn record_side(&self, listen: ListenId, side: SideListen) -> PortResult<()>;

    /// Closes a listen with its final status.
    async fn finish_album(
        &self,
        listen: ListenId,
        status: AlbumListenStatus,
        at: UtcMillis,
    ) -> PortResult<()>;
}
