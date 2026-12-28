//! Listener commands: loading, choosing a side or a track, dropping and
//! lifting the needle, flipping, ejecting. Whole listens live in `scenarios`.

use super::*;

type Reach = fn(&mut Rig);

fn invalid(state: &'static str, command: &'static str) -> DomainError {
    DomainError::InvalidTransition { state, command }
}

fn abandoned(side: char, skipped: bool) -> Effect {
    Effect::LogSide(SideListen {
        album_id: "album-1".into(),
        placement: 1,
        side,
        completed: false,
        skipped,
    })
}

fn reach_cued(rig: &mut Rig) {
    let command = Command::Load {
        album: rig.album.clone(),
        plan: pack(&rig.album.tracks, PackingPolicy::default()),
    };
    rig.send(command).unwrap();
}

fn reach_playing(rig: &mut Rig) {
    reach_cued(rig);
    rig.drop_needle(None);
}

fn reach_needle_up(rig: &mut Rig) {
    reach_playing(rig);
    rig.advance(mins(5));
    rig.send(Command::LiftNeedle).unwrap();
}

fn reach_runout(rig: &mut Rig) {
    reach_playing(rig);
    rig.run_while_playing();
}

#[test]
fn a_new_turntable_is_idle_and_does_nothing() {
    let deck = Turntable::new();

    assert_eq!(deck.state(), State::Idle);
    assert_eq!(deck.fault(), None);
    assert_eq!(deck.album_id(), None);
    assert_eq!(deck.position(Duration::ZERO), None);
    assert!(!deck.has_next_side());
}

#[test]
fn the_placement_counts_each_record_put_on_and_is_empty_when_the_platter_is() {
    let mut rig = Rig::new(two_sides());
    assert_eq!(rig.deck.placement(), None);

    reach_cued(&mut rig);
    assert_eq!(rig.deck.placement(), Some(1));
    rig.drop_needle(None);
    assert_eq!(rig.deck.placement(), Some(1), "playing keeps the placement");
    rig.send(Command::Eject).unwrap();
    assert_eq!(rig.deck.placement(), None);

    reach_cued(&mut rig);
    assert_eq!(rig.deck.placement(), Some(2));
}

#[test]
fn the_pressing_is_the_album_and_the_plan_the_record_was_pressed_with_and_none_with_no_record() {
    let mut rig = Rig::new(two_sides());
    assert!(rig.deck.pressing().is_none());

    // Not the plan the default policy would give: the one handed to the load.
    let plan = pack(
        &rig.album.tracks,
        PackingPolicy::new(10 * MINUTE).expect("a positive limit"),
    );
    assert_ne!(plan, pack(&rig.album.tracks, PackingPolicy::default()));
    let load = Command::Load {
        album: rig.album.clone(),
        plan: plan.clone(),
    };
    rig.send(load).unwrap();

    assert_eq!(rig.deck.pressing(), Some((&rig.album, &plan)));
    rig.drop_needle(None);
    assert_eq!(rig.deck.pressing(), Some((&rig.album, &plan)));
    rig.send(Command::Eject).unwrap();
    assert!(rig.deck.pressing().is_none());
}

#[test]
fn loading_cues_side_a_and_starts_nothing() {
    let mut rig = Rig::new(two_sides());
    let plan = pack(&rig.album.tracks, PackingPolicy::default());

    let effects = rig
        .send(Command::Load {
            album: rig.album.clone(),
            plan,
        })
        .unwrap();

    assert_eq!(effects, [], "loading a record must not play it");
    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
    assert_eq!(rig.deck.album_id(), Some("album-1"));
    assert!(rig.deck.has_next_side());
    assert_eq!(
        rig.deck.position(rig.now()),
        Some(Position {
            side: 0,
            track: 0,
            track_ms: 0,
            side_ms: 0
        })
    );
}

#[test]
fn a_cued_record_stays_silent_however_long_it_waits() {
    let mut rig = Rig::loaded(two_sides());

    rig.advance(mins(90));

    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 0);
    assert_eq!(rig.log, []);
}

#[test]
fn loading_needs_tracks_and_a_matching_plan() {
    let mut rig = Rig::new(album_ms(&[]));
    let empty = Command::Load {
        album: rig.album.clone(),
        plan: pack(&rig.album.tracks, PackingPolicy::default()),
    };
    assert_eq!(rig.send(empty), Err(DomainError::EmptyAlbum));
    assert_eq!(rig.deck.state(), State::Idle);

    let other = two_sides();
    let mismatch = Command::Load {
        album: album(&[10]),
        plan: pack(&other.tracks, PackingPolicy::default()),
    };
    assert_eq!(rig.send(mismatch), Err(DomainError::PlanMismatch));
    assert_eq!(rig.deck.state(), State::Idle);
}

#[test]
fn dropping_the_needle_plays_exactly_that_side_in_order() {
    let table = [(0, 0..2), (1, 2..4)];
    for (side, tracks) in table {
        let mut rig = Rig::loaded(two_sides());
        rig.send(Command::SelectSide(side)).unwrap();

        let effects = rig.drop_needle(None);

        assert_eq!(
            effects,
            [
                Effect::PlaySide {
                    uris: side_uris(&rig.album, tracks),
                    offset: 0,
                    position_ms: 0
                },
                // The forced check: the side's 20 minutes plus the 1.5 s grace.
                Effect::ScheduleTick {
                    at: mins(20) + Duration::from_millis(1_500)
                },
                // The first landing read, once the request has returned.
                Effect::CheckLanding {
                    after: Duration::from_millis(300)
                },
            ]
        );
        assert_eq!(rig.deck.state(), State::Playing { side });
    }
}

#[test]
fn selecting_a_side_only_turns_the_record() {
    let mut rig = Rig::loaded(two_sides());

    assert_eq!(rig.send(Command::SelectSide(1)).unwrap(), []);
    assert_eq!(rig.deck.state(), State::Cued { side: 1 });
    assert_eq!(rig.send(Command::SelectSide(0)).unwrap(), []);
    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
}

#[test]
fn a_blank_or_missing_side_cannot_be_selected() {
    // One long track: side A holds it, side B is blank.
    let mut rig = Rig::loaded(album(&[30]));

    assert_eq!(
        rig.send(Command::SelectSide(1)),
        Err(DomainError::BlankSide('B'))
    );
    assert_eq!(
        rig.send(Command::SelectSide(7)),
        Err(DomainError::UnknownSide(7))
    );
    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
}

// --- choosing a side ---

/// Where a side can be chosen, and what leaving that state costs: only a
/// lifted needle abandons a run that was under way.
fn places_to_choose() -> [(&'static str, Reach, Vec<Effect>); 3] {
    [
        ("cued", reach_cued, vec![]),
        ("needle up", reach_needle_up, vec![abandoned('A', false)]),
        ("runout", reach_runout, vec![]),
    ]
}

#[test]
fn another_disc_can_be_chosen_while_cued_with_the_needle_up_or_at_runout() {
    for (name, reach, logged) in places_to_choose() {
        let mut rig = Rig::new(double_lp());
        reach(&mut rig);
        let requests = rig.play_requests();

        let effects = rig.send(Command::SelectSide(2)).unwrap();

        assert_eq!(effects, logged, "{name}");
        assert_eq!(rig.deck.state(), State::Cued { side: 2 }, "{name}");
        assert_eq!(
            rig.deck.position(rig.now()),
            Some(Position {
                side: 2,
                track: 0,
                track_ms: 0,
                side_ms: 0
            }),
            "{name}: cued at the first track"
        );
        assert_eq!(rig.play_requests(), requests, "{name}: nothing plays");
    }
}

#[test]
fn the_loaded_side_can_be_chosen_again_and_starts_over() {
    for (name, reach, logged) in places_to_choose() {
        let mut rig = Rig::new(double_lp());
        reach(&mut rig);

        let effects = rig.send(Command::SelectSide(0)).unwrap();

        assert_eq!(effects, logged, "{name}");
        assert_eq!(rig.deck.state(), State::Cued { side: 0 }, "{name}");
        assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 0, "{name}");
    }

    // A track cued earlier is forgotten too.
    let mut rig = Rig::loaded(two_sides());
    rig.send(Command::SelectTrack(1)).unwrap();
    rig.send(Command::SelectSide(0)).unwrap();
    assert_eq!(rig.deck.position(rig.now()).unwrap().track, 0);
}

#[test]
fn a_side_chosen_after_a_lift_forgets_the_place_and_logs_the_abandoned_run() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(15));
    rig.send(Command::LiftNeedle).unwrap();

    let effects = rig.send(Command::SelectSide(0)).unwrap();

    assert_eq!(effects, [abandoned('A', false)]);
    // There is no place left to resume: dropping starts the side over.
    let dropped = rig.drop_needle(None);
    assert_eq!(
        dropped[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 0,
            position_ms: 0
        }
    );
}

#[test]
fn a_side_that_cannot_be_put_on_changes_nothing() {
    // One long track: side A holds it, side B is blank.
    let choices = [
        (1, DomainError::BlankSide('B')),
        (7, DomainError::UnknownSide(7)),
    ];
    for (name, reach, _) in places_to_choose() {
        for (side, error) in &choices {
            let mut rig = Rig::new(album(&[30]));
            reach(&mut rig);
            let state = rig.deck.state();
            let position = rig.deck.position(rig.now());
            let logged = rig.log.len();

            let result = rig.send(Command::SelectSide(*side));

            assert_eq!(result, Err(error.clone()), "{name}: side {side}");
            assert_eq!(rig.deck.state(), state, "{name}: side {side}");
            assert_eq!(rig.deck.position(rig.now()), position, "{name}");
            assert_eq!(rig.log.len(), logged, "{name}: nothing was logged");
        }
    }
}

// --- choosing a track ---

#[test]
fn a_track_can_be_chosen_while_cued_or_with_the_needle_up_and_plays_nothing() {
    let places: [(&str, Reach, Vec<Effect>); 2] = [
        ("cued", reach_cued, vec![]),
        ("needle up", reach_needle_up, vec![abandoned('A', false)]),
    ];
    for (name, reach, logged) in places {
        let mut rig = Rig::new(two_sides());
        reach(&mut rig);
        let requests = rig.play_requests();

        let effects = rig.send(Command::SelectTrack(1)).unwrap();

        assert_eq!(effects, logged, "{name}");
        assert_eq!(rig.deck.state(), State::Cued { side: 0 }, "{name}");
        assert_eq!(
            rig.deck.position(rig.now()),
            Some(Position {
                side: 0,
                track: 1,
                track_ms: 0,
                side_ms: 10 * 60_000
            }),
            "{name}"
        );
        assert_eq!(rig.play_requests(), requests, "{name}: nothing plays");
    }
}

#[test]
fn the_needle_drops_on_the_chosen_track_of_the_chosen_side_only() {
    for (name, reach, _) in places_to_choose().into_iter().take(2) {
        let mut rig = Rig::new(double_lp());
        reach(&mut rig);
        rig.send(Command::SelectSide(2)).unwrap();
        rig.send(Command::SelectTrack(1)).unwrap();

        let effects = rig.drop_needle(None);

        assert_eq!(
            effects[0],
            Effect::PlaySide {
                uris: side_uris(&rig.album, 4..6),
                offset: 1,
                position_ms: 0
            },
            "{name}: side C, its second track, nothing from the other sides"
        );
        assert_eq!(rig.deck.state(), State::Playing { side: 2 }, "{name}");
    }
}

#[test]
fn a_track_the_side_lacks_cannot_be_chosen() {
    let places: [(&str, Reach); 2] = [("cued", reach_cued), ("needle up", reach_needle_up)];
    for (name, reach) in places {
        let mut rig = Rig::new(two_sides());
        reach(&mut rig);
        let state = rig.deck.state();
        let position = rig.deck.position(rig.now());
        let logged = rig.log.len();

        let result = rig.send(Command::SelectTrack(5));

        assert_eq!(result, Err(DomainError::UnknownTrack(5)), "{name}");
        assert_eq!(rig.deck.state(), state, "{name}");
        assert_eq!(rig.deck.position(rig.now()), position, "{name}");
        assert_eq!(rig.log.len(), logged, "{name}: nothing was logged");
    }
}

#[test]
fn on_a_single_side_album_choosing_a_track_keeps_the_side() {
    // One long track: side A holds it, side B is blank.
    let mut rig = Rig::loaded(album(&[30]));

    assert_eq!(rig.send(Command::SelectTrack(0)).unwrap(), []);

    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
    assert_eq!(rig.deck.position(rig.now()).unwrap().track, 0);
    assert_eq!(
        rig.send(Command::SelectTrack(1)),
        Err(DomainError::UnknownTrack(1)),
        "the blank side offers nothing else"
    );
}

#[test]
fn a_track_chosen_with_the_needle_up_is_not_a_resume() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(15));
    rig.send(Command::LiftNeedle).unwrap();

    rig.send(Command::SelectTrack(0)).unwrap();

    let dropped = rig.drop_needle(None);
    assert_eq!(
        dropped[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 0,
            position_ms: 0
        },
        "the lifted place is gone"
    );
}

// --- flipping ---

#[test]
fn flipping_at_runout_turns_to_the_next_side_and_starts_nothing() {
    let mut rig = Rig::new(double_lp());
    reach_runout(&mut rig);
    let requests = rig.play_requests();

    let effects = rig.send(Command::Flip).unwrap();

    assert_eq!(effects, []);
    assert_eq!(rig.deck.state(), State::Cued { side: 1 });
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 0);
    assert_eq!(rig.play_requests(), requests);
}

#[test]
fn flipping_on_the_last_side_is_refused_and_the_record_stays_on() {
    let mut rig = Rig::new(two_sides());
    reach_runout(&mut rig);
    rig.send(Command::Flip).unwrap();
    rig.drop_needle(None);
    rig.run_while_playing();
    assert!(!rig.deck.has_next_side());
    let logged = rig.log.len();

    let result = rig.send(Command::Flip);

    assert_eq!(result, Err(invalid("runout", "flip")));
    assert_eq!(rig.deck.state(), State::Runout { side: 1 });
    assert_eq!(rig.deck.album_id(), Some("album-1"));
    assert_eq!(rig.log.len(), logged);
}

#[test]
fn dropping_on_a_track_starts_the_side_there() {
    let mut rig = Rig::loaded(two_sides());

    let effects = rig.drop_needle(Some(1));

    assert_eq!(
        effects[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 1,
            position_ms: 0
        }
    );
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 10 * 60_000);
}

#[test]
fn dropping_on_a_track_the_side_lacks_is_refused() {
    let mut rig = Rig::loaded(two_sides());

    assert_eq!(
        rig.send(Command::DropNeedle { track: Some(5) }),
        Err(DomainError::UnknownTrack(5))
    );
    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
    assert_eq!(rig.log, []);
}

#[test]
fn lifting_the_needle_pauses_and_remembers_the_position() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(15));

    let effects = rig.send(Command::LiftNeedle).unwrap();

    assert_eq!(effects, [Effect::Pause]);
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    let frozen = Position {
        side: 0,
        track: 1,
        track_ms: 5 * 60_000,
        side_ms: 15 * 60_000,
    };
    assert_eq!(rig.deck.position(rig.now()), Some(frozen));
    rig.advance(mins(30));
    assert_eq!(rig.deck.position(rig.now()), Some(frozen));
}

#[test]
fn dropping_the_needle_again_resumes_where_it_was_lifted() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(15));
    rig.send(Command::LiftNeedle).unwrap();
    rig.advance(mins(5));

    let effects = rig.drop_needle(None);

    assert_eq!(
        effects,
        [
            Effect::PlaySide {
                uris: side_uris(&rig.album, 0..2),
                offset: 1,
                position_ms: 5 * 60_000
            },
            // 5 minutes of the side remain, plus the 1.5 s grace.
            Effect::ScheduleTick {
                at: mins(20) + mins(5) + Duration::from_millis(1_500)
            },
            // A resume is checked like a drop.
            Effect::CheckLanding {
                after: Duration::from_millis(300)
            },
        ]
    );
    assert_eq!(rig.deck.state(), State::Playing { side: 0 });
    rig.advance(mins(1));
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 16 * 60_000);
    // A pause and a resume are not a skip.
    assert_eq!(
        rig.send(Command::Eject).unwrap(),
        [Effect::Pause, abandoned('A', false)]
    );
}

#[test]
fn a_confirmed_needle_lift_plays_the_chosen_track_and_counts_as_a_skip() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.advance(mins(2));
    rig.send(Command::LiftNeedle).unwrap();

    let effects = rig.drop_needle(Some(1));

    assert_eq!(
        effects[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 1,
            position_ms: 0
        }
    );
    assert_eq!(rig.deck.state(), State::Playing { side: 0 });
    assert_eq!(
        rig.send(Command::Eject).unwrap(),
        [Effect::Pause, abandoned('A', true)]
    );
}

#[test]
fn dropping_back_on_the_same_spot_of_a_fresh_side_is_not_a_skip() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(Some(0));

    assert_eq!(
        rig.send(Command::Eject).unwrap(),
        [Effect::Pause, abandoned('A', false)]
    );
}

#[test]
fn dropping_on_a_missing_track_after_a_lift_keeps_the_needle_up() {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig.send(Command::LiftNeedle).unwrap();

    assert_eq!(
        rig.send(Command::DropNeedle { track: Some(9) }),
        Err(DomainError::UnknownTrack(9))
    );
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
}

#[test]
fn commands_that_do_not_fit_the_state_are_refused_and_change_nothing() {
    let drop_any = Command::DropNeedle { track: None };
    let drop_track = Command::DropNeedle { track: Some(0) };
    let load = |rig: &Rig| Command::Load {
        album: rig.album.clone(),
        plan: pack(&rig.album.tracks, PackingPolicy::default()),
    };

    // (how to reach the state, commands it must refuse)
    let idle: Reach = |_| {};
    let cued: Reach = reach_cued;
    let playing: Reach = reach_playing;
    let needle_up: Reach = reach_needle_up;
    let runout: Reach = reach_runout;

    let probe = Rig::new(two_sides());
    let cases: Vec<(Reach, Vec<Command>)> = vec![
        (
            idle,
            vec![
                drop_any.clone(),
                Command::LiftNeedle,
                Command::Flip,
                Command::SelectSide(0),
                Command::SelectTrack(0),
            ],
        ),
        (cued, vec![Command::LiftNeedle, Command::Flip, load(&probe)]),
        (
            playing,
            vec![
                drop_any.clone(),
                drop_track.clone(),
                Command::Flip,
                Command::SelectSide(0),
                Command::SelectTrack(0),
                load(&probe),
            ],
        ),
        (
            needle_up,
            vec![Command::LiftNeedle, Command::Flip, load(&probe)],
        ),
        (
            runout,
            vec![
                drop_any.clone(),
                drop_track,
                Command::LiftNeedle,
                Command::SelectTrack(0),
                load(&probe),
            ],
        ),
    ];

    for (reach, commands) in cases {
        for command in commands {
            let mut rig = Rig::new(two_sides());
            reach(&mut rig);
            let before = rig.deck.state();
            let logged = rig.log.len();

            let result = rig.send(command.clone());

            assert_eq!(
                result,
                Err(invalid(before.name(), command.name())),
                "{} while {}",
                command.name(),
                before.name()
            );
            assert_eq!(rig.deck.state(), before);
            assert_eq!(rig.log.len(), logged);
        }
    }
}

#[test]
fn ejecting_from_a_state_without_a_listen_logs_nothing() {
    let mut idle = Rig::new(two_sides());
    assert_eq!(idle.send(Command::Eject).unwrap(), []);
    assert_eq!(idle.deck.state(), State::Idle);

    let mut cued = Rig::loaded(two_sides());
    assert_eq!(cued.send(Command::Eject).unwrap(), []);
    assert_eq!(cued.deck.state(), State::Idle);
    assert_eq!(cued.deck.album_id(), None);
}

#[test]
fn ejecting_mid_side_pauses_and_logs_an_unfinished_listen() {
    let mut playing = Rig::loaded(two_sides());
    playing.drop_needle(None);
    assert_eq!(
        playing.send(Command::Eject).unwrap(),
        [Effect::Pause, abandoned('A', false)]
    );
    assert_eq!(playing.deck.state(), State::Idle);

    let mut lifted = Rig::loaded(two_sides());
    lifted.drop_needle(None);
    lifted.send(Command::LiftNeedle).unwrap();
    assert_eq!(
        lifted.send(Command::Eject).unwrap(),
        [abandoned('A', false)],
        "the player is already paused"
    );
}

#[test]
fn another_record_can_be_loaded_after_an_eject() {
    let mut rig = Rig::loaded(two_sides());
    rig.send(Command::Eject).unwrap();

    let plan = pack(&rig.album.tracks, PackingPolicy::default());
    rig.send(Command::Load {
        album: rig.album.clone(),
        plan,
    })
    .unwrap();

    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
}

#[test]
fn putting_away_is_refused_while_a_side_plays_and_changes_nothing() {
    let mut rig = Rig::new(two_sides());
    reach_playing(&mut rig);
    rig.advance(mins(5));
    let before = format!("{:?}", rig.deck);
    let logged = rig.log.len();

    let result = rig.send(Command::PutAway);

    assert_eq!(result, Err(invalid("playing", "put-away")));
    assert_eq!(format!("{:?}", rig.deck), before);
    assert_eq!(rig.log.len(), logged);
}

#[test]
fn putting_away_in_any_other_state_is_the_same_as_an_eject() {
    let reached: [(&str, Reach); 5] = [
        ("idle", |_| {}),
        ("cued", reach_cued),
        ("needle up", reach_needle_up),
        ("runout", reach_runout),
        ("idle with a pause owed", |rig| {
            reach_needle_up(rig);
            rig.send(Command::Eject).unwrap();
        }),
    ];

    for (name, reach) in reached {
        let mut rig = Rig::new(two_sides());
        reach(&mut rig);
        let now = rig.now();
        let mut ejected = rig.deck.clone();
        let expected = ejected.handle(Command::Eject, now).unwrap();

        let effects = rig.send(Command::PutAway).unwrap();

        assert_eq!(effects, expected, "{name}");
        assert_eq!(rig.deck.state(), State::Idle, "{name}");
        assert_eq!(format!("{:?}", rig.deck), format!("{ejected:?}"), "{name}");
    }
}
