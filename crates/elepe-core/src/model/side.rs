//! Sides of a pressed record.

use std::ops::Range;

/// One face of a record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Side {
    /// Consecutive letter: `'A'`, `'B'`, `'C'` or `'D'` (a record has at most four sides).
    pub label: char,
    /// Indices into the album's track list. Empty only for a blank side.
    pub tracks: Range<usize>,
    /// Sum of the track durations on this side, in milliseconds.
    pub duration_ms: u64,
    /// A blank side has no tracks and cannot be played.
    pub blank: bool,
}

/// The result of packing an album: an even number of sides, at most four.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SidePlan {
    /// Sides in play order. Empty only for an album without tracks.
    pub sides: Vec<Side>,
}

impl SidePlan {
    /// Number of physical discs (two sides each).
    pub fn discs(&self) -> usize {
        self.sides.len() / 2
    }
}
