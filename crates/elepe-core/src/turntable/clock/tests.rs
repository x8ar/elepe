//! The side clock driven by the fake time source, and the reading of snapshots.

use std::time::Duration;

use super::*;
use crate::model::{Track, UtcMillis};
use crate::ports::{Clock, DeviceVolume, PlaybackSnapshot};
use crate::testing::FakeClock;

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn fake() -> FakeClock {
    FakeClock::new(UtcMillis(0))
}

// --- the clock ---

#[test]
fn a_running_clock_advances_with_time() {
    let time = fake();
    let clock = SideClock::running(5_000, time.monotonic());

    time.advance(secs(2));
    assert_eq!(clock.position_ms(time.monotonic()), 7_000);

    time.advance(Duration::from_millis(500));
    assert_eq!(clock.position_ms(time.monotonic()), 7_500);
}

#[test]
fn a_stopped_clock_stays_put_and_can_run_on() {
    let time = fake();
    let mut clock = SideClock::running(5_000, time.monotonic());
    time.advance(secs(2));
    clock.stop(time.monotonic());
    time.advance(secs(60));

    assert!(!clock.is_running());
    assert_eq!(clock.position_ms(time.monotonic()), 7_000);

    clock.start(time.monotonic());
    time.advance(secs(3));
    assert!(clock.is_running());
    assert_eq!(clock.position_ms(time.monotonic()), 10_000);
}

#[test]
fn a_clock_stopped_from_the_start_holds_its_position() {
    let time = fake();
    let mut clock = SideClock::stopped(42_000);
    time.advance(secs(10));
    assert_eq!(clock.position_ms(time.monotonic()), 42_000);

    clock.start(time.monotonic());
    time.advance(secs(1));
    assert_eq!(clock.position_ms(time.monotonic()), 43_000);
}

#[test]
fn correct_re_anchors_and_reports_the_drift() {
    let time = fake();
    let mut clock = SideClock::running(10_000, time.monotonic());
    time.advance(secs(4));

    let ahead = clock.correct(16_500, time.monotonic());
    assert_eq!(ahead, 2_500, "the player is ahead of the local clock");
    assert_eq!(clock.position_ms(time.monotonic()), 16_500);
    time.advance(secs(1));
    assert_eq!(clock.position_ms(time.monotonic()), 17_500);

    let behind = clock.correct(12_000, time.monotonic());
    assert_eq!(behind, -5_500, "the player is behind the local clock");
    assert_eq!(clock.position_ms(time.monotonic()), 12_000);
}

#[test]
fn correct_keeps_a_frozen_clock_frozen() {
    let time = fake();
    let mut clock = SideClock::stopped(1_000);

    assert_eq!(clock.correct(4_000, time.monotonic()), 3_000);
    time.advance(secs(5));
    assert_eq!(clock.position_ms(time.monotonic()), 4_000);
}

#[test]
fn the_expected_end_is_now_plus_what_is_left() {
    let time = fake();
    let clock = SideClock::running(600_000, time.monotonic());
    time.advance(secs(10));

    // 610 s into a 1,200 s side: 590 s remain.
    assert_eq!(
        clock.expected_end(1_200_000, time.monotonic()),
        secs(10 + 590)
    );
    // Past the end: it is due now.
    assert_eq!(clock.expected_end(500_000, time.monotonic()), secs(10));
}

// --- adaptive polling ---

#[test]
fn polling_is_half_the_time_left_within_bounds() {
    let table = [
        (0, secs(1)),
        (1_000, secs(1)),
        (2_000, secs(1)),
        (6_000, secs(3)),
        (12_000, secs(6)),
        (20_000, secs(10)),
        (1_300_000, secs(10)),
    ];
    for (remaining_ms, expected) in table {
        assert_eq!(
            poll_interval(remaining_ms),
            expected,
            "remaining {remaining_ms} ms"
        );
    }
}

#[test]
fn only_a_jump_beyond_the_tolerance_counts_as_forward() {
    let table = [
        (0, false),
        (2_999, false),
        (3_000, false),
        (3_001, true),
        (-60_000, false),
    ];
    for (drift, forward) in table {
        assert_eq!(jumped_forward(drift), forward, "drift {drift}");
    }
}

#[test]
fn the_forced_check_comes_after_the_side_should_have_ended() {
    assert_eq!(FINAL_CHECK_DELAY, Duration::from_millis(750));
    assert_eq!(IDLE_POLL, secs(30));
}

// --- reading snapshots ---

/// Three tracks of 200 s, 180 s and 240 s: 620 s in all.
fn side() -> SideLayout {
    let durations = [200_000, 180_000, 240_000];
    let tracks: Vec<Track> = durations
        .iter()
        .enumerate()
        .map(|(i, &d)| Track {
            uri: format!("spotify:track:{i}"),
            title: format!("Track {i}"),
            duration_ms: d,
            disc_number: None,
        })
        .collect();
    SideLayout::new('A', &tracks)
}

fn snapshot(is_playing: bool, track: usize, progress_ms: u32) -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing,
        track_uri: Some(format!("spotify:track:{track}")),
        progress_ms,
        volume: DeviceVolume::Unsupported,
    }
}

#[test]
fn playing_on_the_side_reports_position_and_drift() {
    let layout = side();
    let cases = [
        // (estimate, snapshot, side position, drift)
        (50_000, snapshot(true, 0, 50_000), 50_000, 0),
        (50_000, snapshot(true, 0, 52_500), 52_500, 2_500),
        (205_000, snapshot(true, 1, 10_000), 210_000, 5_000),
        (400_000, snapshot(true, 0, 50_000), 50_000, -350_000),
        (390_000, snapshot(true, 2, 10_000), 390_000, 0),
    ];
    for (estimate, snap, side_ms, expected_drift) in cases {
        assert_eq!(
            read(&layout, estimate, Some(&snap)),
            Reading::Playing { side_ms },
            "estimate {estimate}, {snap:?}"
        );
        assert_eq!(
            drift_ms(side_ms, estimate),
            expected_drift,
            "estimate {estimate}"
        );
    }
}

#[test]
fn the_last_track_ends_the_side_within_the_margin() {
    let layout = side();
    // The last track is 240,000 ms long; 1,500 ms from its end is 238,500.
    let ending = read(&layout, 618_000, Some(&snapshot(true, 2, 238_500)));
    assert_eq!(
        ending,
        Reading::Runout {
            cause: RunoutCause::LastTrackEnding,
            side_ms: 618_500
        }
    );

    let still_playing = read(&layout, 618_000, Some(&snapshot(true, 2, 238_499)));
    assert_eq!(still_playing, Reading::Playing { side_ms: 618_499 });
}

#[test]
fn a_near_the_end_position_on_an_earlier_track_is_not_a_runout() {
    let layout = side();
    let reading = read(&layout, 199_000, Some(&snapshot(true, 0, 199_000)));
    assert_eq!(reading, Reading::Playing { side_ms: 199_000 });
}

#[test]
fn stopping_on_the_last_track_is_a_runout() {
    let layout = side();
    let reading = read(&layout, 480_000, Some(&snapshot(false, 2, 100_000)));
    assert_eq!(
        reading,
        Reading::Runout {
            cause: RunoutCause::LastTrackStopped,
            side_ms: 480_000
        }
    );
}

#[test]
fn stopping_before_the_last_track_is_only_a_pause() {
    let layout = side();
    let reading = read(&layout, 250_000, Some(&snapshot(false, 1, 40_000)));
    assert_eq!(reading, Reading::Paused { side_ms: 240_000 });
}

#[test]
fn another_item_means_the_side_ran_out() {
    let layout = side();
    let foreign = PlaybackSnapshot {
        is_playing: true,
        track_uri: Some("spotify:track:elsewhere".into()),
        progress_ms: 3_000,
        volume: DeviceVolume::Unsupported,
    };
    let nothing = PlaybackSnapshot {
        is_playing: false,
        track_uri: None,
        progress_ms: 0,
        volume: DeviceVolume::Unsupported,
    };
    let cases = [
        // The estimate is clamped to the length of the side.
        (700_000, &foreign, 620_000),
        (300_000, &foreign, 300_000),
        (620_000, &nothing, 620_000),
    ];
    for (estimate, snap, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(snap)),
            Reading::Runout {
                cause: RunoutCause::OffSide,
                side_ms
            },
            "estimate {estimate}, {snap:?}"
        );
    }
}

#[test]
fn a_blank_side_never_reads_as_playing() {
    let blank = SideLayout::new('B', &[]);
    let reading = read(&blank, 0, Some(&snapshot(true, 0, 1_000)));
    assert_eq!(
        reading,
        Reading::Runout {
            cause: RunoutCause::OffSide,
            side_ms: 0
        }
    );
}

#[test]
fn a_repeated_uri_is_matched_to_where_the_clock_expects_to_be() {
    let mut tracks: Vec<Track> = (0..3)
        .map(|i| Track {
            uri: format!("spotify:track:{i}"),
            title: String::new(),
            duration_ms: 100_000,
            disc_number: None,
        })
        .collect();
    tracks[2].uri = tracks[0].uri.clone();
    let layout = SideLayout::new('A', &tracks);

    // The clock expects the third track (210 s), so the repeated URI is it.
    let reading = read(&layout, 210_000, Some(&snapshot(true, 0, 11_000)));
    assert_eq!(reading, Reading::Playing { side_ms: 211_000 });
}
