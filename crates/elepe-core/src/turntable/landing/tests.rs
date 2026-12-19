//! The landing verdict and the staged schedule, on fake instants.

use super::*;
use crate::model::Track;
use crate::ports::DeviceVolume;

fn track(uri: &str) -> Track {
    Track {
        uri: uri.into(),
        title: uri.into(),
        duration_ms: 200_000,
        disc_number: None,
    }
}

/// A side of six distinct tracks: `spotify:track:0` to `spotify:track:5`.
fn side() -> SideLayout {
    let tracks: Vec<Track> = (0..6)
        .map(|n| track(&format!("spotify:track:{n}")))
        .collect();
    SideLayout::new('A', &tracks)
}

fn snapshot(uri: Option<&str>, is_playing: bool) -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing,
        track_uri: uri.map(str::to_owned),
        progress_ms: 1_000,
        volume: DeviceVolume::Unsupported,
    }
}

fn playing(n: usize) -> PlaybackSnapshot {
    snapshot(Some(&format!("spotify:track:{n}")), true)
}

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

// --- the verdict ---

#[test]
fn the_requested_track_playing_is_right() {
    assert_eq!(landed_on(&side(), 5, Some(&playing(5))), Verdict::Right);
    assert_eq!(landed_on(&side(), 0, Some(&playing(0))), Verdict::Right);
}

#[test]
fn another_track_of_the_side_playing_is_wrong_and_says_which() {
    assert_eq!(
        landed_on(&side(), 5, Some(&playing(0))),
        Verdict::Wrong { found: 0 }
    );
    assert_eq!(
        landed_on(&side(), 0, Some(&playing(4))),
        Verdict::Wrong { found: 4 }
    );
}

#[test]
fn a_paused_track_of_the_side_is_inconclusive() {
    let paused_right = snapshot(Some("spotify:track:5"), false);
    let paused_other = snapshot(Some("spotify:track:0"), false);
    assert_eq!(
        landed_on(&side(), 5, Some(&paused_right)),
        Verdict::Inconclusive
    );
    assert_eq!(
        landed_on(&side(), 5, Some(&paused_other)),
        Verdict::Inconclusive
    );
}

#[test]
fn no_snapshot_is_inconclusive() {
    assert_eq!(landed_on(&side(), 5, None), Verdict::Inconclusive);
}

#[test]
fn a_snapshot_with_no_track_is_inconclusive() {
    assert_eq!(
        landed_on(&side(), 5, Some(&snapshot(None, true))),
        Verdict::Inconclusive
    );
}

#[test]
fn a_track_that_is_not_on_the_side_is_a_stale_read_and_inconclusive() {
    let stale = snapshot(Some("spotify:track:before-the-drop"), true);
    assert_eq!(landed_on(&side(), 5, Some(&stale)), Verdict::Inconclusive);
}

#[test]
fn a_uri_that_appears_twice_on_the_side_is_right_at_either_position() {
    let tracks: Vec<Track> = ["a", "b", "c", "a"]
        .iter()
        .map(|n| track(&format!("spotify:track:{n}")))
        .collect();
    let layout = SideLayout::new('A', &tracks);
    let a = snapshot(Some("spotify:track:a"), true);

    assert_eq!(landed_on(&layout, 0, Some(&a)), Verdict::Right);
    assert_eq!(landed_on(&layout, 3, Some(&a)), Verdict::Right);
    // Another track asked for: the repeated one is found where it is nearest.
    assert_eq!(landed_on(&layout, 2, Some(&a)), Verdict::Wrong { found: 3 });
}

#[test]
fn a_requested_track_the_side_lacks_can_never_be_judged() {
    assert_eq!(
        landed_on(&side(), 6, Some(&playing(0))),
        Verdict::Inconclusive
    );
}

// --- the schedule ---

/// The instant of the request that started the side in these tests.
const DROP: Duration = Duration::from_secs(10);

fn landing() -> Landing {
    Landing::new(5, 0, DROP)
}

/// A landing whose first read was wrong at `at`, so the prime went out then.
fn priming_since(at: Duration) -> Landing {
    let mut landing = landing();
    assert_eq!(
        landing.step(Verdict::Wrong { found: 0 }, at),
        Step::Prime,
        "the setup must reach Priming"
    );
    landing
}

/// A landing that was primed at `prime` and re-sent at `resend`.
fn verifying_since(prime: Duration, resend: Duration) -> Landing {
    let mut landing = priming_since(prime);
    assert_eq!(
        landing.step(Verdict::Right, resend),
        Step::Resend,
        "the setup must reach Verifying"
    );
    landing
}

#[test]
fn the_schedule_constants_are_the_designed_ones() {
    assert_eq!(FIRST_READ, ms(300));
    assert_eq!(REREAD, ms(250));
    assert_eq!(GIVE_UP, ms(2_000));
    assert_eq!(PRIME_FIRST_READ, ms(300));
    assert_eq!(RESEND_BY, ms(1_500));
}

#[test]
fn a_landing_remembers_the_track_and_position_it_was_armed_for() {
    let landing = Landing::new(3, 50_000, DROP);
    assert_eq!(landing.track(), 3);
    assert_eq!(landing.position_ms(), 50_000);
}

// Checking

#[test]
fn checking_a_right_read_settles() {
    assert_eq!(
        landing().step(Verdict::Right, DROP + FIRST_READ),
        Step::Settled
    );
}

#[test]
fn checking_a_wrong_read_primes() {
    assert_eq!(
        landing().step(Verdict::Wrong { found: 0 }, DROP + FIRST_READ),
        Step::Prime
    );
}

#[test]
fn checking_an_inconclusive_read_reads_again_until_the_give_up_bound() {
    let mut landing = landing();
    assert_eq!(
        landing.step(Verdict::Inconclusive, DROP + FIRST_READ),
        Step::ReadAgain(REREAD)
    );
    // Still Checking: a later wrong read primes.
    assert_eq!(
        landing.step(Verdict::Wrong { found: 1 }, DROP + ms(550)),
        Step::Prime
    );
}

#[test]
fn checking_gives_up_exactly_when_another_read_would_not_fit_before_two_seconds() {
    // now + REREAD < since + GIVE_UP: 1749 + 250 = 1999 < 2000 reads again.
    assert_eq!(
        landing().step(Verdict::Inconclusive, DROP + ms(1_749)),
        Step::ReadAgain(REREAD)
    );
    // 1750 + 250 = 2000 is not less than 2000: give up.
    assert_eq!(
        landing().step(Verdict::Inconclusive, DROP + ms(1_750)),
        Step::Settled
    );
}

#[test]
fn checking_reads_stale_items_every_250_ms_then_gives_up_at_1800() {
    let mut landing = landing();
    let mut reads = Vec::new();
    let mut at = FIRST_READ;
    loop {
        let step = landing.step(Verdict::Inconclusive, DROP + at);
        reads.push((at, step));
        match step {
            Step::ReadAgain(after) => at += after,
            _ => break,
        }
    }
    let instants: Vec<u128> = reads.iter().map(|(at, _)| at.as_millis()).collect();
    assert_eq!(instants, [300, 550, 800, 1_050, 1_300, 1_550, 1_800]);
    assert_eq!(reads.last().map(|(_, step)| *step), Some(Step::Settled));
}

// Priming

#[test]
fn priming_a_right_read_sends_the_side_again() {
    let prime = DROP + FIRST_READ;
    assert_eq!(
        priming_since(prime).step(Verdict::Right, prime + PRIME_FIRST_READ),
        Step::Resend
    );
}

#[test]
fn priming_a_wrong_or_inconclusive_read_reads_again_while_there_is_time() {
    let prime = DROP + FIRST_READ;
    for verdict in [Verdict::Wrong { found: 0 }, Verdict::Inconclusive] {
        assert_eq!(
            priming_since(prime).step(verdict, prime + PRIME_FIRST_READ),
            Step::ReadAgain(REREAD),
            "{verdict:?}"
        );
    }
}

#[test]
fn priming_sends_the_side_again_when_another_read_would_not_fit_before_the_bound() {
    let prime = DROP + FIRST_READ;
    for verdict in [Verdict::Wrong { found: 0 }, Verdict::Inconclusive] {
        // 1249 + 250 = 1499 < 1500 reads again.
        assert_eq!(
            priming_since(prime).step(verdict, prime + ms(1_249)),
            Step::ReadAgain(REREAD),
            "{verdict:?}"
        );
        // 1250 + 250 = 1500 is not less than 1500: send the side again.
        assert_eq!(
            priming_since(prime).step(verdict, prime + ms(1_250)),
            Step::Resend,
            "{verdict:?}"
        );
    }
}

#[test]
fn the_priming_bound_is_measured_from_the_prime_not_from_the_drop() {
    // Primed late, 1.8 s after the drop: the bound is 1.5 s after the prime,
    // so a read 1249 ms later still reads again and 1250 ms later sends.
    let prime = DROP + ms(1_800);
    assert_eq!(
        priming_since(prime).step(Verdict::Inconclusive, prime + ms(1_249)),
        Step::ReadAgain(REREAD)
    );
    assert_eq!(
        priming_since(prime).step(Verdict::Inconclusive, prime + ms(1_250)),
        Step::Resend
    );
}

// Verifying

#[test]
fn verifying_a_right_read_settles() {
    let resend = DROP + ms(600);
    assert_eq!(
        verifying_since(DROP + FIRST_READ, resend).step(Verdict::Right, resend + FIRST_READ),
        Step::Settled
    );
}

#[test]
fn verifying_a_wrong_read_is_accepted_and_names_the_track_found() {
    let resend = DROP + ms(600);
    assert_eq!(
        verifying_since(DROP + FIRST_READ, resend)
            .step(Verdict::Wrong { found: 2 }, resend + FIRST_READ),
        Step::Accept { found: 2 }
    );
}

#[test]
fn verifying_an_inconclusive_read_reads_again_then_settles_counting_from_the_resend() {
    let resend = DROP + ms(600);
    // The bound counts from the re-send, not from the drop or the prime.
    assert_eq!(
        verifying_since(DROP + FIRST_READ, resend).step(Verdict::Inconclusive, resend + ms(1_749)),
        Step::ReadAgain(REREAD)
    );
    assert_eq!(
        verifying_since(DROP + FIRST_READ, resend).step(Verdict::Inconclusive, resend + ms(1_750)),
        Step::Settled
    );
}

#[test]
fn nothing_after_a_resend_primes_or_sends_again() {
    let resend = DROP + ms(600);
    let verdicts = [
        Verdict::Right,
        Verdict::Wrong { found: 0 },
        Verdict::Wrong { found: 4 },
        Verdict::Inconclusive,
    ];
    let mut probed = 0;
    for verdict in verdicts {
        for after in [0, 300, 1_000, 1_749, 1_750, 5_000] {
            let step = verifying_since(DROP + FIRST_READ, resend).step(verdict, resend + ms(after));
            assert!(
                !matches!(step, Step::Prime | Step::Resend),
                "{verdict:?} at +{after} ms gave {step:?}"
            );
            probed += 1;
        }
    }
    assert_eq!(probed, 24);
}

// Holding the polls

#[test]
fn polls_are_held_only_while_priming_and_only_until_the_bound() {
    let prime = DROP + FIRST_READ;
    let priming = priming_since(prime);

    assert!(priming.holds_polls(prime));
    assert!(priming.holds_polls(prime + ms(1_499)));
    assert!(!priming.holds_polls(prime + ms(1_500)));
    assert!(!priming.holds_polls(prime + ms(9_000)));
}

#[test]
fn polls_are_not_held_while_checking_or_verifying() {
    let fresh = landing();
    assert!(!fresh.holds_polls(DROP));
    assert!(!fresh.holds_polls(DROP + FIRST_READ));

    let resend = DROP + ms(600);
    let verifying = verifying_since(DROP + FIRST_READ, resend);
    assert!(!verifying.holds_polls(resend));
    assert!(!verifying.holds_polls(resend + ms(100)));
}

#[test]
fn the_hold_follows_the_latest_prime_and_ends_with_the_priming() {
    // Held right after the prime, even though the drop is long past.
    let prime = DROP + ms(1_800);
    let mut landing = priming_since(prime);
    assert!(landing.holds_polls(prime + ms(100)));

    // The re-send ends the priming, and with it the hold.
    assert_eq!(landing.step(Verdict::Right, prime + ms(400)), Step::Resend);
    assert!(!landing.holds_polls(prime + ms(400)));
}

// Counting from the return of the request

/// A landing whose side request, sent at `DROP`, returned at `returned`.
fn checking_returned(returned: Duration) -> Landing {
    let mut landing = landing();
    landing.request_returned(returned);
    landing
}

#[test]
fn checking_counts_the_give_up_bound_from_when_the_request_returned() {
    // The request took 1.5 s to come back. The bound is two seconds after
    // that, so reads go on long after the 2 s that count from the request.
    let returned = DROP + ms(1_500);

    assert_eq!(
        checking_returned(returned).step(Verdict::Inconclusive, returned + FIRST_READ),
        Step::ReadAgain(REREAD)
    );
    // The same boundary as before, counted from the return: 1749 + 250 < 2000.
    assert_eq!(
        checking_returned(returned).step(Verdict::Inconclusive, returned + ms(1_749)),
        Step::ReadAgain(REREAD)
    );
    assert_eq!(
        checking_returned(returned).step(Verdict::Inconclusive, returned + ms(1_750)),
        Step::Settled
    );
}

#[test]
fn a_request_that_returned_at_once_changes_nothing() {
    assert_eq!(
        checking_returned(DROP).step(Verdict::Inconclusive, DROP + ms(1_749)),
        Step::ReadAgain(REREAD)
    );
    assert_eq!(
        checking_returned(DROP).step(Verdict::Inconclusive, DROP + ms(1_750)),
        Step::Settled
    );
}

#[test]
fn priming_counts_the_resend_bound_and_the_hold_from_when_the_prime_returned() {
    let prime = DROP + FIRST_READ;
    // The priming request took 1.2 s to come back.
    let returned = prime + ms(1_200);
    let primed = || {
        let mut landing = priming_since(prime);
        landing.request_returned(returned);
        landing
    };

    for verdict in [Verdict::Wrong { found: 0 }, Verdict::Inconclusive] {
        assert_eq!(
            primed().step(verdict, returned + ms(1_249)),
            Step::ReadAgain(REREAD),
            "{verdict:?}"
        );
        assert_eq!(
            primed().step(verdict, returned + ms(1_250)),
            Step::Resend,
            "{verdict:?}"
        );
    }
    assert!(primed().holds_polls(returned + ms(1_499)));
    assert!(!primed().holds_polls(returned + ms(1_500)));
}

#[test]
fn verifying_counts_the_give_up_bound_from_when_the_second_send_returned() {
    let resend = DROP + ms(600);
    let returned = resend + ms(1_200);
    let verifying = || {
        let mut landing = verifying_since(DROP + FIRST_READ, resend);
        landing.request_returned(returned);
        landing
    };

    assert_eq!(
        verifying().step(Verdict::Inconclusive, returned + ms(1_749)),
        Step::ReadAgain(REREAD)
    );
    assert_eq!(
        verifying().step(Verdict::Inconclusive, returned + ms(1_750)),
        Step::Settled
    );
}

// Where the side is sent again

#[test]
fn the_resend_continues_from_the_latest_right_read_and_the_time_since() {
    let prime = DROP + FIRST_READ;
    let mut landing = priming_since(prime);

    landing.note_progress(902, prime + ms(300));
    assert_eq!(landing.resend_position_ms(prime + ms(300)), 902);
    assert_eq!(
        landing.resend_position_ms(prime + ms(450)),
        1_052,
        "plus the time since the read"
    );

    // A later right read replaces the earlier one.
    landing.note_progress(1_175, prime + ms(550));
    assert_eq!(landing.resend_position_ms(prime + ms(550)), 1_175);
}

#[test]
fn a_resume_continues_from_the_read_not_from_the_position_it_resumed_at() {
    let mut landing = Landing::new(3, 50_000, DROP);
    landing.note_progress(50_900, DROP + ms(600));
    assert_eq!(landing.resend_position_ms(DROP + ms(600)), 50_900);
}

#[test]
fn without_a_right_read_the_resend_keeps_the_position_of_the_drop() {
    let drop = Landing::new(5, 0, DROP);
    assert_eq!(drop.resend_position_ms(DROP + ms(1_500)), 0);

    let resume = Landing::new(3, 50_000, DROP);
    assert_eq!(resume.resend_position_ms(DROP + ms(1_500)), 50_000);
}

#[test]
fn a_continued_position_never_wraps() {
    let mut landing = Landing::new(5, 0, DROP);
    landing.note_progress(u32::MAX - 10, DROP);
    assert_eq!(
        landing.resend_position_ms(DROP + Duration::from_secs(1)),
        u32::MAX
    );
}
