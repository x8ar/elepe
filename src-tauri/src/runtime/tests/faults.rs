//! When the player misbehaves: no device, Spotify carrying on, failed pauses.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, Fault, SideListen, State};

use super::{Bench, Collector, bench, elapse, ms, secs, short_record};
use crate::runtime::{DriverError, RuntimeClock, driver};

#[tokio::test(start_paused = true)]
async fn dropping_the_needle_with_no_device_says_so_and_stays_quiet() {
    let bench = bench(short_record());
    bench.player.set_no_device();
    bench.load().await;

    let view = bench.drop_needle().await;
    elapse(secs(600)).await;

    assert_eq!(view.state, State::NeedleUp { side: 0 });
    assert_eq!(view.fault, Some(Fault::NoDevice));
    assert_eq!(bench.player.plays().len(), 1);
    assert!(
        bench.player.polls().is_empty(),
        "no polling without a needle down"
    );
}

#[tokio::test(start_paused = true)]
async fn a_drop_refused_to_slow_down_leaves_the_needle_up_and_nothing_starts_later() {
    let bench = bench(short_record());
    bench.player.fail_next_play(PortErrorKind::RateLimited {
        retry_after: Some(secs(20)),
    });
    bench.load().await;

    let view = bench.drop_needle().await;
    elapse(secs(600)).await;

    assert_eq!(view.state, State::NeedleUp { side: 0 });
    assert_eq!(view.fault, Some(Fault::RateLimited));
    assert_eq!(bench.player.plays().len(), 1);
    assert!(!bench.player.is_playing());
    assert!(
        bench.player.polls().is_empty(),
        "no polling without a needle down"
    );
}

#[tokio::test(start_paused = true)]
async fn a_device_that_disappears_mid_side_lifts_the_needle() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(45)).await;

    bench.player.set_no_device();
    elapse(secs(600)).await;

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::NeedleUp { side: 0 });
    assert_eq!(view.fault, Some(Fault::NoDevice));
    assert_eq!(bench.player.polls(), [ms(300), secs(30), secs(60)]);
}

#[tokio::test(start_paused = true)]
async fn a_spotify_that_jumps_to_other_content_is_paused() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(30_500)).await;

    bench.player.leak_now();
    elapse(secs(40)).await;

    assert_eq!(bench.player.pauses(), [secs(60)]);
    assert!(!bench.player.is_playing());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(
        bench.events.listens(),
        [SideListen {
            album_id: "album-1".into(),
            placement: 1,
            side: 'A',
            completed: false,
            skipped: false,
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn a_failed_pause_at_the_runout_is_reported_and_retried_after_thirty_seconds() {
    let bench = bench(short_record());
    bench.player.set_autoplay();
    bench.player.fail_next_pause(PortErrorKind::Network);
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(160)).await;

    let pauses = bench.player.pauses();
    assert_eq!(pauses.len(), 2, "{pauses:?}");
    assert_eq!(pauses[1].saturating_sub(pauses[0]), secs(30));
    assert_eq!(bench.events.pause_failures(), [Fault::Unreachable]);
    assert!(!bench.player.is_playing());
}

/// Side A of the short record running on into other music, with the first
/// pause of the runout failing with `kind`.
async fn carrying_on(kind: PortErrorKind) -> Bench {
    let bench = bench(short_record());
    bench.player.set_autoplay();
    bench.player.fail_next_pause(kind);
    bench.load().await;
    bench.drop_needle().await;
    bench
}

#[tokio::test(start_paused = true)]
async fn a_refused_runout_pause_waits_as_long_as_asked() {
    let bench = carrying_on(PortErrorKind::RateLimited {
        retry_after: Some(secs(45)),
    })
    .await;

    elapse(secs(200)).await;

    // The first read after the wait, thirty seconds apart as they are.
    let pauses = bench.player.pauses();
    assert_eq!(pauses.len(), 2, "{pauses:?}");
    assert_eq!(pauses[1].saturating_sub(pauses[0]), secs(60));
    assert!(!bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn a_look_does_not_bring_the_runout_pause_forward() {
    let bench = carrying_on(PortErrorKind::Network).await;
    elapse(secs(130)).await;
    let reads = bench.player.polls().len();

    bench.handle.look().await.expect("the driver runs");

    assert_eq!(bench.player.polls().len(), reads + 1, "the look read");
    assert_eq!(bench.player.pauses().len(), 1);
    elapse(secs(40)).await;
    assert_eq!(bench.player.pauses().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_failed_runout_pause_is_not_sent_after_the_watch() {
    let bench = carrying_on(PortErrorKind::Network).await;
    for _ in 0..40 {
        bench.player.fail_next_pause(PortErrorKind::Network);
    }

    elapse(secs(60 * 60)).await;

    let pauses = bench.player.pauses();
    let watch_ends = secs(120 + 5 * 60);
    assert!(
        pauses.len() > 1 && pauses.iter().all(|at| *at <= watch_ends),
        "{pauses:?}"
    );
    let gaps: Vec<_> = pauses
        .windows(2)
        .map(|w| w[1].saturating_sub(w[0]))
        .collect();
    assert!(gaps.iter().all(|gap| *gap >= secs(30)), "{gaps:?}");
    assert!(bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn a_failed_pause_when_lifting_the_needle_is_reported() {
    let bench = bench(short_record());
    bench.player.fail_next_pause(PortErrorKind::Network);
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(5)).await;

    let view = bench.send(Command::LiftNeedle).await;

    assert_eq!(view.state, State::NeedleUp { side: 0 });
    assert_eq!(bench.events.pause_failures(), [Fault::Unreachable]);
}

#[tokio::test(start_paused = true)]
async fn failed_reads_after_the_end_stop_and_the_needle_rests_in_the_runout() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    // Past the landing read, every read fails until the failures run out.
    elapse(ms(400)).await;
    for _ in 0..40 {
        bench.player.fail_next_state(PortErrorKind::Network);
    }

    // The side is two minutes long: it is given up five minutes after that.
    elapse(secs(419)).await;
    let waiting = bench.handle.view().await.expect("the driver runs");
    elapse(secs(2)).await;
    let view = bench.handle.view().await.expect("the driver runs");

    assert_eq!(waiting.state, State::Playing { side: 0 });
    assert_eq!(view.state, State::Runout { side: 0 });
    let after_the_end: Vec<_> = bench
        .player
        .polls()
        .into_iter()
        .filter(|at| *at > secs(121))
        .collect();
    let gaps: Vec<_> = after_the_end
        .windows(2)
        .map(|w| w[1].saturating_sub(w[0]))
        .collect();
    assert_eq!(gaps.last(), Some(&secs(30)));
    assert!(gaps.iter().all(|gap| *gap <= secs(30)), "{gaps:?}");
    assert!(after_the_end.len() < 20, "{after_the_end:?}");
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
    assert_eq!(bench.events.listens(), [unheard()]);
}

#[tokio::test(start_paused = true)]
async fn the_end_is_given_up_without_a_read_under_the_quota_pause() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    // The first poll, then the check at the end plus the grace.
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });

    elapse(secs(421)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(30), ms(121_500)]);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.events.listens(), [unheard()]);
}

/// Side A of the short record, left without being heard to its end.
fn unheard() -> SideListen {
    SideListen {
        album_id: "album-1".into(),
        placement: 1,
        side: 'A',
        completed: false,
        skipped: false,
    }
}

#[tokio::test(start_paused = true)]
async fn the_driver_stops_when_the_last_handle_is_dropped() {
    let bench = bench(short_record());
    let super::Bench { handle, task, .. } = bench;

    drop(handle);

    assert!(task.await.is_ok());
}

#[tokio::test(start_paused = true)]
async fn talking_to_a_stopped_driver_is_an_error() {
    let clock = Arc::new(RuntimeClock::new());
    let player = super::sim::SimPlayer::new(clock.clone(), &[]);
    let (handle, task) = driver(player, clock, Arc::new(Collector::default()));

    drop(task);

    assert_eq!(handle.view().await, Err(DriverError::Stopped));
    assert_eq!(
        handle.command(Command::Eject).await,
        Err(DriverError::Stopped)
    );
}
