//! The track shown, as the driver sends it.

use super::{album, elapse, secs, sleepy_bench};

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
