//! Volume is not a turntable matter: the driver reports what the player says
//! and never asks for a change.

use elepe_core::ports::{DeviceVolume, PlaybackPort};
use elepe_core::turntable::State;

use super::super::PlayerVolume;
use super::sim::Call;
use super::{bench, elapse, secs, short_record};

#[tokio::test(start_paused = true)]
async fn the_view_carries_the_volume_the_last_poll_reported() {
    let bench = bench(short_record());
    bench.player.set_volume_level(Some(40));
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(31)).await;
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.volume, PlayerVolume::Device(DeviceVolume::Percent(40)));

    bench.player.set_volume_level(None);
    elapse(secs(30)).await;
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.volume, PlayerVolume::Device(DeviceVolume::Unsupported));

    bench.player.set_no_device();
    elapse(secs(30)).await;
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(
        view.volume,
        PlayerVolume::NoDevice,
        "a poll that found no player says so"
    );
}

#[tokio::test(start_paused = true)]
async fn a_load_before_any_poll_carries_no_volume_not_no_device() {
    let bench = bench(short_record());
    bench.player.set_volume_level(Some(40));

    bench.load().await;
    let view = bench.handle.view().await.expect("the driver runs");

    assert_eq!(view.volume, PlayerVolume::NotSeen);
}

#[tokio::test(start_paused = true)]
async fn an_eject_after_a_poll_keeps_the_volume_that_poll_saw() {
    let bench = bench(short_record());
    bench.player.set_volume_level(Some(40));
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(31)).await;
    bench.send(elepe_core::turntable::Command::Eject).await;

    let view = bench.handle.view().await.expect("the driver runs");

    assert_eq!(view.volume, PlayerVolume::Device(DeviceVolume::Percent(40)));
}

#[tokio::test(start_paused = true)]
async fn the_driver_never_sets_the_volume_on_its_own() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(200)).await;
    bench.handle.view().await.expect("the driver runs");

    assert!(
        bench
            .player
            .calls()
            .iter()
            .all(|(_, call)| !matches!(call, Call::SetVolume(_))),
        "{:?}",
        bench.player.calls()
    );
}

#[tokio::test(start_paused = true)]
async fn a_volume_change_is_not_a_skip_and_moves_nothing() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(15)).await;
    let before = bench.handle.view().await.expect("the driver runs");

    bench.player.set_volume(80).await.expect("the player obeys");
    elapse(secs(5)).await;
    let after = bench.handle.view().await.expect("the driver runs");

    assert_eq!(after.state, State::Playing { side: 0 });
    assert_eq!(after.fault, None);
    assert!(
        after.position.expect("a position").side_ms >= before.position.expect("a position").side_ms,
        "the needle only moves forward"
    );
    bench.send(elepe_core::turntable::Command::Eject).await;
    let listens = bench.events.listens();
    assert_eq!(listens.len(), 1);
    assert!(!listens[0].skipped, "{listens:?}");
}
