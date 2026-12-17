//! Example-based tests, one per scenario of the `side-packing` spec.

use super::*;
use crate::model::Side;

const MIN: u32 = 60_000;
const LIMIT: u64 = 22 * MIN as u64;

fn pack_minutes(minutes: &[u32]) -> SidePlan {
    let durations: Vec<u32> = minutes.iter().map(|m| m * MIN).collect();
    pack_durations(&durations, PackingPolicy::default())
}

fn track(disc_number: Option<u32>, minutes: u32) -> Track {
    Track {
        uri: "spotify:track:x".to_owned(),
        title: "T".to_owned(),
        duration_ms: minutes * MIN,
        disc_number,
    }
}

/// Packs release discs numbered 1, 2, 3...: each slice is a disc's track
/// lengths in minutes.
fn pack_discs(discs: &[&[u32]]) -> SidePlan {
    let numbered: Vec<(u32, &[u32])> = (1..).zip(discs.iter().copied()).collect();
    pack_numbered(&numbered)
}

/// Packs release discs with the numbers the provider gave them.
fn pack_numbered(discs: &[(u32, &[u32])]) -> SidePlan {
    let tracks: Vec<Track> = discs
        .iter()
        .flat_map(|(number, minutes)| minutes.iter().map(|m| track(Some(*number), *m)))
        .collect();
    pack(&tracks, PackingPolicy::default())
}

fn ends(plan: &SidePlan) -> Vec<usize> {
    plan.sides
        .iter()
        .filter(|s| !s.blank)
        .map(|s| s.tracks.end)
        .collect()
}

fn labels(plan: &SidePlan) -> String {
    plan.sides.iter().map(|s| s.label).collect()
}

fn track_counts(plan: &SidePlan) -> Vec<usize> {
    plan.sides.iter().map(|s| s.tracks.len()).collect()
}

fn assert_covers_in_order(plan: &SidePlan, track_count: usize) {
    let mut next = 0;
    for side in &plan.sides {
        assert_eq!(side.tracks.start, next, "sides must be contiguous");
        next = side.tracks.end;
    }
    assert_eq!(next, track_count, "every track belongs to exactly one side");
}

fn assert_within_limit(side: &Side) {
    assert!(
        side.duration_ms <= LIMIT || side.tracks.len() == 1,
        "{side:?} exceeds the limit"
    );
}

#[test]
fn album_fits_in_two_sides() {
    let plan = pack_minutes(&[4; 10]);
    assert_eq!(labels(&plan), "AB");
    plan.sides.iter().for_each(assert_within_limit);
    assert_covers_in_order(&plan, 10);
    assert_eq!(track_counts(&plan), [5, 5]);
}

#[test]
fn short_album_still_has_two_sides() {
    let plan = pack_minutes(&[3; 6]);
    assert_eq!(labels(&plan), "AB");
    assert_eq!(track_counts(&plan), [3, 3]);
}

#[test]
fn long_album_becomes_a_double_lp() {
    let plan = pack_minutes(&[5; 14]);
    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(plan.discs(), 2);
    plan.sides.iter().for_each(assert_within_limit);
    assert_covers_in_order(&plan, 14);
}

#[test]
fn odd_minimum_rounds_up_to_four_sides() {
    let plan = pack_minutes(&[5, 5, 5, 5, 5, 5, 5, 5, 10]);
    assert_eq!(labels(&plan), "ABCD");
    assert!(plan.sides.iter().all(|s| !s.blank && !s.tracks.is_empty()));
    assert_covers_in_order(&plan, 9);
}

#[test]
fn single_track_album_leaves_side_b_blank() {
    let plan = pack_minutes(&[40]);
    assert_eq!(labels(&plan), "AB");
    assert_eq!(plan.sides[0].tracks, 0..1);
    assert!(!plan.sides[0].blank);
    assert!(plan.sides[1].blank);
    assert!(plan.sides[1].tracks.is_empty());
    assert_eq!(plan.sides[1].duration_ms, 0);
}

#[test]
fn three_oversized_tracks_leave_side_d_blank() {
    let plan = pack_minutes(&[25, 25, 25]);
    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(track_counts(&plan), [1, 1, 1, 0]);
    assert!(plan.sides[3].blank);
    assert!(plan.sides[..3].iter().all(|s| !s.blank));
}

#[test]
fn a_93_minute_album_of_17_tracks_is_pressed_on_four_sides() {
    // Nine tracks of 5 minutes and eight of 6: 93 minutes. At 22 minutes it
    // would need five or six sides, so the limit is lifted instead.
    let minutes = [5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5, 6, 5];
    assert_eq!(minutes.iter().sum::<u32>(), 93);
    let plan = pack_minutes(&minutes);
    assert_eq!(labels(&plan), "ABCD");
    assert!(plan.sides.iter().all(|s| !s.blank && !s.tracks.is_empty()));
    assert_covers_in_order(&plan, 17);
    let total: u64 = plan.sides.iter().map(|s| s.duration_ms).sum();
    assert_eq!(total, 93 * u64::from(MIN));
    assert!(
        plan.sides.iter().any(|s| s.duration_ms > LIMIT),
        "the limit is lifted, so at least one side is longer than 22 minutes"
    );
}

#[test]
fn five_equal_oversized_tracks_the_last_two_share_side_d() {
    let plan = pack_minutes(&[25; 5]);
    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(track_counts(&plan), [1, 1, 1, 2]);
    assert_covers_in_order(&plan, 5);
}

#[test]
fn the_first_album_that_does_not_fit_four_full_sides_is_pressed_on_four_with_the_limit_lifted() {
    // Eight 11-minute tracks fill four sides of exactly 22 minutes; one more
    // minute needs a fifth side at the limit, so the limit is lifted instead.
    let plan = pack_minutes(&[11, 11, 11, 11, 11, 11, 11, 11, 1]);
    assert_eq!(labels(&plan), "ABCD");
    assert!(plan.sides.iter().all(|s| !s.blank && !s.tracks.is_empty()));
    assert_covers_in_order(&plan, 9);
    assert!(plan.sides.iter().any(|s| s.duration_ms > LIMIT));
}

#[test]
fn eight_11_minute_tracks_fill_four_sides_and_keep_the_limit_of_22_minutes() {
    let plan = pack_minutes(&[11; 8]);
    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(track_counts(&plan), [2, 2, 2, 2]);
    plan.sides.iter().for_each(assert_within_limit);
    assert!(plan.sides.iter().all(|s| s.duration_ms == LIMIT));
}

#[test]
fn a_single_overlong_track_still_leaves_side_b_blank() {
    let plan = pack_minutes(&[95]);
    assert_eq!(labels(&plan), "AB");
    assert_eq!(plan.sides[0].tracks, 0..1);
    assert!(plan.sides[1].blank);
}

#[test]
fn balanced_cut_splits_four_equal_tracks_two_and_two() {
    let plan = pack_minutes(&[10, 10, 10, 10]);
    assert_eq!(plan.sides[0].tracks, 0..2);
    assert_eq!(plan.sides[1].tracks, 2..4);
}

#[test]
fn thirty_minute_track_sits_alone() {
    let plan = pack_minutes(&[5, 5, 30, 5, 5]);
    let alone = plan
        .sides
        .iter()
        .find(|s| s.duration_ms == 30 * u64::from(MIN))
        .unwrap();
    assert_eq!(alone.tracks, 2..3);
    plan.sides.iter().for_each(assert_within_limit);
    assert_covers_in_order(&plan, 5);
    assert_eq!(plan.sides.len() % 2, 0);
}

#[test]
fn ties_resolve_to_the_earliest_cut() {
    // [2 | 3] and [3 | 2] have the same cost; the earlier cut wins. (Three
    // tracks would stay whole on side A, so the album has five.)
    let plan = pack_minutes(&[1, 1, 1, 1, 1]);
    assert_eq!(track_counts(&plan), [2, 3]);
}

#[test]
fn a_short_single_of_three_tracks_is_whole_on_side_a() {
    let plan = pack_minutes(&[5, 5, 5]);

    assert_eq!(labels(&plan), "AB");
    assert_eq!(plan.sides[0].tracks, 0..3);
    assert_eq!(plan.sides[0].duration_ms, 15 * u64::from(MIN));
    assert!(plan.sides[1].blank);
    assert!(plan.sides[1].tracks.is_empty());
}

#[test]
fn a_short_single_of_two_tracks_is_whole_on_side_a() {
    let plan = pack_minutes(&[4, 4]);

    assert_eq!(track_counts(&plan), [2, 0]);
    assert!(plan.sides[1].blank);
}

#[test]
fn a_short_single_of_exactly_22_minutes_still_fits() {
    let plan = pack_minutes(&[10, 6, 6]);

    assert_eq!(track_counts(&plan), [3, 0]);
    assert!(plan.sides[1].blank);
}

#[test]
fn three_tracks_over_22_minutes_are_packed_as_before() {
    // 8 minutes 20 seconds each: 25 minutes in all.
    let plan = pack_durations(&[500_000; 3], PackingPolicy::default());

    assert_eq!(track_counts(&plan), [1, 2]);
    assert!(plan.sides.iter().all(|s| !s.blank));
}

#[test]
fn the_short_single_follows_the_limit_of_the_policy() {
    let policy = PackingPolicy::new(10 * MIN).expect("limit is non-zero");

    let fits = pack_durations(&[4 * MIN, 3 * MIN, 3 * MIN], policy);
    let over = pack_durations(&[4 * MIN, 3 * MIN, 4 * MIN], policy);

    assert_eq!(track_counts(&fits), [3, 0]);
    assert_eq!(track_counts(&over), [1, 2]);
}

#[test]
fn four_tracks_are_not_a_short_single() {
    let plan = pack_minutes(&[1, 1, 1, 1]);

    assert_eq!(track_counts(&plan), [2, 2]);
}

#[test]
fn release_discs_come_before_the_short_single() {
    let two = pack_discs(&[&[3], &[3]]);
    let three = pack_discs(&[&[1], &[1], &[1]]);
    let uneven = pack_discs(&[&[1, 1], &[1]]);

    assert_eq!(track_counts(&two), [1, 1]);
    assert_eq!(track_counts(&three), [1, 1, 1, 0]);
    assert_eq!(track_counts(&uneven), [2, 1]);
    assert!(two.sides.iter().all(|s| !s.blank));
    assert!(uneven.sides.iter().all(|s| !s.blank));
}

#[test]
fn three_discs_of_54_32_and_23_minutes_take_a_b_then_c_then_d() {
    // JHAYCO: 14, 9 and 6 tracks. The discs need seven sides at the limit, so
    // four are pressed with the limit lifted, and no side holds two discs.
    let disc_1: Vec<u32> = [vec![4; 13], vec![2]].concat();
    let disc_2: Vec<u32> = [vec![4; 5], vec![3; 4]].concat();
    let disc_3: Vec<u32> = [vec![4; 5], vec![3]].concat();
    assert_eq!(disc_1.iter().sum::<u32>(), 54);
    assert_eq!(disc_2.iter().sum::<u32>(), 32);
    assert_eq!(disc_3.iter().sum::<u32>(), 23);

    let plan = pack_discs(&[&disc_1, &disc_2, &disc_3]);

    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(ends(&plan), [7, 14, 23, 29]);
    assert!(plan.sides.iter().all(|s| !s.blank));
    assert_eq!(plan.discs(), 2);
    assert_covers_in_order(&plan, 29);
}

#[test]
fn two_discs_of_12_and_20_minutes_are_a_side_each() {
    let plan = pack_discs(&[&[4, 4, 4], &[4, 4, 4, 4, 4]]);

    assert_eq!(labels(&plan), "AB");
    assert_eq!(ends(&plan), [3, 8]);
}

#[test]
fn a_long_disc_and_a_short_one_keep_the_limit() {
    let plan = pack_discs(&[&[5; 12], &[5, 5]]);

    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(ends(&plan), [4, 8, 12, 14]);
    plan.sides.iter().for_each(assert_within_limit);
    assert!(plan.sides.iter().all(|s| s.duration_ms <= LIMIT));
}

#[test]
fn three_short_discs_fill_four_sides_and_the_earliest_disc_splits() {
    let plan = pack_discs(&[&[5, 5, 5], &[5, 5, 5], &[5, 5, 5]]);

    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(track_counts(&plan), [1, 2, 3, 3]);
    assert!(plan.sides.iter().all(|s| !s.blank));
}

#[test]
fn three_discs_of_one_track_leave_d_blank() {
    let plan = pack_discs(&[&[10], &[10], &[10]]);

    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(track_counts(&plan), [1, 1, 1, 0]);
    assert!(plan.sides[3].blank);
}

#[test]
fn four_discs_get_a_side_each_with_the_limit_lifted() {
    let plan = pack_discs(&[&[10, 10], &[10, 10], &[10, 10, 10], &[10, 10]]);

    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(track_counts(&plan), [2, 2, 3, 2]);
    assert!(plan.sides[2].duration_ms > LIMIT);
}

#[test]
fn a_disc_that_is_one_overlong_track_sits_alone_on_its_side() {
    // Disc 1 is a 40-minute track and a short one; disc 2 is three short ones.
    let plan = pack_discs(&[&[40, 5], &[5, 5, 5]]);

    assert_eq!(labels(&plan), "ABCD");
    assert_eq!(plan.sides[0].tracks, 0..1);
    assert_eq!(ends(&plan), [1, 2, 3, 5]);
}

#[test]
fn discs_numbered_1_and_3_are_two_discs() {
    let plan = pack_numbered(&[(1, &[4, 4, 4]), (3, &[4, 4, 4, 4, 4])]);

    assert_eq!(ends(&plan), [3, 8]);
}

#[test]
fn numbers_that_do_not_count_give_todays_packing() {
    let minutes = [5, 3, 7, 4, 6, 5, 8, 2, 9];
    let durations: Vec<u32> = minutes.iter().map(|m| m * MIN).collect();
    let as_before = pack_durations(&durations, PackingPolicy::default());
    let with = |numbers: &[Option<u32>]| {
        let tracks: Vec<Track> = numbers
            .iter()
            .zip(minutes)
            .map(|(number, m)| track(*number, m))
            .collect();
        pack(&tracks, PackingPolicy::default())
    };

    // Five discs, numbers that go down, a missing number, and a missing
    // number that must not be read as disc 1.
    let five = [1, 1, 2, 3, 3, 4, 4, 5, 5].map(Some);
    let down = [1, 1, 2, 2, 3, 3, 2, 2, 2].map(Some);
    let partly = [1, 1, 1, 1, 1, 2, 2, 2, 2].map(|n| (n != 2).then_some(n));
    let unknown_first = [
        None,
        Some(2),
        Some(2),
        Some(2),
        Some(2),
        Some(2),
        Some(2),
        Some(2),
        Some(2),
    ];
    for numbers in [&five[..], &down, &partly, &unknown_first] {
        assert_eq!(with(numbers), as_before, "{numbers:?}");
    }
    assert_eq!(with(&[Some(1); 9]), as_before, "one disc");
}

#[test]
fn an_album_of_one_disc_and_more_than_3_tracks_packs_as_before() {
    for minutes in [vec![4; 10], vec![5; 14], vec![5, 5, 5, 5], vec![25; 5]] {
        let tracks: Vec<Track> = minutes.iter().map(|m| track(Some(1), *m)).collect();
        let durations: Vec<u32> = minutes.iter().map(|m| m * MIN).collect();

        assert_eq!(
            pack(&tracks, PackingPolicy::default()),
            pack_durations(&durations, PackingPolicy::default()),
            "{minutes:?}"
        );
    }
}

#[test]
fn packing_is_deterministic() {
    let minutes = [7, 3, 9, 4, 6, 8, 2, 5, 7, 3, 6];
    assert_eq!(pack_minutes(&minutes), pack_minutes(&minutes));
}

#[test]
fn empty_album_has_no_sides() {
    assert_eq!(pack_minutes(&[]), SidePlan::default());
}

#[test]
fn zero_duration_tracks_do_not_fail() {
    let plan = pack_durations(&[0, 0, 0], PackingPolicy::default());
    assert_eq!(labels(&plan), "AB");
    assert_covers_in_order(&plan, 3);
}

#[test]
fn side_durations_sum_track_durations() {
    let tracks: Vec<Track> = [3, 4, 5]
        .iter()
        .map(|m| Track {
            uri: format!("t{m}"),
            title: format!("T{m}"),
            duration_ms: m * MIN,
            disc_number: None,
        })
        .collect();
    let plan = pack(&tracks, PackingPolicy::default());
    let total: u64 = plan.sides.iter().map(|s| s.duration_ms).sum();
    assert_eq!(total, 12 * u64::from(MIN));
}

#[test]
fn zero_side_limit_is_rejected() {
    assert_eq!(PackingPolicy::new(0), Err(DomainError::InvalidSideLimit));
}
