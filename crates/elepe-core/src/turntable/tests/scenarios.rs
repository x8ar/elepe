//! Whole listens against the scripted device: runout, flipping, the last
//! side, and the facts that feed "heard in full".

use super::*;

/// A way of getting the rig into a situation.
type Script = fn(&mut Rig);

fn side_log(side: char, completed: bool, skipped: bool) -> SideListen {
    SideListen {
        album_id: "album-1".into(),
        placement: 1,
        side,
        completed,
        skipped,
    }
}

fn complete(placement: u64) -> Effect {
    Effect::LogAlbumComplete {
        album_id: "album-1".into(),
        placement,
    }
}

/// Puts the same record on the platter again.
fn load_again(rig: &mut Rig) {
    let plan = pack(&rig.album.tracks, PackingPolicy::default());
    rig.send(Command::Load {
        album: rig.album.clone(),
        plan,
    })
    .unwrap();
}

fn count(rig: &Rig, wanted: &Effect) -> usize {
    rig.log.iter().filter(|e| *e == wanted).count()
}

fn plays(rig: &Rig) -> usize {
    rig.log
        .iter()
        .filter(|e| matches!(e, Effect::PlaySide { .. }))
        .count()
}

/// Drops the needle on the cued side and lets it play to the end.
fn play_side(rig: &mut Rig) -> Duration {
    rig.drop_needle(None);
    rig.run_while_playing()
}

#[test]
fn a_side_that_ends_reaches_runout_whatever_shape_the_end_takes() {
    // However Spotify ends the side: it stops, sticks, vanishes or carries on.
    // Only a player that still plays is paused.
    let pauses = [
        (End::Stops, 0),
        (End::Sticks, 1),
        (End::Vanishes, 0),
        (End::Continues, 1),
    ];
    for (end, pauses) in pauses {
        let mut rig = Rig::loaded(two_sides());
        rig.device.end = end;

        let noticed = play_side(&mut rig);

        assert_eq!(rig.deck.state(), State::Runout { side: 0 }, "{end:?}");
        assert_eq!(count(&rig, &Effect::Pause), pauses, "{end:?}");
        assert_eq!(plays(&rig), 1, "nothing but the side that was asked for");
        assert_eq!(rig.side_logs(), [side_log('A', true, false)]);
        assert_eq!(rig.album_completions(), 0, "side B is still to come");
        assert!(rig.deck.has_next_side());
        let now = rig.now();
        assert!(
            !rig.device.snapshot(now).is_playing,
            "the device really is paused"
        );
        // Noticed no later than the forced check after the side's 20 minutes.
        assert!(noticed <= mins(20) + FINAL_CHECK_DELAY, "{noticed:?}");
    }
}

#[test]
fn the_last_track_is_never_paused_before_the_side_ends() {
    for end in ENDS {
        let mut rig = Rig::loaded(two_sides());
        rig.device.end = end;

        play_side(&mut rig);

        assert_eq!(rig.deck.state(), State::Runout { side: 0 }, "{end:?}");
        assert!(
            rig.device.paused_at.iter().all(|&at| at >= mins(20)),
            "{end:?}: paused at {:?}, the side ends at {:?}",
            rig.device.paused_at,
            mins(20)
        );
    }
}

#[test]
fn a_stuck_end_is_paused_when_the_grace_runs_out() {
    let mut rig = Rig::loaded(two_sides());
    rig.device.end = End::Sticks;

    let noticed = play_side(&mut rig);

    // The player keeps reporting the last track as playing, frozen: the forced
    // check at the end of the side plus the grace is what pauses it, once.
    let grace_over = mins(20) + Duration::from_millis(RUNOUT_GRACE_MS);
    assert_eq!(noticed, grace_over);
    assert_eq!(rig.device.paused_at, [grace_over]);
    assert_eq!(count(&rig, &Effect::StuckAtEnd { side: 'A' }), 1);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(rig.side_logs(), [side_log('A', true, false)]);
}

#[test]
fn a_seek_into_the_tail_ends_like_the_natural_end() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(5));
    // The listener seeks, in Spotify, to 1.5 s before the end of the side.
    let now = rig.now();
    rig.device.jump_to(1, 10 * MINUTE - 1_500, now);
    // A poll finds it there, still playing, and the clock follows it forward.
    rig.advance(Duration::from_millis(500));
    rig.poll();

    rig.run_while_playing();

    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(
        count(&rig, &Effect::Pause),
        0,
        "the player stopped by itself"
    );
    assert!(
        !rig.device.snapshot(rig.now()).is_playing,
        "nothing plays until the listener flips"
    );
    assert_eq!(rig.side_logs(), [side_log('A', true, true)]);
}

#[test]
fn a_seek_back_on_the_last_track_is_followed_to_the_later_end() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(19));
    // Back to 5 minutes into the last track: five more minutes to play, so the
    // device ends at 24 minutes, not at the 20 the clock expected.
    let now = rig.now();
    rig.device.jump_to(1, 5 * MINUTE, now);
    let later_end = mins(24);

    let noticed = rig.run_while_playing();

    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    // The side runs out inside the tail of the later end: never at the old one.
    assert!(
        noticed >= later_end.saturating_sub(Duration::from_millis(RUNOUT_TAIL_MS)),
        "{noticed:?}"
    );
    assert!(noticed <= later_end + FINAL_CHECK_DELAY, "{noticed:?}");
    assert_eq!(rig.side_logs(), [side_log('A', true, false)]);
}

#[test]
fn a_listener_pause_on_the_last_track_lifts_the_needle_and_the_side_still_plays_through() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    // Fifteen minutes in: five minutes into the last track.
    rig.advance(mins(15));
    rig.poll();
    let now = rig.now();
    rig.device.pause(now);

    assert_eq!(rig.poll(), [], "the player is already paused");
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });

    rig.drop_needle(None);
    rig.run_while_playing();

    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(rig.side_logs(), [side_log('A', true, false)]);
}

#[test]
fn nothing_plays_after_runout_until_the_listener_flips_and_drops() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    assert_eq!(rig.deck.next_poll_delay(rig.now()), Some(WATCH_POLL));

    for _ in 0..20 {
        rig.advance(mins(1));
        assert_eq!(rig.poll(), [], "a paused device in runout needs nothing");
    }
    assert_eq!(plays(&rig), 1);
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None, "watch over");

    assert_eq!(
        rig.send(Command::Flip).unwrap(),
        [],
        "flipping does not play"
    );
    assert_eq!(rig.deck.state(), State::Cued { side: 1 });
    assert_eq!(plays(&rig), 1);

    let effects = rig.drop_needle(None);
    assert_eq!(
        effects[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 2..4),
            offset: 0,
            position_ms: 0
        }
    );
}

#[test]
fn if_the_player_starts_up_again_during_runout_it_is_paused_again() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    let now = rig.now();
    rig.device.jump_to(0, 0, now);

    assert_eq!(rig.poll(), [Effect::Pause]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert!(!rig.device.snapshot(rig.now()).is_playing);

    // Six minutes on, what plays is the listener's business.
    rig.advance(mins(6));
    let now = rig.now();
    rig.device.jump_to(0, 0, now);

    assert_eq!(rig.poll(), []);
    assert!(rig.device.snapshot(rig.now()).is_playing);
}

#[test]
fn both_sides_played_through_log_the_album_once() {
    let mut rig = Rig::loaded(two_sides());

    play_side(&mut rig);
    assert!(rig.deck.has_next_side());
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);

    assert_eq!(rig.deck.state(), State::Runout { side: 1 });
    assert_eq!(
        rig.side_logs(),
        [side_log('A', true, false), side_log('B', true, false)]
    );
    assert_eq!(rig.album_completions(), 1);
    assert_eq!(
        rig.log.last(),
        Some(&complete(1)),
        "logged at the last runout, after the side"
    );
}

#[test]
fn on_the_last_side_flip_is_refused_and_the_record_goes_back_only_by_ejecting() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);

    assert!(!rig.deck.has_next_side());
    assert_eq!(
        rig.send(Command::Flip),
        Err(DomainError::InvalidTransition {
            state: "runout",
            command: "flip"
        })
    );
    assert_eq!(rig.deck.state(), State::Runout { side: 1 });
    assert_eq!(rig.deck.album_id(), Some("album-1"));
    assert_eq!(plays(&rig), 2, "no third side was played");

    rig.send(Command::Eject).unwrap();
    assert_eq!(rig.deck.state(), State::Idle);
    assert_eq!(rig.deck.album_id(), None);
}

#[test]
fn on_the_last_side_the_earlier_sides_can_still_be_chosen() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);

    assert_eq!(rig.send(Command::SelectSide(0)).unwrap(), []);

    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
    assert_eq!(plays(&rig), 2, "choosing does not play");
}

#[test]
fn a_blank_final_side_is_never_flipped_to() {
    // One long track: side A plays it, side B is blank.
    let mut rig = Rig::loaded(album(&[30]));

    play_side(&mut rig);

    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert!(!rig.deck.has_next_side());
    assert_eq!(rig.side_logs(), [side_log('A', true, false)]);
    assert_eq!(rig.album_completions(), 1, "the only playable side is done");
    assert!(rig.send(Command::Flip).is_err());
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_needle_lift_skip_keeps_the_album_from_counting_as_heard_in_full() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(2));
    rig.send(Command::LiftNeedle).unwrap();
    rig.drop_needle(Some(1));
    rig.run_while_playing();
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);

    assert_eq!(
        rig.side_logs(),
        [side_log('A', true, true), side_log('B', true, false)]
    );
    assert_eq!(rig.album_completions(), 0);
}

#[test]
fn pausing_and_resuming_does_not_spoil_a_complete_listen() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(7));
    rig.send(Command::LiftNeedle).unwrap();
    rig.advance(mins(45));
    rig.drop_needle(None);
    rig.run_while_playing();
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);

    assert_eq!(
        rig.side_logs(),
        [side_log('A', true, false), side_log('B', true, false)]
    );
    assert_eq!(rig.album_completions(), 1);
}

#[test]
fn a_jump_made_in_the_player_counts_as_a_skip_only_when_forward() {
    // (where the player is sent, expected skipped)
    let table = [((1, 0), true), ((0, 0), false)];
    for ((track, position), skipped) in table {
        let mut rig = Rig::loaded(two_sides());
        rig.drop_needle(None);
        rig.advance(mins(5));
        let now = rig.now();
        rig.device.jump_to(track, position, now);

        rig.run_while_playing();

        let logs = rig.side_logs();
        assert_eq!(logs.len(), 1);
        assert_eq!(logs[0].skipped, skipped, "jump to track {track}");
        assert!(logs[0].completed, "the side still ran to its end");
        assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    }
}

#[test]
fn playing_only_side_b_is_not_the_whole_album() {
    let mut rig = Rig::loaded(two_sides());
    rig.send(Command::SelectSide(1)).unwrap();

    play_side(&mut rig);

    assert_eq!(rig.side_logs(), [side_log('B', true, false)]);
    assert!(!rig.deck.has_next_side());
    assert_eq!(rig.album_completions(), 0, "side A was never heard");
}

#[test]
fn ejecting_between_sides_does_not_complete_the_album() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    rig.send(Command::Flip).unwrap();
    rig.send(Command::Eject).unwrap();

    assert_eq!(rig.side_logs(), [side_log('A', true, false)]);
    assert_eq!(rig.album_completions(), 0);
    assert_eq!(rig.deck.state(), State::Idle);
}

#[test]
fn a_record_loaded_again_starts_with_a_clean_slate() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    rig.send(Command::Eject).unwrap();

    let plan = pack(&rig.album.tracks, PackingPolicy::default());
    rig.send(Command::Load {
        album: rig.album.clone(),
        plan,
    })
    .unwrap();
    rig.send(Command::SelectSide(1)).unwrap();
    play_side(&mut rig);

    assert_eq!(
        rig.album_completions(),
        0,
        "side A of the first load does not count"
    );
}

// --- the run rule: what counts as a side played through ---

#[test]
fn choosing_a_track_and_dropping_there_is_a_skip_but_the_first_track_is_not() {
    // Six three-minute tracks: side A holds the first three, side B the rest.
    for (track, skipped, completions) in [(2, true, 0), (0, false, 1)] {
        let mut rig = Rig::loaded(album(&[3; 6]));
        rig.send(Command::SelectTrack(track)).unwrap();
        play_side(&mut rig);
        rig.send(Command::Flip).unwrap();

        play_side(&mut rig);

        assert_eq!(
            rig.side_logs(),
            [side_log('A', true, skipped), side_log('B', true, false)],
            "track {track}"
        );
        assert_eq!(rig.album_completions(), completions, "track {track}");
    }
}

/// Two ways to skip: choose a later track, or jump ahead inside the player.
fn skip_by_choosing(rig: &mut Rig) {
    rig.send(Command::SelectTrack(1)).unwrap();
    rig.drop_needle(None);
    rig.advance(mins(1));
}

fn skip_by_jumping(rig: &mut Rig) {
    rig.drop_needle(None);
    rig.advance(mins(1));
    let now = rig.now();
    rig.device.jump_to(1, 0, now);
    rig.advance(secs(5));
    rig.poll();
}

#[test]
fn a_resume_leaves_a_skip_standing() {
    let starts: [(&str, Script); 2] = [
        ("choosing a track", skip_by_choosing),
        ("jumping in the player", skip_by_jumping),
    ];
    for (name, skip) in starts {
        let mut rig = Rig::loaded(two_sides());
        skip(&mut rig);
        rig.send(Command::LiftNeedle).unwrap();
        rig.advance(mins(3));

        rig.drop_needle(None);
        rig.run_while_playing();

        assert_eq!(rig.side_logs(), [side_log('A', true, true)], "{name}");
    }
}

#[test]
fn sides_played_in_any_order_complete_the_set_at_the_last_runout() {
    let mut rig = Rig::loaded(double_lp());

    for (turn, side) in [2, 3, 0, 1].into_iter().enumerate() {
        rig.send(Command::SelectSide(side)).unwrap();
        play_side(&mut rig);

        let expected = usize::from(turn == 3);
        assert_eq!(rig.album_completions(), expected, "after turn {turn}");
    }

    let labels: Vec<char> = rig.side_logs().iter().map(|l| l.side).collect();
    assert_eq!(labels, ['C', 'D', 'A', 'B']);
    assert!(rig.side_logs().iter().all(|l| l.completed && !l.skipped));
    assert_eq!(rig.log.last(), Some(&complete(1)));
}

/// Replays side A in ways that do not finish it cleanly.
fn replay_partially(rig: &mut Rig) {
    rig.send(Command::SelectSide(0)).unwrap();
    rig.drop_needle(None);
    rig.advance(mins(3));
    rig.send(Command::LiftNeedle).unwrap();
    rig.send(Command::SelectSide(0)).unwrap();
}

fn replay_with_a_skip(rig: &mut Rig) {
    rig.send(Command::SelectSide(0)).unwrap();
    rig.send(Command::SelectTrack(1)).unwrap();
    play_side(rig);
}

#[test]
fn a_side_played_through_keeps_counting_when_it_is_replayed_badly() {
    let replays: [(&str, Script); 2] = [
        ("abandoned", replay_partially),
        ("skipped into", replay_with_a_skip),
    ];
    for (name, replay) in replays {
        let mut rig = Rig::loaded(two_sides());
        play_side(&mut rig);
        replay(&mut rig);
        assert_eq!(
            rig.album_completions(),
            0,
            "{name}: side B is still to come"
        );

        rig.send(Command::SelectSide(1)).unwrap();
        play_side(&mut rig);

        assert_eq!(rig.album_completions(), 1, "{name}");
        assert_eq!(rig.log.last(), Some(&complete(1)), "{name}");
    }
}

#[test]
fn the_album_is_logged_once_per_placement_however_often_sides_are_replayed() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);
    assert_eq!(rig.album_completions(), 1);

    for side in [0, 1, 0] {
        rig.send(Command::SelectSide(side)).unwrap();
        play_side(&mut rig);
    }

    assert_eq!(rig.side_logs().len(), 5, "every replay is still a listen");
    assert_eq!(rig.album_completions(), 1);
}

#[test]
fn every_placement_counts_from_nothing_and_numbers_its_own_logs() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);
    rig.send(Command::Eject).unwrap();

    load_again(&mut rig);
    play_side(&mut rig);
    assert_eq!(
        rig.album_completions(),
        1,
        "side B of this placement is unheard"
    );
    rig.send(Command::Flip).unwrap();
    play_side(&mut rig);

    let placements: Vec<u64> = rig.side_logs().iter().map(|l| l.placement).collect();
    assert_eq!(placements, [1, 1, 2, 2]);
    let completions: Vec<&Effect> = rig
        .log
        .iter()
        .filter(|e| matches!(e, Effect::LogAlbumComplete { .. }))
        .collect();
    assert_eq!(completions, [&complete(1), &complete(2)]);
}

#[test]
fn putting_the_record_back_before_the_set_is_done_forgets_the_sides_heard() {
    let mut rig = Rig::loaded(double_lp());
    for side in [0, 1] {
        rig.send(Command::SelectSide(side)).unwrap();
        play_side(&mut rig);
    }
    rig.send(Command::Eject).unwrap();

    load_again(&mut rig);
    for side in [2, 3] {
        rig.send(Command::SelectSide(side)).unwrap();
        play_side(&mut rig);
    }

    assert_eq!(
        rig.album_completions(),
        0,
        "A and B were of the first placement"
    );
}

#[test]
fn polling_is_slow_far_from_the_end_and_quick_near_it() {
    let mut rig = Rig::loaded(two_sides());
    play_side(&mut rig);

    let gaps: Vec<Duration> = rig
        .polls
        .windows(2)
        .map(|w| w[1].saturating_sub(w[0]))
        .collect();
    assert!(gaps.len() > 40, "{} polls", rig.polls.len());
    assert!(
        gaps.iter().all(|&g| g <= MAX_POLL),
        "never slower than 30 s"
    );
    assert_eq!(gaps[0], secs(30), "far from the end");
    let last = *gaps.last().unwrap();
    assert!(last <= secs(3), "last gap {last:?}");
    assert!(
        gaps[gaps.len() - 4..]
            .iter()
            .all(|&g| g >= Duration::from_millis(250)),
        "{gaps:?}"
    );
}
