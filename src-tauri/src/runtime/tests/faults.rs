//! When the player misbehaves: no device, Spotify carrying on, failed pauses.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, Fault, SideListen, State, Unpaused};

use super::{Bench, Collector, bench, elapse, lp, ms, secs, short_record};
use crate::runtime::{DriverError, RuntimeClock, driver};
use crate::test_log::Log;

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
    // It is owed: tried again, and this time it arrives.
    elapse(secs(60)).await;
    assert_eq!(bench.player.pauses(), [secs(5), secs(10)]);
    assert!(!bench.player.is_playing());
}

// --- the owed pause of a lift or an eject ---

/// Side A of the short record, two minutes long, lifted five seconds in with
/// the first pauses failing with `failures`.
async fn lifted_with(failures: &[PortErrorKind]) -> Bench {
    let bench = bench(short_record());
    for kind in failures {
        bench.player.fail_next_pause(kind.clone());
    }
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(5)).await;
    bench.send(Command::LiftNeedle).await;
    bench
}

fn wait_of(seconds: u64) -> PortErrorKind {
    PortErrorKind::RateLimited {
        retry_after: Some(secs(seconds)),
    }
}

#[tokio::test(start_paused = true)]
async fn a_refused_pause_is_sent_once_after_the_wait_and_not_before() {
    let bench = lifted_with(&[wait_of(20)]).await;

    elapse(ms(19_900)).await;
    assert_eq!(bench.player.pauses(), [secs(5)]);
    assert_eq!(bench.player.polls(), [ms(300)]);
    elapse(secs(300)).await;

    assert_eq!(bench.player.pauses(), [secs(5), secs(25)]);
    assert_eq!(bench.player.polls(), [ms(300), secs(25)]);
    assert!(!bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn with_no_wait_it_is_tried_after_5_s_and_then_every_30_s() {
    let failures: [PortErrorKind; 5] = std::array::from_fn(|_| PortErrorKind::Network);
    let bench = lifted_with(&failures).await;

    elapse(secs(600)).await;

    let tries = [secs(10), secs(40), secs(70), secs(100)];
    assert_eq!(bench.player.pauses()[0], secs(5));
    assert_eq!(bench.player.pauses()[1..], tries);
    assert_eq!(bench.player.polls()[1..], tries);
}

#[tokio::test(start_paused = true)]
async fn an_eject_reads_at_once_and_a_new_record_keeps_the_owed_pause() {
    let bench = lifted_with(&[PortErrorKind::Network, PortErrorKind::Network]).await;
    elapse(secs(1)).await;

    bench.send(Command::Eject).await;
    elapse(secs(1)).await;
    assert_eq!(bench.player.pauses(), [secs(5), secs(6)]);
    assert_eq!(bench.player.polls(), [ms(300), secs(6)]);
    let cued = bench.load().await;
    elapse(secs(60)).await;

    assert_eq!(bench.player.pauses(), [secs(5), secs(6), secs(36)]);
    assert!(!bench.player.is_playing());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, cued.state);
}

#[tokio::test(start_paused = true)]
async fn a_new_drop_cancels_the_owed_pause() {
    let bench = lifted_with(&[PortErrorKind::Network]).await;
    elapse(secs(2)).await;

    bench.drop_needle().await;
    elapse(secs(60)).await;

    assert_eq!(bench.player.pauses(), [secs(5)]);
    assert!(bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn a_pause_is_not_tried_after_the_side_would_have_ended() {
    let bench = lifted_with(&[PortErrorKind::Network]).await;
    for _ in 0..10 {
        bench.player.fail_next_state(PortErrorKind::Network);
    }

    elapse(secs(600)).await;

    // The needle was five seconds into two minutes: the side ends at 120 s. A
    // read that fails sends no pause.
    assert_eq!(
        bench.player.polls()[1..],
        [secs(10), secs(40), secs(70), secs(100)]
    );
    assert_eq!(bench.player.pauses(), [secs(5)]);

    // A wait longer than what was left of the side: no try at all.
    let bench = lifted_with(&[wait_of(200)]).await;
    elapse(secs(600)).await;
    assert_eq!(bench.player.polls(), [ms(300)]);
    assert_eq!(bench.player.pauses(), [secs(5)]);
}

/// What the driver says of a failed pause now, and how many views it has
/// announced.
async fn said(bench: &Bench) -> (Option<Unpaused>, usize) {
    let view = bench.handle.view().await.expect("the driver runs");
    (view.unpaused, bench.events.views().len())
}

/// The retries are not news: a view is announced when what is to be said
/// changes, and only then.
#[tokio::test(start_paused = true)]
async fn what_is_said_of_an_owed_pause_is_announced_only_when_it_changes() {
    let bench = lifted_with(&[PortErrorKind::Network, PortErrorKind::Network]).await;
    let (first, announced) = said(&bench).await;
    assert_eq!(first, Some(Unpaused::WillRetry));

    elapse(secs(20)).await;
    assert_eq!(said(&bench).await, (Some(Unpaused::WillRetry), announced));

    elapse(secs(30)).await;
    assert_eq!(said(&bench).await, (None, announced + 1));
    assert_eq!(
        bench.events.views().pop().map(|view| view.unpaused),
        Some(None)
    );
}

#[tokio::test(start_paused = true)]
async fn an_owed_pause_that_will_not_be_tried_again_is_said_until_the_side_would_have_ended() {
    let bench = lifted_with(&[PortErrorKind::Network, wait_of(200)]).await;
    let (_, announced) = said(&bench).await;

    elapse(secs(10)).await;
    assert_eq!(said(&bench).await, (Some(Unpaused::GivenUp), announced + 1));

    elapse(secs(200)).await;
    assert_eq!(said(&bench).await, (None, announced + 2));
}

/// Nothing is read after the watch, so only the listener's next action takes
/// this message away.
#[tokio::test(start_paused = true)]
async fn a_runout_pause_given_up_is_said_until_the_listeners_next_action() {
    let bench = carrying_on(PortErrorKind::Network).await;
    for _ in 0..40 {
        bench.player.fail_next_pause(PortErrorKind::Network);
    }
    elapse(secs(130)).await;
    assert_eq!(said(&bench).await.0, Some(Unpaused::WillRetry));

    elapse(secs(60 * 60)).await;
    assert_eq!(said(&bench).await.0, Some(Unpaused::GivenUp));

    bench.send(Command::Flip).await;
    assert_eq!(said(&bench).await.0, None);
}

#[tokio::test(start_paused = true)]
async fn only_a_side_that_cannot_be_read_is_warned_about() {
    const WARNING: &str = "the player could not be read after the side's end";
    Log::listen();

    // The end of a side owed a pause.
    let owed = lifted_with(&[wait_of(200)]).await;
    elapse(secs(600)).await;
    assert_eq!(Log::lines_with(WARNING), 0, "the owed deadline");
    drop(owed);

    // The end of a watch with a failed runout pause still to be tried.
    let watched = carrying_on(PortErrorKind::Network).await;
    elapse(secs(125)).await;
    for _ in 0..40 {
        watched.player.fail_next_state(PortErrorKind::Network);
    }
    elapse(secs(600)).await;
    assert_eq!(Log::lines_with(WARNING), 0, "the watch deadline");
    drop(watched);

    let unread = bench(short_record());
    unread.load().await;
    unread.drop_needle().await;
    elapse(ms(400)).await;
    for _ in 0..40 {
        unread.player.fail_next_state(PortErrorKind::Network);
    }
    elapse(secs(600)).await;
    assert_eq!(Log::lines_with(WARNING), 1, "the side's own deadline");
}

// --- what the log says of the player ---

const UNREADABLE: &str =
    "WARN elepe_lib::runtime::driver: the player could not be read kind=\"Network\"";
const READ_AGAIN: &str = "INFO elepe_lib::runtime::driver: the player can be read again";
const NOT_PAUSED: &str =
    "WARN elepe_lib::runtime::driver: the player did not pause kind=\"Network\"";
const GIVEN_UP: &str = "WARN elepe_lib::runtime::driver: a failed pause will not be tried again";
const NOT_OWED: &str = "INFO elepe_lib::runtime::driver: a failed pause is no longer owed";

/// A side of twenty minutes, past its landing read.
async fn on_a_long_side() -> Bench {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench
}

#[tokio::test(start_paused = true)]
async fn reads_that_fail_are_said_once_until_the_player_answers_again() {
    Log::listen();
    let bench = on_a_long_side().await;
    for _ in 0..2 {
        for _ in 0..10 {
            bench.player.fail_next_state(PortErrorKind::Network);
        }
        let reads = bench.player.polls().len();
        elapse(secs(6 * 60)).await;
        assert!(bench.player.polls().len() > reads + 10, "it answered again");
    }

    assert_eq!(
        Log::shipped(),
        [UNREADABLE, READ_AGAIN, UNREADABLE, READ_AGAIN]
    );
}

#[tokio::test(start_paused = true)]
async fn a_quota_refusal_writes_only_its_own_line() {
    Log::listen();
    let bench = on_a_long_side().await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });

    elapse(secs(25 * 60)).await;

    assert!(bench.player.polls().len() > 2, "a later read succeeded");
    assert_eq!(
        Log::shipped(),
        ["WARN elepe_lib::runtime::driver: \
          provider quota exhausted; suspending adaptive polling"]
    );
}

#[tokio::test(start_paused = true)]
async fn a_failed_landing_read_or_owed_read_says_nothing_of_the_reads() {
    Log::listen();
    let landing = bench(short_record());
    landing.player.fail_next_state(PortErrorKind::Network);
    landing.load().await;
    landing.drop_needle().await;
    elapse(secs(60)).await;
    assert_eq!(Log::shipped(), Vec::<String>::new(), "the landing read");
    drop(landing);

    Log::listen();
    let owed = lifted_with(&[PortErrorKind::Network]).await;
    owed.player.fail_next_state(PortErrorKind::Network);
    elapse(secs(60)).await;
    assert_eq!(
        owed.player.pauses().len(),
        2,
        "a read failed, then one worked"
    );
    assert_eq!(Log::shipped(), [NOT_PAUSED, NOT_OWED]);
}

#[tokio::test(start_paused = true)]
async fn a_failed_pause_that_arrives_later_is_no_longer_owed() {
    Log::listen();
    let bench = lifted_with(&[PortErrorKind::Network, PortErrorKind::Network]).await;

    elapse(secs(600)).await;

    assert!(!bench.player.is_playing());
    assert_eq!(Log::shipped(), [NOT_PAUSED, NOT_PAUSED, NOT_OWED]);
}

#[tokio::test(start_paused = true)]
async fn a_pause_of_a_lift_that_is_given_up_is_said_once() {
    Log::listen();
    let _bench = lifted_with(&[PortErrorKind::Network, wait_of(200)]).await;

    // Past the end of the side, where the message goes away.
    elapse(secs(600)).await;

    assert_eq!(
        Log::shipped(),
        [
            NOT_PAUSED,
            "WARN elepe_lib::runtime::driver: the player did not pause kind=\"RateLimited\"",
            GIVEN_UP,
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn a_pause_at_the_runout_that_is_given_up_is_said_once() {
    Log::listen();
    let bench = carrying_on(PortErrorKind::Network).await;
    for _ in 0..40 {
        bench.player.fail_next_pause(PortErrorKind::Network);
    }
    elapse(secs(60 * 60)).await;

    // The listener's next action takes the message away: nothing arrived.
    bench.send(Command::Flip).await;

    assert_eq!(Log::lines_with(GIVEN_UP), 1);
    assert_eq!(Log::lines_with(NOT_OWED), 0);
    assert_eq!(Log::shipped().last().map(String::as_str), Some(GIVEN_UP));
}

#[tokio::test(start_paused = true)]
async fn a_side_with_no_failure_and_a_pause_that_arrives_write_no_line() {
    Log::listen();
    let lifted = lifted_with(&[]).await;
    elapse(secs(600)).await;
    assert!(!lifted.player.is_playing());
    drop(lifted);

    let played = bench(short_record());
    played.load().await;
    played.drop_needle().await;
    elapse(secs(600)).await;

    let view = played.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(Log::shipped(), Vec::<String>::new());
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
