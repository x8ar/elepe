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
    let overflow = partition::minimum_sides(durations, &vec![0; n], u64::from(limit)) > MAX_SIDES;
    if overflow {
        prop_assert_eq!(plan.sides.len(), MAX_SIDES);
        prop_assert!(plan.sides.iter().all(|s| !s.blank));
    }
    for side in plan.sides.iter().filter(|s| !s.blank) {
        prop_assert!(!side.tracks.is_empty());
        prop_assert!(overflow || side.duration_ms <= u64::from(limit) || side.tracks.len() == 1);
    }

    // Blank rule: at most the final side, only when tracks < sides, or when
    // the album is a short single: at most 3 tracks that fit the limit, whole
    // on side A.
    let short_single =
        n <= 3 && durations.iter().map(|&d| u64::from(d)).sum::<u64>() <= u64::from(limit);
    let blanks: Vec<usize> = plan
        .sides
        .iter()
        .enumerate()
        .filter(|(_, s)| s.blank)
        .map(|(i, _)| i)
        .collect();
    if n < plan.sides.len() || short_single {
        prop_assert_eq!(blanks, vec![plan.sides.len() - 1]);
    } else {
        prop_assert!(blanks.is_empty());
    }
    Ok(())
}

/// The release discs of an album, read the plain way: they count only when
/// every track has a number, the numbers never go down, and there are two to
/// four different ones; otherwise the album is one disc.
fn oracle_groups(numbers: &[Option<u32>]) -> Vec<usize> {
    let mut distinct: Vec<u32> = numbers.iter().flatten().copied().collect();
    distinct.sort_unstable();
    distinct.dedup();
    let known = numbers.iter().all(Option::is_some);
    let never_down = numbers.windows(2).all(|pair| pair[0] <= pair[1]);
    if known && never_down && (2..=4).contains(&distinct.len()) {
        numbers
            .iter()
            .map(|n| distinct.iter().position(|d| Some(*d) == *n).unwrap_or(0))
            .collect()
    } else {
        vec![0; numbers.len()]
    }
}

/// Exhaustive oracle: tries every set of cut points.
///
/// A set is feasible when every side fits the limit (or is one track) and no
/// side holds tracks of two groups. It returns the smallest feasible side
/// count, and for a requested count the lexicographically smallest end-index
/// vector with minimal sum of squares. It shares no code with the optimiser.
struct Oracle<'a> {
    durations: &'a [u32],
    groups: &'a [usize],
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
                if self.groups[start..end]
                    .iter()
                    .any(|g| *g != self.groups[start])
                {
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

    /// The side count and the cuts of the filled sides the packing must give.
    fn expected(&self) -> (usize, Option<Vec<usize>>) {
        // A short single: one disc, at most 3 tracks, within the limit. Side
        // A holds all of it and side B is blank.
        let one_disc = self.groups.iter().all(|g| *g == self.groups[0]);
        let total: u64 = self.durations.iter().map(|&d| u64::from(d)).sum();
        if one_disc && self.durations.len() <= 3 && total <= self.limit {
            return (2, Some(vec![self.durations.len()]));
        }
        let minimum = self.minimum_sides();
        // Past four sides at the limit, the limit is lifted and four are pressed.
        let (total, oracle) = if minimum <= MAX_SIDES {
            (2 * minimum.div_ceil(2), None)
        } else {
            (MAX_SIDES, Some(u64::MAX))
        };
        let lifted = Oracle {
            limit: oracle.unwrap_or(self.limit),
            ..*self
        };
        (total, lifted.best(total.min(self.durations.len())))
    }
}

fn tracks_on_discs(durations: &[u32], numbers: &[Option<u32>]) -> Vec<Track> {
    durations
        .iter()
        .zip(numbers)
        .map(|(&duration_ms, &disc_number)| Track {
            uri: String::new(),
            title: String::new(),
            duration_ms,
            disc_number,
        })
        .collect()
}

/// What a plan on release discs must satisfy, and the oracle's answer.
fn check_discs(
    durations: &[u32],
    numbers: &[Option<u32>],
    limit: u32,
) -> Result<(), TestCaseError> {
    let groups = oracle_groups(numbers);
    let oracle = Oracle {
        durations,
        groups: &groups,
        limit: u64::from(limit),
    };
    let plan = pack(&tracks_on_discs(durations, numbers), policy(limit));

    // Every track on one side, in order, and never more than four sides.
    let mut next = 0;
    for side in &plan.sides {
        prop_assert_eq!(side.tracks.start, next);
        next = side.tracks.end;
    }
    prop_assert_eq!(next, durations.len());
    prop_assert!(plan.sides.len() <= MAX_SIDES);

    // No side holds two release discs.
    for side in &plan.sides {
        let on_side = &groups[side.tracks.clone()];
        prop_assert!(on_side.iter().all(|g| *g == on_side[0]), "{plan:?}");
    }

    let (total, best) = oracle.expected();
    prop_assert_eq!(plan.sides.len(), total);
    let ends: Vec<usize> = plan
        .sides
        .iter()
        .filter(|s| !s.blank)
        .map(|s| s.tracks.end)
        .collect();
    prop_assert_eq!(Some(ends), best);

    // An album of one disc packs the same from bare durations.
    if groups.iter().all(|g| *g == 0) {
        prop_assert_eq!(pack_durations(durations, policy(limit)), plan);
    }
    Ok(())
}

/// Disc numbers for `n` tracks: mostly ones that count, sometimes unknown,
/// going down or missing.
fn disc_numbers(n: usize) -> impl Strategy<Value = Vec<Option<u32>>> {
    prop_oneof![
        3 => prop::collection::vec(1_u32..=6, n).prop_map(|mut numbers| {
            numbers.sort_unstable();
            numbers.into_iter().map(Some).collect()
        }),
        1 => prop::collection::vec(prop::option::of(1_u32..=6), n),
        1 => Just(vec![None; n]),
    ]
}

/// Up to 10 tracks on 1 to 6 release discs, with a small limit.
fn disc_case() -> impl Strategy<Value = (Vec<u32>, Vec<Option<u32>>, u32)> {
    (1_usize..=10).prop_flat_map(|n| {
        (
            prop::collection::vec(0_u32..=40, n),
            disc_numbers(n),
            1_u32..=60,
        )
    })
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
    fn packing_matches_the_exhaustive_oracle((durations, numbers, limit) in disc_case()) {
        check_discs(&durations, &numbers, limit)?;
    }

    #[test]
    fn no_side_holds_two_release_discs((durations, numbers, limit) in disc_case()) {
        let groups = oracle_groups(&numbers);
        let plan = pack(&tracks_on_discs(&durations, &numbers), policy(limit));
        for side in plan.sides.iter().filter(|s| !s.blank) {
            let on_side = &groups[side.tracks.clone()];
            prop_assert!(on_side.iter().all(|g| *g == on_side[0]));
        }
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

/// Every album of 1 to 6 tracks with durations from {0, 2, 5}, every way to
/// split it into release discs numbered 1, 2, 3..., at two limits: the
/// packing is the oracle's, with no side holding two discs.
#[test]
fn every_small_album_on_every_split_into_discs_matches_the_oracle() {
    let mut packings = 0;
    for n in 1_usize..=6 {
        for code in 0..3_u32.pow(u32::try_from(n).expect("small")) {
            let durations: Vec<u32> = (0..n)
                .map(|i| {
                    [0, 2, 5][(code / 3_u32.pow(u32::try_from(i).expect("small")) % 3) as usize]
                })
                .collect();
            for cuts in 0_u32..1 << (n - 1) {
                // A bit of `cuts` starts a new disc at that track.
                let mut disc = 1;
                let numbers: Vec<Option<u32>> = (0..n)
                    .map(|i| {
                        disc += u32::from(i > 0 && cuts >> (i - 1) & 1 == 1);
                        Some(disc)
                    })
                    .collect();
                for limit in [4, 7] {
                    check_discs(&durations, &numbers, limit)
                        .unwrap_or_else(|e| panic!("{durations:?} {numbers:?} {limit}: {e}"));
                    packings += 1;
                }
            }
        }
    }
    assert!(packings > 50_000, "{packings}");
}
