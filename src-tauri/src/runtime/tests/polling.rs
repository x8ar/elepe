//! The poller: pace, round-trip correction, back-off and the quota pause.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::clock::SETTLE;
use elepe_core::turntable::{Command, Fault, State};

use super::{Bench, SleepyClock, album, bench, elapse, lp, ms, secs, short_record, sleepy_bench};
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

    // The landing read comes first, then the polls every thirty seconds.
    let mut expected = vec![ms(300)];
    expected.extend((1..=10).map(|n| secs(30 * n)));
    assert_eq!(early, expected);
    // The side is twenty minutes long. The landing read is no poll: the pace
    // is judged from the first poll on, up to the end of the side.
    let end = secs(1_200);
    let polls: Vec<Duration> = bench
        .player
        .polls()
        .into_iter()
        .filter(|at| *at > SETTLE && *at <= end)
        .collect();
    let gaps: Vec<Duration> = polls
        .windows(2)
        .map(|w| w[1].saturating_sub(w[0]))
        .collect();
    assert!(
        gaps.iter().all(|g| *g >= secs(1) && *g <= secs(30)),
        "{gaps:?}"
    );
    assert_eq!(gaps.first(), Some(&secs(30)));
    assert!(gaps.last().is_some_and(|g| *g < secs(2)), "{gaps:?}");
}

#[tokio::test(start_paused = true)]
async fn a_quiet_22_minute_side_makes_at_most_52_reads_never_over_30_s_apart_and_reads_its_end() {
    // A player that stops by itself, and one stuck at the end, which is the
    // one that is still read 1.5 s after the clock reaches the end.
    for stuck in [false, true] {
        let bench = bench(album(&[11, 11]));
        if stuck {
            bench.player.set_stuck_end();
        }
        bench.load_long().await;
        bench.drop_needle().await;
        let end = secs(22 * 60);

        elapse(end + ms(1_600)).await;

        let view = bench.handle.view().await.expect("the driver runs");
        assert_eq!(view.state, State::Runout { side: 0 }, "stuck: {stuck}");
        let polls = bench.player.polls();
        assert!(polls.len() <= 52, "stuck: {stuck}: {} reads", polls.len());
        let gaps: Vec<Duration> = polls
            .windows(2)
            .map(|w| w[1].saturating_sub(w[0]))
            .collect();
        assert!(
            gaps.iter().all(|gap| *gap <= secs(30)),
            "stuck: {stuck}: {gaps:?}"
        );
        if stuck {
            assert_eq!(polls.last(), Some(&(end + ms(1_500))), "{polls:?}");
        } else {
            let last = polls.last().expect("the side was read");
            assert!(*last >= end && *last <= end + ms(1_500), "{polls:?}");
        }
        assert!(bench.events.listens()[0].completed, "stuck: {stuck}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_side_gone_at_its_end_counts_after_failed_reads_in_the_last_minute() {
    // Two reads that fail leave the pace as it was. A 429 with no wait puts
    // the next read 30 s off: with answers that take no time the sighting is
    // then 60 s old.
    let two_lost = [PortErrorKind::Network, PortErrorKind::Network];
    let one_refused = [PortErrorKind::RateLimited { retry_after: None }];
    for failures in [&two_lost[..], &one_refused[..]] {
        let bench = bench(album(&[11, 11]));
        bench.player.set_gone_at_end();
        bench.load_long().await;
        bench.drop_needle().await;
        // Past the read of 21 minutes, the last one before the last minute.
        elapse(secs(1_261)).await;
        for kind in failures {
            bench.player.fail_next_state(kind.clone());
        }

        elapse(secs(61)).await;

        let view = bench.handle.view().await.expect("the driver runs");
        assert_eq!(view.state, State::Runout { side: 0 }, "{failures:?}");
        assert!(bench.events.listens()[0].completed, "{failures:?}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_side_gone_at_its_end_counts_after_a_refused_read_with_slow_answers() {
    // A sixteen minute side and answers that take a second: the polls leave at
    // 30 s and then every 31 s, so one leaves 31 s before the end.
    let bench = bench(album(&[8, 8]));
    bench.player.set_gone_at_end();
    bench.load_long().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench.player.set_latency(secs(1));
    elapse(ms(899_600)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::RateLimited { retry_after: None });

    elapse(secs(62)).await;

    // The read after the refused one finds no player, 61.5 s after the side
    // was last seen playing.
    let polls = bench.player.polls();
    assert_eq!(polls[polls.len() - 2..], [secs(929), ms(959_500)]);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    let listens = bench.events.listens();
    assert!(listens[0].completed, "{listens:?}");
}

#[tokio::test(start_paused = true)]
async fn the_clock_is_corrected_for_half_the_round_trip() {
    let bench = bench(lp());
    bench.player.set_latency(secs(4));
    bench.load().await;
    bench.drop_needle().await;

    // The first poll leaves at 30 s, is answered at 32 s and arrives at 34 s.
    elapse(secs(34) + ms(500)).await;

    let view = bench.events.views().pop().expect("the poll emitted a view");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(view.position.map(|p| p.side_ms), Some(34_000));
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
    assert_eq!(&polls[..3], [ms(300), secs(30), secs(75)]);
}

#[tokio::test(start_paused = true)]
async fn the_quota_pauses_adaptive_polling_for_an_hour() {
    let bench = bench(album(&[150, 10]));
    bench.load_long().await;
    bench.drop_needle().await;
    // Past the landing read, so the failure hits the first poll.
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });

    elapse(secs(3_000)).await;
    let suspended = bench.handle.view().await.expect("the driver runs");
    let polls_while_suspended = bench.player.polls();
    elapse(secs(700)).await;
    let resumed = bench.handle.view().await.expect("the driver runs");

    assert_eq!(polls_while_suspended, [ms(300), secs(30)]);
    assert!(suspended.polling_suspended);
    assert_eq!(suspended.fault, Some(Fault::QuotaExceeded));
    let polls = bench.player.polls();
    assert_eq!(polls[2], secs(30) + QUOTA_SUSPENSION);
    assert!(!resumed.polling_suspended);
    assert_eq!(resumed.fault, None);
}

#[tokio::test(start_paused = true)]
async fn the_quota_pause_still_lets_the_end_of_the_side_be_checked() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    // Past the landing read, so the failure hits the first poll.
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });

    elapse(secs(200)).await;

    // The check at the end plus the grace succeeded, so the quota is evidently
    // back and the slow runout polling carries on from there. The player
    // stopped by itself, so that one read is all the runout needed.
    assert_eq!(
        bench.player.polls(),
        [ms(300), secs(30), ms(121_500), ms(151_500), ms(181_500)]
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
    assert!(!bench.player.is_playing());
}

// --- the watch at the runout ---

#[tokio::test(start_paused = true)]
async fn eight_hours_at_the_runout_make_at_most_11_reads_all_in_five_minutes() {
    // Side A of the short record ends at 120 s. A player that stops by itself
    // has shown it by then; a stuck one is judged 1.5 s later.
    for (stuck, signalled) in [(false, secs(120)), (true, ms(121_500))] {
        let bench = bench(short_record());
        if stuck {
            bench.player.set_stuck_end();
        }
        bench.load().await;
        bench.drop_needle().await;

        elapse(secs(8 * 60 * 60)).await;

        let view = bench.handle.view().await.expect("the driver runs");
        assert_eq!(view.state, State::Runout { side: 0 }, "stuck: {stuck}");
        let reads: Vec<Duration> = bench
            .player
            .polls()
            .into_iter()
            .filter(|at| *at >= signalled)
            .collect();
        assert!(reads.len() <= 11, "stuck: {stuck}: {reads:?}");
        assert!(
            reads.last().is_some_and(|at| *at <= secs(120 + 5 * 60)),
            "stuck: {stuck}: {reads:?}"
        );
    }
}

#[tokio::test(start_paused = true)]
async fn music_four_minutes_after_the_end_is_paused() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(120 + 4 * 60)).await;

    bench.player.leak_now();
    elapse(secs(40)).await;

    assert_eq!(bench.player.pauses().len(), 1);
    assert!(!bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn the_next_side_has_its_own_watch() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(600)).await;
    let watched = bench.player.polls();
    assert!(
        watched.last().is_some_and(|at| *at <= secs(120 + 5 * 60)),
        "{watched:?}"
    );

    bench.send(Command::Flip).await;
    bench.drop_needle().await;
    // Side B is two minutes long too.
    elapse(secs(120 + 4 * 60)).await;
    bench.player.leak_now();
    elapse(secs(40)).await;

    assert_eq!(bench.player.pauses().len(), 1);
    assert!(!bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn after_the_watch_the_driver_wakes_for_nothing() {
    // With the watch over, and with a quota pause that outlasts it.
    for refused in [false, true] {
        let (bench, clock) = sleepy_bench(short_record());
        bench.load().await;
        bench.drop_needle().await;
        elapse(secs(160)).await;
        if refused {
            bench
                .player
                .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
        }
        elapse(secs(440)).await;
        // Every wake of the driver reads the wall clock.
        let wakes = clock.wall_reads();

        elapse(secs(8 * 60 * 60)).await;

        assert_eq!(clock.wall_reads(), wakes, "refused: {refused}");
    }
}

// --- the computer sleeps ---

/// Side A of the short record, two minutes long, gone by during a sleep.
async fn assert_uncounted(bench: &Bench) {
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
    let listens = bench.events.listens();
    assert_eq!(listens.len(), 1);
    assert!(!listens[0].completed, "{listens:?}");
}

#[tokio::test(start_paused = true)]
async fn a_sleep_past_the_end_leaves_the_side_uncounted() {
    let (bench, clock) = sleepy_bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(12)).await;

    clock.sleep(secs(600));
    elapse(secs(31)).await;

    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_sleep_that_the_monotonic_clock_counts_leaves_the_side_uncounted_too() {
    let (bench, _) = sleepy_bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(12)).await;

    // Past the end of the side, but not past the five minutes after it.
    tokio::time::advance(secs(200)).await;
    elapse(secs(31)).await;

    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_sleep_before_the_end_does_not_put_the_read_off() {
    let (bench, _) = sleepy_bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(15)).await;

    tokio::time::advance(secs(300)).await;
    elapse(ms(1)).await;

    assert_eq!(bench.player.polls().last(), Some(&secs(315)));
}

/// A long side whose polls the quota has paused after the first one.
async fn quota_paused() -> (Bench, Arc<SleepyClock>) {
    let (bench, clock) = sleepy_bench(album(&[150, 10]));
    bench.load_long().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
    (bench, clock)
}

#[tokio::test(start_paused = true)]
async fn a_thirty_second_wake_makes_no_request() {
    let (bench, _) = quota_paused().await;
    elapse(secs(40)).await;
    let announced = bench.events.views().len();

    elapse(secs(600)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(30)]);
    assert_eq!(bench.events.views().len(), announced);
}

#[tokio::test(start_paused = true)]
async fn a_sleep_is_noticed_within_thirty_seconds_without_a_read() {
    let (bench, clock) = quota_paused().await;
    elapse(secs(40)).await;

    clock.sleep(secs(600));
    elapse(secs(30)).await;

    let view = bench.events.views().pop().expect("the sleep was announced");
    let side_ms = view.position.map(|p| p.side_ms);
    assert!(side_ms >= Some(640_000), "{side_ms:?}");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(bench.player.polls(), [ms(300), secs(30)]);
}

#[tokio::test(start_paused = true)]
async fn slow_answers_are_not_taken_for_a_sleep() {
    let (bench, _) = sleepy_bench(short_record());
    bench.player.set_latency(secs(90));
    bench.load().await;
    bench.drop_needle().await;
    for _ in 0..40 {
        bench.player.fail_next_state(PortErrorKind::Network);
    }

    // Were a slow read a sleep, each one would put the deadline off again.
    elapse(secs(600)).await;

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
}
