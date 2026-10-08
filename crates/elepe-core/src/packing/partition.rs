//! Contiguous partitioning of track durations into sides.
//!
//! Everything here works on plain millisecond durations and cut indices, so it
//! can be checked exhaustively against a brute-force oracle.

/// Whether a segment of `len` tracks and `duration` ms may form one side.
///
/// A side is feasible when it fits the limit, or when it is a single track
/// (an overlong track occupies a side on its own and is never split).
pub(super) fn is_feasible(duration: u64, len: usize, limit: u64) -> bool {
    duration <= limit || len == 1
}

/// Smallest number of contiguous feasible sides (greedy fill is optimal for
/// contiguous packing). Returns 0 for no tracks.
pub(super) fn minimum_sides(durations: &[u32], limit: u64) -> usize {
    let mut sides = 0;
    let mut current = 0_u64;
    let mut len = 0_usize;
    for &d in durations {
        let d = u64::from(d);
        if len > 0 && !is_feasible(current + d, len + 1, limit) {
            sides += 1;
            current = 0;
            len = 0;
        }
        current += d;
        len += 1;
    }
    if len > 0 {
        sides += 1;
    }
    sides
}

/// Cuts `durations` into exactly `sides` non-empty feasible segments that
/// minimise the sum of squared segment durations.
///
/// Returns the exclusive end index of every segment. Among optimal solutions
/// the lexicographically smallest end-index vector is chosen, which makes the
/// result deterministic. `None` means no such partition exists (only possible
/// when `sides` is zero, exceeds the track count, or is below the minimum).
pub(super) fn balanced_cuts(durations: &[u32], sides: usize, limit: u64) -> Option<Vec<usize>> {
    let n = durations.len();
    if sides == 0 || sides > n {
        return None;
    }
    let mut prefix = Vec::with_capacity(n + 1);
    prefix.push(0_u64);
    for &d in durations {
        prefix.push(prefix[prefix.len() - 1] + u64::from(d));
    }
    let segment = |from: usize, to: usize| prefix[to] - prefix[from];
    let cost = |from: usize, to: usize| {
        let d = u128::from(segment(from, to));
        is_feasible(segment(from, to), to - from, limit).then_some(d * d)
    };

    // best[j][i]: minimal cost of splitting tracks i.. into exactly j sides.
    let mut best: Vec<Vec<Option<u128>>> = vec![vec![None; n + 1]; sides + 1];
    best[0][n] = Some(0);
    for j in 1..=sides {
        for i in 0..n {
            best[j][i] = (i + 1..=n)
                .filter_map(|p| Some(cost(i, p)? + best[j - 1][p]?))
                .min();
        }
    }

    // Walk forward, always taking the earliest cut that stays optimal.
    let mut cuts = Vec::with_capacity(sides);
    let mut start = 0;
    for j in (1..=sides).rev() {
        let target = best[j][start]?;
        let end = (start + 1..=n)
            .find(|&p| matches!((cost(start, p), best[j - 1][p]), (Some(c), Some(rest)) if c + rest == target))?;
        cuts.push(end);
        start = end;
    }
    Some(cuts)
}
