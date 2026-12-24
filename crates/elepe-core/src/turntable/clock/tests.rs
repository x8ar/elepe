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
        (60_000, secs(30)),
        (1_300_000, secs(30)),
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
fn falling_back_takes_more_than_the_tolerance() {
    for (drift, back) in [
        (-3_001, true),
        (-3_000, false),
        (-1, false),
        (0, false),
        (5_000, false),
    ] {
        assert_eq!(fell_back(drift), back, "drift {drift}");
    }
}

#[test]
fn the_forced_check_comes_when_the_grace_runs_out() {
    assert_eq!(FINAL_CHECK_DELAY, Duration::from_millis(RUNOUT_GRACE_MS));
    assert_eq!(FINAL_CHECK_DELAY, Duration::from_millis(1_500));
    assert_eq!(WATCH_POLL, secs(30));
    assert_eq!(WATCH_LIMIT, secs(300));
}

#[test]
fn the_runout_bounds_are_a_two_second_tail_and_a_grace_of_one_and_a_half() {
    assert_eq!(RUNOUT_TAIL_MS, 2_000);
    assert_eq!(RUNOUT_GRACE_MS, 1_500);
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
fn the_last_track_playing_to_its_end_is_never_a_runout() {
    let layout = side();
    // The last track is 240,000 ms long. 1,500 ms from its end is 238,500, and
    // the player freezes 1,000 ms from its end, at 239,000: all still playing.
    // (estimate, progress, where the clock goes)
    let cases = [
        (618_000, 238_500, 618_500),
        (618_000, 238_499, 618_499),
        (619_500, 239_000, 619_500),
        (619_000, 239_000, 619_000),
    ];
    for (estimate, progress, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(&snapshot(true, 2, progress))),
            Reading::Playing { side_ms },
            "estimate {estimate}, progress {progress}"
        );
    }
}

#[test]
fn a_near_the_end_position_on_an_earlier_track_is_not_a_runout() {
    let layout = side();
    let reading = read(&layout, 199_000, Some(&snapshot(true, 0, 199_000)));
    assert_eq!(reading, Reading::Playing { side_ms: 199_000 });
}

/// A runout that ended the side, at `side_ms`.
fn ended(side_ms: u64) -> Reading {
    Reading::Runout {
        cause: RunoutCause::Ended,
        side_ms,
    }
}

#[test]
fn a_clean_stop_on_the_first_track_in_the_tail_is_the_end() {
    let layout = side();
    // The side is 620,000 ms: the tail starts at 618,000. The player reports
    // the first track at 0, but the clock decides, and it is capped at the end.
    for (estimate, side_ms) in [(618_000, 618_000), (621_000, 620_000)] {
        assert_eq!(
            read(&layout, estimate, Some(&snapshot(false, 0, 0))),
            ended(side_ms),
            "estimate {estimate}"
        );
    }
}

#[test]
fn a_stop_before_the_tail_is_a_pause_on_any_track() {
    let layout = side();
    // (estimate, snapshot, where the needle stopped)
    let cases = [
        (480_000, snapshot(false, 2, 100_000), 480_000),
        (617_999, snapshot(false, 0, 0), 0),
    ];
    for (estimate, snap, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(&snap)),
            Reading::Paused { side_ms },
            "estimate {estimate}, {snap:?}"
        );
    }
}

#[test]
fn a_stop_reported_ahead_of_the_clock_in_the_tail_is_the_end() {
    let layout = side();
    // The player says 619,000 while the clock lags at 617,000: it is the end.
    assert_eq!(
        read(&layout, 617_000, Some(&snapshot(false, 2, 239_000))),
        ended(619_000)
    );
}

#[test]
fn no_player_is_the_end_in_the_tail_and_a_missing_device_before_it() {
    let layout = side();
    let cases = [
        (617_999, Reading::NoPlayer),
        (618_000, ended(618_000)),
        (700_000, ended(620_000)),
    ];
    for (estimate, reading) in cases {
        assert_eq!(
            read(&layout, estimate, None),
            reading,
            "estimate {estimate}"
        );
    }
}

#[test]
fn a_frozen_reading_in_the_tail_does_not_pull_the_clock_back() {
    let layout = side();
    // (estimate, progress reported on the last track, where the clock goes)
    let cases = [
        // Frozen behind the clock, and a dip of 200 ms: the clock is kept.
        (618_400, 238_200, 618_400),
        (619_000, 238_200, 619_000),
        // Frozen where the player does freeze, 1 s before the end, and the
        // dip of 200 ms the probes saw there.
        (619_500, 239_000, 619_500),
        (619_200, 238_800, 619_200),
        // Ahead of the clock: forward corrections are always taken.
        (618_000, 238_300, 618_300),
    ];
    for (estimate, progress, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(&snapshot(true, 2, progress))),
            Reading::Playing { side_ms },
            "estimate {estimate}, progress {progress}"
        );
    }
}

#[test]
fn a_reading_behind_the_clock_outside_the_tail_is_followed() {
    let layout = side();
    // The measured position (617,000) is before the tail: it is a seek back.
    let cases = [(619_000, 237_000, 617_000), (600_000, 200_000, 580_000)];
    for (estimate, progress, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(&snapshot(true, 2, progress))),
            Reading::Playing { side_ms },
            "estimate {estimate}, progress {progress}"
        );
    }
}

#[test]
fn a_player_stuck_in_the_tail_is_a_runout_once_the_grace_is_over() {
    let layout = side();
    // Frozen, still "playing", while the clock runs on: at 618,200, where an
    // old reading froze, and at 619,000 and 618,800, where the player does.
    for progress in [238_200, 239_000, 238_800] {
        let frozen = snapshot(true, 2, progress);
        assert_eq!(
            read(&layout, 621_499, Some(&frozen)),
            Reading::Playing { side_ms: 621_499 },
            "progress {progress}"
        );
        assert_eq!(
            read(&layout, 621_500, Some(&frozen)),
            Reading::Runout {
                cause: RunoutCause::Stuck,
                side_ms: 620_000
            },
            "progress {progress}"
        );
    }
}

#[test]
fn stopping_before_the_last_track_is_only_a_pause() {
    let layout = side();
    let reading = read(&layout, 250_000, Some(&snapshot(false, 1, 40_000)));
    assert_eq!(reading, Reading::Paused { side_ms: 240_000 });
}

#[test]
fn a_stop_measured_inside_the_last_two_seconds_is_the_end() {
    let layout = side();
    // The last 2 s of the side start 238,000 ms into the last track.
    // (estimate, progress, where the end is put)
    let cases = [
        (300_000, 238_000, 618_000),
        (618_000, 239_000, 619_000),
        (700_000, 238_000, 620_000),
    ];
    for (estimate, progress, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(&snapshot(false, 2, progress))),
            ended(side_ms),
            "estimate {estimate}, progress {progress}"
        );
    }
}

#[test]
fn a_pause_seen_after_the_clocks_end_is_still_a_pause() {
    let layout = side();
    // Stopped outside the last 2 s of the side, on each track in turn:
    // (track, progress, where the needle stopped)
    let cases = [
        (0, 1, 1),
        (0, 100_000, 100_000),
        (1, 0, 200_000),
        (1, 40_000, 240_000),
        (2, 0, 380_000),
        (2, 237_999, 617_999),
    ];
    for estimate in [618_000, 620_000, 900_000] {
        for (track, progress, side_ms) in cases {
            assert_eq!(
                read(&layout, estimate, Some(&snapshot(false, track, progress))),
                Reading::Paused { side_ms },
                "estimate {estimate}, track {track}, progress {progress}"
            );
        }
    }
}

#[test]
fn a_clean_stop_is_told_by_its_uri_on_a_side_that_repeats_its_first_track() {
    // The first track comes back as the third, so the copy nearest to the
    // clock is not the first one.
    let tracks: Vec<Track> = [(0, 200_000), (1, 180_000), (0, 240_000)]
        .iter()
        .map(|&(id, duration_ms)| Track {
            uri: format!("spotify:track:{id}"),
            title: format!("Track {id}"),
            duration_ms,
            disc_number: None,
        })
        .collect();
    let layout = SideLayout::new('A', &tracks);

    for (estimate, side_ms) in [(618_000, 618_000), (621_000, 620_000)] {
        assert_eq!(
            read(&layout, estimate, Some(&snapshot(false, 0, 0))),
            ended(side_ms),
            "estimate {estimate}"
        );
    }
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
        (700_000, &foreign, RunoutCause::OffSide, 620_000),
        (300_000, &foreign, RunoutCause::OffSide, 300_000),
        // Nothing playing at the end is the end itself, not something else.
        (620_000, &nothing, RunoutCause::Ended, 620_000),
    ];
    for (estimate, snap, cause, side_ms) in cases {
        assert_eq!(
            read(&layout, estimate, Some(snap)),
            Reading::Runout { cause, side_ms },
            "estimate {estimate}, {snap:?}"
        );
    }
}

#[test]
fn no_item_while_playing_is_off_side_at_any_time() {
    let layout = side();
    let nothing = PlaybackSnapshot {
        is_playing: true,
        track_uri: None,
        progress_ms: 0,
        volume: DeviceVolume::Unsupported,
    };
    for estimate in [100_000, 617_999, 619_000, 700_000] {
        assert_eq!(
            read(&layout, estimate, Some(&nothing)),
            Reading::Runout {
                cause: RunoutCause::OffSide,
                side_ms: estimate.min(620_000)
            },
            "estimate {estimate}"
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
