//! Playing sides: what the driver asks of the player, and when.

use std::time::Duration;

use elepe_core::error::DomainError;
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, SideListen, State};

use super::sim::Call;
use super::{bench, elapse, ms, secs, short_record, side_uris};
use crate::runtime::{DriverError, Event};

fn listen(side: char, completed: bool) -> SideListen {
    SideListen {
        album_id: "album-1".into(),
        placement: 1,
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
async fn pressing_is_read_like_the_view_and_carries_no_io() {
    let bench = bench(short_record());
    assert_eq!(
        bench.handle.pressing().await.expect("the driver runs"),
        None
    );
    bench.load().await;
    let heard = bench.events.all().len();

    let pressing = bench.handle.pressing().await.expect("the driver runs");
    elapse(secs(3_600)).await;

    let (album, plan) = pressing.expect("a record is on the platter");
    assert_eq!(album, bench.album);
    assert_eq!(
        plan,
        pack(&bench.album.tracks, PackingPolicy::default()),
        "the plan the record was pressed with"
    );
    assert!(
        bench.player.calls().is_empty(),
        "{:?}",
        bench.player.calls()
    );
    assert_eq!(bench.events.all().len(), heard, "a read announces nothing");
    bench.send(Command::Eject).await;
    assert_eq!(
        bench.handle.pressing().await.expect("the driver runs"),
        None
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
async fn a_side_runs_out_by_itself_with_no_pause_and_waits() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    let end = secs(120);

    // Two seconds before the end, the tail has not begun: still playing.
    elapse(end.saturating_sub(ms(2_001))).await;
    let playing = bench.handle.view().await.expect("the driver runs");
    assert_eq!(playing.state, State::Playing { side: 0 });
    elapse(ms(2_001) + ms(1_500)).await;

    // The player stopped by itself at the end, and nobody asked it to pause.
    assert!(!bench.player.is_playing());
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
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

    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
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
            album_id: "album-1".into(),
            placement: 1,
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
    // The landing read at 300 ms, then the polls at 10, 20 and 30 s.
    assert_eq!(polls, 4);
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
async fn flipping_past_the_last_side_is_refused_and_keeps_the_record_and_the_player() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Flip).await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    let calls = bench.player.calls();

    let refused = bench.handle.command(Command::Flip).await;

    assert_eq!(
        refused,
        Err(DriverError::Domain(DomainError::InvalidTransition {
            state: "runout",
            command: "flip",
        }))
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 1 });
    assert_eq!(view.album_id.as_deref(), Some("album-1"));
    assert!(
        bench.player.releases().is_empty(),
        "the record is still on, so the player was handed back too early"
    );
    assert_eq!(bench.player.calls(), calls, "the player was left alone");
}

#[tokio::test(start_paused = true)]
async fn putting_the_record_back_at_the_last_runout_hands_the_player_back() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Flip).await;
    bench.drop_needle().await;
    elapse(secs(130)).await;

    let put_back = bench.send(Command::Eject).await;

    assert_eq!(put_back.state, State::Idle);
    assert_eq!(bench.player.releases().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn choosing_a_side_or_track_asks_the_player_for_nothing_and_keeps_the_record_on() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    let calls = bench.player.calls();

    let side = bench.send(Command::SelectSide(0)).await;
    let track = bench.send(Command::SelectTrack(1)).await;

    assert_eq!(side.state, State::Cued { side: 0 });
    assert_eq!(track.state, State::Cued { side: 0 });
    assert_eq!(bench.player.calls(), calls, "choosing is silent");
    assert!(
        bench.player.releases().is_empty(),
        "the record is still on, so the player was handed back too early"
    );
    elapse(secs(600)).await;
    assert_eq!(bench.player.plays().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn choosing_with_the_needle_up_logs_the_abandoned_run_and_plays_nothing() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(30_200)).await;
    bench.send(Command::LiftNeedle).await;
    let calls = bench.player.calls();

    let chosen = bench.send(Command::SelectSide(1)).await;

    assert_eq!(chosen.state, State::Cued { side: 1 });
    assert_eq!(bench.events.listens(), [listen('A', false)]);
    assert_eq!(bench.player.calls(), calls);
    elapse(secs(600)).await;
    assert_eq!(
        bench.player.plays().len(),
        1,
        "nothing plays until the drop"
    );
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

#[tokio::test(start_paused = true)]
async fn putting_the_record_back_mid_side_reports_the_listen_before_the_put_back() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(30_200)).await;

    bench.send(Command::Eject).await;

    let tail: Vec<Event> = bench
        .events
        .all()
        .into_iter()
        .filter(|event| !matches!(event, Event::State(_)))
        .collect();
    assert_eq!(
        tail,
        [
            Event::SideListened(listen('A', false)),
            Event::RecordPutBack {
                album_id: "album-1".into(),
                placement: 1,
            },
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn a_record_put_back_without_being_played_is_still_reported() {
    let bench = bench(short_record());
    bench.load().await;

    bench.send(Command::Eject).await;

    assert_eq!(bench.events.put_backs(), [("album-1".to_owned(), 1)]);
    assert_eq!(bench.events.listens(), []);
}

#[tokio::test(start_paused = true)]
async fn each_record_put_back_carries_the_placement_it_was_put_on_with() {
    let bench = bench(short_record());

    bench.load().await;
    bench.send(Command::Eject).await;
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;
    bench.send(Command::Eject).await;

    assert_eq!(
        bench.events.put_backs(),
        [("album-1".to_owned(), 1), ("album-1".to_owned(), 2)]
    );
}

#[tokio::test(start_paused = true)]
async fn nothing_is_reported_when_the_record_stays_on_or_the_platter_is_empty() {
    let bench = bench(short_record());
    bench.send(Command::Eject).await;
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(130)).await;

    bench.send(Command::Flip).await;
    bench.send(Command::SelectSide(0)).await;
    let refused = bench.handle.command(Command::LiftNeedle).await;

    assert!(refused.is_err());
    assert_eq!(bench.events.put_backs(), []);
}

// --- how a side ends: each shape Spotify has been seen to take ---

#[tokio::test(start_paused = true)]
async fn a_stuck_end_is_paused_when_the_grace_runs_out() {
    let bench = bench(short_record());
    bench.player.set_stuck_end();
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(130)).await;

    // The player keeps reporting the last track as playing, frozen a second
    // before its end. The forced check at the end plus the grace pauses it.
    assert_eq!(bench.player.pauses(), [secs(120) + ms(1_500)]);
    assert!(!bench.player.is_playing());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(bench.events.listens(), [listen('A', true)]);
}

#[tokio::test(start_paused = true)]
async fn no_player_at_the_end_is_the_runout_not_a_fault() {
    let bench = bench(short_record());
    bench.player.set_gone_at_end();
    bench.load().await;
    bench.drop_needle().await;

    elapse(secs(130)).await;

    // Spotify let go of the player at the end: nothing to pause, nothing wrong.
    assert_eq!(bench.player.pauses(), Vec::<Duration>::new());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(view.fault, None);
    assert_eq!(bench.events.listens(), [listen('A', true)]);
}

#[tokio::test(start_paused = true)]
async fn spotify_continuing_after_the_side_is_paused_at_the_first_poll_that_sees_it() {
    let bench = bench(short_record());
    bench.player.set_autoplay();
    bench.load().await;
    bench.drop_needle().await;
    let end = secs(120);

    elapse(secs(130)).await;

    // Never before the side is over, and within a poll of the end.
    let pauses = bench.player.pauses();
    assert_eq!(pauses.len(), 1);
    assert!(
        pauses[0] >= end && pauses[0] <= end + secs(1),
        "paused at {:?}, the side ends at {end:?}",
        pauses[0]
    );
    // The other content was served once: to the poll that paused it.
    let heard: Vec<_> = bench
        .player
        .served()
        .into_iter()
        .filter(|(_, track)| track.as_deref() == Some(super::sim::FOREIGN))
        .map(|(at, _)| at)
        .collect();
    assert_eq!(heard, [pauses[0]]);
    assert!(!bench.player.is_playing());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
}
