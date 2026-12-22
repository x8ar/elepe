//! Quota pauses: the kinds of request they are kept for and where they are
//! saved.

use async_trait::async_trait;

use super::PortResult;
use crate::model::UtcMillis;

/// What a background request asks for. The provider counts its quota against
/// the app, and each kind pauses on its own, so that a refusal of one does not
/// silence the others.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RequestKind {
    /// The list of saved albums.
    SavedAlbums,
    /// The tracks of one album, at a refresh or at a check.
    AlbumTracks,
    /// The recently played tracks.
    RecentPlays,
    /// The account's name.
    Account,
}

/// A quota pause as it is kept across restarts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuotaPause {
    /// The kind of request that is paused.
    pub kind: RequestKind,
    /// When the pause was saved, by the wall clock. A clock set back to before
    /// this cannot be trusted to say how much is left.
    pub from: UtcMillis,
    /// When it ends.
    pub until: UtcMillis,
}

/// Where quota pauses are kept, so that closing the app does not end them.
#[async_trait]
pub trait QuotaPauseRepo: Send + Sync {
    /// The pauses saved for `owner`, ended or not. A pause that cannot be read
    /// is left out.
    async fn load(&self, owner: &str) -> PortResult<Vec<QuotaPause>>;

    /// Saves the pause of its kind, in place of any before it. `owner` stands
    /// for the Client ID the refusal was counted against.
    async fn save(&self, owner: &str, pause: &QuotaPause) -> PortResult<()>;
}
