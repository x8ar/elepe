//! What the turntable does with what the driver sees: drift, skips, external
//! pauses, runouts mid-side, missing devices, failures and poll pacing.

use super::*;
use crate::ports::PortErrorKind;

fn playing_rig() -> Rig {
    let mut rig = Rig::loaded(two_sides());
    rig.drop_needle(None);
    rig
}

fn unrelated(is_playing: bool) -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing,
        track_uri: Some("spotify:track:unrelated".into()),
        progress_ms: 0,
        volume: DeviceVolume::Unsupported,
    }
}

fn eject_log(rig: &mut Rig) -> Vec<Effect> {
    rig.send(Command::Eject).unwrap()
}

fn unfinished(skipped: bool) -> Effect {
    Effect::LogSide(SideListen {
        album_id: "album-1".into(),
        placement: 1,
        side: 'A',
        completed: false,
        skipped,
    })
}

fn played_through() -> Effect {
    Effect::LogSide(SideListen {
        album_id: "album-1".into(),
        placement: 1,
        side: 'A',
        completed: true,
        skipped: false,
    })
}

#[test]
fn snapshots_mean_nothing_unless_a_side_is_playing() {
    let lifted = |rig: &mut Rig| {
        rig.drop_needle(None);
        rig.send(Command::LiftNeedle).unwrap();
    };
    let cases: Vec<(&str, Rig)> = vec![
        ("idle", Rig::new(two_sides())),
        ("cued", Rig::loaded(two_sides())),
        ("needle-up", {
            let mut rig = Rig::loaded(two_sides());
            lifted(&mut rig);
            rig
        }),
    ];

    for (name, mut rig) in cases {
        rig.advance(mins(1));
        let state = rig.deck.state();
        for snapshot in [Some(snap(0, 1_000, true)), Some(unrelated(true)), None] {
            let effects = rig.see(Observation::Snapshot(snapshot.clone()));
            assert_eq!(effects, [], "{name}: {snapshot:?}");
            assert_eq!(rig.deck.state(), state, "{name}: {snapshot:?}");
        }
        assert_eq!(rig.deck.fault(), None, "{name}");
    }
}

#[test]
fn snapshots_right_after_starting_are_ignored_while_the_player_settles() {
    let mut rig = playing_rig();
    rig.advance(secs(1));

    // The player may still report what it was doing before the request.
    assert_eq!(rig.see(Observation::Snapshot(Some(unrelated(true)))), []);
    assert_eq!(rig.see(Observation::Snapshot(None)), []);
    assert_eq!(rig.deck.state(), State::Playing { side: 0 });

    rig.advance(secs(1));
    let effects = rig.see(Observation::Snapshot(Some(unrelated(true))));
    assert_eq!(effects[0], Effect::Pause);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_snapshot_inside_the_tolerance_corrects_the_clock_without_a_skip() {
    // (elapsed, reported progress, expected side position)
    let table: [(u64, u32, u32); 3] = [
        (10, 12_000, 12_000),
        (10, 13_000, 13_000),
        (10, 5_000, 5_000),
    ];
    for (elapsed, progress, side_ms) in table {
        let mut rig = playing_rig();
        rig.advance(secs(elapsed));

        let effects = rig.see(Observation::Snapshot(Some(snap(0, progress, true))));

        assert_eq!(
            effects,
            [Effect::ScheduleTick {
                // What is left of the 20-minute side, plus the 1.5 s grace.
                at: secs(elapsed) + Duration::from_millis(1_200_000 - u64::from(side_ms) + 1_500)
            }],
            "progress {progress}"
        );
        assert_eq!(
            rig.deck.position(rig.now()).unwrap().side_ms,
            u64::from(side_ms)
        );
        assert_eq!(eject_log(&mut rig), [Effect::Pause, unfinished(false)]);
    }
}

#[test]
fn a_jump_forward_beyond_the_tolerance_counts_as_a_skip() {
    // (reported track, progress): 3,001 ms ahead of the clock, then a whole track.
    for (track, progress) in [(0, 13_001), (1, 0)] {
        let mut rig = playing_rig();
        rig.advance(secs(10));

        rig.see(Observation::Snapshot(Some(snap(track, progress, true))));

        assert_eq!(eject_log(&mut rig), [Effect::Pause, unfinished(true)]);
    }
}

#[test]
fn pausing_in_the_player_lifts_the_needle_where_it_stopped() {
    let mut rig = playing_rig();
    rig.advance(secs(10));

    let effects = rig.see(Observation::Snapshot(Some(snap(0, 10_000, false))));

    assert_eq!(effects, [], "the player is already paused");
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    rig.advance(mins(5));
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 10_000);
    let resume = rig.drop_needle(None);
    assert_eq!(
        resume[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 0,
            position_ms: 10_000
        }
    );

    // Near the start of the side a stop is a pause too, never a runout.
    let mut rig = playing_rig();
    rig.advance(secs(5));
    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));
    assert_eq!(effects, []);
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 0);
}

#[test]
fn another_item_mid_side_ends_the_listen_unfinished() {
    let mut rig = playing_rig();
    rig.advance(secs(30));

    let effects = rig.see(Observation::Snapshot(Some(unrelated(true))));

    assert_eq!(effects, [Effect::Pause, unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn an_item_not_on_the_side_that_is_not_playing_ends_the_side_without_a_pause() {
    let mut rig = playing_rig();
    rig.advance(secs(30));

    let effects = rig.see(Observation::Snapshot(Some(unrelated(false))));

    assert_eq!(effects, [unfinished(false)], "it is already stopped");
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_pause_on_the_last_track_lifts_the_needle_and_keeps_the_jump_as_a_skip() {
    let mut rig = playing_rig();
    rig.advance(secs(30));

    let effects = rig.see(Observation::Snapshot(Some(snap(1, 100_000, false))));

    assert_eq!(effects, [], "the player is already paused");
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    let resume = rig.drop_needle(None);
    assert_eq!(
        resume[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 1,
            position_ms: 100_000
        }
    );
    assert_eq!(eject_log(&mut rig), [Effect::Pause, unfinished(true)]);
}

#[test]
fn a_clean_stop_at_the_end_is_played_through_without_a_pause() {
    let mut rig = playing_rig();
    rig.advance(mins(20) + Duration::from_millis(200));

    // The player went back to the first track, stopped, at 0.
    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));

    assert_eq!(effects, [played_through()]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_pause_seen_after_the_end_lifts_the_needle_and_logs_nothing() {
    let mut rig = playing_rig();
    // Paused halfway in Spotify, and read only after the side would have ended.
    rig.advance(mins(25));

    let effects = rig.see(Observation::Snapshot(Some(snap(1, 100_000, false))));

    assert_eq!(effects, [], "no pause, no side log");
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 700_000);
}

#[test]
fn a_late_pause_resumes_and_the_side_then_counts() {
    let mut rig = Rig::loaded(two_sides());
    // Side B first, so that side A is the one left to hear.
    rig.send(Command::SelectSide(1)).unwrap();
    rig.drop_needle(None);
    rig.run_while_playing();
    rig.send(Command::SelectSide(0)).unwrap();
    rig.drop_needle(None);
    rig.advance(mins(25));
    rig.see(Observation::Snapshot(Some(snap(1, 100_000, false))));

    let resume = rig.drop_needle(None);
    assert_eq!(
        resume[0],
        Effect::PlaySide {
            uris: side_uris(&rig.album, 0..2),
            offset: 1,
            position_ms: 100_000
        }
    );
    rig.run_while_playing();

    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(
        rig.side_logs().pop().map(Effect::LogSide),
        Some(played_through())
    );
    assert_eq!(rig.album_completions(), 1);
}

#[test]
fn no_player_at_the_end_is_the_runout_not_a_fault() {
    let mut rig = playing_rig();
    rig.advance(mins(19));
    rig.see(Observation::Snapshot(Some(snap(1, 540_000, true))));
    rig.advance(secs(59));

    let effects = rig.see(Observation::Snapshot(None));

    assert_eq!(effects, [played_through()]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(rig.deck.fault(), None);
}

/// A side A that a read saw playing at 19:00, a minute before its end.
fn seen_a_minute_before_the_end() -> Rig {
    let mut rig = playing_rig();
    rig.advance(mins(19));
    rig.see(Observation::Snapshot(Some(snap(1, 540_000, true))));
    rig
}

#[test]
fn no_player_at_the_end_long_after_the_last_playing_read_does_not_count() {
    // The drop is the only sighting: Spotify has since dropped the player.
    let mut rig = playing_rig();
    rig.advance(mins(20));

    let effects = rig.see(Observation::Snapshot(None));

    assert_eq!(effects, [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(rig.deck.fault(), None);

    // One millisecond over ninety seconds after a playing read is already too
    // long.
    let mut rig = seen_a_minute_before_the_end();
    rig.advance(Duration::from_millis(90_001));

    assert_eq!(rig.see(Observation::Snapshot(None)), [unfinished(false)]);
}

#[test]
fn an_item_off_the_side_long_after_the_last_playing_read_does_not_count() {
    let no_item = |is_playing| PlaybackSnapshot {
        track_uri: None,
        ..unrelated(is_playing)
    };
    // (what the read shows, whether it is paused)
    let table = [
        (unrelated(true), true),
        (unrelated(false), false),
        (no_item(true), true),
        (no_item(false), false),
    ];
    for (snapshot, paused) in table {
        let mut rig = playing_rig();
        rig.advance(mins(20));

        let effects = rig.see(Observation::Snapshot(Some(snapshot.clone())));

        let mut expected = vec![unfinished(false)];
        if paused {
            expected.insert(0, Effect::Pause);
        }
        assert_eq!(effects, expected, "{snapshot:?}");
        assert_eq!(rig.deck.state(), State::Runout { side: 0 }, "{snapshot:?}");
    }
}

#[test]
fn no_player_right_after_a_playing_read_counts() {
    // A read exactly ninety seconds old is still recent.
    let mut rig = seen_a_minute_before_the_end();
    rig.advance(secs(90));

    assert_eq!(rig.see(Observation::Snapshot(None)), [played_through()]);

    // Resuming is a drop of the needle, so it counts as a sighting too.
    let mut rig = playing_rig();
    rig.advance(mins(20).saturating_sub(secs(30)));
    rig.send(Command::LiftNeedle).unwrap();
    rig.advance(mins(10));
    rig.drop_needle(None);
    rig.advance(secs(30));

    assert_eq!(rig.see(Observation::Snapshot(None)), [played_through()]);
}

#[test]
fn a_clean_stop_counts_however_old_the_last_playing_read_is() {
    // The clean stop, and a stop measured inside the tail.
    for snapshot in [snap(0, 0, false), snap(1, 599_000, false)] {
        let mut rig = playing_rig();
        rig.advance(mins(25));

        let effects = rig.see(Observation::Snapshot(Some(snapshot.clone())));

        assert_eq!(effects, [played_through()], "{snapshot:?}");
    }
}

#[test]
fn a_side_shorter_than_a_minute_counts_without_a_read() {
    let mut rig = Rig::loaded(album_ms(&[45_000]));
    rig.drop_needle(None);
    rig.advance(Duration::from_millis(46_500));

    let effects = rig.see(Observation::Snapshot(None));

    assert_eq!(effects[0], played_through());
}

#[test]
fn a_stuck_end_is_paused_and_logged() {
    let mut rig = playing_rig();
    rig.advance(mins(20) + Duration::from_millis(1_500));

    // The last track "plays" on, frozen inside the tail.
    let effects = rig.see(Observation::Snapshot(Some(snap(1, 598_200, true))));

    assert_eq!(
        effects,
        [
            Effect::Pause,
            Effect::StuckAtEnd { side: 'A' },
            played_through()
        ]
    );
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_stuck_end_is_held_until_the_grace_and_then_paused() {
    let mut rig = playing_rig();
    // The last track is 600,000 ms long and the player freezes 1 s before its
    // end, still playing. The clock reaches the side's end at 1,200,000 ms and
    // the grace is over 1.5 s later.
    let forced = || Effect::ScheduleTick {
        at: Duration::from_millis(1_201_500),
    };
    let frozen = || Observation::Snapshot(Some(snap(1, 599_000, true)));

    for at_ms in [1_199_000, 1_199_700, 1_200_000, 1_200_800] {
        rig.advance(Duration::from_millis(at_ms).saturating_sub(rig.now()));

        let effects = rig.see(frozen());

        assert_eq!(effects, [forced()], "at {at_ms} ms");
        assert_eq!(
            rig.deck.position(rig.now()).unwrap().side_ms,
            at_ms.min(1_200_000),
            "the position never goes back, at {at_ms} ms"
        );
        assert_eq!(rig.deck.state(), State::Playing { side: 0 });
    }

    rig.advance(Duration::from_millis(1_201_500).saturating_sub(rig.now()));
    let effects = rig.see(frozen());

    assert_eq!(
        effects,
        [
            Effect::Pause,
            Effect::StuckAtEnd { side: 'A' },
            played_through()
        ]
    );
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_missing_device_lifts_the_needle_and_says_so() {
    let mut rig = playing_rig();
    rig.advance(secs(5));

    let effects = rig.see(Observation::Snapshot(None));

    assert_eq!(effects, []);
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    assert_eq!(rig.deck.fault(), Some(Fault::NoDevice));
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 5_000);

    // Trying again is a new attempt: the old complaint goes away.
    rig.drop_needle(None);
    assert_eq!(rig.deck.fault(), None);
    assert_eq!(rig.deck.state(), State::Playing { side: 0 });
}

#[test]
fn a_failed_start_puts_the_needle_back_at_the_start_of_the_attempt() {
    let table = [
        (PortErrorKind::NoActiveDevice, Fault::NoDevice),
        (PortErrorKind::PremiumRequired, Fault::PremiumRequired),
        (PortErrorKind::Unauthorized, Fault::Unauthorized),
        (
            PortErrorKind::RateLimited {
                retry_after: Some(secs(3)),
            },
            Fault::RateLimited,
        ),
        (
            PortErrorKind::QuotaExceeded { retry_after: None },
            Fault::QuotaExceeded,
        ),
        (PortErrorKind::Network, Fault::Unreachable),
        (PortErrorKind::Storage, Fault::Unexpected),
    ];
    for (kind, fault) in table {
        let mut rig = playing_rig();
        rig.advance(secs(5));

        let effects = rig.see(Observation::PlayFailed(kind.clone()));

        assert_eq!(effects, [], "{kind:?}");
        assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 }, "{kind:?}");
        assert_eq!(rig.deck.fault(), Some(fault), "{kind:?}");
        assert_eq!(
            rig.deck.position(rig.now()).unwrap().side_ms,
            0,
            "the five seconds of the failed request are not listening time"
        );
    }
}

#[test]
fn a_poll_that_finds_no_way_to_play_lifts_the_needle() {
    let table = [
        (PortErrorKind::NoActiveDevice, Fault::NoDevice),
        (PortErrorKind::PremiumRequired, Fault::PremiumRequired),
        (PortErrorKind::Unauthorized, Fault::Unauthorized),
    ];
    for (kind, fault) in table {
        let mut rig = playing_rig();
        rig.advance(secs(5));

        assert_eq!(rig.see(Observation::PollFailed(kind.clone())), []);

        assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 }, "{kind:?}");
        assert_eq!(rig.deck.fault(), Some(fault), "{kind:?}");
        assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 5_000);
    }
}

#[test]
fn a_poll_that_only_stumbles_is_reported_and_forgiven() {
    let table = [
        (PortErrorKind::Network, Fault::Unreachable),
        (
            PortErrorKind::QuotaExceeded { retry_after: None },
            Fault::QuotaExceeded,
        ),
        (PortErrorKind::Unexpected, Fault::Unexpected),
    ];
    for (kind, fault) in table {
        let mut rig = playing_rig();
        rig.advance(secs(5));

        rig.see(Observation::PollFailed(kind.clone()));
        assert_eq!(rig.deck.state(), State::Playing { side: 0 }, "{kind:?}");
        assert_eq!(rig.deck.fault(), Some(fault), "{kind:?}");

        rig.advance(secs(1));
        rig.see(Observation::Snapshot(Some(snap(0, 6_000, true))));
        assert_eq!(rig.deck.fault(), None, "a good poll clears {kind:?}");
    }
}

#[test]
fn the_poll_interval_follows_the_time_left_and_the_state() {
    let mut rig = Rig::new(two_sides());
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None, "idle");

    let plan = pack(&rig.album.tracks, PackingPolicy::default());
    rig.send(Command::Load {
        album: rig.album.clone(),
        plan,
    })
    .unwrap();
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None, "cued");

    rig.drop_needle(None);
    assert_eq!(
        rig.deck.next_poll_delay(rig.now()),
        Some(secs(30)),
        "20 min left"
    );

    rig.advance(mins(20).saturating_sub(secs(6)));
    assert_eq!(
        rig.deck.next_poll_delay(rig.now()),
        Some(secs(3)),
        "6 s left"
    );

    rig.advance(Duration::from_millis(5_500));
    assert_eq!(
        rig.deck.next_poll_delay(rig.now()),
        Some(secs(1)),
        "0.5 s left"
    );

    rig.send(Command::LiftNeedle).unwrap();
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None, "needle up");
}

#[test]
fn a_rate_limited_poll_backs_off_for_as_long_as_asked() {
    let mut rig = playing_rig();
    rig.advance(secs(5));

    rig.see(Observation::PollFailed(PortErrorKind::RateLimited {
        retry_after: Some(secs(45)),
    }));

    assert_eq!(rig.deck.state(), State::Playing { side: 0 });
    assert_eq!(rig.deck.fault(), None, "waiting is not a fault");
    assert_eq!(rig.deck.next_poll_delay(rig.now()), Some(secs(45)));
    rig.advance(secs(8));
    assert_eq!(rig.deck.next_poll_delay(rig.now()), Some(secs(37)));
    rig.advance(secs(38));
    assert_eq!(
        rig.deck.next_poll_delay(rig.now()),
        Some(secs(30)),
        "back to normal"
    );
}

#[test]
fn a_device_that_cannot_change_volume_is_its_own_fault() {
    assert_eq!(
        Fault::from_kind(&PortErrorKind::Unsupported),
        Fault::VolumeUnsupported
    );
    assert!(
        !Fault::VolumeUnsupported.stops_playback(),
        "a fixed volume never stops the record"
    );
}

/// A read of the player that fails for no reason of its own.
fn unreadable() -> Observation {
    Observation::PollFailed(PortErrorKind::Network)
}

#[test]
fn failed_reads_after_the_end_are_spaced_up_to_thirty_seconds() {
    let mut rig = playing_rig();
    rig.advance(mins(20));

    let mut waits = Vec::new();
    for _ in 0..8 {
        rig.see(unreadable());
        let wait = rig.deck.next_poll_delay(rig.now()).expect("a playing side");
        waits.push(wait.as_secs());
        rig.advance(wait);
    }

    // As long again as has passed since the end, from 1 s up to 30 s.
    assert_eq!(waits, [1, 1, 2, 4, 8, 16, 30, 30]);
}

#[test]
fn five_minutes_of_failed_reads_is_a_runout_that_does_not_count() {
    let mut rig = Rig::loaded(two_sides());
    // Side B first, so that side A is the one left to hear.
    rig.send(Command::SelectSide(1)).unwrap();
    rig.drop_needle(None);
    rig.run_while_playing();
    rig.send(Command::SelectSide(0)).unwrap();
    rig.drop_needle(None);
    let end = rig.now() + mins(20);
    assert_eq!(rig.deck.deadline(), Some(end + mins(5)));

    rig.advance(mins(25));
    rig.see(unreadable());
    let effects = rig.see(Observation::DeadlineReached);

    // Nothing is sent to the player, and nothing is heard in full.
    assert_eq!(effects, [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(rig.deck.deadline(), None, "only a playing side has one");

    // The next drop starts afresh: played to its end, the side counts.
    rig.send(Command::SelectSide(0)).unwrap();
    rig.drop_needle(None);
    rig.run_while_playing();

    assert_eq!(
        rig.side_logs().pop().map(Effect::LogSide),
        Some(played_through())
    );
    assert_eq!(rig.album_completions(), 1);
}

#[test]
fn a_wait_longer_than_five_minutes_still_gives_up_at_the_deadline() {
    let mut rig = playing_rig();
    rig.advance(mins(19));
    rig.see(Observation::PollFailed(PortErrorKind::RateLimited {
        retry_after: Some(mins(60)),
    }));

    assert_eq!(rig.deck.next_poll_delay(rig.now()), Some(mins(60)));
    assert_eq!(rig.deck.deadline(), Some(mins(25)));
    rig.advance(mins(6));

    assert_eq!(rig.see(Observation::DeadlineReached), [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_side_read_within_five_minutes_of_the_end_counts_after_refused_reads() {
    let mut rig = seen_a_minute_before_the_end();
    for _ in 0..5 {
        rig.advance(mins(1));
        rig.see(unreadable());
    }
    assert_eq!(rig.deck.deadline(), Some(mins(25)), "failures move nothing");

    // Just inside the five minutes, the player shows that it stopped.
    rig.advance(secs(59));
    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));

    assert_eq!(effects, [played_through()]);
}

/// The computer slept, on a monotonic clock that did not count any of it.
fn sleep(rig: &mut Rig, uncounted: Duration) -> Vec<Effect> {
    rig.see(Observation::Slept { uncounted })
}

/// A side A seen playing at 1:00, then half an hour of sleep.
fn slept_through() -> Rig {
    let mut rig = playing_rig();
    rig.advance(mins(1));
    rig.see(Observation::Snapshot(Some(snap(0, 60_000, true))));
    let effects = sleep(&mut rig, mins(30));

    // The clock moved on past the end, so the forced check is due at once.
    assert_eq!(effects, [Effect::ScheduleTick { at: rig.now() }]);
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 1_200_000);
    rig
}

#[test]
fn a_side_slept_through_with_a_clean_stop_is_not_counted() {
    let mut rig = slept_through();

    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));

    assert_eq!(effects, [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_side_slept_through_with_no_player_is_not_counted() {
    let mut rig = slept_through();

    let effects = rig.see(Observation::Snapshot(None));

    assert_eq!(effects, [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_side_slept_through_into_other_music_is_not_counted() {
    // Awake half an hour later, long after the watch: the music is left alone.
    let mut rig = slept_through();

    let effects = rig.see(Observation::Snapshot(Some(unrelated(true))));

    assert_eq!(effects, [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });

    // Awake three minutes after the end, inside the watch.
    let mut rig = playing_rig();
    rig.advance(mins(1));
    sleep(&mut rig, mins(22));

    let effects = rig.see(Observation::Snapshot(Some(unrelated(true))));

    assert_eq!(effects, [Effect::Pause, unfinished(false)]);
}

#[test]
fn a_side_paused_during_a_sleep_can_go_on_and_then_counts() {
    let mut rig = slept_through();

    rig.see(Observation::Snapshot(Some(snap(1, 100_000, false))));
    assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
    rig.drop_needle(None);
    rig.run_while_playing();

    assert_eq!(
        rig.side_logs().pop().map(Effect::LogSide),
        Some(played_through())
    );
}

#[test]
fn a_playing_read_after_a_short_sleep_clears_the_mark() {
    let mut rig = playing_rig();
    rig.advance(mins(1));
    sleep(&mut rig, mins(2));
    rig.see(Observation::Snapshot(Some(snap(0, 180_000, true))));
    rig.advance(mins(17));

    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));

    assert_eq!(effects, [played_through()]);
}

#[test]
fn a_wake_after_the_end_with_a_dead_network_gives_up_five_minutes_after_the_wake() {
    // A monotonic clock that counted none of the sleep, and one that counted
    // all of it: the side ended long before the wake.
    for counted in [false, true] {
        let mut rig = playing_rig();
        rig.advance(mins(1));
        if counted {
            rig.advance(mins(30));
            sleep(&mut rig, Duration::ZERO);
        } else {
            sleep(&mut rig, mins(30));
        }
        let woke = rig.now();

        assert_eq!(rig.deck.deadline(), Some(woke + mins(5)), "{counted}");
        rig.see(unreadable());
        assert_eq!(rig.deck.next_poll_delay(woke), Some(secs(1)), "{counted}");
        rig.advance(secs(16));
        assert_eq!(
            rig.deck.next_poll_delay(rig.now()),
            Some(secs(16)),
            "{counted}"
        );
        rig.advance(mins(5));
        assert_eq!(
            rig.see(Observation::DeadlineReached),
            [unfinished(false)],
            "{counted}"
        );
    }
}

#[test]
fn a_sleep_drops_the_landing_check() {
    let mut rig = playing_rig();
    sleep(&mut rig, mins(10));

    assert!(!rig.deck.landing_pending());
    // Another track of the side after a sleep is nothing to correct.
    rig.advance(secs(1));
    assert_eq!(rig.land(Some(snap(1, 500, true))), []);
}

#[test]
fn a_sleep_means_nothing_unless_a_side_is_playing() {
    let mut rig = playing_rig();
    rig.advance(secs(10));
    rig.send(Command::LiftNeedle).unwrap();

    assert_eq!(sleep(&mut rig, mins(30)), []);
    assert_eq!(rig.deck.position(rig.now()).unwrap().side_ms, 10_000);
}

// --- the watch at the runout ---

/// Side A read stopped by itself as the clock reaches its end.
fn at_the_runout() -> Rig {
    let mut rig = playing_rig();
    rig.advance(mins(20));
    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));
    assert_eq!(effects, [played_through()]);
    rig
}

/// Other music started by something else than Elepé.
fn music(rig: &mut Rig) -> Vec<Effect> {
    rig.see(Observation::Snapshot(Some(unrelated(true))))
}

#[test]
fn the_runout_is_read_every_thirty_seconds_for_five_minutes() {
    let mut rig = at_the_runout();

    // A read is planned only when it falls inside the watch.
    rig.advance(mins(4) + secs(30));
    assert_eq!(rig.deck.next_poll_delay(rig.now()), Some(secs(30)));
    rig.advance(Duration::from_millis(1));
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None);

    // A read that is made then still counts, until the five minutes are over.
    rig.advance(Duration::from_millis(29_999));
    assert_eq!(music(&mut rig), [Effect::Pause]);
    rig.advance(Duration::from_millis(1));
    assert_eq!(music(&mut rig), []);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_runout_before_the_clock_reaches_the_end_is_watched_from_the_runout() {
    let mut rig = playing_rig();
    rig.advance(secs(30));
    assert_eq!(music(&mut rig), [Effect::Pause, unfinished(false)]);

    rig.advance(mins(5));
    assert_eq!(music(&mut rig), [Effect::Pause]);
    rig.advance(Duration::from_millis(1));
    assert_eq!(music(&mut rig), []);
}

#[test]
fn a_first_read_of_the_end_after_the_watch_pauses_nothing() {
    // Six minutes past the end, and the read that finds the side over.
    let mut rig = playing_rig();
    rig.advance(mins(26));

    assert_eq!(music(&mut rig), [unfinished(false)]);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None);
    assert_eq!(music(&mut rig), []);

    // A clean stop read an hour late starts no watch either.
    let mut rig = playing_rig();
    rig.advance(mins(80));

    let effects = rig.see(Observation::Snapshot(Some(snap(0, 0, false))));

    assert_eq!(effects, [played_through()]);
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None);
    assert_eq!(music(&mut rig), []);
}

#[test]
fn a_stuck_player_seen_after_the_watch_keeps_its_one_pause() {
    let mut rig = playing_rig();
    rig.advance(mins(26));
    let frozen = || Observation::Snapshot(Some(snap(1, 598_200, true)));

    let effects = rig.see(frozen());

    assert_eq!(
        effects,
        [
            Effect::Pause,
            Effect::StuckAtEnd { side: 'A' },
            played_through()
        ]
    );
    assert_eq!(rig.see(frozen()), []);
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None);
}

#[test]
fn a_side_given_up_has_no_watch_left() {
    let mut rig = playing_rig();
    rig.advance(mins(25));

    rig.see(Observation::DeadlineReached);

    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    rig.advance(Duration::from_millis(1));
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None);
    assert_eq!(music(&mut rig), []);
}

#[test]
fn slept_time_counts_against_the_watch() {
    // Two minutes into the watch, four more are slept: it is over.
    let mut rig = at_the_runout();
    rig.advance(mins(2));
    assert_eq!(sleep(&mut rig, mins(4)), []);
    assert_eq!(rig.deck.next_poll_delay(rig.now()), None);
    assert_eq!(music(&mut rig), []);

    // Two slept leave one minute of it.
    let mut rig = at_the_runout();
    rig.advance(mins(2));
    sleep(&mut rig, mins(2));
    rig.advance(mins(1));
    assert_eq!(music(&mut rig), [Effect::Pause]);
    rig.advance(Duration::from_millis(1));
    assert_eq!(music(&mut rig), []);

    // A monotonic clock that counted the sleep needs nothing taken off.
    let mut rig = at_the_runout();
    rig.advance(mins(6));
    sleep(&mut rig, Duration::ZERO);
    assert_eq!(music(&mut rig), []);
}

// --- a pause at the runout that does not arrive ---

/// Music at the runout, the pause it got, and what became of that pause.
fn pause_returned(result: Result<(), PortErrorKind>) -> Rig {
    let mut rig = at_the_runout();
    assert_eq!(music(&mut rig), [Effect::Pause]);
    assert_eq!(rig.see(Observation::PauseReturned(result)), []);
    rig
}

#[test]
fn a_failed_runout_pause_waits_thirty_seconds_or_as_long_as_asked() {
    let refused = |retry_after| PortErrorKind::RateLimited { retry_after };
    let table = [
        (PortErrorKind::Network, secs(30)),
        (PortErrorKind::NoActiveDevice, secs(30)),
        (PortErrorKind::Unexpected, secs(30)),
        (refused(None), secs(30)),
        (refused(Some(secs(5))), secs(30)),
        (refused(Some(secs(45))), secs(45)),
    ];
    for (kind, wait) in table {
        let mut rig = pause_returned(Err(kind.clone()));

        rig.advance(wait.saturating_sub(Duration::from_millis(1)));
        assert_eq!(music(&mut rig), [], "{kind:?}");
        rig.advance(Duration::from_millis(1));
        assert_eq!(music(&mut rig), [Effect::Pause], "{kind:?}");
        assert_eq!(rig.deck.state(), State::Runout { side: 0 }, "{kind:?}");
    }
}

#[test]
fn a_quota_refusal_holds_the_runout_pause_past_the_watch() {
    let mut rig = pause_returned(Err(PortErrorKind::QuotaExceeded { retry_after: None }));

    for _ in 0..10 {
        rig.advance(secs(30));
        assert_eq!(music(&mut rig), []);
    }
}

#[test]
fn a_quota_wait_holds_the_runout_pause_for_as_long_as_given() {
    // A wait shorter than the shortest between two tries is held to it.
    for (given, held) in [(5, 30), (45, 45), (200, 200)] {
        let retry_after = Some(secs(given));
        let mut rig = pause_returned(Err(PortErrorKind::QuotaExceeded { retry_after }));

        rig.advance(secs(held).saturating_sub(Duration::from_millis(1)));
        assert_eq!(music(&mut rig), [], "{given}");
        rig.advance(Duration::from_millis(1));
        assert_eq!(music(&mut rig), [Effect::Pause], "{given}");
    }
}

#[test]
fn a_pause_that_arrives_holds_nothing_back() {
    let mut rig = pause_returned(Ok(()));
    assert_eq!(music(&mut rig), [Effect::Pause]);

    // One that arrives after a failed one clears its wait too.
    let mut rig = pause_returned(Err(PortErrorKind::Network));
    rig.see(Observation::PauseReturned(Ok(())));
    assert_eq!(music(&mut rig), [Effect::Pause]);
}

#[test]
fn a_new_runout_does_not_inherit_the_wait_of_the_one_before() {
    let mut rig = pause_returned(Err(PortErrorKind::RateLimited {
        retry_after: Some(mins(120)),
    }));
    rig.send(Command::Flip).unwrap();
    rig.drop_needle(None);
    rig.run_while_playing();

    assert_eq!(music(&mut rig), [Effect::Pause]);
}

/// Where the runout stands after a pause failed with `kind`.
fn unpaused_after(kind: PortErrorKind) -> Option<Unpaused> {
    pause_returned(Err(kind)).deck.unpaused()
}

#[test]
fn a_failed_runout_pause_says_whether_it_will_be_tried_again() {
    let refused = |retry_after| PortErrorKind::RateLimited { retry_after };
    let table = [
        (PortErrorKind::Network, Some(Unpaused::WillRetry)),
        (refused(Some(secs(45))), Some(Unpaused::WillRetry)),
        // The wait outlasts the watch.
        (refused(Some(mins(6))), Some(Unpaused::GivenUp)),
        (
            PortErrorKind::QuotaExceeded { retry_after: None },
            Some(Unpaused::GivenUp),
        ),
        // Nothing is sounding.
        (PortErrorKind::NoActiveDevice, None),
    ];
    for (kind, said) in table {
        assert_eq!(unpaused_after(kind.clone()), said, "{kind:?}");
    }
    assert_eq!(at_the_runout().deck.unpaused(), None);
    assert_eq!(at_the_runout().deck.deadline(), None);
}

#[test]
fn a_runout_pause_is_given_up_once_the_watch_has_ended() {
    let mut rig = pause_returned(Err(PortErrorKind::Network));
    // The runout was seen as the clock reached the end of the side. The watch
    // includes its last instant, so it is over just after it: a read planned
    // for that instant is still made.
    let over = mins(25) + Duration::from_millis(1);
    assert_eq!(rig.deck.deadline(), Some(over));

    rig.advance(mins(5));
    assert_eq!(rig.see(Observation::DeadlineReached), []);
    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));
    rig.advance(Duration::from_millis(1));
    assert_eq!(rig.see(Observation::DeadlineReached), []);

    assert_eq!(rig.deck.unpaused(), Some(Unpaused::GivenUp));
    assert_eq!(rig.deck.deadline(), None);
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
}

#[test]
fn a_sleep_that_leaves_no_room_in_the_watch_gives_the_runout_pause_up() {
    // Four and a half minutes slept: thirty seconds are left, and the pause
    // may go out again exactly then.
    let mut rig = pause_returned(Err(PortErrorKind::Network));
    sleep(&mut rig, secs(270));
    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));

    sleep(&mut rig, secs(1));

    assert_eq!(rig.deck.unpaused(), Some(Unpaused::GivenUp));
    assert_eq!(rig.deck.deadline(), None);
}

#[test]
fn what_is_said_of_a_runout_pause_goes_when_nothing_plays_or_with_a_command() {
    let failed = || pause_returned(Err(PortErrorKind::Network));

    for read in [None, Some(unrelated(false))] {
        let mut rig = failed();
        rig.see(Observation::Snapshot(read.clone()));
        assert_eq!(rig.deck.unpaused(), None, "{read:?}");
        assert_eq!(rig.deck.deadline(), None, "{read:?}");
    }

    // Music that still plays, a failed read and a refused command keep it.
    let mut rig = failed();
    assert_eq!(music(&mut rig), []);
    rig.see(Observation::PollFailed(PortErrorKind::Network));
    rig.send(Command::LiftNeedle).unwrap_err();
    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));

    for command in [Command::Flip, Command::SelectSide(1), Command::Eject] {
        let mut rig = failed();
        rig.send(command.clone()).unwrap();
        assert_eq!(rig.deck.unpaused(), None, "{command:?}");
    }

    // It arrives.
    let mut rig = failed();
    rig.advance(secs(30));
    assert_eq!(music(&mut rig), [Effect::Pause]);
    assert_eq!(rig.deck.unpaused(), Some(Unpaused::WillRetry));
    rig.see(Observation::PauseReturned(Ok(())));
    assert_eq!(rig.deck.unpaused(), None);
}

#[test]
fn a_stuck_player_paused_after_the_watch_is_not_to_be_tried_again() {
    let mut rig = playing_rig();
    rig.advance(mins(26));
    rig.see(Observation::Snapshot(Some(snap(1, 598_200, true))));

    rig.see(Observation::PauseReturned(Err(PortErrorKind::Network)));

    assert_eq!(rig.deck.unpaused(), Some(Unpaused::GivenUp));
}
