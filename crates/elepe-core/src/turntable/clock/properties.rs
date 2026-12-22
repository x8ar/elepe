//! Invariants of the clock and of snapshot reading.

use std::time::Duration;

use proptest::prelude::*;

use super::*;
use crate::model::Track;
use crate::ports::DeviceVolume;

fn layout(durations: &[u32]) -> SideLayout {
    let tracks: Vec<Track> = durations
        .iter()
        .enumerate()
        .map(|(i, &d)| Track {
            uri: format!("spotify:track:{i}"),
            title: String::new(),
            duration_ms: d,
            disc_number: None,
        })
        .collect();
    SideLayout::new('A', &tracks)
}

fn durations() -> impl Strategy<Value = Vec<u32>> {
    prop::collection::vec(1_u32..=600_000, 1..=8)
}

proptest! {
    #[test]
    fn polling_stays_within_its_bounds_and_never_speeds_up_with_more_time(
        a in 0_u64..=10_000_000,
        b in 0_u64..=10_000_000,
    ) {
        let (low, high) = if a <= b { (a, b) } else { (b, a) };
        prop_assert!(poll_interval(low) >= MIN_POLL && poll_interval(high) <= MAX_POLL);
        prop_assert!(poll_interval(low) <= poll_interval(high));
    }

    #[test]
    fn a_running_clock_never_goes_backwards(
        start in 0_u64..=1_000_000,
        first in 0_u64..=100_000,
        second in 0_u64..=100_000,
    ) {
        let clock = SideClock::running(start, Duration::ZERO);
        let t1 = Duration::from_millis(first);
        let t2 = t1 + Duration::from_millis(second);
        prop_assert!(clock.position_ms(t1) >= start);
        prop_assert!(clock.position_ms(t2) >= clock.position_ms(t1));
    }

    #[test]
    fn correcting_lands_exactly_on_the_measurement(
        start in 0_u64..=1_000_000,
        elapsed in 0_u64..=100_000,
        measured in 0_u64..=1_000_000,
    ) {
        let mut clock = SideClock::running(start, Duration::ZERO);
        let now = Duration::from_millis(elapsed);
        let estimated = clock.position_ms(now);

        let drift = clock.correct(measured, now);

        prop_assert_eq!(clock.position_ms(now), measured);
        prop_assert_eq!(i128::from(drift), i128::from(measured) - i128::from(estimated));
    }

    #[test]
    fn an_item_that_is_not_on_the_side_is_always_a_runout(
        durations in durations(),
        estimate in 0_u64..=5_000_000,
        is_playing in any::<bool>(),
        progress in 0_u32..=600_000,
    ) {
        let side = layout(&durations);
        let snapshot = PlaybackSnapshot {
            is_playing,
            track_uri: Some("spotify:track:somewhere-else".into()),
            progress_ms: progress,
            volume: DeviceVolume::Unsupported,
        };
        // Playing it, or stopped before the tail, is another item; stopped in
        // the tail is the side ending.
        let in_tail = estimate + RUNOUT_TAIL_MS >= side.duration_ms();
        let expected = if is_playing || !in_tail {
            RunoutCause::OffSide
        } else {
            RunoutCause::Ended
        };

        match read(&side, estimate, Some(&snapshot)) {
            Reading::Runout { cause, side_ms } => {
                prop_assert_eq!(cause, expected);
                prop_assert!(side_ms <= side.duration_ms());
            }
            other => prop_assert!(false, "expected a runout, got {other:?}"),
        }
    }

    #[test]
    fn a_stop_outside_the_tail_that_is_not_a_clean_stop_is_never_a_runout(
        durations in prop::collection::vec(10_000_u32..=600_000, 1..=8),
        pick in any::<prop::sample::Index>(),
        into_track in any::<prop::sample::Index>(),
        estimate in 0_u64..=5_000_000,
    ) {
        let side = layout(&durations);
        let track = pick.index(side.track_count());
        let length = side.track_duration_ms(track).unwrap_or(0);
        let progress = into_track.index(usize::try_from(length).unwrap_or(1));
        let progress = u64::try_from(progress).unwrap_or(0);
        let measured = side.track_start_ms(track).unwrap_or(0) + progress;
        // Before the last 2 s of the side, and not its first track at 0.
        prop_assume!(measured + RUNOUT_TAIL_MS < side.duration_ms());
        prop_assume!(track != 0 || progress != 0);
        let snapshot = PlaybackSnapshot {
            is_playing: false,
            track_uri: Some(format!("spotify:track:{track}")),
            progress_ms: u32::try_from(progress).unwrap_or(u32::MAX),
            volume: DeviceVolume::Unsupported,
        };

        let reading = read(&side, estimate, Some(&snapshot));

        prop_assert_eq!(reading, Reading::Paused { side_ms: measured });
    }

    #[test]
    fn a_stop_measured_inside_the_tail_is_always_the_end_and_played_through(
        durations in durations(),
        back in 0_u64..=RUNOUT_TAIL_MS,
        estimate in 0_u64..=5_000_000,
    ) {
        let side = layout(&durations);
        let measured = side.duration_ms().saturating_sub(back);
        let (track, progress) = side.locate(measured).unwrap_or((0, 0));
        let snapshot = PlaybackSnapshot {
            is_playing: false,
            track_uri: Some(format!("spotify:track:{track}")),
            progress_ms: u32::try_from(progress).unwrap_or(u32::MAX),
            volume: DeviceVolume::Unsupported,
        };

        match read(&side, estimate, Some(&snapshot)) {
            Reading::Runout { cause, side_ms } => {
                prop_assert_eq!(cause, RunoutCause::Ended);
                prop_assert!(side_ms <= side.duration_ms());
                prop_assert!(side_ms + DRIFT_TOLERANCE_MS >= side.duration_ms());
            }
            other => prop_assert!(false, "expected the end, got {other:?}"),
        }
    }

    #[test]
    fn before_the_tail_a_stop_on_the_side_is_a_pause(
        durations in prop::collection::vec(60_000_u32..=600_000, 1..=8),
        measured in 0_u64..58_000,
        estimate in 0_u64..58_000,
    ) {
        // Every side lasts a minute or more, so both are before the tail.
        let side = layout(&durations);
        let (track, offset) = side.locate(measured).unwrap_or((0, 0));
        let snapshot = PlaybackSnapshot {
            is_playing: false,
            track_uri: Some(format!("spotify:track:{track}")),
            progress_ms: u32::try_from(offset).unwrap_or(u32::MAX),
            volume: DeviceVolume::Unsupported,
        };

        let reading = read(&side, estimate, Some(&snapshot));

        prop_assert_eq!(reading, Reading::Paused { side_ms: measured });
    }

    #[test]
    fn a_tail_reading_never_pulls_the_clock_back(
        durations in durations(),
        estimate in 0_u64..=5_000_000,
        back in 0_u64..=RUNOUT_TAIL_MS,
    ) {
        let side = layout(&durations);
        let last = side.track_count() - 1;
        let length = side.track_duration_ms(last).unwrap_or(0);
        // Playing the last track, `back` before its end: inside the tail.
        let snapshot = PlaybackSnapshot {
            is_playing: true,
            track_uri: Some(format!("spotify:track:{last}")),
            progress_ms: u32::try_from(length.saturating_sub(back)).unwrap_or(u32::MAX),
            volume: DeviceVolume::Unsupported,
        };

        if let Reading::Playing { side_ms } = read(&side, estimate, Some(&snapshot)) {
            prop_assert!(side_ms >= estimate, "{side_ms} < {estimate}");
        }
    }

    #[test]
    fn the_last_track_playing_on_the_side_before_its_end_is_never_a_runout(
        durations in durations(),
        before_the_end in any::<prop::sample::Index>(),
        progress in any::<prop::sample::Index>(),
    ) {
        let side = layout(&durations);
        let last = side.track_count() - 1;
        let length = side.track_duration_ms(last).unwrap_or(0);
        // The clock is anywhere before the end of the side, and the player is
        // anywhere on the last track, up to its very end.
        let estimate = before_the_end.index(usize::try_from(side.duration_ms()).unwrap_or(1));
        let estimate = u64::try_from(estimate).unwrap_or(0);
        let progress = progress.index(usize::try_from(length).unwrap_or(1).saturating_add(1));
        let snapshot = PlaybackSnapshot {
            is_playing: true,
            track_uri: Some(format!("spotify:track:{last}")),
            progress_ms: u32::try_from(progress).unwrap_or(u32::MAX),
            volume: DeviceVolume::Unsupported,
        };

        let reading = read(&side, estimate, Some(&snapshot));

        prop_assert!(matches!(reading, Reading::Playing { .. }), "{reading:?}");
    }

    #[test]
    fn playing_before_the_last_track_never_ends_the_side(
        durations in prop::collection::vec(1_u32..=600_000, 2..=8),
        pick in any::<prop::sample::Index>(),
        fraction in 0.0_f64..=1.0,
        estimate in 0_u64..=5_000_000,
    ) {
        let side = layout(&durations);
        let track = pick.index(side.track_count() - 1);
        let length = side.track_duration_ms(track).unwrap_or(0);
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss)]
        let progress = (length as f64 * fraction) as u32;
        let snapshot = PlaybackSnapshot {
            is_playing: true,
            track_uri: Some(format!("spotify:track:{track}")),
            progress_ms: progress,
            volume: DeviceVolume::Unsupported,
        };

        let reading = read(&side, estimate, Some(&snapshot));
        let start = side.track_start_ms(track).unwrap_or(0);
        prop_assert!(
            matches!(reading, Reading::Playing { side_ms, .. } if side_ms == start + u64::from(progress)),
            "{reading:?}"
        );
    }
}
