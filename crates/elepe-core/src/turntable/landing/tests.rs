//! The landing verdict and the staged schedule, on fake instants.

use super::*;
use crate::model::Track;
use crate::ports::DeviceVolume;

fn track(uri: &str) -> Track {
    Track {
        uri: uri.into(),
        title: uri.into(),
        duration_ms: 200_000,
        disc_number: None,
    }
}

/// A side of six distinct tracks: `spotify:track:0` to `spotify:track:5`.
fn side() -> SideLayout {
    let tracks: Vec<Track> = (0..6)
        .map(|n| track(&format!("spotify:track:{n}")))
        .collect();
    SideLayout::new('A', &tracks)
}

fn snapshot(uri: Option<&str>, is_playing: bool) -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing,
        track_uri: uri.map(str::to_owned),
        progress_ms: 1_000,
        volume: DeviceVolume::Unsupported,
    }
}

fn playing(n: usize) -> PlaybackSnapshot {
    snapshot(Some(&format!("spotify:track:{n}")), true)
}

// --- the verdict ---

#[test]
fn the_requested_track_playing_is_right() {
    assert_eq!(landed_on(&side(), 5, Some(&playing(5))), Verdict::Right);
    assert_eq!(landed_on(&side(), 0, Some(&playing(0))), Verdict::Right);
}

#[test]
fn another_track_of_the_side_playing_is_wrong_and_says_which() {
    assert_eq!(
        landed_on(&side(), 5, Some(&playing(0))),
        Verdict::Wrong { found: 0 }
    );
    assert_eq!(
        landed_on(&side(), 0, Some(&playing(4))),
        Verdict::Wrong { found: 4 }
    );
}

#[test]
fn a_paused_track_of_the_side_is_inconclusive() {
    let paused_right = snapshot(Some("spotify:track:5"), false);
    let paused_other = snapshot(Some("spotify:track:0"), false);
    assert_eq!(
        landed_on(&side(), 5, Some(&paused_right)),
        Verdict::Inconclusive
    );
    assert_eq!(
        landed_on(&side(), 5, Some(&paused_other)),
        Verdict::Inconclusive
    );
}

#[test]
fn no_snapshot_is_inconclusive() {
    assert_eq!(landed_on(&side(), 5, None), Verdict::Inconclusive);
}

#[test]
fn a_snapshot_with_no_track_is_inconclusive() {
    assert_eq!(
        landed_on(&side(), 5, Some(&snapshot(None, true))),
        Verdict::Inconclusive
    );
}

#[test]
fn a_track_that_is_not_on_the_side_is_a_stale_read_and_inconclusive() {
    let stale = snapshot(Some("spotify:track:before-the-drop"), true);
    assert_eq!(landed_on(&side(), 5, Some(&stale)), Verdict::Inconclusive);
}

#[test]
fn a_uri_that_appears_twice_on_the_side_is_right_at_either_position() {
    let tracks: Vec<Track> = ["a", "b", "c", "a"]
        .iter()
        .map(|n| track(&format!("spotify:track:{n}")))
        .collect();
    let layout = SideLayout::new('A', &tracks);
    let a = snapshot(Some("spotify:track:a"), true);

    assert_eq!(landed_on(&layout, 0, Some(&a)), Verdict::Right);
    assert_eq!(landed_on(&layout, 3, Some(&a)), Verdict::Right);
    // Another track asked for: the repeated one is found where it is nearest.
    assert_eq!(landed_on(&layout, 2, Some(&a)), Verdict::Wrong { found: 3 });
}

#[test]
fn a_requested_track_the_side_lacks_can_never_be_judged() {
    assert_eq!(
        landed_on(&side(), 6, Some(&playing(0))),
        Verdict::Inconclusive
    );
}
