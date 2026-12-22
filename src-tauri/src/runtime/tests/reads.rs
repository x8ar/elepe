//! Reads run in a task of their own: a press never waits for one, and an
//! answer that was overtaken is never used.

use std::time::Duration;

use elepe_core::error::DomainError;
use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, State};
use tokio::time::{Instant, advance};

use super::sim::Call;
use super::{
    Bench, SleepyClock, bench, elapse, lp, ms, secs, short_record, side_uris, sleepy_bench,
};
use crate::runtime::DriverError;

/// A side playing whose first poll, sent at 10 s, is answered `latency` later.
async fn slow_poll(bench: &Bench, latency: Duration) {
    bench.load().await;
    bench.drop_needle().await;
    // Past the landing read, so that the delay is the poll's alone.
    elapse(ms(400)).await;
    bench.player.set_latency(latency);
}

#[tokio::test(start_paused = true)]
async fn a_lift_during_a_slow_read_pauses_at_once_and_the_late_answer_changes_nothing() {
    let started = Instant::now();
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(14_600)).await;

    let lifted = bench.send(Command::LiftNeedle).await;

    assert_eq!(started.elapsed(), secs(15), "the press did not wait");
    assert_eq!(bench.player.pauses(), [secs(15)]);
    assert_eq!(lifted.state, State::NeedleUp { side: 0 });
    let announced = bench.events.views().len();
    elapse(secs(20)).await;
    assert_eq!(bench.events.views().len(), announced);
    assert_eq!(bench.handle.view().await, Ok(lifted));
}

#[tokio::test(start_paused = true)]
async fn an_overtaken_read_runs_to_its_end() {
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(11_600)).await;

    // Before the player has even looked: a cancelled read would stop here.
    bench.send(Command::LiftNeedle).await;
    elapse(secs(10)).await;

    assert_eq!(bench.player.answered(), [ms(300), secs(18)]);
}

#[tokio::test(start_paused = true)]
async fn a_refused_command_keeps_the_read() {
    let started = Instant::now();
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(11_600)).await;

    let refused = bench.handle.command(Command::Flip).await;

    assert!(
        matches!(
            refused,
            Err(DriverError::Domain(DomainError::InvalidTransition { .. }))
        ),
        "{refused:?}"
    );
    assert_eq!(started.elapsed(), secs(12), "refused without waiting");
    let announced = bench.events.views().len();
    elapse(ms(6_500)).await;
    assert_eq!(
        bench.events.views().len(),
        announced + 1,
        "the answer is used"
    );
    assert_eq!(bench.player.polls(), [ms(300), secs(10)]);
}

#[tokio::test(start_paused = true)]
async fn a_press_and_a_landing_check_keep_their_order() {
    let bench = bench(short_record());
    bench.player.set_latency(secs(4));
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(1)).await;

    // The landing read sent at 300 ms is still unanswered.
    bench.send(Command::LiftNeedle).await;
    bench.drop_needle().await;
    elapse(ms(500)).await;

    let uris = side_uris(&bench.album, 0..2);
    let play = |position_ms| Call::Play {
        uris: uris.clone(),
        offset: 0,
        position_ms,
    };
    assert_eq!(
        bench.player.calls(),
        [
            (ms(0), play(0)),
            (ms(300), Call::State),
            (secs(1), Call::Pause),
            (secs(1), play(1_000)),
            (ms(1_300), Call::State),
        ]
    );
}

/// The side went by during a sleep: it rests in the runout, uncounted, and
/// nothing was sent to the player.
async fn assert_uncounted(bench: &Bench) {
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
    let listens = bench.events.listens();
    assert_eq!(listens.len(), 1);
    assert!(!listens[0].completed, "{listens:?}");
}

/// The last position announced, in milliseconds into the side.
fn announced_ms(bench: &Bench) -> Option<u64> {
    let view = bench.events.views().pop().expect("a view was announced");
    view.position.map(|p| p.side_ms)
}

/// Side A of the short record with a poll under way: sent at 10 s, the player
/// looked at it at 14 s, the answer is due at 18 s. It is 15 s now.
async fn read_under_way() -> (Bench, std::sync::Arc<SleepyClock>) {
    let (bench, clock) = sleepy_bench(short_record());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(14_600)).await;
    (bench, clock)
}

#[tokio::test(start_paused = true)]
async fn a_read_sent_before_a_sleep_is_not_used() {
    let (bench, clock) = read_under_way().await;

    clock.sleep(secs(600));
    elapse(ms(3_500)).await;

    // The answer woke the driver: it is dropped, and the player read again, at
    // 18 s of the driver's clock, which is 618 s of the device's.
    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(618)]);
    assert_eq!(announced_ms(&bench), Some(120_000));
    elapse(secs(10)).await;
    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_read_sent_before_a_sleep_that_the_monotonic_clock_counts_is_not_used() {
    let (bench, _) = read_under_way().await;

    advance(secs(200)).await;
    elapse(ms(1)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(215)]);
    assert_eq!(announced_ms(&bench), Some(120_000));
    elapse(secs(10)).await;
    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_sleep_noticed_before_the_answer_drops_the_read_under_way() {
    let (bench, clock) = read_under_way().await;

    clock.sleep(secs(600));
    // A request wakes the driver at 15 s, three seconds before the answer.
    bench.handle.view().await.expect("the driver runs");
    elapse(ms(3_500)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(615)]);
    assert_eq!(announced_ms(&bench), Some(120_000));
    elapse(secs(10)).await;
    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_read_dropped_by_a_sleep_before_the_end_is_made_again_at_once() {
    let (bench, clock) = sleepy_bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(14_600)).await;

    clock.sleep(secs(300));
    elapse(ms(3_500)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(318)]);
    assert_eq!(announced_ms(&bench), Some(318_000));
}

#[tokio::test(start_paused = true)]
async fn a_read_that_panics_leaves_the_driver_polling() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench.player.panic_next_state();

    elapse(secs(21)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(20)]);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(view.fault, None);
}

#[tokio::test(start_paused = true)]
async fn a_landing_read_that_panics_counts_as_one_that_says_nothing() {
    let bench = bench(short_record());
    bench.player.panic_next_state();
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(11)).await;

    assert_eq!(bench.player.polls(), [ms(300), ms(550), secs(10)]);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
}

#[tokio::test(start_paused = true)]
async fn closing_with_a_read_under_way_does_not_wait_for_it() {
    let started = Instant::now();
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(11_600)).await;
    let Bench {
        handle,
        task,
        player,
        ..
    } = bench;

    drop(handle);

    assert!(task.await.is_ok());
    assert_eq!(started.elapsed(), secs(12));
    elapse(secs(10)).await;
    assert_eq!(player.answered(), [ms(300), secs(18)]);
}

#[tokio::test(start_paused = true)]
async fn the_deadline_is_met_with_a_read_under_way() {
    let started = Instant::now();
    let bench = bench(short_record());
    // The poll sent at 10 s is answered at 610 s; the side is two minutes
    // long, so it is given up at 420 s.
    slow_poll(&bench, secs(600)).await;
    elapse(ms(420_600)).await;

    let given_up = bench.handle.view().await.expect("the driver runs");

    assert_eq!(started.elapsed(), secs(421));
    assert_eq!(given_up.state, State::Runout { side: 0 });
    assert_eq!(
        bench.player.polls(),
        [ms(300), secs(10)],
        "one read at a time"
    );
    elapse(secs(200)).await;
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.events.listens().len(), 1);
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
}

#[tokio::test(start_paused = true)]
async fn the_check_at_the_end_is_made_after_a_read_that_was_under_way() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(105)).await;
    // The poll sent at 110 s fails at 140 s: the check of 121.5 s is still
    // due, so it is made at once and not after a new interval.
    bench.player.set_latency(secs(30));
    bench.player.fail_next_state(PortErrorKind::Network);

    elapse(secs(36)).await;

    let polls = bench.player.polls();
    assert_eq!(polls[polls.len() - 2..], [secs(110), secs(140)]);
}
