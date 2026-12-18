//! Which track a started side landed on.

use std::time::Duration;

use super::layout::SideLayout;
use crate::ports::PlaybackSnapshot;

/// First landing read, after the request that started the side returns.
pub const FIRST_READ: Duration = Duration::from_millis(300);
/// How long to wait before reading again while a read is inconclusive.
pub const REREAD: Duration = Duration::from_millis(250);
/// The landing is given up this long after the request that started the side.
pub const GIVE_UP: Duration = Duration::from_secs(2);
/// First read after a priming request returns.
pub const PRIME_FIRST_READ: Duration = Duration::from_millis(300);
/// The side is sent again at the latest this long after the priming request.
pub const RESEND_BY: Duration = Duration::from_millis(1_500);

/// What one read of the player says about the landing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    /// The requested track is playing.
    Right,
    /// Another track of the same side is playing, the one at index `found`.
    Wrong {
        /// Index of that track on the side.
        found: usize,
    },
    /// The read cannot tell: nothing is playing the side yet, or the read
    /// failed.
    Inconclusive,
}

/// Judges one read of the player against the track `requested` of `layout`.
///
/// Only a track of the side that is playing counts. A paused player, no
/// track, no player, or a track that is not on the side (usually the item
/// that played before the drop) is inconclusive. A URI that appears more than
/// once on the side is judged by URI, so any of its positions is right.
pub fn landed_on(
    layout: &SideLayout,
    requested: usize,
    snapshot: Option<&PlaybackSnapshot>,
) -> Verdict {
    let Some(wanted) = layout.uris().get(requested) else {
        return Verdict::Inconclusive;
    };
    let Some(snapshot) = snapshot.filter(|snapshot| snapshot.is_playing) else {
        return Verdict::Inconclusive;
    };
    let Some(uri) = snapshot.track_uri.as_deref() else {
        return Verdict::Inconclusive;
    };
    if uri == wanted {
        return Verdict::Right;
    }
    layout
        .index_of(uri, requested)
        .map_or(Verdict::Inconclusive, |found| Verdict::Wrong { found })
}

#[cfg(test)]
mod tests;
