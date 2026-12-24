//! Timing and URIs of a pressed side, as the turntable needs them.

use crate::error::DomainError;
use crate::model::{Album, SidePlan, Track};

/// One side of the loaded record: which URIs it plays and where each track
/// starts, measured from the beginning of the side.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SideLayout {
    label: char,
    uris: Vec<String>,
    starts_ms: Vec<u64>,
    duration_ms: u64,
}

impl SideLayout {
    /// Builds the layout of a side from its tracks. No tracks makes a blank side.
    pub fn new(label: char, tracks: &[Track]) -> Self {
        let mut starts_ms = Vec::with_capacity(tracks.len());
        let mut duration_ms = 0_u64;
        for track in tracks {
            starts_ms.push(duration_ms);
            duration_ms += u64::from(track.duration_ms);
        }
        Self {
            label,
            uris: tracks.iter().map(|t| t.uri.clone()).collect(),
            starts_ms,
            duration_ms,
        }
    }

    /// Consecutive side letter.
    pub fn label(&self) -> char {
        self.label
    }

    /// A blank side has no tracks and cannot be played.
    pub fn is_blank(&self) -> bool {
        self.uris.is_empty()
    }

    /// The exact URIs to send to the player, in order.
    pub fn uris(&self) -> &[String] {
        &self.uris
    }

    /// Number of tracks on the side.
    pub fn track_count(&self) -> usize {
        self.uris.len()
    }

    /// Total length of the side in milliseconds.
    pub fn duration_ms(&self) -> u64 {
        self.duration_ms
    }

    /// Where a track starts, from the beginning of the side.
    pub fn track_start_ms(&self, track: usize) -> Option<u64> {
        self.starts_ms.get(track).copied()
    }

    /// The first start after the one of `track` that is inside the side. A
    /// start shared with `track`, or at the very end, is that of a track with
    /// no length.
    pub fn next_start_ms(&self, track: usize) -> Option<u64> {
        let current = self.track_start_ms(track)?;
        self.starts_ms
            .iter()
            .copied()
            .find(|&start| start > current && start < self.duration_ms)
    }

    /// Length of a track in milliseconds.
    pub fn track_duration_ms(&self, track: usize) -> Option<u64> {
        let start = self.track_start_ms(track)?;
        let end = self.track_start_ms(track + 1).unwrap_or(self.duration_ms);
        Some(end - start)
    }

    /// The track playing `side_ms` into the side and the offset within it.
    ///
    /// A boundary belongs to the next track, so zero-length tracks are
    /// stepped over, and a position past the end stays on the last track.
    pub fn locate(&self, side_ms: u64) -> Option<(usize, u64)> {
        let track = self.starts_ms.iter().rposition(|&start| start <= side_ms)?;
        Some((track, side_ms - self.starts_ms[track]))
    }

    /// The index of `uri` on this side. When the URI appears more than once
    /// the occurrence closest to `near` wins.
    pub fn index_of(&self, uri: &str, near: usize) -> Option<usize> {
        self.uris
            .iter()
            .enumerate()
            .filter(|(_, candidate)| candidate.as_str() == uri)
            .map(|(index, _)| index)
            .min_by_key(|&index| index.abs_diff(near))
    }
}

/// Lays out every side of `plan` over the tracks of `album`.
///
/// # Errors
///
/// [`DomainError::PlanMismatch`] when a side refers to tracks the album lacks.
pub fn layouts(album: &Album, plan: &SidePlan) -> Result<Vec<SideLayout>, DomainError> {
    plan.sides
        .iter()
        .map(|side| {
            let tracks = album
                .tracks
                .get(side.tracks.clone())
                .ok_or(DomainError::PlanMismatch)?;
            Ok(SideLayout::new(side.label, tracks))
        })
        .collect()
}

#[cfg(test)]
mod tests;
