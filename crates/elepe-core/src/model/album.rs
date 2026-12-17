//! Albums and their tracks, as the domain sees them.

/// A single track of an album.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Track {
    /// Provider URI used to play the track.
    pub uri: String,
    /// Display title.
    pub title: String,
    /// Duration in milliseconds. Zero is allowed.
    pub duration_ms: u32,
    /// The disc of the release this track is on, as the provider numbers it;
    /// `None` when unknown. It is not a physical disc of the record.
    pub disc_number: Option<u32>,
}

/// An album with its tracks in release order (disc, then track number).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Album {
    /// Provider identifier.
    pub id: String,
    /// Provider URI.
    pub uri: String,
    /// Display title.
    pub title: String,
    /// Credited artists, in order.
    pub artists: Vec<String>,
    /// Cover image URL, when the provider has one.
    pub image_url: Option<String>,
    /// Tracks in play order. The order is never altered by the domain.
    pub tracks: Vec<Track>,
}

impl Album {
    /// Total duration of all tracks in milliseconds.
    pub fn total_duration_ms(&self) -> u64 {
        self.tracks.iter().map(|t| u64::from(t.duration_ms)).sum()
    }
}
