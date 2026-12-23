//! Reads run in a task of their own: a press never waits for one, and an
//! answer that was overtaken is never used.

use std::time::Duration;

use elepe_core::error::DomainError;
use elepe_core::ports::{DeviceVolume, PlaybackPort, PortErrorKind};
use elepe_core::turntable::{Command, Fault, State};
use tokio::task::JoinHandle;
use tokio::time::{Instant, advance};

use super::sim::Call;
use super::{
    Bench, SleepyClock, bench, elapse, lp, ms, secs, short_record, side_uris, sleepy_bench,
};
use crate::runtime::{DriverError, Look, TurntableView};

/// A side playing whose first poll, sent at 30 s, is answered `latency` later.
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
    elapse(ms(34_600)).await;

    let lifted = bench.send(Command::LiftNeedle).await;

    assert_eq!(started.elapsed(), secs(35), "the press did not wait");
    assert_eq!(bench.player.pauses(), [secs(35)]);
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
    elapse(ms(31_600)).await;

    // Before the player has even looked: a cancelled read would stop here.
    bench.send(Command::LiftNeedle).await;
    elapse(secs(10)).await;

    assert_eq!(bench.player.answered(), [ms(300), secs(38)]);
}

#[tokio::test(start_paused = true)]
async fn a_refused_command_keeps_the_read() {
    let started = Instant::now();
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(31_600)).await;

    let refused = bench.handle.command(Command::Flip).await;

    assert!(
        matches!(
            refused,
            Err(DriverError::Domain(DomainError::InvalidTransition { .. }))
        ),
        "{refused:?}"
    );
    assert_eq!(started.elapsed(), secs(32), "refused without waiting");
    let announced = bench.events.views().len();
    elapse(ms(6_500)).await;
    assert_eq!(
        bench.events.views().len(),
        announced + 1,
        "the answer is used"
    );
    assert_eq!(bench.player.polls(), [ms(300), secs(30)]);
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

/// Side A of the short record with a poll under way: sent at 30 s, the player
/// looked at it at 34 s, the answer is due at 38 s. It is 35 s now.
async fn read_under_way() -> (Bench, std::sync::Arc<SleepyClock>) {
    let (bench, clock) = sleepy_bench(short_record());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(34_600)).await;
    (bench, clock)
}

#[tokio::test(start_paused = true)]
async fn a_read_sent_before_a_sleep_is_not_used() {
    let (bench, clock) = read_under_way().await;

    clock.sleep(secs(600));
    elapse(ms(3_500)).await;

    // The answer woke the driver: it is dropped, and the player read again, at
    // 38 s of the driver's clock, which is 638 s of the device's.
    assert_eq!(bench.player.polls(), [ms(300), secs(30), secs(638)]);
    assert_eq!(announced_ms(&bench), Some(120_000));
    elapse(secs(10)).await;
    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_read_sent_before_a_sleep_that_the_monotonic_clock_counts_is_not_used() {
    let (bench, _) = read_under_way().await;

    advance(secs(200)).await;
    elapse(ms(1)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(30), secs(235)]);
    assert_eq!(announced_ms(&bench), Some(120_000));
    elapse(secs(10)).await;
    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_sleep_noticed_before_the_answer_drops_the_read_under_way() {
    let (bench, clock) = read_under_way().await;

    clock.sleep(secs(600));
    // A request wakes the driver at 35 s, three seconds before the answer.
    bench.handle.view().await.expect("the driver runs");
    elapse(ms(3_500)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(30), secs(635)]);
    assert_eq!(announced_ms(&bench), Some(120_000));
    elapse(secs(10)).await;
    assert_uncounted(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_read_dropped_by_a_sleep_before_the_end_is_made_again_at_once() {
    let (bench, clock) = sleepy_bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(34_600)).await;

    clock.sleep(secs(300));
    elapse(ms(3_500)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(30), secs(338)]);
    assert_eq!(announced_ms(&bench), Some(338_000));
}

#[tokio::test(start_paused = true)]
async fn a_read_that_panics_leaves_the_driver_polling() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench.player.panic_next_state();

    elapse(secs(61)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(30), secs(60)]);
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

    elapse(secs(31)).await;

    assert_eq!(bench.player.polls(), [ms(300), ms(550), secs(30)]);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
}

#[tokio::test(start_paused = true)]
async fn closing_with_a_read_under_way_does_not_wait_for_it() {
    let started = Instant::now();
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(31_600)).await;
    let Bench {
        handle,
        task,
        player,
        ..
    } = bench;

    drop(handle);

    assert!(task.await.is_ok());
    assert_eq!(started.elapsed(), secs(32));
    elapse(secs(10)).await;
    assert_eq!(player.answered(), [ms(300), secs(38)]);
}

#[tokio::test(start_paused = true)]
async fn the_deadline_is_met_with_a_read_under_way() {
    let started = Instant::now();
    let bench = bench(short_record());
    // The poll sent at 30 s is answered at 630 s; the side is two minutes
    // long, so it is given up at 420 s.
    slow_poll(&bench, secs(600)).await;
    elapse(ms(420_600)).await;

    let given_up = bench.handle.view().await.expect("the driver runs");

    assert_eq!(started.elapsed(), secs(421));
    assert_eq!(given_up.state, State::Runout { side: 0 });
    assert_eq!(
        bench.player.polls(),
        [ms(300), secs(30)],
        "one read at a time"
    );
    elapse(secs(220)).await;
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
    elapse(secs(100)).await;
    // The poll sent at 105 s fails at 135 s: the check of 121.5 s is still
    // due, so it is made at once and not after a new interval.
    bench.player.set_latency(secs(30));
    bench.player.fail_next_state(PortErrorKind::Network);

    elapse(secs(36)).await;

    let polls = bench.player.polls();
    assert_eq!(polls[polls.len() - 2..], [secs(105), secs(135)]);
}

// --- look now: the window got the focus ---

/// A long side playing, ten seconds in: no poll is due for another twenty.
async fn ten_seconds_in() -> Bench {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(10)).await;
    bench
}

async fn look(bench: &Bench) -> Look {
    bench.handle.look().await.expect("the driver runs")
}

/// A look from a task of its own, left waiting for its answer.
async fn look_aside(bench: &Bench) -> JoinHandle<Result<Look, DriverError>> {
    let handle = bench.handle.clone();
    let looking = tokio::spawn(async move { handle.look().await });
    elapse(ms(1)).await;
    looking
}

/// What a look answers when the player reports the simulated volume.
const HALF: Look = Look::Volume(DeviceVolume::Percent(50));

#[tokio::test(start_paused = true)]
async fn ten_looks_in_five_seconds_make_one_read() {
    let bench = ten_seconds_in().await;

    let mut answers = Vec::new();
    for _ in 0..10 {
        answers.push(look(&bench).await);
        elapse(ms(499)).await;
    }

    assert_eq!(answers[0], HALF);
    assert_eq!(answers[1..], [Look::Nothing; 9]);
    assert_eq!(bench.player.polls(), [ms(300), secs(10)]);

    // Five seconds after the one that read, the next one reads again.
    elapse(ms(10)).await;
    assert_eq!(look(&bench).await, HALF);
    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(15)]);
}

#[tokio::test(start_paused = true)]
async fn a_look_reads_at_once_and_lifts_the_needle_after_a_pause_in_spotify() {
    let bench = ten_seconds_in().await;
    bench.player.pause().await.expect("Spotify pauses");

    let answer = look(&bench).await;

    assert_eq!(answer, HALF);
    assert_eq!(bench.player.polls(), [ms(300), secs(10)]);
    let view = bench.events.views().pop().expect("the look was announced");
    assert_eq!(view.state, State::NeedleUp { side: 0 });
    assert_eq!(view.position.map(|p| p.side_ms), Some(10_000));
}

#[tokio::test(start_paused = true)]
async fn a_look_while_cued_or_needle_up_reads_nothing_and_moves_nothing() {
    let bench = bench(lp());
    // No record at all.
    assert_eq!(look(&bench).await, Look::OnlyVolume);
    elapse(secs(5)).await;
    let cued = bench.load().await;
    assert_eq!(look(&bench).await, Look::OnlyVolume);
    assert_eq!(bench.player.calls(), []);
    assert_eq!(bench.handle.view().await, Ok(cued));

    bench.drop_needle().await;
    elapse(secs(5)).await;
    let lifted = bench.send(Command::LiftNeedle).await;
    let calls = bench.player.calls();
    let announced = bench.events.views().len();

    assert_eq!(look(&bench).await, Look::OnlyVolume);
    elapse(secs(60)).await;

    assert_eq!(bench.player.calls(), calls);
    assert_eq!(bench.events.views().len(), announced);
    assert_eq!(bench.handle.view().await, Ok(lifted));
}

#[tokio::test(start_paused = true)]
async fn the_five_seconds_count_both_kinds_of_look() {
    let bench = bench(lp());
    bench.load().await;
    assert_eq!(look(&bench).await, Look::OnlyVolume);

    elapse(secs(1)).await;
    bench.drop_needle().await;
    elapse(secs(3)).await;
    assert_eq!(look(&bench).await, Look::Nothing);

    elapse(secs(1)).await;
    assert_eq!(look(&bench).await, HALF);
}

#[tokio::test(start_paused = true)]
async fn a_look_during_the_quota_pause_sends_nothing() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
    elapse(secs(40)).await;
    let calls = bench.player.calls();

    assert_eq!(look(&bench).await, Look::Nothing);
    assert_eq!(bench.player.calls(), calls);

    // Not the volume either, with the needle up.
    bench.send(Command::LiftNeedle).await;
    elapse(secs(5)).await;
    assert_eq!(look(&bench).await, Look::Nothing);
}

#[tokio::test(start_paused = true)]
async fn a_look_during_a_landing_takes_no_read_slot() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;

    assert_eq!(look(&bench).await, Look::OnlyVolume);
    elapse(secs(1)).await;

    assert_eq!(bench.player.polls(), [ms(300)]);
}

#[tokio::test(start_paused = true)]
async fn a_look_joins_the_poll_under_way() {
    let started = Instant::now();
    let bench = bench(lp());
    slow_poll(&bench, secs(8)).await;
    elapse(ms(31_600)).await;

    let answer = look(&bench).await;

    assert_eq!(answer, HALF);
    assert_eq!(started.elapsed(), secs(38));
    assert_eq!(bench.player.polls(), [ms(300), secs(30)]);
}

#[tokio::test(start_paused = true)]
async fn a_press_that_overtakes_a_look_answers_nothing() {
    let started = Instant::now();
    let bench = ten_seconds_in().await;
    bench.player.set_latency(secs(8));
    // The click that gives the window the focus is often the press itself.
    let looking = look_aside(&bench).await;

    let lifted = bench.send(Command::LiftNeedle).await;

    assert_eq!(
        started.elapsed(),
        secs(10) + ms(1),
        "the press did not wait"
    );
    assert_eq!(bench.player.pauses(), [secs(10) + ms(1)]);
    assert_eq!(looking.await.expect("the look ended"), Ok(Look::Nothing));
    assert_eq!(started.elapsed(), secs(10) + ms(1));
    elapse(secs(20)).await;
    assert_eq!(bench.handle.view().await, Ok(lifted));
}

#[tokio::test(start_paused = true)]
async fn a_look_dropped_by_a_sleep_answers_nothing() {
    let (bench, clock) = sleepy_bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(10)).await;
    bench.player.set_latency(secs(8));
    let looking = look_aside(&bench).await;

    clock.sleep(secs(600));
    bench.handle.view().await.expect("the driver runs");

    assert_eq!(looking.await.expect("the look ended"), Ok(Look::Nothing));
}

#[tokio::test(start_paused = true)]
async fn a_failed_look_answers_nothing_and_counts_as_a_failed_poll() {
    let bench = ten_seconds_in().await;
    bench.player.fail_next_state(PortErrorKind::Network);

    assert_eq!(look(&bench).await, Look::Nothing);

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.fault, Some(Fault::Unreachable));
}

#[tokio::test(start_paused = true)]
async fn a_look_whose_read_panics_answers_nothing() {
    let bench = ten_seconds_in().await;
    bench.player.panic_next_state();

    assert_eq!(look(&bench).await, Look::Nothing);
}

/// The volume the next drop would use comes from the device list, which only
/// the volume read asks for.
#[tokio::test(start_paused = true)]
async fn a_look_that_finds_no_player_leaves_the_volume_to_be_read() {
    let bench = ten_seconds_in().await;
    bench.player.set_no_device();

    assert_eq!(look(&bench).await, Look::OnlyVolume);

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::NeedleUp { side: 0 });
}

// --- the watch at the runout ---

#[tokio::test(start_paused = true)]
async fn music_six_minutes_after_the_end_is_left_alone_also_after_a_look() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(120 + 6 * 60)).await;
    bench.player.leak_now();
    let reads = bench.player.polls();

    // Only the volume is left to read, which the caller does.
    assert_eq!(look(&bench).await, Look::OnlyVolume);
    elapse(secs(120)).await;

    assert_eq!(bench.player.polls(), reads);
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
    assert!(bench.player.is_playing());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
}

/// The last read of the watch has been made, at about 390 s, and twenty
/// seconds of the watch are left.
#[tokio::test(start_paused = true)]
async fn a_look_in_the_last_seconds_of_the_watch_still_reads() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(400)).await;
    bench.player.leak_now();

    assert_eq!(look(&bench).await, HALF);

    assert_eq!(bench.player.pauses(), [secs(400)]);
}

#[tokio::test(start_paused = true)]
async fn slept_time_counts_against_the_watch() {
    let (bench, clock) = sleepy_bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(150)).await;

    clock.sleep(secs(600));
    elapse(secs(31)).await;
    let reads = bench.player.polls();
    bench.player.leak_now();

    assert_eq!(look(&bench).await, Look::OnlyVolume);
    elapse(secs(60)).await;
    assert_eq!(bench.player.polls(), reads);
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
}

/// No read is planned after the last one of the watch, but the computer can
/// still sleep through what is left of it: the look that follows the wake must
/// see that the watch is over.
#[tokio::test(start_paused = true)]
async fn a_sleep_after_the_last_read_of_the_watch_is_noticed() {
    let (bench, clock) = sleepy_bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(400)).await;
    let reads = bench.player.polls();

    clock.sleep(secs(600));
    bench.player.leak_now();

    assert_eq!(look(&bench).await, Look::OnlyVolume);
    elapse(secs(5)).await;
    assert_eq!(bench.player.polls(), reads);
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
}

// --- the read before an owed pause is tried again ---

/// Side A of the long record lifted five seconds in, its pause refused with
/// `kind`.
async fn lifted_on_lp(kind: PortErrorKind) -> Bench {
    let bench = bench(lp());
    bench.player.fail_next_pause(kind);
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(5)).await;
    bench.send(Command::LiftNeedle).await;
    bench
}

#[tokio::test(start_paused = true)]
async fn a_press_drops_the_owed_read_and_it_is_made_again() {
    let started = Instant::now();
    let bench = lifted_on_lp(PortErrorKind::Network).await;
    bench.player.set_latency(secs(8));
    elapse(secs(7)).await;

    // The read sent at 10 s is out.
    let cued = bench.send(Command::SelectSide(1)).await;

    assert_eq!(started.elapsed(), secs(12), "the press did not wait");
    elapse(secs(30)).await;
    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(12)]);
    // Only the second read is used: the first answered at 18 s.
    assert_eq!(bench.player.pauses(), [secs(5), secs(20)]);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, cued.state);
}

#[tokio::test(start_paused = true)]
async fn an_owed_read_leaves_the_platter_the_volume_and_the_events_alone() {
    let bench = lifted_on_lp(PortErrorKind::Network).await;
    let lifted = bench.handle.view().await.expect("the driver runs");
    let announced = bench.events.views().len();
    bench.player.set_volume_level(Some(10));

    elapse(secs(120)).await;

    assert_eq!(bench.player.pauses(), [secs(5), secs(10)]);
    assert_eq!(bench.player.polls(), [ms(300), secs(10)]);
    // One view more, to take the message away, and nothing else in it moved.
    assert_eq!(bench.events.views().len(), announced + 1);
    let settled = TurntableView {
        unpaused: None,
        ..lifted
    };
    assert_eq!(bench.handle.view().await, Ok(settled));
}

#[tokio::test(start_paused = true)]
async fn a_look_does_not_bring_an_owed_try_forward() {
    let bench = lifted_on_lp(PortErrorKind::RateLimited {
        retry_after: Some(secs(60)),
    })
    .await;
    elapse(secs(5)).await;

    assert_eq!(look(&bench).await, Look::OnlyVolume);

    assert_eq!(bench.player.polls(), [ms(300)]);
    assert_eq!(bench.player.pauses(), [secs(5)]);
}

#[tokio::test(start_paused = true)]
async fn an_owed_read_that_panics_is_tried_again_thirty_seconds_later() {
    let bench = lifted_on_lp(PortErrorKind::Network).await;
    bench.player.panic_next_state();

    elapse(secs(60)).await;

    assert_eq!(bench.player.polls(), [ms(300), secs(10), secs(40)]);
    assert_eq!(bench.player.pauses(), [secs(5), secs(40)]);
}

/// The quota pause is on adaptive polling. The one read before a pause follows
/// the wait of the pause, and of its own refusal.
#[tokio::test(start_paused = true)]
async fn an_owed_read_goes_out_under_the_quota_pause_and_obeys_its_own_wait() {
    let bench = bench(lp());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(400)).await;
    bench
        .player
        .fail_next_state(PortErrorKind::QuotaExceeded { retry_after: None });
    elapse(ms(39_600)).await;
    bench.player.fail_next_pause(PortErrorKind::Network);
    bench.player.fail_next_state(PortErrorKind::QuotaExceeded {
        retry_after: Some(secs(100)),
    });
    bench.send(Command::LiftNeedle).await;

    elapse(secs(300)).await;

    assert_eq!(
        bench.player.polls(),
        [ms(300), secs(30), secs(45), secs(145)]
    );
    assert_eq!(bench.player.pauses(), [secs(40), secs(145)]);
}

/// The side would have ended during the sleep: nothing is read and nothing is
/// sent, with the needle up and with no record on.
#[tokio::test(start_paused = true)]
async fn a_sleep_is_noticed_while_a_pause_is_owed() {
    for ejected in [false, true] {
        let (bench, clock) = sleepy_bench(short_record());
        bench.player.fail_next_pause(PortErrorKind::RateLimited {
            retry_after: Some(secs(60)),
        });
        bench.load().await;
        bench.drop_needle().await;
        elapse(secs(5)).await;
        bench.send(Command::LiftNeedle).await;
        if ejected {
            bench.send(Command::Eject).await;
        }
        elapse(secs(5)).await;

        clock.sleep(secs(600));
        elapse(secs(300)).await;

        assert_eq!(bench.player.polls(), [ms(300)], "ejected: {ejected}");
        assert_eq!(bench.player.pauses(), [secs(5)], "ejected: {ejected}");
    }
}

/// Each wake of the driver reads the wall clock, so a clock that is not read
/// is a driver that sleeps.
#[tokio::test(start_paused = true)]
async fn nothing_wakes_the_driver_once_nothing_is_owed_or_to_be_read() {
    // A pause that arrived, and one owed until the side would have ended.
    for failure in [None, Some(secs(200))] {
        let (bench, clock) = sleepy_bench(short_record());
        if let Some(wait) = failure {
            bench.player.fail_next_pause(PortErrorKind::RateLimited {
                retry_after: Some(wait),
            });
        }
        bench.load().await;
        bench.drop_needle().await;
        elapse(secs(5)).await;
        bench.send(Command::LiftNeedle).await;
        elapse(secs(130)).await;
        let reads = clock.wall_reads();

        elapse(secs(3_600)).await;

        assert_eq!(clock.wall_reads(), reads, "{failure:?}");
    }
}
