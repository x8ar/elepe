//! Invariants of the turntable over random albums and random sequences.

use std::collections::BTreeSet;

use proptest::prelude::*;

use super::*;
use crate::ports::PortErrorKind;
use crate::turntable::{GIVE_UP, RESEND_BY};

fn durations() -> impl Strategy<Value = Vec<u32>> {
    prop::collection::vec(30_000_u32..=900_000, 1..=14)
}

fn playable_sides(durations: &[u32]) -> usize {
    let album = album_ms(durations);
    pack(&album.tracks, PackingPolicy::default())
        .sides
        .iter()
        .filter(|side| !side.blank)
        .count()
}

/// Plays the cued side, then flips, until the record goes back to its sleeve.
fn play_everything(rig: &mut Rig) {
    loop {
        rig.drop_needle(None);
        rig.run_while_playing();
        assert!(matches!(rig.deck.state(), State::Runout { .. }));
        if !rig.deck.has_next_side() {
            return;
        }
        rig.send(Command::Flip).unwrap();
    }
}

proptest! {
    #[test]
    fn a_listen_without_skips_logs_every_side_and_the_album_exactly_once(
        durations in durations(),
        end in prop::sample::select(ENDS.to_vec()),
    ) {
        let sides = playable_sides(&durations);
        let mut rig = Rig::loaded(album_ms(&durations));
        rig.device.end = end;

        play_everything(&mut rig);

        let logs = rig.side_logs();
        prop_assert_eq!(logs.len(), sides);
        prop_assert!(logs.iter().all(|l| l.completed && !l.skipped), "{:?}", logs);
        prop_assert_eq!(rig.album_completions(), 1);
        // One request per side, and a pause per runout only for a player that
        // does not stop by itself: nothing else plays.
        let plays = rig.log.iter().filter(|e| matches!(e, Effect::PlaySide { .. })).count();
        let pauses = rig.log.iter().filter(|e| **e == Effect::Pause).count();
        let paused_sides = match end {
            End::Sticks | End::Continues => sides,
            End::Stops | End::Vanishes => 0,
        };
        prop_assert_eq!((plays, pauses), (sides, paused_sides));
    }

    #[test]
    fn a_skip_anywhere_keeps_the_album_from_being_logged(
        durations in durations(),
        jump_after_secs in 2_u64..=20,
    ) {
        let mut rig = Rig::loaded(album_ms(&durations));
        rig.drop_needle(None);
        rig.advance(secs(jump_after_secs));
        // The listener moves the needle ahead inside Spotify itself: five
        // seconds is beyond the tolerance, and every track lasts 30 s or more.
        let now = rig.now();
        rig.device.jump_to(0, u32::try_from((jump_after_secs + 5) * 1_000).unwrap(), now);
        rig.advance(secs(1));
        rig.poll();
        rig.run_while_playing();
        while rig.deck.has_next_side() {
            rig.send(Command::Flip).unwrap();
            rig.drop_needle(None);
            rig.run_while_playing();
        }

        prop_assert!(rig.side_logs()[0].skipped);
        prop_assert_eq!(rig.album_completions(), 0);
    }
}

proptest! {
    #[test]
    fn an_end_not_shown_on_the_side_counts_only_within_ninety_seconds_of_a_playing_read(
        silent_ms in 0_u64..=600_000,
        gone in any::<bool>(),
    ) {
        // Side A lasts twenty minutes. It is last seen playing `silent_ms`
        // before the read that finds it over, right at its end.
        let mut rig = Rig::loaded(two_sides());
        rig.drop_needle(None);
        rig.advance(mins(20).saturating_sub(Duration::from_millis(silent_ms)));
        let at_ms = 1_200_000 - silent_ms;
        let track = usize::from(at_ms >= 600_000);
        let progress = u32::try_from(at_ms % 600_000).unwrap();
        rig.see(Observation::Snapshot(Some(snap(track, progress, true))));
        rig.advance(Duration::from_millis(silent_ms));

        rig.see(Observation::Snapshot((!gone).then(|| PlaybackSnapshot {
            is_playing: false,
            track_uri: Some("spotify:track:unrelated".into()),
            progress_ms: 0,
            volume: DeviceVolume::Unsupported,
        })));

        prop_assert_eq!(rig.deck.state(), State::Runout { side: 0 });
        prop_assert_eq!(rig.side_logs()[0].completed, silent_ms <= 90_000);
    }
}

proptest! {
    #[test]
    fn no_sequence_of_failures_stretches_a_gap_past_thirty_seconds_or_outlasts_the_deadline(
        failures in prop::collection::vec(0_usize..4, 1..=20),
        asked_secs in prop::option::of(0_u64..=3_600),
    ) {
        // Side A lasts twenty minutes and every read of it fails.
        let mut rig = Rig::loaded(two_sides());
        rig.drop_needle(None);
        let deadline = mins(25);
        let mut kinds = failures
            .into_iter()
            .map(|index| match index {
                0 => PortErrorKind::Network,
                1 => PortErrorKind::Unexpected,
                2 => PortErrorKind::QuotaExceeded { retry_after: None },
                _ => PortErrorKind::RateLimited {
                    retry_after: asked_secs.map(secs),
                },
            })
            .collect::<Vec<_>>()
            .into_iter()
            .cycle();
        // The end of the latest wait Spotify asked for.
        let mut asked_until = Duration::ZERO;

        while rig.now() < deadline {
            prop_assert_eq!(rig.deck.state(), State::Playing { side: 0 });
            prop_assert_eq!(rig.deck.deadline(), Some(deadline));
            let delay = rig.deck.next_poll_delay(rig.now()).expect("a playing side");
            let allowed = secs(30).max(asked_until.saturating_sub(rig.now()));
            prop_assert!(delay >= secs(1) && delay <= allowed, "{:?}", delay);

            // As the driver does: a read after the delay, or the deadline.
            let at = (rig.now() + delay).min(deadline);
            rig.advance(at.saturating_sub(rig.now()));
            if at == deadline {
                break;
            }
            let kind = kinds.next().unwrap_or(PortErrorKind::Network);
            if let PortErrorKind::RateLimited { retry_after } = kind {
                asked_until = rig.now() + retry_after.unwrap_or(MAX_POLL);
            }
            rig.see(Observation::PollFailed(kind));
        }
        let effects = rig.see(Observation::DeadlineReached);

        prop_assert_eq!(rig.deck.state(), State::Runout { side: 0 });
        prop_assert!(!effects.contains(&Effect::Pause));
        prop_assert!(!rig.side_logs()[0].completed);
    }
}

/// What the driver may see once side A has been left to itself.
#[derive(Debug, Clone, Copy)]
enum Later {
    Gone,
    Other(bool),
    CleanStop,
    Stuck,
    Slept(u64),
}

fn later() -> impl Strategy<Value = Later> {
    prop_oneof![
        Just(Later::Gone),
        any::<bool>().prop_map(Later::Other),
        Just(Later::CleanStop),
        Just(Later::Stuck),
        (60_u64..=900).prop_map(Later::Slept),
    ]
}

proptest! {
    #[test]
    fn no_pause_is_asked_for_after_the_watch_except_for_a_stuck_player(
        first_secs in 2_u64..=3_000,
        reads in prop::collection::vec((0_u64..=200, later()), 1..=30),
    ) {
        // Side A lasts twenty minutes and is never read playing.
        let mut rig = Rig::loaded(two_sides());
        rig.drop_needle(None);
        rig.advance(secs(first_secs));
        let end = mins(20);
        // Time asleep that the monotonic clock did not count.
        let mut asleep = Duration::ZERO;
        let mut watch_ends = None;

        for (wait, read) in reads {
            rig.advance(secs(wait));
            let other = |is_playing| PlaybackSnapshot {
                is_playing,
                track_uri: Some("spotify:track:unrelated".into()),
                progress_ms: 0,
                volume: DeviceVolume::Unsupported,
            };
            let observation = match read {
                Later::Gone => Observation::Snapshot(None),
                Later::Other(playing) => Observation::Snapshot(Some(other(playing))),
                Later::CleanStop => Observation::Snapshot(Some(snap(0, 0, false))),
                // Before the end this shape is a side that plays on.
                Later::Stuck if rig.now() + asleep < end + secs(2) => continue,
                Later::Stuck => Observation::Snapshot(Some(snap(1, 598_200, true))),
                Later::Slept(seconds) => {
                    asleep += secs(seconds);
                    Observation::Slept { uncounted: secs(seconds) }
                }
            };
            let effects = rig.see(observation);
            let awake_and_asleep = rig.now() + asleep;
            if watch_ends.is_none() && matches!(rig.deck.state(), State::Runout { .. }) {
                watch_ends = Some(awake_and_asleep.min(end) + mins(5));
            }
            let stuck = effects.contains(&Effect::StuckAtEnd { side: 'A' });
            if effects.contains(&Effect::Pause) && !stuck {
                let ends = watch_ends.expect("a pause at a runout");
                prop_assert!(
                    awake_and_asleep <= ends,
                    "paused at {:?}, watched until {:?}", awake_and_asleep, ends
                );
            }
        }
    }
}

// --- random sequences of everything ---

#[derive(Debug, Clone)]
enum Op {
    Select(usize),
    SelectTrack(usize),
    Drop(Option<usize>),
    Lift,
    Flip,
    Eject,
    PutAway,
    Load,
    Wait(u64),
    Snapshot(Option<(usize, u32, bool)>),
    PlayFailed(usize),
    PollFailed(usize),
}

fn ops() -> impl Strategy<Value = Vec<Op>> {
    let op = prop_oneof![
        (0_usize..6).prop_map(Op::Select),
        (0_usize..5).prop_map(Op::SelectTrack),
        prop::option::of(0_usize..5).prop_map(Op::Drop),
        Just(Op::Lift),
        Just(Op::Flip),
        Just(Op::Eject),
        Just(Op::PutAway),
        Just(Op::Load),
        (0_u64..=1_500).prop_map(Op::Wait),
        prop::option::of((0_usize..8, 0_u32..=2_400_000, any::<bool>())).prop_map(Op::Snapshot),
        (0_usize..6).prop_map(Op::PlayFailed),
        (0_usize..6).prop_map(Op::PollFailed),
    ];
    prop::collection::vec(op, 1..=60)
}

fn failure(index: usize) -> PortErrorKind {
    match index {
        0 => PortErrorKind::NoActiveDevice,
        1 => PortErrorKind::PremiumRequired,
        2 => PortErrorKind::Unauthorized,
        3 => PortErrorKind::RateLimited {
            retry_after: Some(secs(7)),
        },
        4 => PortErrorKind::Network,
        _ => PortErrorKind::Unexpected,
    }
}

proptest! {
    #[test]
    fn the_rules_hold_whatever_happens(
        durations in prop::collection::vec(60_000_u32..=2_400_000, 1..=8),
        ops in ops(),
    ) {
        let record = album_ms(&durations);
        let plan = pack(&record.tracks, PackingPolicy::default());
        let blank: Vec<bool> = plan.sides.iter().map(|s| s.blank).collect();
        let side_uris: Vec<Vec<String>> = plan
            .sides
            .iter()
            .map(|s| record.tracks[s.tracks.clone()].iter().map(|t| t.uri.clone()).collect())
            .collect();
        let labels: BTreeSet<char> =
            plan.sides.iter().filter(|s| !s.blank).map(|s| s.label).collect();
        let mut rig = Rig::new(record.clone());
        let mut heard: BTreeSet<char> = BTreeSet::new();
        let mut placement = 0_u64;
        let mut logged_albums: BTreeSet<u64> = BTreeSet::new();

        for op in ops {
            let before = rig.deck.state();
            let choosing = matches!(op, Op::Select(_) | Op::SelectTrack(_));
            let effects = match op {
                Op::Select(side) => rig.send(Command::SelectSide(side)).unwrap_or_default(),
                Op::SelectTrack(track) => {
                    rig.send(Command::SelectTrack(track)).unwrap_or_default()
                }
                Op::Drop(track) => rig.send(Command::DropNeedle { track }).unwrap_or_default(),
                Op::Lift => rig.send(Command::LiftNeedle).unwrap_or_default(),
                Op::Flip => rig.send(Command::Flip).unwrap_or_default(),
                Op::Eject => rig.send(Command::Eject).unwrap_or_default(),
                Op::PutAway => {
                    let held = format!("{:?}", rig.deck);
                    let mut ejected = rig.deck.clone();
                    let expected = ejected.handle(Command::Eject, rig.now()).unwrap_or_default();
                    let put = rig.send(Command::PutAway);
                    if matches!(before, State::Playing { .. }) {
                        // A side that plays is never put away.
                        prop_assert!(put.is_err());
                        prop_assert_eq!(format!("{:?}", rig.deck), held);
                        Vec::new()
                    } else {
                        // Anywhere else it is an eject.
                        prop_assert_eq!(format!("{:?}", rig.deck), format!("{ejected:?}"));
                        let effects = put.unwrap_or_default();
                        prop_assert_eq!(&effects, &expected);
                        effects
                    }
                }
                Op::Load => {
                    let load = Command::Load { album: record.clone(), plan: plan.clone() };
                    let effects = rig.send(load).unwrap_or_default();
                    // Loading never plays anything.
                    prop_assert!(effects.is_empty());
                    effects
                }
                Op::Wait(seconds) => {
                    rig.advance(secs(seconds));
                    Vec::new()
                }
                Op::Snapshot(snapshot) => {
                    let snapshot = snapshot.map(|(track, progress_ms, is_playing)| {
                        PlaybackSnapshot {
                            is_playing,
                            track_uri: Some(format!("spotify:track:{track}")),
                            progress_ms,
                            volume: DeviceVolume::Unsupported,
                        }
                    });
                    let playing = snapshot.as_ref().is_some_and(|s| s.is_playing);
                    let effects = rig.see(Observation::Snapshot(snapshot));
                    // Only a listener command can ever start playback.
                    let started = effects.iter().any(|e| matches!(e, Effect::PlaySide { .. }));
                    prop_assert!(!started);
                    if matches!(before, State::Playing { .. })
                        && matches!(rig.deck.state(), State::Runout { .. })
                    {
                        // A runout pauses only a player that still plays, and
                        // leaves one alone only with its watch over.
                        let paused = effects.contains(&Effect::Pause);
                        prop_assert!(playing || !paused);
                        if playing && !paused {
                            prop_assert_eq!(rig.deck.next_poll_delay(rig.now()), None);
                        }
                    }
                    effects
                }
                Op::PlayFailed(kind) => rig.see(Observation::PlayFailed(failure(kind))),
                Op::PollFailed(kind) => rig.see(Observation::PollFailed(failure(kind))),
            };

            if before == State::Idle && rig.deck.state() != State::Idle {
                placement += 1;
            }

            // A choice only ever moves the arm: it can abandon a run, never play.
            if choosing {
                prop_assert!(
                    effects
                        .iter()
                        .all(|e| matches!(e, Effect::LogSide(l) if !l.completed)),
                    "{:?}",
                    effects
                );
            }

            // At most one PlaySide per step, with exactly one side's URIs.
            let requests: Vec<&Effect> = effects
                .iter()
                .filter(|e| matches!(e, Effect::PlaySide { .. }))
                .collect();
            prop_assert!(requests.len() <= 1);
            if let Some(Effect::PlaySide { uris, offset, .. }) = requests.first() {
                prop_assert!(side_uris.contains(uris));
                prop_assert!(*offset < uris.len());
            }

            // A blank side is never on the needle.
            if let Some(side) = rig.deck.state().side() {
                prop_assert!(!blank[side]);
            }

            // "Heard in full" is only ever claimed when every playable side was.
            for effect in &effects {
                if let Effect::LogSide(listen) = effect {
                    prop_assert_eq!(listen.placement, placement);
                    if listen.completed && !listen.skipped {
                        heard.insert(listen.side);
                    }
                }
                if let Effect::LogAlbumComplete { placement: logged, .. } = effect {
                    prop_assert_eq!(&heard, &labels);
                    prop_assert_eq!(*logged, placement);
                    // Once per placement, however the sides are replayed.
                    prop_assert!(logged_albums.insert(*logged), "logged twice: {}", logged);
                }
            }
            if rig.deck.state() == State::Idle {
                heard.clear();
            }
        }
    }
}

// --- the landing check ---

/// What the player reports on one landing read.
#[derive(Debug, Clone, Copy)]
enum Read {
    /// The requested track, playing.
    Right,
    /// The next track of the side, playing.
    Wrong,
    /// An item that is not on the side.
    Stale,
    /// The requested track, paused.
    Paused,
    /// No player.
    Absent,
}

impl Read {
    fn snapshot(self, track: usize) -> Option<PlaybackSnapshot> {
        match self {
            Self::Right => Some(snap(track, 500, true)),
            Self::Wrong => Some(snap(track + 1, 500, true)),
            Self::Stale => Some(PlaybackSnapshot {
                is_playing: true,
                track_uri: Some("spotify:track:before-the-drop".into()),
                progress_ms: 90_000,
                volume: DeviceVolume::Unsupported,
            }),
            Self::Paused => Some(snap(track, 500, false)),
            Self::Absent => None,
        }
    }
}

fn reads() -> impl Strategy<Value = Vec<(Read, u64)>> {
    let read = prop_oneof![
        Just(Read::Right),
        Just(Read::Wrong),
        Just(Read::Stale),
        Just(Read::Paused),
        Just(Read::Absent),
    ];
    // A read comes when the turntable asked for it, give or take a delay.
    prop::collection::vec((read, 0_u64..=100), 1..=40)
}

proptest! {
    #[test]
    fn a_landing_corrects_at_most_once_never_skips_and_always_settles(
        track in 0_usize..5,
        reads in reads(),
    ) {
        // Twelve three-minute tracks: side A holds the first six.
        let mut rig = Rig::loaded(album(&[3; 12]));
        rig.send(Command::SelectTrack(track)).unwrap();
        let mut effects = rig.drop_needle(None);
        let dropped_at = rig.now();
        let mut asked = effects.clone();
        let mut script = reads.into_iter();

        for _ in 0..200 {
            if !rig.deck.landing_pending() {
                break;
            }
            let after = effects.iter().rev().find_map(|e| match e {
                Effect::CheckLanding { after } => Some(*after),
                _ => None,
            });
            prop_assert!(after.is_some(), "a pending landing always has a read coming: {:?}", effects);
            // Once the script runs out the player stays silent.
            let (read, delay) = script.next().unwrap_or((Read::Absent, 0));
            rig.advance(after.unwrap() + Duration::from_millis(delay));
            effects = rig.land(read.snapshot(track));
            asked.extend(effects.clone());
        }

        // It settles, within the schedule's bounds plus one delay a stage.
        prop_assert!(!rig.deck.landing_pending());
        let slack = Duration::from_millis(3 * 100);
        let took = rig.now().checked_sub(dropped_at).unwrap();
        prop_assert!(
            took <= GIVE_UP + RESEND_BY + GIVE_UP + slack,
            "settled after {:?}",
            took
        );

        // One priming request and two sends of the side at most (the drop's own
        // and the correction's); nothing that stops the player or writes the log.
        let primes = asked.iter().filter(|e| matches!(e, Effect::Prime { .. })).count();
        let sends = asked.iter().filter(|e| matches!(e, Effect::PlaySide { .. })).count();
        prop_assert!(primes <= 1, "{:?}", asked);
        prop_assert!(sends <= 2, "{:?}", asked);
        prop_assert!(
            asked.iter().all(|e| !matches!(e, Effect::Pause | Effect::LogSide(_))),
            "{:?}", asked
        );

        // Settled is settled.
        for read in [Read::Right, Read::Wrong, Read::Stale] {
            prop_assert_eq!(rig.land(read.snapshot(track)), Vec::<Effect>::new());
        }

        // The landing never touches the run's skip: only the drop does.
        rig.send(Command::Eject).unwrap();
        prop_assert_eq!(rig.side_logs()[0].skipped, track != 0);
    }
}

/// What can happen while a pause is owed.
#[derive(Debug, Clone, Copy)]
enum Owing {
    Answered(Option<usize>),
    Read(usize),
    ReadFailed(usize),
    Eject,
    Drop(bool),
    Slept(u64),
    Deadline,
}

fn owing_ops() -> impl Strategy<Value = Vec<(u64, Owing)>> {
    let op = prop_oneof![
        prop::option::of(0_usize..6).prop_map(Owing::Answered),
        (0_usize..4).prop_map(Owing::Read),
        (0_usize..6).prop_map(Owing::ReadFailed),
        Just(Owing::Eject),
        any::<bool>().prop_map(Owing::Drop),
        (0_u64..=600).prop_map(Owing::Slept),
        Just(Owing::Deadline),
    ];
    prop::collection::vec((0_u64..=200, op), 1..=40)
}

proptest! {
    #[test]
    fn a_pause_is_only_asked_for_after_a_read_that_shows_that_side_playing_and_never_after_its_end(
        left_secs in 3_u64..=1_200,
        ops in owing_ops(),
    ) {
        let mut rig = Rig::loaded(two_sides());
        rig.drop_needle(None);
        rig.see(Observation::RequestReturned);
        rig.advance(mins(20).saturating_sub(secs(left_secs)));
        rig.send(Command::LiftNeedle).unwrap();
        // When side A would have ended.
        let mut ends_at = rig.now() + secs(left_secs);
        let mut owed = true;

        for (after, op) in ops {
            rig.advance(secs(after));
            let now = rig.now();
            match op {
                Owing::Answered(kind) => {
                    let result = kind.map_or(Ok(()), |index| Err(failure(index)));
                    prop_assert_eq!(rig.see(Observation::PauseReturned(result)), vec![]);
                }
                Owing::Read(shape) => {
                    let snapshot = match shape {
                        0 => Some(snap(0, 1_000, true)),
                        1 => Some(snap(1, 1_000, true)),
                        2 => Some(snap(2, 1_000, true)),
                        _ => Some(snap(0, 1_000, false)),
                    };
                    let due = rig.deck.owed_read_at().is_some();
                    let effects = rig.see(Observation::OwedRead(Ok(snapshot)));
                    if effects.contains(&Effect::Pause) {
                        prop_assert!(owed && due && shape < 2, "shape {}", shape);
                        prop_assert!(now < ends_at, "{:?} after {:?}", now, ends_at);
                    }
                }
                Owing::ReadFailed(index) => {
                    let effects = rig.see(Observation::OwedRead(Err(failure(index))));
                    prop_assert_eq!(effects, vec![]);
                }
                Owing::Eject => {
                    let playing = matches!(rig.deck.state(), State::Playing { .. });
                    let effects = rig.send(Command::Eject).unwrap();
                    prop_assert_eq!(effects.contains(&Effect::Pause), playing);
                }
                Owing::Drop(reaches) => {
                    if rig.deck.state() == (State::NeedleUp { side: 0 }) {
                        rig.drop_needle(None);
                        rig.see(if reaches {
                            Observation::RequestReturned
                        } else {
                            Observation::PlayFailed(PortErrorKind::Network)
                        });
                        owed &= !reaches;
                    }
                }
                Owing::Slept(by) => {
                    let effects = rig.see(Observation::Slept { uncounted: secs(by) });
                    prop_assert!(!effects.contains(&Effect::Pause));
                    ends_at = ends_at.saturating_sub(secs(by));
                }
                Owing::Deadline => {
                    let effects = rig.see(Observation::DeadlineReached);
                    prop_assert!(!effects.contains(&Effect::Pause));
                }
            }
            // Nothing is left planned after the side would have ended.
            if let Some(at) = rig.deck.owed_read_at() {
                prop_assert!(at < ends_at, "{:?} planned past {:?}", at, ends_at);
            }
            // A drop that reached the player starts a side again, and with it
            // another end to plan for.
            if !owed {
                break;
            }
        }
    }
}
