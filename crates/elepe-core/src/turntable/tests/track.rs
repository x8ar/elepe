//! The track shown: it moves on by the side's clock, without a read.

use proptest::prelude::*;

use super::*;
use crate::model::{Side, SidePlan};

/// Side A of the spec: the second track starts at 200 s, the third at 440 s
/// and the side ends at 620 s.
const SIDE_A: [u32; 3] = [200_000, 240_000, 180_000];

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

/// A rig whose record is one side with every track on it, however long: the
/// packing would split a longer list over two.
fn on_one_side(album: Album) -> Rig {
    let side = Side {
        label: 'A',
        tracks: 0..album.tracks.len(),
        duration_ms: album.tracks.iter().map(|t| u64::from(t.duration_ms)).sum(),
        blank: false,
    };
    let mut rig = Rig::new(album);
    let load = Command::Load {
        album: rig.album.clone(),
        plan: SidePlan { sides: vec![side] },
    };
    rig.send(load).unwrap();
    rig
}

/// Answers the first landing read with the track just asked for, 300 ms in.
fn land_right(rig: &mut Rig) {
    let track = shown(rig);
    let at = rig.deck.position(rig.now()).unwrap().track_ms + 300;
    let at = u32::try_from(at).unwrap();
    rig.land_after(ms(300), Some(snap(track, at, true)));
    assert!(!rig.deck.landing_pending());
}

/// The album dropped at instant zero, so that until something corrects the
/// clock it reads the same as the time, with the landing settled.
fn playing_album(album: Album) -> Rig {
    let mut rig = on_one_side(album);
    rig.drop_needle(None);
    land_right(&mut rig);
    rig
}

fn playing(durations: &[u32]) -> Rig {
    playing_album(album_ms(durations))
}

/// Lets time pass until the instant `at_ms` after the drop.
fn until(rig: &mut Rig, at_ms: u64) {
    let left = ms(at_ms).checked_sub(rig.now()).expect("a later instant");
    rig.advance(left);
}

fn shown(rig: &Rig) -> usize {
    rig.deck.position(rig.now()).unwrap().track
}

fn show(rig: &mut Rig) {
    let now = rig.now();
    rig.deck.show_track(now);
}

/// A poll that finds the player playing `track`, `progress_ms` into it.
fn read_at(rig: &mut Rig, track: usize, progress_ms: u32) {
    rig.see(Observation::Snapshot(Some(snap(track, progress_ms, true))));
}

// --- when the next track begins ---

#[test]
fn there_is_no_next_track_to_wait_for_unless_a_side_plays_on_past_it() {
    assert_eq!(Turntable::new().next_track_at(), None, "idle");

    let mut rig = on_one_side(album_ms(&SIDE_A));
    assert_eq!(rig.deck.next_track_at(), None, "cued");

    rig.drop_needle(None);
    assert!(rig.deck.landing_pending());
    assert_eq!(rig.deck.next_track_at(), None, "a landing is pending");

    land_right(&mut rig);
    rig.send(Command::LiftNeedle).unwrap();
    assert_eq!(rig.deck.next_track_at(), None, "needle up");

    let mut rig = playing(&SIDE_A);
    rig.run_while_playing();
    assert_eq!(rig.deck.next_track_at(), None, "runout");

    let mut rig = playing(&SIDE_A);
    until(&mut rig, 440_000);
    show(&mut rig);
    assert_eq!(rig.deck.next_track_at(), None, "the last track");
}

#[test]
fn the_next_track_is_due_at_its_start_by_the_clock_also_after_a_correction() {
    let mut rig = playing(&SIDE_A);
    assert_eq!(rig.deck.next_track_at(), Some(secs(200)));

    // The player is 10 s behind the clock: the start comes 10 s later.
    until(&mut rig, 100_000);
    read_at(&mut rig, 0, 90_000);

    assert_eq!(rig.deck.next_track_at(), Some(secs(210)));
}

// --- moving on ---

#[test]
fn the_track_shown_moves_on_exactly_at_the_start_of_the_next() {
    let mut rig = playing(&SIDE_A);

    until(&mut rig, 199_999);
    show(&mut rig);
    assert_eq!(shown(&rig), 0);

    until(&mut rig, 200_000);
    assert_eq!(shown(&rig), 0, "nothing moves it but show_track");
    show(&mut rig);
    let position = rig.deck.position(rig.now()).unwrap();
    assert_eq!((position.track, position.track_ms), (1, 0));
    assert_eq!(position.side_ms, 200_000);

    show(&mut rig);
    assert_eq!(shown(&rig), 1, "a second call changes nothing");
    assert_eq!(rig.deck.next_track_at(), Some(secs(440)));
}

#[test]
fn the_last_track_stays_past_the_end_of_the_side() {
    let mut rig = playing(&SIDE_A);

    until(&mut rig, 700_000);
    show(&mut rig);

    assert_eq!(shown(&rig), 2);
    assert_eq!(rig.deck.next_track_at(), None);
}

#[test]
fn a_sleep_over_two_starts_shows_the_third_track_and_never_the_second() {
    let mut rig = playing(&SIDE_A);
    until(&mut rig, 150_000);
    rig.see(Observation::Slept {
        uncounted: secs(300),
    });
    assert_eq!(shown(&rig), 0);

    show(&mut rig);

    assert_eq!(shown(&rig), 2);
    assert_eq!(rig.deck.next_track_at(), None);
}

#[test]
fn a_song_twice_on_a_side_is_shown_by_its_place() {
    let mut album = album_ms(&[200_000, 240_000, 180_000]);
    album.tracks[2].uri = album.tracks[0].uri.clone();
    let mut rig = playing_album(album);

    until(&mut rig, 440_000);
    show(&mut rig);

    assert_eq!(shown(&rig), 2);
}

#[test]
fn a_track_with_no_length_is_never_shown() {
    // In the middle of the side, at its front and at its end.
    let mut rig = playing(&[200_000, 0, 180_000]);
    assert_eq!(rig.deck.next_track_at(), Some(secs(200)));
    until(&mut rig, 200_000);
    show(&mut rig);
    assert_eq!(shown(&rig), 2);

    let rig = playing(&[0, 200_000, 180_000]);
    assert_eq!(shown(&rig), 1);

    let mut rig = playing(&[200_000, 180_000, 0]);
    until(&mut rig, 390_000);
    show(&mut rig);
    assert_eq!(shown(&rig), 1);
    assert_eq!(rig.deck.next_track_at(), None);
}

#[test]
fn a_lifted_needle_stays_on_its_track_over_a_start() {
    let mut rig = playing(&SIDE_A);
    until(&mut rig, 198_000);
    rig.send(Command::LiftNeedle).unwrap();

    rig.advance(secs(30));
    show(&mut rig);

    assert_eq!(shown(&rig), 0);
    assert_eq!(rig.deck.next_track_at(), None);
}

// --- a landing across a start ---

/// Side A resumed at 199 s, in the first track, with the landing pending.
fn resumed_near_the_start() -> Rig {
    let mut rig = playing(&SIDE_A);
    until(&mut rig, 199_000);
    rig.send(Command::LiftNeedle).unwrap();
    rig.drop_needle(None);
    assert!(rig.deck.landing_pending());
    rig
}

#[test]
fn a_landing_that_gives_up_past_a_start_lets_the_track_shown_catch_up() {
    let mut rig = resumed_near_the_start();
    rig.advance(secs(2));
    show(&mut rig);
    assert_eq!(shown(&rig), 0, "still checking");
    assert_eq!(rig.deck.next_track_at(), None);

    rig.land(None);
    assert!(!rig.deck.landing_pending());
    assert!(rig.deck.next_track_at().is_some_and(|at| at <= rig.now()));
    show(&mut rig);

    assert_eq!(shown(&rig), 1);
}

#[test]
fn a_landing_that_sends_the_side_again_shows_the_requested_track_all_along() {
    let mut rig = resumed_near_the_start();

    // The player is found in the second track: a wrong landing, so it is
    // primed and the side is sent again from the first.
    rig.land_after(ms(300), Some(snap(1, 0, true)));
    assert_eq!(shown(&rig), 0);
    rig.land_after(ms(300), Some(snap(0, 199_300, true)));
    assert_eq!(rig.play_requests(), 3);
    assert_eq!(shown(&rig), 0);
    rig.land_after(ms(300), Some(snap(0, 199_600, true)));
    assert!(!rig.deck.landing_pending());
    assert_eq!(shown(&rig), 0);

    // The clock started again 199.3 s into the side, at the second send.
    rig.advance(ms(400));
    show(&mut rig);
    assert_eq!(shown(&rig), 1);
}

// --- the hold ---

/// The track, the offset into it and the offset into the side.
fn place(rig: &Rig) -> (usize, u64, u64) {
    let position = rig.deck.position(rig.now()).unwrap();
    (position.track, position.track_ms, position.side_ms)
}

/// Side A with the second track shown and the clock at `clock_ms`, past its
/// start at 200 s.
fn in_the_second_track(clock_ms: u64) -> Rig {
    let mut rig = playing(&SIDE_A);
    until(&mut rig, clock_ms);
    show(&mut rig);
    assert_eq!(shown(&rig), 1);
    rig
}

/// The second track shown after a read that put the clock 1 s back, before its
/// start.
fn held() -> Rig {
    let mut rig = in_the_second_track(200_500);
    read_at(&mut rig, 0, 199_500);
    rig
}

#[test]
fn a_correction_of_up_to_three_seconds_does_not_bring_the_earlier_track_back() {
    for (clock_ms, read_ms) in [(200_500, 199_500), (202_000, 199_000)] {
        let mut rig = in_the_second_track(clock_ms);

        read_at(&mut rig, 0, read_ms);

        // The clock is corrected as ever, and the title stays.
        let read_ms = u64::from(read_ms);
        assert_eq!(place(&rig), (1, 0, read_ms), "from {clock_ms}");

        // When the clock gets back to the start there is nothing to do.
        rig.advance(ms(200_000 - read_ms));
        assert_eq!(place(&rig), (1, 0, 200_000));
        assert_eq!(rig.deck.next_track_at(), Some(rig.now() + secs(240)));
    }
}

#[test]
fn each_of_two_reads_behind_is_judged_on_its_own() {
    let mut rig = in_the_second_track(201_000);

    read_at(&mut rig, 0, 199_000);
    rig.advance(ms(500));
    read_at(&mut rig, 0, 197_500);

    assert_eq!(place(&rig), (1, 0, 197_500));
}

#[test]
fn a_late_answer_from_before_the_start_does_not_bring_the_earlier_track_back() {
    // The answer describes the instant at 199 s, when the clock was at 199 s:
    // it is a little behind that, and then a little ahead of it.
    for read_ms in [198_500, 199_400] {
        let mut rig = in_the_second_track(201_000);
        let answer = Observation::Snapshot(Some(snap(0, read_ms, true)));

        rig.deck.observe(answer, secs(199));

        let side_ms = u64::from(read_ms) + 2_000;
        assert_eq!(place(&rig), (1, side_ms - 200_000, side_ms), "{read_ms}");
    }
}

#[test]
fn a_correction_of_more_than_three_seconds_is_followed_at_once() {
    for (clock_ms, read_ms) in [(202_000, 198_999), (205_000, 195_000)] {
        let mut rig = in_the_second_track(clock_ms);

        read_at(&mut rig, 0, read_ms);

        let read_ms = u64::from(read_ms);
        assert_eq!(place(&rig), (0, read_ms, read_ms), "from {clock_ms}");
        rig.advance(ms(200_000 - read_ms));
        show(&mut rig);
        assert_eq!(shown(&rig), 1, "on again at the start");
    }
}

#[test]
fn a_read_in_a_later_track_is_followed_at_once() {
    // Back to the second track after a hold, and a skip made in Spotify.
    let mut rig = held();
    rig.advance(secs(1));
    read_at(&mut rig, 1, 500);
    assert_eq!(place(&rig), (1, 500, 200_500));

    let mut rig = playing(&SIDE_A);
    until(&mut rig, 100_000);
    read_at(&mut rig, 2, 10_000);
    assert_eq!(place(&rig), (2, 10_000, 450_000));
}

#[test]
fn a_lift_ends_the_hold_and_a_resume_asks_for_the_true_place() {
    let mut rig = held();

    rig.send(Command::LiftNeedle).unwrap();
    assert_eq!(place(&rig), (0, 199_500, 199_500));

    let effects = rig.drop_needle(None);
    assert!(
        matches!(
            effects[0],
            Effect::PlaySide {
                offset: 0,
                position_ms: 199_500,
                ..
            }
        ),
        "{effects:?}"
    );
}

#[test]
fn an_eject_and_a_runout_end_the_hold() {
    let mut rig = held();
    rig.send(Command::Eject).unwrap();
    assert_eq!(rig.deck.position(rig.now()), None);

    // Spotify carries on with something else, which ends the side.
    let mut rig = held();
    let elsewhere = snap(9, 0, true);
    rig.see(Observation::Snapshot(Some(elsewhere)));
    assert_eq!(rig.deck.state(), State::Runout { side: 0 });
    assert_eq!(shown(&rig), 0);
}

#[test]
fn a_pause_made_in_spotify_shows_the_track_where_the_needle_really_is() {
    // Read during a hold, and read after the title moved on by the clock alone.
    for (mut rig, paused_at) in [(held(), 199_500), (in_the_second_track(201_000), 190_000)] {
        rig.see(Observation::Snapshot(Some(snap(0, paused_at, false))));

        assert_eq!(rig.deck.state(), State::NeedleUp { side: 0 });
        let paused_at = u64::from(paused_at);
        assert_eq!(place(&rig), (0, paused_at, paused_at));
    }
}

// --- any side ---

fn sides() -> impl Strategy<Value = Vec<u32>> {
    let track = prop_oneof![1 => Just(0_u32), 4 => 1_u32..=300_000];
    prop::collection::vec(track, 1..=8)
        .prop_filter("something to play", |side| side.iter().any(|&d| d > 0))
}

proptest! {
    #[test]
    fn with_no_reads_the_track_shown_is_the_one_at_the_clock(
        durations in sides(),
        steps in prop::collection::vec(0_u64..=400_000, 1..=12),
    ) {
        let mut rig = playing(&durations);
        let length: u64 = durations.iter().map(|&d| u64::from(d)).sum();
        let mut before = shown(&rig);
        for step in steps {
            rig.advance(ms(step));
            show(&mut rig);

            // Nothing corrects the clock, so it reads as the time.
            let clock = u64::try_from(rig.now().as_millis()).unwrap().min(length - 1);
            let mut start = 0;
            let mut at_clock = 0;
            for (track, &duration) in durations.iter().enumerate() {
                if duration > 0 && start <= clock {
                    at_clock = track;
                }
                start += u64::from(duration);
            }
            let track = shown(&rig);
            prop_assert_eq!(track, at_clock);
            prop_assert!(durations[track] > 0);
            prop_assert!(track >= before);
            prop_assert!(rig.deck.next_track_at().is_none_or(|at| at > rig.now()));
            before = track;
        }
    }
}
