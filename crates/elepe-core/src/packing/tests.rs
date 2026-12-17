//! Example-based tests, one per scenario of the `side-packing` spec.

use super::*;
use crate::model::Side;

const MIN: u32 = 60_000;
const LIMIT: u64 = 22 * MIN as u64;

fn pack_minutes(minutes: &[u32]) -> SidePlan {
    let durations: Vec<u32> = minutes.iter().map(|m| m * MIN).collect();
    pack_durations(&durations, PackingPolicy::default())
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
    // [1 | 2] and [2 | 1] have the same cost; the earlier cut wins.
    let plan = pack_minutes(&[1, 1, 1]);
    assert_eq!(track_counts(&plan), [1, 2]);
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
