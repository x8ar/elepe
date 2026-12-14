//! Property tests for side packing, including an exhaustive oracle.

use super::*;
use proptest::prelude::*;

/// Small durations and limits so that overlong tracks and ties are common.
fn small_case() -> impl Strategy<Value = (Vec<u32>, u32)> {
    (prop::collection::vec(0_u32..=40, 0..=10), 1_u32..=60)
}

/// Realistic album-sized inputs with the default policy.
fn album_durations() -> impl Strategy<Value = Vec<u32>> {
    prop::collection::vec(0_u32..=40 * 60 * 1_000, 0..=40)
}

fn policy(limit: u32) -> PackingPolicy {
    PackingPolicy::new(limit).expect("limit is non-zero")
}

fn check_invariants(durations: &[u32], limit: u32, plan: &SidePlan) -> Result<(), TestCaseError> {
    let n = durations.len();
    if n == 0 {
        prop_assert!(plan.sides.is_empty());
        return Ok(());
    }

    // Even, at least 2, at most four, consecutive labels.
    prop_assert!(plan.sides.len() >= 2 && plan.sides.len().is_multiple_of(2));
    prop_assert!(plan.sides.len() <= MAX_SIDES);
    for (i, side) in plan.sides.iter().enumerate() {
        prop_assert_eq!(side.label, label(i));
    }

    // Order preserved: sides tile 0..n without gaps or overlaps.
    let mut next = 0;
    for side in &plan.sides {
        prop_assert_eq!(side.tracks.start, next);
        next = side.tracks.end;
        let sum: u64 = durations[side.tracks.clone()]
            .iter()
            .map(|&d| u64::from(d))
            .sum();
        prop_assert_eq!(side.duration_ms, sum);
    }
    prop_assert_eq!(next, n);

    // Limit: within the limit, or a single overlong track. The limit is
    // lifted when the album needs more than four sides at it: exactly four
    // sides, none of them blank.
    let overflow = partition::minimum_sides(durations, u64::from(limit)) > MAX_SIDES;
    if overflow {
        prop_assert_eq!(plan.sides.len(), MAX_SIDES);
        prop_assert!(plan.sides.iter().all(|s| !s.blank));
    }
    for side in plan.sides.iter().filter(|s| !s.blank) {
        prop_assert!(!side.tracks.is_empty());
        prop_assert!(overflow || side.duration_ms <= u64::from(limit) || side.tracks.len() == 1);
    }

    // Blank rule: at most the final side, only when tracks < sides.
    let blanks: Vec<usize> = plan
        .sides
        .iter()
        .enumerate()
        .filter(|(_, s)| s.blank)
        .map(|(i, _)| i)
        .collect();
    if n < plan.sides.len() {
        prop_assert_eq!(blanks, vec![plan.sides.len() - 1]);
    } else {
        prop_assert!(blanks.is_empty());
    }
    Ok(())
}

/// Exhaustive oracle: tries every set of cut points.
///
/// Returns the smallest feasible side count, and for a requested count the
/// lexicographically smallest end-index vector with minimal sum of squares.
struct Oracle<'a> {
    durations: &'a [u32],
    limit: u64,
}

impl Oracle<'_> {
    fn partitions(&self) -> impl Iterator<Item = (Vec<usize>, u128)> + '_ {
        let n = self.durations.len();
        (0_u32..1 << (n - 1)).filter_map(move |mask| {
            let mut ends: Vec<usize> = (0..n - 1)
                .filter(|i| mask >> i & 1 == 1)
                .map(|i| i + 1)
                .collect();
            ends.push(n);
            let mut start = 0;
            let mut cost = 0_u128;
            for &end in &ends {
                let sum: u64 = self.durations[start..end]
                    .iter()
                    .map(|&d| u64::from(d))
                    .sum();
                if sum > self.limit && end - start > 1 {
                    return None;
                }
                cost += u128::from(sum) * u128::from(sum);
                start = end;
            }
            Some((ends, cost))
        })
    }

    fn minimum_sides(&self) -> usize {
        self.partitions()
            .map(|(ends, _)| ends.len())
            .min()
            .unwrap_or(0)
    }

    fn best(&self, sides: usize) -> Option<Vec<usize>> {
        self.partitions()
            .filter(|(ends, _)| ends.len() == sides)
            .min_by(|(ea, ca), (eb, cb)| ca.cmp(cb).then_with(|| ea.cmp(eb)))
            .map(|(ends, _)| ends)
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(512))]

    #[test]
    fn invariants_hold_for_small_cases((durations, limit) in small_case()) {
        let plan = pack_durations(&durations, policy(limit));
        check_invariants(&durations, limit, &plan)?;
    }

    #[test]
    fn invariants_hold_for_album_sized_inputs(durations in album_durations()) {
        let plan = pack_durations(&durations, PackingPolicy::default());
        check_invariants(&durations, DEFAULT_SIDE_LIMIT_MS, &plan)?;
    }

    #[test]
    fn packing_matches_the_exhaustive_oracle(
        (durations, limit) in small_case().prop_filter("non-empty", |(d, _)| !d.is_empty())
    ) {
        let oracle = Oracle { durations: &durations, limit: u64::from(limit) };
        let minimum = oracle.minimum_sides();
        // Past four sides at the limit, the limit is lifted and four sides are pressed.
        let (total, oracle) = if minimum <= MAX_SIDES {
            (2 * minimum.div_ceil(2), oracle)
        } else {
            (MAX_SIDES, Oracle { durations: &durations, limit: u64::MAX })
        };
        let filled = total.min(durations.len());

        let plan = pack_durations(&durations, policy(limit));
        prop_assert_eq!(plan.sides.len(), total);
        let ends: Vec<usize> = plan.sides.iter().filter(|s| !s.blank).map(|s| s.tracks.end).collect();
        prop_assert_eq!(Some(ends), oracle.best(filled));
    }

    #[test]
    fn never_a_side_after_d(durations in album_durations()) {
        let plan = pack_durations(&durations, PackingPolicy::default());
        prop_assert!(plan.sides.len() <= 4);
        prop_assert!(plan.sides.iter().all(|s| ('A'..='D').contains(&s.label)));
    }

    #[test]
    fn packing_is_deterministic((durations, limit) in small_case()) {
        prop_assert_eq!(
            pack_durations(&durations, policy(limit)),
            pack_durations(&durations, policy(limit)),
        );
    }
}
