//! When the player misbehaves: no device, Spotify carrying on, failed pauses.

use std::sync::Arc;

use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, Fault, SideListen, State};

use super::{Collector, bench, elapse, ms, secs, short_record};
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
async fn a_device_that_disappears_mid_side_lifts_the_needle() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(15)).await;

    bench.player.set_no_device();
    elapse(secs(600)).await;

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::NeedleUp { side: 0 });
    assert_eq!(view.fault, Some(Fault::NoDevice));
    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(20)]);
}

#[tokio::test(start_paused = true)]
async fn a_spotify_that_jumps_to_other_content_is_paused() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(30_500)).await;

    bench.player.leak_now();
    elapse(secs(20)).await;

    assert_eq!(bench.player.pauses(), [secs(40)]);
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
async fn a_failed_pause_at_the_runout_is_reported_and_retried_within_a_second() {
    let bench = bench(short_record());
    bench.player.set_autoplay();
    bench.player.fail_next_pause(PortErrorKind::Network);
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(130)).await;

    let pauses = bench.player.pauses();
    assert_eq!(pauses.len(), 2);
    assert_eq!(pauses[1].saturating_sub(pauses[0]), secs(1));
    assert_eq!(bench.events.pause_failures(), [Fault::Unreachable]);
    assert!(!bench.player.is_playing());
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
