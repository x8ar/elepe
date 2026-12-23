//! The pause of a lift, or of an eject, that is still owed.

use super::*;
use crate::ports::PortErrorKind;

/// Side A of the first record, twenty minutes long, lifted with `left` to go.
/// The pause is out and has not answered.
fn lifted(left: Duration) -> Rig {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.see(Observation::RequestReturned);
    rig.advance(mins(20).saturating_sub(left));
    assert_eq!(rig.send(Command::LiftNeedle).unwrap(), [Effect::Pause]);
    rig
}

fn answered(rig: &mut Rig, result: Result<(), PortErrorKind>) {
    assert_eq!(rig.see(Observation::PauseReturned(result)), []);
}

/// Lifted with ten minutes to go, and the pause failed with `kind`.
fn owing(kind: PortErrorKind) -> Rig {
    let mut rig = lifted(mins(10));
    answered(&mut rig, Err(kind));
    rig
}

fn refused(retry_after: Option<Duration>) -> PortErrorKind {
    PortErrorKind::RateLimited { retry_after }
}

/// How long until the next read for the owed pause.
fn next_try(rig: &Rig) -> Option<Duration> {
    rig.deck
        .owed_read_at()
        .map(|at| at.saturating_sub(rig.now()))
}

/// How long until the owed pause is given up.
fn given_up_in(rig: &Rig) -> Option<Duration> {
    rig.deck.deadline().map(|at| at.saturating_sub(rig.now()))
}

/// Waits for the next try and reports what the read found.
fn try_again(rig: &mut Rig, read: Result<Option<PlaybackSnapshot>, PortErrorKind>) -> Vec<Effect> {
    let at = rig.deck.owed_read_at().expect("a pause to try");
    rig.advance(at.saturating_sub(rig.now()));
    rig.see(Observation::OwedRead(read))
}

/// The second track of side A, playing.
fn side_a_playing() -> PlaybackSnapshot {
    snap(1, 30_000, true)
}

/// A record that shares no track with the first.
fn another_record() -> Command {
    let mut album = two_sides();
    album.id = "album-2".into();
    for (index, track) in album.tracks.iter_mut().enumerate() {
        track.uri = format!("spotify:track:other-{index}");
    }
    let plan = pack(&album.tracks, PackingPolicy::default());
    Command::Load { album, plan }
}

#[test]
fn a_lift_or_an_eject_while_playing_is_owed_until_its_pause_arrives() {
    let mut rig = lifted(mins(3));
    assert_eq!(given_up_in(&rig), Some(mins(3)));
    assert_eq!(next_try(&rig), None, "the pause has not answered yet");
    answered(&mut rig, Ok(()));
    assert_eq!(given_up_in(&rig), None);

    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.see(Observation::RequestReturned);
    rig.advance(mins(5));
    rig.send(Command::Eject).unwrap();
    assert_eq!(given_up_in(&rig), Some(mins(15)));
    answered(&mut rig, Err(PortErrorKind::Network));
    assert_eq!(next_try(&rig), Some(secs(5)));
    assert_eq!(
        try_again(&mut rig, Ok(Some(side_a_playing()))),
        [Effect::Pause]
    );
    answered(&mut rig, Ok(()));
    assert_eq!(given_up_in(&rig), None);
    assert_eq!(rig.deck.state(), State::Idle);
}

#[test]
fn a_wait_given_is_waited_out() {
    let waits = [
        refused(Some(secs(20))),
        PortErrorKind::QuotaExceeded {
            retry_after: Some(secs(20)),
        },
    ];
    for kind in waits {
        let rig = owing(kind.clone());
        assert_eq!(next_try(&rig), Some(secs(20)), "{kind:?}");
    }
}

#[test]
fn no_wait_given_means_five_seconds_then_every_thirty() {
    let kinds = [
        PortErrorKind::Network,
        PortErrorKind::Unexpected,
        refused(None),
        // A wait that asks for nothing is no wait: it must not be tried at once.
        refused(Some(Duration::ZERO)),
    ];
    for kind in kinds {
        let mut rig = owing(kind.clone());
        assert_eq!(next_try(&rig), Some(secs(5)), "{kind:?}");
        for _ in 0..3 {
            assert_eq!(
                try_again(&mut rig, Ok(Some(side_a_playing()))),
                [Effect::Pause]
            );
            answered(&mut rig, Err(kind.clone()));
            assert_eq!(next_try(&rig), Some(secs(30)), "{kind:?}");
        }
    }
}

#[test]
fn a_quota_refusal_with_no_wait_counts_as_an_hour() {
    let rig = owing(PortErrorKind::QuotaExceeded { retry_after: None });

    // Longer than any side.
    assert_eq!(next_try(&rig), None);
    assert_eq!(given_up_in(&rig), Some(mins(10)));
}

#[test]
fn no_active_device_owes_nothing() {
    let rig = owing(PortErrorKind::NoActiveDevice);

    assert_eq!(next_try(&rig), None);
    assert_eq!(given_up_in(&rig), None);
}

#[test]
fn a_missing_login_or_premium_is_never_tried_again() {
    for kind in [PortErrorKind::Unauthorized, PortErrorKind::PremiumRequired] {
        let mut rig = owing(kind.clone());
        assert_eq!(next_try(&rig), None, "{kind:?}");
        assert_eq!(given_up_in(&rig), Some(mins(10)), "{kind:?}");

        rig.send(Command::Eject).unwrap();
        assert_eq!(next_try(&rig), None, "{kind:?}");
    }
}

#[test]
fn a_wait_longer_than_the_side_is_never_tried_again() {
    for wait in [mins(10), mins(30)] {
        let mut rig = owing(refused(Some(wait)));
        assert_eq!(next_try(&rig), None, "{wait:?}");

        rig.send(Command::Eject).unwrap();
        assert_eq!(next_try(&rig), None, "{wait:?}");
    }
    let rig = owing(refused(Some(mins(10).saturating_sub(secs(1)))));
    assert_eq!(next_try(&rig), Some(mins(10).saturating_sub(secs(1))));
}

#[test]
fn a_read_that_shows_the_side_playing_sends_the_pause_once() {
    let mut rig = owing(refused(Some(secs(20))));

    assert_eq!(
        try_again(&mut rig, Ok(Some(side_a_playing()))),
        [Effect::Pause]
    );
    assert_eq!(next_try(&rig), None);
    let again = rig.see(Observation::OwedRead(Ok(Some(side_a_playing()))));
    assert_eq!(again, []);
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
}

#[test]
fn other_music_at_the_retry_is_left_alone() {
    let elsewhere = [
        // Side B, another playlist, side A paused, nothing on, no player.
        Some(snap(2, 30_000, true)),
        Some(PlaybackSnapshot {
            track_uri: Some("spotify:track:unrelated".into()),
            ..snap(0, 30_000, true)
        }),
        Some(snap(1, 30_000, false)),
        Some(PlaybackSnapshot {
            track_uri: None,
            ..snap(0, 0, true)
        }),
        None,
    ];
    for read in elsewhere {
        let mut rig = owing(PortErrorKind::Network);

        assert_eq!(try_again(&mut rig, Ok(read.clone())), [], "{read:?}");
        assert_eq!(given_up_in(&rig), None, "{read:?}");
        assert_eq!(next_try(&rig), None, "{read:?}");
    }
}

#[test]
fn a_failed_read_sends_nothing_and_is_tried_later() {
    let table = [
        (PortErrorKind::Network, Some(secs(30))),
        (refused(Some(secs(45))), Some(secs(45))),
        (PortErrorKind::Unauthorized, None),
    ];
    for (kind, later) in table {
        let mut rig = owing(PortErrorKind::Network);

        assert_eq!(try_again(&mut rig, Err(kind.clone())), [], "{kind:?}");

        assert_eq!(next_try(&rig), later, "{kind:?}");
        assert!(given_up_in(&rig).is_some(), "{kind:?}");
        assert_eq!(rig.deck.fault(), None, "{kind:?}");
    }
}

#[test]
fn a_drop_that_reaches_the_player_cancels_it_and_a_failed_drop_does_not() {
    let mut rig = owing(PortErrorKind::Network);
    rig.drop_needle(None);
    rig.see(Observation::PlayFailed(PortErrorKind::Network));
    assert_eq!(next_try(&rig), Some(secs(5)));
    assert_eq!(given_up_in(&rig), Some(mins(10)));

    rig.drop_needle(None);
    rig.see(Observation::RequestReturned);

    assert_eq!(next_try(&rig), None);
    assert_eq!(rig.deck.owed_read_at(), None);
    let effects = rig.see(Observation::OwedRead(Ok(Some(side_a_playing()))));
    assert_eq!(effects, []);
}

#[test]
fn an_eject_and_a_new_record_keep_it() {
    let mut rig = owing(PortErrorKind::Network);

    rig.send(Command::Eject).unwrap();
    assert_eq!(
        next_try(&rig),
        Some(Duration::ZERO),
        "due as the record goes"
    );
    rig.send(another_record()).unwrap();

    assert_eq!(
        try_again(&mut rig, Ok(Some(side_a_playing()))),
        [Effect::Pause]
    );
    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
}

#[test]
fn an_eject_cannot_shorten_a_wait_spotify_asked_for() {
    let waits = [
        refused(Some(secs(20))),
        PortErrorKind::QuotaExceeded {
            retry_after: Some(secs(20)),
        },
    ];
    for kind in waits {
        let mut rig = owing(kind.clone());
        rig.advance(secs(5));

        rig.send(Command::Eject).unwrap();

        assert_eq!(next_try(&rig), Some(secs(15)), "{kind:?}");
    }

    // Once the wait is over, the next try can be brought forward again.
    let mut rig = owing(refused(Some(secs(20))));
    assert_eq!(try_again(&mut rig, Err(PortErrorKind::Network)), []);
    rig.send(Command::Eject).unwrap();
    assert_eq!(next_try(&rig), Some(Duration::ZERO));
}

#[test]
fn it_is_given_up_when_the_side_would_have_ended() {
    let mut rig = lifted(mins(3));
    answered(&mut rig, Err(PortErrorKind::Network));

    rig.advance(mins(3).saturating_sub(secs(1)));
    assert_eq!(rig.see(Observation::DeadlineReached), []);
    assert_eq!(given_up_in(&rig), Some(secs(1)), "not yet");
    rig.advance(secs(1));
    assert_eq!(rig.see(Observation::DeadlineReached), []);

    assert_eq!(rig.deck.owed_read_at(), None);
    assert_eq!(rig.deck.deadline(), None);
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
}

#[test]
fn a_read_that_answers_after_the_side_would_have_ended_sends_nothing() {
    let mut rig = owing(PortErrorKind::Network);
    rig.advance(mins(10));

    let effects = rig.see(Observation::OwedRead(Ok(Some(side_a_playing()))));

    assert_eq!(effects, []);
    assert_eq!(rig.deck.deadline(), None);
}

#[test]
fn a_sleep_moves_every_instant() {
    let slept = |by| Observation::Slept { uncounted: by };
    let mut rig = owing(refused(Some(secs(100))));

    assert_eq!(rig.see(slept(secs(60))), []);
    assert_eq!(next_try(&rig), Some(secs(40)));
    assert_eq!(given_up_in(&rig), Some(mins(9)));

    // The wait Spotify asked for moved too: after it an eject brings the try
    // forward.
    assert_eq!(try_again(&mut rig, Err(PortErrorKind::Network)), []);
    rig.send(Command::Eject).unwrap();
    assert_eq!(next_try(&rig), Some(Duration::ZERO));

    // A sleep past the end leaves it due to be given up, with no read.
    assert_eq!(rig.see(slept(mins(20))), []);
    assert_eq!(given_up_in(&rig), Some(Duration::ZERO));
    assert_eq!(rig.see(Observation::DeadlineReached), []);
    assert_eq!(rig.deck.deadline(), None);
    assert_eq!(rig.deck.owed_read_at(), None);
}

#[test]
fn the_end_of_the_owed_pause_does_not_end_the_side_that_is_on() {
    let mut rig = lifted(mins(3));
    answered(&mut rig, Err(PortErrorKind::Network));
    rig.send(Command::Eject).unwrap();
    rig.send(another_record()).unwrap();
    // The drop has not answered, so the old side is still owed its pause.
    rig.drop_needle(None);

    rig.advance(mins(3));
    assert_eq!(rig.see(Observation::DeadlineReached), []);

    assert_eq!(rig.deck.state(), State::Playing { side: 0 });
    assert_eq!(rig.side_logs().len(), 1, "only the listen of the first");
    assert_eq!(rig.deck.owed_read_at(), None);
}

#[test]
fn the_record_that_is_on_does_not_move_the_owed_pause() {
    let mut rig = owing(PortErrorKind::Network);
    let planned = (rig.deck.owed_read_at(), rig.deck.deadline());

    rig.send(Command::SelectSide(1)).unwrap();
    rig.drop_needle(None);
    rig.see(Observation::PlayFailed(PortErrorKind::NoActiveDevice));
    rig.see(Observation::Snapshot(Some(snap(2, 0, false))));

    assert_eq!((rig.deck.owed_read_at(), rig.deck.deadline()), planned);
}

// --- what became of it ---

#[test]
fn nothing_is_said_while_the_first_pause_is_out_or_once_it_arrives() {
    let mut rig = lifted(mins(10));
    assert_eq!(rig.deck.unpaused(), None);
    answered(&mut rig, Ok(()));
    assert_eq!(rig.deck.unpaused(), None);
}

#[test]
fn a_failed_pause_says_whether_it_will_be_tried_again() {
    let table = [
        (PortErrorKind::Network, Some(Unpaused::WillRetry)),
        (refused(Some(secs(20))), Some(Unpaused::WillRetry)),
        (PortErrorKind::Unauthorized, Some(Unpaused::GivenUp)),
        (PortErrorKind::PremiumRequired, Some(Unpaused::GivenUp)),
        // Longer than what was left of the side.
        (refused(Some(mins(30))), Some(Unpaused::GivenUp)),
        (
            PortErrorKind::QuotaExceeded { retry_after: None },
            Some(Unpaused::GivenUp),
        ),
        (PortErrorKind::NoActiveDevice, None),
    ];
    for (kind, said) in table {
        let rig = owing(kind.clone());
        assert_eq!(rig.deck.unpaused(), said, "{kind:?}");
    }
}

#[test]
fn it_is_still_to_be_tried_while_a_new_try_is_out_and_after_a_drop_that_failed() {
    let mut rig = owing(PortErrorKind::Network);
    try_again(&mut rig, Ok(Some(side_a_playing())));
    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));

    answered(&mut rig, Err(PortErrorKind::Network));
    rig.drop_needle(None);
    rig.see(Observation::PlayFailed(PortErrorKind::Network));
    rig.send(Command::Eject).unwrap();
    rig.send(another_record()).unwrap();

    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));
}

#[test]
fn a_try_that_would_fall_past_the_side_is_given_up_in_words() {
    // Forty seconds left: the tries at 5 and 35 s fit, the next does not.
    let mut rig = lifted(secs(40));
    answered(&mut rig, Err(PortErrorKind::Network));
    try_again(&mut rig, Err(PortErrorKind::Network));
    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));

    try_again(&mut rig, Err(PortErrorKind::Network));

    assert_eq!(rig.deck.unpaused(), Some(Unpaused::GivenUp));
}

#[test]
fn what_is_said_goes_when_the_pause_is_no_longer_owed() {
    // It arrives.
    let mut rig = owing(PortErrorKind::Network);
    try_again(&mut rig, Ok(Some(side_a_playing())));
    answered(&mut rig, Ok(()));
    assert_eq!(rig.deck.unpaused(), None);

    // The side is no longer playing.
    let mut rig = owing(PortErrorKind::Network);
    try_again(&mut rig, Ok(None));
    assert_eq!(rig.deck.unpaused(), None);

    // The needle goes down.
    let mut rig = owing(PortErrorKind::Network);
    rig.drop_needle(None);
    rig.see(Observation::RequestReturned);
    assert_eq!(rig.deck.unpaused(), None);

    // The side would have ended, also for one that was not to be tried.
    for kind in [PortErrorKind::Network, PortErrorKind::Unauthorized] {
        let mut rig = owing(kind.clone());
        rig.advance(mins(10));
        rig.see(Observation::DeadlineReached);
        assert_eq!(rig.deck.unpaused(), None, "{kind:?}");
    }
}
