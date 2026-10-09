//! Individual plays: fetched from the provider and logged locally.

use async_trait::async_trait;

use super::PortResult;
use crate::model::UtcMillis;

/// Where a play was observed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlaySource {
    /// Reported by the provider's recently-played endpoint.
    RecentlyPlayed,
    /// Played through Elepé.
    Elepe,
}

/// A single play of a track.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlayRecord {
    /// Track that was played.
    pub track_uri: String,
    /// Track title, as the provider reported it.
    pub title: String,
    /// Credited artists, as the provider reported them.
    pub artists: Vec<String>,
    /// When it finished playing.
    pub played_at: UtcMillis,
    /// Album or playlist context, when known.
    pub context_uri: Option<String>,
    /// Where the play was observed.
    pub source: PlaySource,
}

/// Reads the provider's recently-played history.
#[async_trait]
pub trait RecentPlaysPort: Send + Sync {
    /// Plays after the given instant.
    async fn recently_played(&self, after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>>;
}

/// Local play history. Inserts are idempotent per `(track_uri, played_at)`.
#[async_trait]
pub trait PlayLog: Send + Sync {
    /// Stores plays and returns how many were new.
    async fn insert(&self, plays: &[PlayRecord]) -> PortResult<usize>;

    /// Most recent plays first.
    async fn recent(&self, limit: usize) -> PortResult<Vec<PlayRecord>>;

    /// The sync cursor of the recently-played poller.
    async fn cursor(&self) -> PortResult<Option<UtcMillis>>;

    /// Persists the sync cursor.
    async fn set_cursor(&self, cursor: UtcMillis) -> PortResult<()>;
}
