//! The landing check at the turntable: what a read of the player after a start
//! makes it ask for, and when it stops asking.
//!
//! The landing module's own tests pin the verdicts and the step table on bare
//! instants; these run whole starts on the [`Rig`] and its fake clock.

use super::*;
use crate::ports::PortErrorKind;

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

fn check(after_ms: u64) -> Effect {
    Effect::CheckLanding {
        after: ms(after_ms),
    }
}

/// Twelve three-minute tracks: side A holds the first six, 18 minutes.
fn double_album() -> Album {
    album(&[3; 12])
}

/// Side A of that album, cued at `track` and dropped at the start of the clock.
fn dropped(track: usize) -> Rig {
    let mut rig = Rig::loaded(double_album());
    rig.send(Command::SelectTrack(track)).unwrap();
    rig.drop_needle(None);
    rig
}

/// The priming request for `track` of side A.
fn prime(track: usize, position_ms: u32) -> Effect {
    Effect::Prime {
        context_uri: "spotify:album:1".into(),
        track_uri: format!("spotify:track:{track}"),
        position_ms,
    }
}

/// What the turntable asks for when it sends the side again at the current
/// instant, from `position_ms` into `track`.
fn sent_again(rig: &Rig, track: usize, position_ms: u32) -> [Effect; 3] {
    let before = mins(3) * u32::try_from(track).unwrap() + ms(u64::from(position_ms));
    let left = mins(18).checked_sub(before).unwrap();
    [
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..6),
            offset: track,
            position_ms,
        },
        Effect::ScheduleTick {
            at: rig.now() + left + ms(1_500),
        },
        check(300),
    ]
}

/// What the player reports for the item that played before the drop.
fn stale() -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing: true,
        track_uri: Some("spotify:track:before-the-drop".into()),
        progress_ms: 90_000,
        volume: DeviceVolume::Unsupported,
    }
}

/// A dropped side whose first read was wrong and was primed: the turntable
/// waits for the requested `track` to show.
fn primed(track: usize) -> Rig {
    let mut rig = dropped(track);
    let effects = rig.land_after(ms(300), Some(snap(0, 400, true)));
    assert_eq!(effects, [prime(track, 0), check(300)]);
    rig
}

// --- arming ---

#[test]
fn a_drop_and_a_resume_arm_a_landing_and_nothing_else_does() {
    let mut rig = Rig::new(double_album());
    assert!(!rig.deck.landing_pending(), "idle");

    let plan = pack(&rig.album.tracks, PackingPolicy::default());
    let load = Command::Load {
        album: rig.album.clone(),
        plan,
    };
    rig.send(load).unwrap();
    rig.send(Command::SelectTrack(4)).unwrap();
    assert!(!rig.deck.landing_pending(), "cued");

    rig.drop_needle(None);
    assert!(rig.deck.landing_pending(), "dropped");

    rig.send(Command::LiftNeedle).unwrap();
    assert!(!rig.deck.landing_pending(), "lifted");

    rig.drop_needle(None);
    assert!(rig.deck.landing_pending(), "resumed");
}

#[test]
fn leaving_the_side_ends_the_landing() {
    type Leave = fn(&mut Rig);
    let cases: [(&str, Leave); 6] = [
        ("lift", |rig| {
            rig.send(Command::LiftNeedle).unwrap();
        }),
        ("eject", |rig| {
            rig.send(Command::Eject).unwrap();
        }),
        ("paused in Spotify", |rig| {
            rig.advance(secs(3));
            rig.see(Observation::Snapshot(Some(snap(4, 3_000, false))));
        }),
        ("no device", |rig| {
            rig.advance(secs(3));
            rig.see(Observation::Snapshot(None));
        }),
        ("failed start", |rig| {
            rig.see(Observation::PlayFailed(PortErrorKind::Network));
        }),
        ("runout", |rig| {
            rig.run_while_playing();
        }),
    ];
    for (name, leave) in cases {
        let mut rig = dropped(4);
        assert!(rig.deck.landing_pending(), "{name}: armed");

        leave(&mut rig);

        assert!(!matches!(rig.deck.state(), State::Playing { .. }), "{name}");
        assert!(!rig.deck.landing_pending(), "{name}");
    }
}

// --- the first read ---

#[test]
fn a_right_landing_asks_for_nothing() {
    for track in [0, 4, 5] {
        let mut rig = dropped(track);
        assert!(rig.deck.landing_pending(), "track {track}");

        let effects = rig.land_after(ms(300), Some(snap(track, 400, true)));

        assert_eq!(effects, [], "track {track}");
        assert!(!rig.deck.landing_pending(), "track {track}");
        assert_eq!(rig.play_requests(), 1, "track {track}");
    }
}

#[test]
fn a_read_that_cannot_tell_is_read_again() {
    let paused = snap(4, 400, false);
    for (name, read) in [
        ("stale", Some(stale())),
        ("paused", Some(paused)),
        ("no player", None),
    ] {
        let mut rig = dropped(4);

        let effects = rig.land_after(ms(300), read);

        assert_eq!(effects, [check(250)], "{name}");
        assert!(rig.deck.landing_pending(), "{name}");
        assert_eq!(rig.play_requests(), 1, "{name}");
    }
}

#[test]
fn a_stale_read_that_turns_wrong_is_corrected_once() {
    let mut rig = dropped(4);
    assert_eq!(rig.land_after(ms(300), Some(stale())), [check(250)]);

    let effects = rig.land_after(ms(250), Some(snap(0, 400, true)));

    assert_eq!(effects, [prime(4, 0), check(300)]);
}

#[test]
fn a_wrong_landing_primes_the_requested_track_and_nothing_else() {
    let mut rig = dropped(4);

    let effects = rig.land_after(ms(300), Some(snap(0, 400, true)));

    assert_eq!(effects, [prime(4, 0), check(300)]);
    assert!(rig.deck.landing_pending());
    assert_eq!(rig.play_requests(), 1, "the side is not sent yet");
}

#[test]
fn giving_up_asks_for_nothing_and_leaves_the_poll_in_charge() {
    let mut rig = dropped(4);
    // Reads at 300, 550, ... 1800 ms: all stale, the last one gives up.
    let mut effects = rig.land_after(ms(300), Some(stale()));
    for _ in 0..6 {
        assert_eq!(effects, [check(250)]);
        effects = rig.land_after(ms(250), Some(stale()));
    }

    assert_eq!(rig.now(), ms(1_800));
    assert_eq!(effects, []);
    assert!(!rig.deck.landing_pending());
    assert_eq!(rig.play_requests(), 1);
}

// --- the correction ---

#[test]
fn the_side_is_sent_again_from_its_own_uris_once_the_primed_track_shows() {
    let mut rig = primed(4);

    let effects = rig.land_after(ms(300), Some(snap(4, 400, true)));

    assert_eq!(effects, sent_again(&rig, 4, 400));
    assert_eq!(rig.play_requests(), 2);
    assert!(rig.deck.landing_pending());
}

#[test]
fn the_clock_counts_from_the_second_send() {
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 400, true)));

    rig.advance(secs(1));

    // The drop was 600 ms ago; the position counts from the second send, which
    // continued the primed track from the 400 ms the read showed.
    assert_eq!(
        rig.deck.position(rig.now()).unwrap().side_ms,
        12 * 60_000 + 400 + 1_000
    );
    assert_eq!(
        rig.device.snapshot(rig.now()).track_uri.as_deref(),
        Some("spotify:track:4"),
        "the player was sent the side's own uris"
    );
}

#[test]
fn the_side_is_sent_again_at_the_last_read_before_the_bound_even_if_the_track_never_shows() {
    let mut rig = primed(4);
    // Reads 300, 550, 800 and 1050 ms after the priming request: time left.
    for wait in [300, 250, 250, 250] {
        assert_eq!(
            rig.land_after(ms(wait), Some(snap(0, 400, true))),
            [check(250)]
        );
    }

    // At 1300 ms another read would fall at 1550 ms, past the 1.5 s bound.
    let effects = rig.land_after(ms(250), Some(stale()));

    assert_eq!(effects, sent_again(&rig, 4, 0));
}

#[test]
fn a_right_read_after_the_second_send_asks_for_nothing_more() {
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 400, true)));

    let effects = rig.land_after(ms(300), Some(snap(4, 700, true)));

    assert_eq!(effects, []);
    assert!(!rig.deck.landing_pending());
    assert_eq!(rig.play_requests(), 2);
}

#[test]
fn a_wrong_read_after_the_second_send_is_accepted_without_a_fault() {
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 400, true)));

    let effects = rig.land_after(ms(300), Some(snap(0, 700, true)));

    assert_eq!(
        effects,
        [Effect::Mislanded {
            side: 'A',
            requested: 4,
            found: 0
        }]
    );
    assert!(!rig.deck.landing_pending());
    assert_eq!(rig.deck.fault(), None);
    assert_eq!(rig.deck.state(), State::Playing { side: 0 });
    // Nothing more is asked for, whatever the player says next.
    for read in [Some(snap(0, 900, true)), Some(snap(4, 900, true)), None] {
        assert_eq!(rig.land_after(ms(250), read), []);
    }
    assert_eq!(rig.play_requests(), 2);
}

#[test]
fn a_rejected_priming_request_ends_the_check_without_a_fault() {
    for kind in [
        PortErrorKind::NoActiveDevice,
        PortErrorKind::Unauthorized,
        PortErrorKind::Network,
    ] {
        let mut rig = primed(4);

        let effects = rig.see(Observation::PrimeFailed(kind.clone()));

        assert_eq!(effects, [], "{kind:?}");
        assert_eq!(rig.deck.fault(), None, "{kind:?}");
        assert_eq!(rig.deck.state(), State::Playing { side: 0 }, "{kind:?}");
        assert!(!rig.deck.landing_pending(), "{kind:?}");
        // No second request, however the player reads afterwards.
        assert_eq!(rig.land_after(ms(300), Some(snap(4, 400, true))), []);
        assert_eq!(rig.land_after(ms(250), Some(snap(0, 400, true))), []);
        assert_eq!(rig.play_requests(), 1, "{kind:?}");
    }
}

#[test]
fn a_failed_second_send_lifts_the_needle_with_a_fault_and_ends_the_check() {
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 400, true)));

    let effects = rig.see(Observation::PlayFailed(PortErrorKind::Network));

    assert_eq!(effects, []);
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    assert_eq!(rig.deck.fault(), Some(Fault::Unreachable));
    assert!(!rig.deck.landing_pending());
    assert_eq!(rig.land_after(ms(300), Some(snap(0, 700, true))), []);
}

#[test]
fn a_resume_is_primed_at_the_position_it_resumes_from_and_continued_from_the_read() {
    let mut rig = dropped(0);
    // Four and a half minutes in: 90 s into the second track.
    rig.advance(mins(4) + secs(30));
    rig.send(Command::LiftNeedle).unwrap();
    rig.advance(mins(1));
    rig.drop_needle(None);

    let wrong = rig.land_after(ms(300), Some(snap(0, 400, true)));
    assert_eq!(wrong, [prime(1, 90_000), check(300)]);

    let right = rig.land_after(ms(300), Some(snap(1, 90_500, true)));
    assert_eq!(right, sent_again(&rig, 1, 90_500));
}

#[test]
fn a_new_start_replaces_the_landing_of_the_one_before() {
    let mut rig = primed(4);
    rig.send(Command::LiftNeedle).unwrap();
    rig.drop_needle(None);

    // A landing left over from the lifted start would be waiting for the
    // primed track and send the side again. The new start is checked afresh.
    let effects = rig.land_after(ms(300), Some(snap(0, 400, true)));

    assert_eq!(effects, [prime(4, 300), check(300)]);
}

#[test]
fn the_side_is_sent_again_where_the_primed_track_has_played_to() {
    // The primed track had played about a second when the read saw it.
    for progress in [902, 1_175] {
        let mut rig = primed(4);

        let effects = rig.land_after(ms(300), Some(snap(4, progress, true)));

        assert_eq!(effects, sent_again(&rig, 4, progress), "{progress} ms");
    }
}

#[test]
fn the_clock_follows_the_continued_position() {
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 1_175, true)));

    rig.advance(secs(1));

    assert_eq!(
        rig.deck.position(rig.now()).unwrap().side_ms,
        12 * 60_000 + 1_175 + 1_000
    );
    assert_eq!(
        rig.device.snapshot(rig.now()).progress_ms,
        1_175 + 1_000,
        "the player was sent the same position"
    );
}

#[test]
fn a_continued_resend_is_not_taken_for_a_skip_by_the_next_poll() {
    // The primed track had played 4 s, more than the drift tolerance: a clock
    // left at the drop's position would read the next poll as a jump forward.
    let mut rig = dropped(0);
    rig.land_after(ms(300), Some(snap(1, 400, true)));
    rig.land_after(ms(300), Some(snap(0, 4_000, true)));
    rig.land_after(ms(300), Some(snap(0, 4_300, true)));
    rig.advance(secs(10));

    rig.poll();
    rig.run_while_playing();

    let logs = rig.side_logs();
    assert_eq!(logs.len(), 1);
    assert!(logs[0].completed);
    assert!(!logs[0].skipped);
}

#[test]
fn a_resend_at_the_bound_with_no_right_read_keeps_the_resume_position() {
    let mut rig = dropped(0);
    rig.advance(mins(4) + secs(30));
    rig.send(Command::LiftNeedle).unwrap();
    rig.advance(mins(1));
    rig.drop_needle(None);
    assert_eq!(
        rig.land_after(ms(300), Some(snap(0, 400, true))),
        [prime(1, 90_000), check(300)]
    );
    for wait in [300, 250, 250, 250] {
        assert_eq!(
            rig.land_after(ms(wait), Some(snap(0, 400, true))),
            [check(250)]
        );
    }

    let effects = rig.land_after(ms(250), Some(stale()));

    assert_eq!(effects, sent_again(&rig, 1, 90_000));
}

// --- the bounds count from the return of each request ---

#[test]
fn a_slow_side_request_leaves_two_seconds_of_reads_after_it_returned() {
    let mut rig = dropped(4);
    // The request took 1.5 s to come back.
    rig.advance(ms(1_500));
    assert_eq!(rig.see(Observation::RequestReturned), []);

    // Reads at 300, 550, ... 1800 ms after the return, all stale.
    let mut effects = rig.land_after(ms(300), Some(stale()));
    for _ in 0..6 {
        assert_eq!(effects, [check(250)]);
        effects = rig.land_after(ms(250), Some(stale()));
    }

    assert_eq!(rig.now(), ms(1_500 + 1_800));
    assert_eq!(effects, []);
    assert!(!rig.deck.landing_pending());
}

#[test]
fn a_slow_priming_request_leaves_its_own_1500_ms_before_the_side_is_sent_again() {
    let mut rig = primed(4);
    // The priming request took 1.2 s to come back.
    rig.advance(ms(1_200));
    assert_eq!(rig.see(Observation::RequestReturned), []);

    // 1.5 s after the request was sent, but only 300 ms after it returned.
    for wait in [300, 250, 250, 250] {
        assert_eq!(
            rig.land_after(ms(wait), Some(snap(0, 400, true))),
            [check(250)]
        );
    }
    let effects = rig.land_after(ms(250), Some(snap(0, 400, true)));

    assert_eq!(effects, sent_again(&rig, 4, 0));
}

#[test]
fn a_slow_second_send_leaves_two_seconds_of_reads_after_it_returned() {
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 400, true)));
    rig.advance(ms(1_200));
    assert_eq!(rig.see(Observation::RequestReturned), []);

    assert_eq!(
        rig.land_after(ms(1_749), Some(stale())),
        [check(250)],
        "1749 ms after the return"
    );
    assert_eq!(rig.land_after(ms(1), Some(stale())), []);
    assert!(!rig.deck.landing_pending());
}

#[test]
fn a_poll_is_ignored_for_the_settle_window_after_the_request_returned() {
    let mut rig = dropped(4);
    // The request took 3 s to come back, longer than the settle window.
    rig.advance(secs(3));
    rig.see(Observation::RequestReturned);

    rig.advance(secs(1));
    let early = rig.see(Observation::Snapshot(Some(snap(4, 4_000, true))));
    assert_eq!(early, [], "1 s after the return");

    rig.advance(ms(1_100));
    let later = rig.see(Observation::Snapshot(Some(snap(4, 5_100, true))));
    assert!(!later.is_empty(), "2.1 s after the return");
}

#[test]
fn a_return_means_nothing_unless_a_side_is_playing() {
    let mut rig = Rig::loaded(double_album());
    assert_eq!(rig.see(Observation::RequestReturned), []);
    assert_eq!(rig.deck.state(), State::Cued { side: 0 });
    assert!(!rig.deck.landing_pending());
}

// --- cancellation ---

#[test]
fn a_lift_or_an_eject_cancels_the_check_and_the_correction() {
    let commands = [("lift", Command::LiftNeedle), ("eject", Command::Eject)];
    for (command_name, command) in commands {
        for stage in ["checking", "priming"] {
            let name = format!("{command_name} while {stage}");
            let mut rig = if stage == "priming" {
                primed(4)
            } else {
                dropped(4)
            };
            let requests = rig.play_requests();

            rig.send(command.clone()).unwrap();

            assert!(!rig.deck.landing_pending(), "{name}");
            for read in [Some(snap(0, 400, true)), Some(snap(4, 400, true)), None] {
                assert_eq!(rig.land_after(ms(300), read), [], "{name}");
            }
            assert_eq!(rig.play_requests(), requests, "{name}: nothing is sent");
        }
    }
}

#[test]
fn a_read_means_nothing_unless_a_side_is_playing() {
    let lifted = {
        let mut rig = dropped(4);
        rig.send(Command::LiftNeedle).unwrap();
        rig
    };
    let ended = {
        let mut rig = dropped(0);
        rig.run_while_playing();
        rig
    };
    let cases = [
        ("idle", Rig::new(double_album())),
        ("cued", Rig::loaded(double_album())),
        ("needle up", lifted),
        ("runout", ended),
    ];
    for (name, mut rig) in cases {
        let state = rig.deck.state();
        for read in [Some(snap(0, 400, true)), Some(snap(4, 400, true)), None] {
            assert_eq!(rig.land(read.clone()), [], "{name}: {read:?}");
            assert_eq!(rig.deck.state(), state, "{name}: {read:?}");
        }
        assert!(!rig.deck.landing_pending(), "{name}");
    }
}

// --- polls ---

/// Dropped on the first track while the player started the second. The wrong
/// read came late, at 1.9 s, so the priming request goes out just before the
/// settle window of the drop ends.
fn primed_late() -> Rig {
    let mut rig = dropped(0);
    let effects = rig.land_after(ms(1_900), Some(snap(1, 400, true)));
    assert_eq!(effects, [prime(0, 0), check(300)]);
    rig
}

#[test]
fn a_poll_is_ignored_while_the_priming_request_is_in_flight_and_not_after() {
    let mut rig = primed_late();
    // 2.1 s: past the settle window, 200 ms after the priming request. The
    // player may still show the wrong track, and a poll would read it as the
    // needle jumping a track ahead.
    rig.advance(ms(200));

    let held = rig.see(Observation::Snapshot(Some(snap(1, 2_500, true))));

    assert_eq!(held, []);
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 2_100);

    // 3.4 s: the priming request is 1.5 s old, and polling goes on.
    rig.advance(ms(1_300));
    let after = rig.see(Observation::Snapshot(Some(snap(1, 3_000, true))));

    assert!(
        after
            .iter()
            .any(|e| matches!(e, Effect::ScheduleTick { .. })),
        "{after:?}"
    );
    assert_eq!(rig.deck.position(rig.now()).unwrap().track, 1);
}

#[test]
fn a_held_poll_does_not_make_the_run_a_skip() {
    let mut rig = primed_late();
    rig.advance(ms(200));
    rig.see(Observation::Snapshot(Some(snap(1, 2_500, true))));

    rig.send(Command::Eject).unwrap();

    let logs = rig.side_logs();
    assert_eq!(logs.len(), 1);
    assert!(!logs[0].skipped);
}

#[test]
fn polls_are_not_held_before_the_priming_request_or_after_the_second_send() {
    // Checking: the settle window of the drop is all that keeps polls out.
    let mut rig = dropped(4);
    rig.advance(secs(2));
    let checking = rig.see(Observation::Snapshot(Some(snap(4, 2_000, true))));
    assert!(!checking.is_empty(), "checking");

    // Verifying: the second send re-anchored the settle window.
    let mut rig = primed(4);
    rig.land_after(ms(300), Some(snap(4, 400, true)));
    rig.advance(secs(2));
    let verifying = rig.see(Observation::Snapshot(Some(snap(4, 2_400, true))));
    assert!(!verifying.is_empty(), "verifying");
}

// --- listening history ---

#[test]
fn a_corrected_landing_is_not_a_skip_and_the_run_is_played_through() {
    // (track dropped on, skipped): only the drop itself can make a skip.
    for (track, skipped) in [(0, false), (4, true)] {
        let mut rig = dropped(track);
        rig.land_after(ms(300), Some(snap(track + 1, 400, true)));
        rig.land_after(ms(300), Some(snap(track, 400, true)));
        rig.land_after(ms(300), Some(snap(track, 700, true)));

        rig.run_while_playing();

        let logs = rig.side_logs();
        assert_eq!(logs.len(), 1, "track {track}");
        assert!(logs[0].completed, "track {track}");
        assert_eq!(logs[0].skipped, skipped, "track {track}");
        assert_eq!(rig.play_requests(), 2, "track {track}");

        // Side A counts as played through, so the album is heard in full when
        // side B is, unless the drop itself skipped.
        rig.send(Command::Flip).unwrap();
        rig.drop_needle(None);
        rig.run_while_playing();
        assert_eq!(
            rig.album_completions(),
            usize::from(!skipped),
            "track {track}"
        );
    }
}
