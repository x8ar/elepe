//! The poller: pace, round-trip correction, back-off and the quota pause.

use std::time::Duration;

use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::clock::SETTLE;
use elepe_core::turntable::{Fault, State};

use super::{album, bench, elapse, lp, ms, secs, short_record};
use crate::runtime::{QUOTA_SUSPENSION, observed_at};

#[test]
fn a_snapshot_describes_the_player_halfway_through_the_round_trip() {
    assert_eq!(observed_at(secs(10), secs(14)), secs(12));
    assert_eq!(observed_at(secs(10), ms(10_300)), ms(10_150));
    assert_eq!(observed_at(secs(5), secs(5)), secs(5));
    // A clock that went backwards must not invent a negative round trip.
    assert_eq!(observed_at(secs(9), secs(8)), secs(8));
}

#[tokio::test(start_paused = true)]
async fn polling_is_lazy_far_from_the_end_and_tightens_near_it() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(300) + ms(500)).await;
    let early = bench.player.polls();
    elapse(secs(1_000)).await;

    // The landing read comes first, then the polls every ten seconds.
    let mut expected = vec![ms(300)];
    expected.extend((1..=30).map(|n| secs(10 * n)));
    assert_eq!(early, expected);
    let runout = bench.player.pauses()[0];
    // The landing read is no poll: the pace is judged from the first poll on.
    let polls: Vec<Duration> = bench
        .player
        .polls()
        .into_iter()
        .filter(|at| *at > SETTLE && *at <= runout)
        .collect();
    let gaps: Vec<Duration> = polls
        .windows(2)
        .map(|w| w[1].saturating_sub(w[0]))
        .collect();
    assert!(
        gaps.iter().all(|g| *g >= secs(1) && *g <= secs(10)),
        "{gaps:?}"
    );
    assert_eq!(gaps.first(), Some(&secs(10)));
    assert!(gaps.last().is_some_and(|g| *g < secs(2)), "{gaps:?}");
}

#[tokio::test(start_paused = true)]
async fn the_clock_is_corrected_for_half_the_round_trip() {
    let bench = bench(lp());
    bench.player.set_latency(secs(4));
    bench.load().await;
    bench.drop_needle().await;

    // The first poll leaves at 10 s, is answered at 12 s and arrives at 14 s.
    elapse(secs(14) + ms(500)).await;

    let view = bench.events.views().pop().expect("the poll emitted a view");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(view.position.map(|p| p.side_ms), Some(14_000));
    assert_eq!(view.fault, None);
}

#[tokio::test(start_paused = true)]
async fn a_rate_limited_poll_waits_as_long_as_the_provider_asked() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    // Past the landing read, so the failure hits the first poll.
    elapse(ms(400)).await;
    bench.player.fail_next_state(PortErrorKind::RateLimited {
        retry_after: Some(secs(45)),
    });

    elapse(secs(100)).await;

    let polls = bench.player.polls();
    assert_eq!(&polls[..3], [ms(300), secs(10), secs(55)]);
}

#[tokio::test(start_paused = true)]
async fn the_quota_pauses_adaptive_polling_for_an_hour() {
    let bench = bench(album(&[150, 10]));
    bench.load_long().await;
    bench.drop_needle().await;
    // Past the landing read, so the failure hits the first poll.
    elapse(ms(400)).await;
    bench.player.fail_next_state(PortErrorKind::QuotaExceeded);

    elapse(secs(3_000)).await;
    let suspended = bench.handle.view().await.expect("the driver runs");
    let polls_while_suspended = bench.player.polls();
    elapse(secs(700)).await;
    let resumed = bench.handle.view().await.expect("the driver runs");

    assert_eq!(polls_while_suspended, [ms(300), secs(10)]);
    assert!(suspended.polling_suspended);
    assert_eq!(suspended.fault, Some(Fault::QuotaExceeded));
    let polls = bench.player.polls();
    assert_eq!(polls[2], secs(10) + QUOTA_SUSPENSION);
    assert!(!resumed.polling_suspended);
    assert_eq!(resumed.fault, None);
}

#[tokio::test(start_paused = true)]
async fn the_quota_pause_still_lets_the_end_of_the_side_be_checked() {
    let bench = bench(short_record());
    // Pins the pre-change end shape until slice 3 (task 3.11) drops it: with
    // polling suspended only the forced check reads the end, and a clean stop
    // is not a runout yet.
    bench.player.set_autoplay();
    bench.load().await;
    bench.drop_needle().await;
    // Past the landing read, so the failure hits the first poll.
    elapse(ms(400)).await;
    bench.player.fail_next_state(PortErrorKind::QuotaExceeded);

    elapse(secs(200)).await;

    // The check at the expected end succeeded, so the quota is evidently
    // back and the slow runout polling carries on from there.
    assert_eq!(
        bench.player.polls(),
        [ms(300), secs(10), ms(120_750), ms(150_750), ms(180_750)]
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.player.pauses().len(), 1);
    assert!(!bench.player.is_playing());
}
