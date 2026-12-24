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
