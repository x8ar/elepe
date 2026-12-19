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

        match read(&side, estimate, Some(&snapshot)) {
            Reading::Runout { cause, side_ms } => {
                prop_assert_eq!(cause, RunoutCause::OffSide);
                prop_assert!(side_ms <= side.duration_ms());
            }
            other => prop_assert!(false, "expected a runout, got {other:?}"),
        }
    }

    #[test]
    fn the_last_track_near_its_end_is_always_a_runout(
        durations in durations(),
        estimate in 0_u64..=5_000_000,
        is_playing in any::<bool>(),
        slack in 0_u64..=RUNOUT_MARGIN_MS,
    ) {
        let side = layout(&durations);
        let last = side.track_count() - 1;
        let length = side.track_duration_ms(last).unwrap_or(0);
        let progress = u32::try_from(length.saturating_sub(slack)).unwrap_or(u32::MAX);
        let snapshot = PlaybackSnapshot {
            is_playing,
            track_uri: Some(format!("spotify:track:{last}")),
            progress_ms: progress,
            volume: DeviceVolume::Unsupported,
        };

        let is_runout = matches!(read(&side, estimate, Some(&snapshot)), Reading::Runout { .. });
        prop_assert!(is_runout);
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
