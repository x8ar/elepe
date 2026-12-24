//! The track shown, as the driver sends it.

use std::time::Duration;

use elepe_core::model::{Side, SidePlan};
use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, State};

use super::{Bench, album, album_ms, bench, elapse, ms, secs, sleepy_bench};

/// Side A of the spec: the second track starts at 200 s, the third at 440 s
/// and the side ends at 620 s.
const SIDE_A: [u32; 3] = [200_000, 240_000, 180_000];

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

/// The first state that names each track, a track come back to counted again:
/// its index, and how far into the side the clock was.
fn title_changes(views: &[crate::runtime::TurntableView]) -> Vec<(usize, u64)> {
    let mut changes: Vec<(usize, u64)> = views
        .iter()
        .filter_map(|view| view.position)
        .map(|position| (position.track, position.side_ms))
        .collect();
    changes.dedup_by_key(|change| change.0);
    changes
}

/// Side A dropped at instant zero, so that the clock reads as the time.
async fn playing_side_a() -> Bench {
    let bench = bench(album_ms(&SIDE_A));
    bench.load().await;
    bench.drop_needle().await;
    bench
}

#[tokio::test(start_paused = true)]
async fn the_title_moves_on_at_each_start_with_no_request() {
    let bench = playing_side_a().await;

    elapse(secs(450)).await;

    assert_eq!(
        title_changes(&bench.events.views()),
        [(0, 0), (1, 200_000), (2, 440_000)]
    );
    let polls = bench.player.polls();
    assert!(!polls.contains(&secs(200)), "{polls:?}");
    assert!(!polls.contains(&secs(440)), "{polls:?}");
}

#[tokio::test(start_paused = true)]
async fn the_title_moves_on_under_a_slow_read_whose_late_answer_keeps_it() {
    let bench = playing_side_a().await;
    elapse(secs(175)).await;
    // The read of 180 s is told of the instant at 199 s, when the player is
    // 1 s behind, and the answer arrives at 218 s.
    bench.player.fall_behind(secs(1));
    bench.player.set_latency(secs(38));

    elapse(secs(50)).await;

    assert!(bench.player.answered().contains(&secs(218)));
    let views = bench.events.views();
    assert_eq!(title_changes(&views), [(0, 0), (1, 200_000)]);
    let side_ms = views
        .last()
        .and_then(|view| view.position)
        .map(|p| p.side_ms);
    assert_eq!(side_ms, Some(217_000), "the clock was still corrected");
}

/// Tracks of 59.5 and 90.5 s, whose read at 60 s finds the player `behind`.
async fn read_behind_just_past_a_start(behind: Duration) -> Vec<(usize, u64)> {
    let bench = bench(album_ms(&[59_500, 90_500]));
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(40)).await;
    bench.player.fall_behind(behind);

    elapse(secs(45)).await;

    assert!(bench.player.polls().contains(&secs(60)));
    title_changes(&bench.events.views())
}

#[tokio::test(start_paused = true)]
async fn a_read_a_second_behind_past_a_start_keeps_the_title() {
    assert_eq!(
        read_behind_just_past_a_start(secs(1)).await,
        [(0, 0), (1, 59_500)]
    );
}

#[tokio::test(start_paused = true)]
async fn a_read_ten_seconds_behind_takes_the_title_back_until_the_start() {
    assert_eq!(
        read_behind_just_past_a_start(secs(10)).await,
        [(0, 0), (1, 59_500), (0, 50_000), (1, 59_500)]
    );
}

#[tokio::test(start_paused = true)]
async fn the_title_moves_on_while_the_quota_has_reads_suspended() {
    let bench = playing_side_a().await;
    // Past the landing read, so the failure hits the first poll.
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });

    elapse(secs(450)).await;

    let changes = title_changes(&bench.events.views());
    assert_eq!(changes, [(0, 0), (1, 200_000), (2, 440_000)]);
    assert_eq!(bench.player.polls(), [ms(300), secs(30)]);
}

#[tokio::test(start_paused = true)]
async fn the_title_moves_on_while_reads_fail() {
    let bench = playing_side_a().await;
    elapse(ms(400)).await;
    for _ in 0..20 {
        bench.player.fail_next_state(PortErrorKind::Network);
    }

    elapse(secs(450)).await;

    let changes = title_changes(&bench.events.views());
    assert_eq!(changes, [(0, 0), (1, 200_000), (2, 440_000)]);
}

#[tokio::test(start_paused = true)]
async fn a_sleep_with_a_start_in_between_is_still_noticed() {
    let (bench, clock) = sleepy_bench(album_ms(&SIDE_A));
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
    elapse(secs(190)).await;

    clock.sleep(secs(300));
    elapse(secs(31)).await;

    let views = bench.events.views();
    let changes = title_changes(&views);
    assert_eq!(changes.len(), 2, "{changes:?}");
    assert_eq!(changes[1].0, 2);
    assert!(changes[1].1 >= 490_000, "{changes:?}");
}

#[tokio::test(start_paused = true)]
async fn a_start_passed_during_stale_landing_reads_is_told_when_the_check_gives_up() {
    let bench = playing_side_a().await;
    elapse(secs(199)).await;
    bench.send(Command::LiftNeedle).await;
    bench.player.set_stale_reads(secs(5));
    bench.drop_needle().await;
    let sent = bench.events.views().len();

    // The second track starts 1 s after the resume; the last landing read is
    // 1.8 s after it.
    elapse(ms(1_700)).await;
    assert_eq!(bench.events.views().len(), sent);
    elapse(ms(200)).await;

    let views = bench.events.views();
    assert_eq!(views.len(), sent + 1);
    let track = views[sent].position.map(|position| position.track);
    assert_eq!(track, Some(1));
}

#[tokio::test(start_paused = true)]
async fn a_start_passed_with_the_needle_up_sends_nothing() {
    let bench = playing_side_a().await;
    elapse(secs(198)).await;
    bench.send(Command::LiftNeedle).await;
    let sent = bench.events.views().len();

    elapse(secs(30)).await;

    assert_eq!(bench.events.views().len(), sent);
}

#[tokio::test(start_paused = true)]
async fn a_start_wakes_the_driver_once() {
    let (bench, clock) = sleepy_bench(album_ms(&SIDE_A));
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
    // With no reads it wakes every 30 s to look for a sleep: at 180 s, and
    // next at the start at 200 s.
    elapse(secs(185)).await;
    let before = clock.wall_reads();

    elapse(secs(20)).await;

    // A wake reads the wall clock twice: on waking and before waiting again.
    assert_eq!(clock.wall_reads() - before, 2);
}
