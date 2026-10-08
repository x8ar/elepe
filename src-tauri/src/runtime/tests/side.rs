//! Playing sides: what the driver asks of the player, and when.

use surco_core::error::DomainError;
use surco_core::ports::PortErrorKind;
use surco_core::turntable::{Command, SideListen, State};

use super::sim::Call;
use super::{bench, elapse, ms, secs, short_record, side_uris};
use crate::runtime::{DriverError, Event};

fn listen(side: char, completed: bool) -> SideListen {
    SideListen {
        album_id: "album-1".into(),
        side,
        completed,
        skipped: false,
    }
}

#[tokio::test(start_paused = true)]
async fn nothing_is_requested_until_the_listener_drops_the_needle() {
    let bench = bench(short_record());

    let idle = bench.handle.view().await.expect("the driver runs");
    elapse(secs(3_600)).await;
    let cued = bench.load().await;
    elapse(secs(3_600)).await;

    assert_eq!(idle.state, State::Idle);
    assert_eq!(cued.state, State::Cued { side: 0 });
    assert!(
        bench.player.calls().is_empty(),
        "the player was asked for something: {:?}",
        bench.player.calls()
    );
}

#[tokio::test(start_paused = true)]
async fn dropping_the_needle_plays_exactly_the_side_uris() {
    let bench = bench(short_record());
    bench.load().await;

    let playing = bench.drop_needle().await;

    assert_eq!(playing.state, State::Playing { side: 0 });
    assert_eq!(
        bench.player.plays(),
        [Call::Play {
            uris: side_uris(&bench.album, 0..2),
            offset: 0,
            position_ms: 0,
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn the_other_side_plays_its_own_tracks() {
    let bench = bench(short_record());
    bench.load().await;
    bench.send(Command::SelectSide(1)).await;

    bench.drop_needle().await;

    assert_eq!(
        bench.player.plays(),
        [Call::Play {
            uris: side_uris(&bench.album, 2..4),
            offset: 0,
            position_ms: 0,
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn a_side_runs_out_pauses_once_and_waits() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(130)).await;

    let end = secs(120);
    let pauses = bench.player.pauses();
    assert_eq!(pauses.len(), 1);
    assert!(
        pauses[0] >= end.saturating_sub(ms(1_500)) && pauses[0] <= end + ms(750),
        "paused at {:?}, the side ends at {end:?}",
        pauses[0]
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert!(view.has_next_side);
    assert_eq!(bench.events.listens(), [listen('A', true)]);
}

#[tokio::test(start_paused = true)]
async fn after_the_runout_nothing_plays_until_the_flip() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;

    elapse(secs(600)).await;

    assert_eq!(bench.player.pauses().len(), 1);
    assert_eq!(bench.player.plays().len(), 1);
    assert!(!bench.player.is_playing());
    // Flipping turns the record over but still starts nothing.
    let flipped = bench.send(Command::Flip).await;
    assert_eq!(flipped.state, State::Cued { side: 1 });
    elapse(secs(600)).await;
    assert_eq!(bench.player.plays().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn both_sides_in_full_make_the_album_heard_in_full() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Flip).await;

    bench.drop_needle().await;
    elapse(secs(130)).await;

    assert_eq!(
        bench.player.plays().last(),
        Some(&Call::Play {
            uris: side_uris(&bench.album, 2..4),
            offset: 0,
            position_ms: 0,
        })
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 1 });
    assert!(!view.has_next_side);
    assert_eq!(
        bench.events.listens(),
        [listen('A', true), listen('B', true)]
    );
    let complete: Vec<Event> = bench
        .events
        .all()
        .into_iter()
        .filter(|event| matches!(event, Event::AlbumHeardInFull { .. }))
        .collect();
    assert_eq!(
        complete,
        [Event::AlbumHeardInFull {
            album_id: "album-1".into()
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn lifting_the_needle_pauses_and_dropping_it_resumes_where_it_was() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(70_500)).await;

    let lifted = bench.send(Command::LiftNeedle).await;
    elapse(secs(30)).await;
    let resumed = bench.drop_needle().await;

    assert_eq!(lifted.state, State::NeedleUp { side: 0 });
    assert_eq!(bench.player.pauses(), [ms(70_500)]);
    assert_eq!(resumed.state, State::Playing { side: 0 });
    assert_eq!(
        bench.player.plays().last(),
        Some(&Call::Play {
            uris: side_uris(&bench.album, 0..2),
            offset: 1,
            position_ms: 10_500,
        })
    );
}

#[tokio::test(start_paused = true)]
async fn ejecting_mid_side_pauses_logs_the_listen_and_stops_polling() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(30_200)).await;

    let ejected = bench.send(Command::Eject).await;
    let polls = bench.player.polls().len();
    elapse(secs(600)).await;

    assert_eq!(ejected.state, State::Idle);
    assert_eq!(bench.player.pauses(), [ms(30_200)]);
    assert_eq!(bench.events.listens(), [listen('A', false)]);
    assert_eq!(polls, 3);
    assert_eq!(bench.player.polls().len(), polls);
}

#[tokio::test(start_paused = true)]
async fn a_refused_command_reaches_the_caller_and_the_player_is_left_alone() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    let calls = bench.player.calls();

    let refused = bench.handle.command(Command::Flip).await;

    assert_eq!(
        refused,
        Err(DriverError::Domain(DomainError::InvalidTransition {
            state: "playing",
            command: "flip",
        }))
    );
    assert_eq!(bench.player.calls(), calls);
}

// --- handing the player back ---

#[tokio::test(start_paused = true)]
async fn ejecting_mid_side_pauses_and_then_hands_the_player_back() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(30_200)).await;

    bench.send(Command::Eject).await;

    let calls = bench.player.calls();
    let tail: Vec<&Call> = calls.iter().rev().take(2).map(|(_, call)| call).collect();
    assert_eq!(tail, [&Call::Release, &Call::Pause]);
    assert_eq!(bench.player.releases(), [ms(30_200)]);
}

#[tokio::test(start_paused = true)]
async fn flipping_past_the_last_side_puts_the_record_back_and_hands_the_player_back() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Flip).await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    assert!(
        bench.player.releases().is_empty(),
        "the player was handed back too early"
    );

    let put_back = bench.send(Command::Flip).await;

    assert_eq!(put_back.state, State::Idle);
    assert_eq!(bench.player.releases().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn turning_to_another_side_keeps_the_player_as_it_is() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;

    bench.send(Command::Flip).await;
    bench.send(Command::SelectSide(0)).await;
    bench.drop_needle().await;
    bench.send(Command::LiftNeedle).await;

    assert!(
        bench.player.releases().is_empty(),
        "the player was handed back too early"
    );
}

#[tokio::test(start_paused = true)]
async fn a_record_that_was_only_cued_also_hands_the_player_back_when_ejected() {
    let bench = bench(short_record());
    bench.load().await;

    bench.send(Command::Eject).await;

    assert_eq!(bench.player.releases().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn ejecting_with_nothing_on_the_platter_asks_the_player_for_nothing() {
    let bench = bench(short_record());

    let view = bench.send(Command::Eject).await;

    assert_eq!(view.state, State::Idle);
    assert!(
        bench.player.calls().is_empty(),
        "the player was asked for something: {:?}",
        bench.player.calls()
    );
}

#[tokio::test(start_paused = true)]
async fn a_player_that_cannot_be_handed_back_does_not_fail_the_eject() {
    let bench = bench(short_record());
    bench.load().await;
    bench
        .player
        .fail_next_release(PortErrorKind::NoActiveDevice);

    let ejected = bench.send(Command::Eject).await;

    assert_eq!(ejected.state, State::Idle);
    assert_eq!(bench.player.releases().len(), 1);
}
