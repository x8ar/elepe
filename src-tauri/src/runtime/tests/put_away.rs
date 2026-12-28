//! Putting the record away for an install: never while a side plays, and no
//! record goes on for as long as the hold is kept.

use std::future::{pending, ready};
use std::pin::pin;
use std::sync::Arc;

use elepe_core::error::DomainError;
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::PortErrorKind;
use elepe_core::turntable::{Command, State};
use tokio::sync::oneshot;
use tokio::time::timeout;

use super::{Bench, bench, elapse, secs, short_record};
use crate::runtime::{DriverError, Hold, PutAwayError};

fn hold() -> Arc<Hold> {
    Arc::new(Hold)
}

fn load(bench: &Bench) -> Command {
    Command::Load {
        album: bench.album.clone(),
        plan: pack(&bench.album.tracks, PackingPolicy::default()),
    }
}

fn refused(command: &'static str) -> DriverError {
    DriverError::Domain(DomainError::InvalidTransition {
        state: "idle",
        command,
    })
}

/// The turntable takes a record and plays it, as with no hold.
async fn a_record_goes_on_and_plays(bench: &Bench) {
    let cued = bench.load().await;
    assert_eq!(cued.state, State::Cued { side: 0 });
    let playing = bench.drop_needle().await;
    assert_eq!(playing.state, State::Playing { side: 0 });
}

#[tokio::test(start_paused = true)]
async fn a_side_that_plays_is_not_put_away_and_the_player_is_not_asked_anything() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(45)).await;
    let calls = bench.player.calls();
    let heard = bench.events.all().len();
    let hold = hold();

    let answer = bench.handle.put_away(&hold).await;

    assert_eq!(answer, Err(PutAwayError::SidePlaying));
    assert_eq!(bench.player.calls(), calls);
    assert_eq!(bench.events.all().len(), heard, "nothing changed");
    assert!(bench.player.is_playing());
    // No hold: the listener goes on as before, with the owner still there.
    let lifted = bench.send(Command::LiftNeedle).await;
    assert_eq!(lifted.state, State::NeedleUp { side: 0 });
    bench.send(Command::Eject).await;
    a_record_goes_on_and_plays(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_record_with_its_needle_up_is_put_back_as_by_an_eject() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(secs(45)).await;
    bench.send(Command::LiftNeedle).await;
    let hold = hold();

    let answer = bench.handle.put_away(&hold).await;

    assert_eq!(answer, Ok(()));
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Idle);
    assert_eq!(view.album_id, None);
    assert_eq!(bench.events.listens().len(), 1, "the abandoned run");
    assert_eq!(bench.events.put_backs(), [("album-1".to_owned(), 1)]);
    assert_eq!(bench.player.releases().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_drop_or_a_load_queued_behind_the_put_back_is_refused() {
    let bench = bench(short_record());
    bench.load().await;
    let hold = hold();

    // Sent in this order before the driver runs: nothing can come between.
    let (put, loaded, dropped) = tokio::join!(
        bench.handle.put_away(&hold),
        bench.handle.command(load(&bench)),
        bench.handle.command(Command::DropNeedle { track: None }),
    );
    elapse(secs(600)).await;

    assert_eq!(put, Ok(()));
    assert_eq!(loaded, Err(refused("load")));
    assert_eq!(dropped, Err(refused("drop-needle")));
    assert!(bench.player.plays().is_empty(), "no side started");
}

#[tokio::test(start_paused = true)]
async fn every_command_but_an_eject_is_refused_during_the_hold() {
    let bench = bench(short_record());
    let hold = hold();
    bench.handle.put_away(&hold).await.expect("nothing plays");

    for command in [
        load(&bench),
        Command::SelectSide(0),
        Command::SelectTrack(0),
        Command::DropNeedle { track: None },
        Command::LiftNeedle,
        Command::Flip,
        Command::PutAway,
    ] {
        let name = command.name();
        let answer = bench.handle.command(command).await;
        assert_eq!(answer, Err(refused(name)), "{name}");
    }

    // Closing Elepé ejects and waits for the player, hold or no hold.
    let ejected = bench.send(Command::Eject).await;
    assert_eq!(ejected.state, State::Idle);
    assert_eq!(bench.handle.settled().await, Ok(()));
    let still = bench.handle.command(load(&bench)).await;
    assert_eq!(still, Err(refused("load")), "an eject keeps the hold");
}

#[tokio::test(start_paused = true)]
async fn the_hold_ends_when_its_owner_lets_it_go() {
    let bench = bench(short_record());
    bench.load().await;
    let hold = hold();
    bench.handle.put_away(&hold).await.expect("nothing plays");

    drop(hold);

    a_record_goes_on_and_plays(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn the_hold_ends_when_its_owner_times_out() {
    let bench = bench(short_record());
    let handle = bench.handle.clone();

    let owner = timeout(secs(10), async move {
        let hold = hold();
        handle.put_away(&hold).await.expect("nothing plays");
        pending::<()>().await;
    });

    assert!(owner.await.is_err());
    a_record_goes_on_and_plays(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn the_hold_ends_when_its_owner_panics() {
    let bench = bench(short_record());
    let handle = bench.handle.clone();

    let owner = tokio::spawn(async move {
        let hold = hold();
        handle.put_away(&hold).await.expect("nothing plays");
        panic!("a scripted panic");
    });

    assert!(owner.await.expect_err("it panicked").is_panic());
    a_record_goes_on_and_plays(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn the_hold_ends_when_its_owner_is_dropped_while_it_holds() {
    let bench = bench(short_record());
    let handle = bench.handle.clone();
    let (taken, waiting) = oneshot::channel();
    let owner = tokio::spawn(async move {
        let hold = hold();
        handle.put_away(&hold).await.expect("nothing plays");
        taken.send(()).expect("the test waits");
        pending::<()>().await;
    });
    waiting.await.expect("the owner holds");
    let tried = bench.handle.command(load(&bench)).await;

    owner.abort();
    assert!(owner.await.expect_err("it was aborted").is_cancelled());

    assert_eq!(tried, Err(refused("load")));
    a_record_goes_on_and_plays(&bench).await;
}

#[tokio::test(start_paused = true)]
async fn a_request_whose_owner_gave_up_moves_nothing() {
    let bench = bench(short_record());
    bench.load().await;
    // The owner is kept: it is the request that was given up.
    let hold = hold();

    {
        let mut put = pin!(bench.handle.put_away(&hold));
        // Polled once, so the request is queued, and then dropped.
        tokio::select! {
            biased;
            _ = &mut put => panic!("the driver has not run yet"),
            () = ready(()) => {}
        }
    }

    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Cued { side: 0 });
    assert_eq!(bench.events.put_backs(), []);
    let playing = bench.drop_needle().await;
    assert_eq!(playing.state, State::Playing { side: 0 });
}

#[tokio::test(start_paused = true)]
async fn an_error_from_spotify_still_leaves_the_record_put_back() {
    let bench = bench(short_record());
    bench.player.fail_next_pause(PortErrorKind::Unauthorized);
    bench.player.fail_next_release(PortErrorKind::Unauthorized);
    bench.load().await;
    bench.drop_needle().await;
    bench.send(Command::LiftNeedle).await;
    let hold = hold();

    let answer = bench.handle.put_away(&hold).await;

    assert_eq!(answer, Ok(()));
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Idle);
    assert_eq!(bench.events.put_backs(), [("album-1".to_owned(), 1)]);
    assert_eq!(bench.handle.settled().await, Ok(()));
}

#[tokio::test(start_paused = true)]
async fn with_the_driver_gone_the_answer_is_that_it_stopped() {
    let bench = bench(short_record());
    let hold = hold();

    bench.task.abort();
    let answer = bench.handle.put_away(&hold).await;

    assert_eq!(answer, Err(PutAwayError::Stopped));
}
