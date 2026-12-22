//! The kinds of request a quota pause is kept for.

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
