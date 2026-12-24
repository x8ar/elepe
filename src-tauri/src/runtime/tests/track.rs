//! The track shown, as the driver sends it.

use std::time::Duration;

use elepe_core::model::{Side, SidePlan};
use elepe_core::turntable::{Command, State};

use super::{Bench, album, album_ms, bench, elapse, secs, sleepy_bench};

/// The index on its side of the track each state names, a repeat left out.
fn tracks_sent(views: &[crate::runtime::TurntableView]) -> Vec<usize> {
    let mut tracks: Vec<usize> = views
        .iter()
        .filter_map(|view| view.position.map(|position| position.track))
        .collect();
    tracks.dedup();
    tracks
}

#[tokio::test(start_paused = true)]
async fn a_state_sent_after_a_sleep_over_two_starts_names_the_third_track() {
    // Side A: the second track starts at 3:00 and the third at 7:00.
    let (bench, clock) = sleepy_bench(album(&[3, 4, 3]));
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(150)).await;
    let before = bench.events.views().len();

    clock.sleep(secs(300));
    elapse(secs(31)).await;

    let views = bench.events.views();
    assert_eq!(
        views[before].position.map(|position| position.track),
        Some(2),
        "the first state of the wake, before any read"
    );
    assert_eq!(tracks_sent(&views), [0, 2]);
}

/// Puts the whole album on one side, which the packing would split over two.
async fn load_one_side(bench: &Bench) {
    let side = Side {
        label: 'A',
        tracks: 0..bench.album.tracks.len(),
        duration_ms: bench
            .album
            .tracks
            .iter()
            .map(|t| u64::from(t.duration_ms))
            .sum(),
        blank: false,
    };
    bench
        .send(Command::Load {
            album: bench.album.clone(),
            plan: SidePlan { sides: vec![side] },
        })
        .await;
}

/// When the player is read while a 22 minute side of these tracks plays out.
async fn reads_of_a_side(durations: &[u32], stuck: bool, latency: Duration) -> Vec<Duration> {
    let bench = bench(album_ms(durations));
    if stuck {
        bench.player.set_stuck_end();
    }
    bench.player.set_latency(latency);
    load_one_side(&bench).await;
    bench.drop_needle().await;

    elapse(secs(22 * 60 + 20)).await;

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    bench.player.polls()
}

#[tokio::test(start_paused = true)]
async fn the_tracks_of_a_side_move_none_of_its_reads() {
    // With one track there is never a start to wait for. The six share its 22
    // minutes; one of them has no length, and the first start is at 4:00.
    let one = [1_320_000];
    let six = [240_000, 173_137, 0, 500_000, 386_863, 20_000];
    for stuck in [false, true] {
        for latency in [secs(0), secs(3)] {
            let without = reads_of_a_side(&one, stuck, latency).await;
            let with = reads_of_a_side(&six, stuck, latency).await;

            assert_eq!(with, without, "stuck: {stuck}, latency: {latency:?}");
            if latency.is_zero() {
                assert!(with.contains(&secs(240)), "a read on the first start");
            }
        }
    }
}
