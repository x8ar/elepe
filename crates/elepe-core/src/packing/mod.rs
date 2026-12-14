//! Side packing: split an album into the lettered sides of a record.
//!
//! The rules (see the `side-packing` spec):
//!
//! 1. Sides are contiguous, order is preserved, every track is on one side.
//! 2. A side holds at most the policy limit (22 minutes by default), unless it
//!    is a single overlong track, which sits alone and is never split.
//! 3. The side count is always even (a record has two faces) and never more
//!    than four, sides A to D (two discs). It is the smallest even number, at
//!    least 2, that admits a valid packing. An album that needs more than four
//!    sides at the limit is pressed on exactly four, with the limit lifted: no
//!    track is ever cut or dropped, so those sides run longer than 22 minutes.
//! 4. If there are fewer tracks than sides, the final side is left blank.
//! 5. Among valid packings, the one with the smallest sum of squared side
//!    durations wins (the most balanced split); ties go to the earliest cuts.
//!
//! The functions are pure and deterministic.

mod partition;

use crate::error::DomainError;
use crate::model::{Side, SidePlan, Track};

/// Nominal side length of a 12" LP: 22 minutes.
pub const DEFAULT_SIDE_LIMIT_MS: u32 = 22 * 60 * 1_000;

/// A record has at most this many sides: A to D, two discs.
const MAX_SIDES: usize = 4;

/// The side letters, in order: one per side of a record.
const LABELS: [char; MAX_SIDES] = ['A', 'B', 'C', 'D'];

/// Parameters of the packing algorithm.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PackingPolicy {
    side_limit_ms: u32,
}

impl PackingPolicy {
    /// Creates a policy with a custom side limit in milliseconds.
    ///
    /// # Errors
    ///
    /// [`DomainError::InvalidSideLimit`] when the limit is zero.
    pub fn new(side_limit_ms: u32) -> Result<Self, DomainError> {
        if side_limit_ms == 0 {
            return Err(DomainError::InvalidSideLimit);
        }
        Ok(Self { side_limit_ms })
    }

    /// The maximum duration of a side, in milliseconds.
    pub fn side_limit_ms(self) -> u32 {
        self.side_limit_ms
    }
}

impl Default for PackingPolicy {
    fn default() -> Self {
        Self {
            side_limit_ms: DEFAULT_SIDE_LIMIT_MS,
        }
    }
}

/// Packs an album's tracks into sides.
pub fn pack(tracks: &[Track], policy: PackingPolicy) -> SidePlan {
    let durations: Vec<u32> = tracks.iter().map(|t| t.duration_ms).collect();
    pack_durations(&durations, policy)
}

/// Packs raw track durations (milliseconds) into sides.
///
/// An empty slice yields a plan without sides.
pub fn pack_durations(durations: &[u32], policy: PackingPolicy) -> SidePlan {
    let n = durations.len();
    let limit = u64::from(policy.side_limit_ms);
    let minimum = partition::minimum_sides(durations, limit);
    if minimum == 0 {
        return SidePlan::default();
    }
    // An album that needs more than four sides at the limit is pressed on
    // four with the limit lifted. Every segment is then feasible, so only the
    // balance decides. Overflow implies more than four tracks (a track alone
    // is always feasible), so all four sides are filled.
    let (total_sides, limit) = if minimum <= MAX_SIDES {
        (2 * minimum.div_ceil(2), limit)
    } else {
        (MAX_SIDES, u64::MAX)
    };
    let filled_sides = total_sides.min(n);

    // `filled_sides >= minimum` (or the limit is lifted) and `<= n`, so a
    // partition always exists.
    let cuts = partition::balanced_cuts(durations, filled_sides, limit);
    debug_assert!(
        cuts.is_some(),
        "a packing must exist for {filled_sides} sides"
    );
    let cuts = cuts.unwrap_or_default();

    let mut sides = Vec::with_capacity(total_sides);
    let mut start = 0;
    for end in cuts {
        let duration_ms = durations[start..end].iter().map(|&d| u64::from(d)).sum();
        sides.push(Side {
            label: label(sides.len()),
            tracks: start..end,
            duration_ms,
            blank: false,
        });
        start = end;
    }
    while sides.len() < total_sides {
        sides.push(Side {
            label: label(sides.len()),
            tracks: n..n,
            duration_ms: 0,
            blank: true,
        });
    }
    SidePlan { sides }
}

/// `A`, `B`, `C` or `D`: the letter of the side at `index`.
///
/// # Panics
///
/// When `index` is past the fourth side, which packing never produces.
fn label(index: usize) -> char {
    LABELS[index]
}

#[cfg(test)]
mod properties;
#[cfg(test)]
mod tests;
