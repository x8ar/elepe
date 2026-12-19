//! Where the needle lands: the driver reads the player shortly after each
//! start and the turntable decides what the read means.

use std::time::Duration;

use elepe_core::ports::{DeviceVolume, PortErrorKind};
use elepe_core::turntable::{Command, State};

use super::sim::{Call, FOREIGN};
use super::{Bench, bench, elapse, ms, secs, short_record, side_uris};
use crate::runtime::PlayerVolume;

/// A record whose second track the player will not start from the side's URIs:
/// it starts the first one instead, until the track is primed.
fn stubborn_record() -> Bench {
    let bench = bench(short_record());
    bench.player.set_stubborn("spotify:track:1", 0);
    bench
}

/// Drops the needle on the second track of side A.
async fn drop_on_track_two(bench: &Bench) {
    bench.load().await;
    bench.send(Command::DropNeedle { track: Some(1) }).await;
}

fn play(bench: &Bench, offset: usize, position_ms: u32) -> Call {
    Call::Play {
        uris: side_uris(&bench.album, 0..2),
        offset,
        position_ms,
    }
}

fn prime(position_ms: u32) -> Call {
    Call::Prime {
        context_uri: "spotify:album:1".into(),
        track_uri: "spotify:track:1".into(),
        position_ms,
    }
}

/// What the player was asked, without the instants.
fn asked(bench: &Bench) -> Vec<Call> {
    bench
        .player
        .calls()
        .into_iter()
        .map(|(_, call)| call)
        .collect()
}

#[tokio::test(start_paused = true)]
async fn a_right_drop_plays_once_reads_once_at_300_ms_and_sends_nothing_else() {
    let bench = bench(short_record());
    bench.load().await;

    bench.drop_needle().await;
    elapse(secs(2)).await;

    assert_eq!(
        bench.player.calls(),
        [
            (
                ms(0),
                Call::Play {
                    uris: side_uris(&bench.album, 0..2),
                    offset: 0,
                    position_ms: 0,
                }
            ),
            (ms(300), Call::State),
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn a_right_resume_is_read_once_300_ms_after_the_resume() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(70_500)).await;
    bench.send(Command::LiftNeedle).await;
    elapse(secs(30)).await;

    bench.drop_needle().await;
    elapse(secs(2)).await;

    let resumed = ms(100_500);
    assert_eq!(bench.player.polls().last(), Some(&(resumed + ms(300))));
    assert_eq!(bench.player.plays().len(), 2);
    assert_eq!(bench.player.pauses(), [ms(70_500)]);
}

#[tokio::test(start_paused = true)]
async fn a_right_landing_leaves_the_poll_schedule_and_the_view_as_they_were() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    let announced = bench.events.views().len();

    elapse(secs(5)).await;

    assert_eq!(
        bench.events.views().len(),
        announced,
        "a right landing announces nothing"
    );
    elapse(secs(6)).await;
    assert_eq!(bench.player.polls(), [ms(300), secs(10)]);
}

#[tokio::test(start_paused = true)]
async fn stale_reads_that_clear_before_the_bound_are_read_again_and_nothing_is_sent() {
    let bench = bench(short_record());
    bench.player.set_stale_reads(ms(1_500));
    bench.load().await;

    bench.drop_needle().await;
    elapse(secs(5)).await;

    assert_eq!(
        bench.player.polls(),
        [ms(300), ms(550), ms(800), ms(1_050), ms(1_300), ms(1_550)],
        "reads every 250 ms until the first one that is right"
    );
    assert_eq!(bench.player.plays().len(), 1);
    assert_eq!(
        bench.player.primes(),
        [],
        "a stale read is not a wrong track"
    );
}

#[tokio::test(start_paused = true)]
async fn reads_that_stay_stale_stop_at_the_bound_and_the_normal_polls_take_over() {
    let bench = bench(short_record());
    bench.player.set_stale_reads(secs(2));
    bench.load().await;

    bench.drop_needle().await;
    elapse(secs(11)).await;

    assert_eq!(
        bench.player.polls(),
        [
            ms(300),
            ms(550),
            ms(800),
            ms(1_050),
            ms(1_300),
            ms(1_550),
            ms(1_800),
            secs(10),
        ],
        "the last landing read is at 1800 ms, the next poll is the one at 10 s"
    );
    assert_eq!(bench.player.plays().len(), 1);
    assert_eq!(
        bench.player.primes(),
        [],
        "a stale read is not a wrong track"
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(view.fault, None);
}

#[tokio::test(start_paused = true)]
async fn a_failed_landing_read_is_inconclusive_and_changes_nothing_the_polls_keep() {
    for kind in [
        PortErrorKind::QuotaExceeded,
        PortErrorKind::RateLimited {
            retry_after: Some(secs(45)),
        },
        PortErrorKind::Network,
    ] {
        let bench = bench(short_record());
        bench.player.fail_next_state(kind.clone());
        bench.load().await;

        bench.drop_needle().await;
        elapse(ms(400)).await;
        let view = bench.handle.view().await.expect("the driver runs");

        assert_eq!(view.fault, None, "{kind:?}");
        assert!(!view.polling_suspended, "{kind:?}");
        assert_eq!(view.volume, PlayerVolume::NotSeen, "{kind:?}");
        elapse(secs(11)).await;
        assert_eq!(
            bench.player.polls(),
            [ms(300), ms(550), secs(10)],
            "{kind:?}: read again, then the usual poll"
        );
        let view = bench.handle.view().await.expect("the driver runs");
        assert_eq!(
            view.volume,
            PlayerVolume::Device(DeviceVolume::Percent(50)),
            "{kind:?}: only a poll tells the volume"
        );
        assert_eq!(bench.player.plays().len(), 1, "{kind:?}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_slow_side_request_leaves_two_seconds_of_reads_after_it_returned() {
    let bench = bench(short_record());
    // The request takes 1.5 s, as the real ones took 1.2 to 1.7 s, and the
    // player shows the previous item for longer than that.
    bench.player.set_request_latency(ms(1_500));
    bench.player.set_stale_reads(secs(5));
    bench.load().await;

    bench.drop_needle().await;
    elapse(secs(12)).await;

    assert_eq!(
        bench.player.polls(),
        [
            ms(1_800),
            ms(2_050),
            ms(2_300),
            ms(2_550),
            ms(2_800),
            ms(3_050),
            ms(3_300),
            ms(11_500),
        ],
        "reads every 250 ms until 2 s after the request returned at 1.5 s, \
         then the poll that follows the return by 10 s"
    );
    assert_eq!(bench.player.plays().len(), 1);
    assert_eq!(bench.player.primes(), []);
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(view.fault, None);
}

// --- a wrong landing ---

#[tokio::test(start_paused = true)]
async fn a_stubborn_track_is_primed_at_300_ms_and_the_side_is_sent_again() {
    let bench = stubborn_record();
    drop_on_track_two(&bench).await;

    elapse(secs(2)).await;

    assert_eq!(
        bench.player.calls(),
        [
            (ms(0), play(&bench, 1, 0)),
            (ms(300), Call::State),
            (ms(300), prime(0)),
            (ms(600), Call::State),
            (ms(600), play(&bench, 1, 300)),
            (ms(900), Call::State),
        ],
        "Play, read, Prime, read, Play (where the primed track had got to), read"
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(
        view.position.map(|p| p.track),
        Some(1),
        "the track asked for"
    );
    assert_eq!(view.fault, None);
}

#[tokio::test(start_paused = true)]
async fn the_side_is_sent_again_no_sooner_than_300_ms_and_no_later_than_1500_ms_after_the_prime() {
    let bench = stubborn_record();
    drop_on_track_two(&bench).await;

    elapse(secs(3)).await;

    let primed = bench
        .player
        .times_of(|call| matches!(call, Call::Prime { .. }));
    let sent = bench
        .player
        .times_of(|call| matches!(call, Call::Play { .. }));
    let gap = sent[1].saturating_sub(primed[0]);
    assert!(
        gap >= ms(300) && gap <= ms(1_500),
        "the side was sent again {gap:?} after the prime"
    );
}

#[tokio::test(start_paused = true)]
async fn a_track_that_stays_stubborn_gets_one_prime_two_sends_and_then_nothing_more() {
    let bench = bench(short_record());
    bench.player.set_stubborn_forever("spotify:track:1", 0);
    drop_on_track_two(&bench).await;

    elapse(secs(8)).await;

    assert_eq!(
        asked(&bench),
        [
            play(&bench, 1, 0),
            Call::State,
            prime(0),
            Call::State,
            play(&bench, 1, 300),
            Call::State,
        ],
        "the second landing is read, found wrong again and accepted"
    );
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Playing { side: 0 });
    assert_eq!(
        view.fault, None,
        "an accepted failed correction is no fault"
    );
    assert!(bench.player.is_playing());
}

#[tokio::test(start_paused = true)]
async fn a_prime_that_fails_sends_nothing_again_and_shows_no_fault() {
    for kind in [
        PortErrorKind::Network,
        PortErrorKind::NoActiveDevice,
        PortErrorKind::PremiumRequired,
    ] {
        let bench = stubborn_record();
        bench.player.fail_next_prime(kind.clone());
        drop_on_track_two(&bench).await;

        elapse(secs(8)).await;

        assert_eq!(
            asked(&bench),
            [play(&bench, 1, 0), Call::State, prime(0)],
            "{kind:?}: no re-send and no further reads"
        );
        let view = bench.handle.view().await.expect("the driver runs");
        assert_eq!(view.state, State::Playing { side: 0 }, "{kind:?}");
        assert_eq!(view.fault, None, "{kind:?}");
    }
}

#[tokio::test(start_paused = true)]
async fn lifting_the_needle_while_priming_pauses_and_stops_the_correction() {
    let bench = stubborn_record();
    drop_on_track_two(&bench).await;
    elapse(ms(450)).await;

    let lifted = bench.send(Command::LiftNeedle).await;
    elapse(secs(5)).await;

    assert_eq!(lifted.state, State::NeedleUp { side: 0 });
    assert_eq!(
        asked(&bench),
        [play(&bench, 1, 0), Call::State, prime(0), Call::Pause],
        "no second Play and no read after the lift"
    );
    assert_eq!(bench.player.pauses(), [ms(450)]);
    // A resume sends the side's own URIs again, never the album.
    bench.drop_needle().await;
    let plays = bench.player.plays();
    assert_eq!(plays.len(), 2);
    assert_eq!(plays[1], play(&bench, 1, 450));
}

#[tokio::test(start_paused = true)]
async fn a_resume_on_a_stubborn_track_primes_and_sends_again_at_the_resume_position() {
    let bench = bench(short_record());
    bench.load().await;
    bench.drop_needle().await;
    elapse(ms(70_500)).await;
    bench.send(Command::LiftNeedle).await;
    bench.player.set_stubborn("spotify:track:1", 0);
    elapse(secs(30)).await;

    bench.drop_needle().await;
    elapse(secs(2)).await;

    let resumed: Vec<Call> = bench
        .player
        .calls()
        .into_iter()
        .filter(|(at, _)| *at >= ms(100_500))
        .map(|(_, call)| call)
        .collect();
    assert_eq!(
        resumed,
        [
            play(&bench, 1, 10_500),
            Call::State,
            prime(10_500),
            Call::State,
            play(&bench, 1, 10_800),
            Call::State,
        ],
        "the side continues from the 300 ms the primed track had played"
    );
}

#[tokio::test(start_paused = true)]
async fn after_a_correction_the_side_runs_out_by_itself_and_nothing_else_is_heard() {
    let bench = bench(short_record());
    bench.player.set_autoplay();
    bench.player.set_stubborn("spotify:track:0", 1);
    bench.load().await;

    bench.drop_needle().await;
    elapse(secs(130)).await;

    // The side was sent again at 600 ms, 300 ms into its first track, so it
    // ends two minutes less 300 ms after that: at 120.3 s.
    let end = ms(300) + secs(120);
    let pauses = bench.player.pauses();
    assert_eq!(pauses.len(), 1);
    assert!(
        pauses[0] >= end.saturating_sub(ms(1_500)) && pauses[0] <= end + ms(750),
        "paused at {:?}, the side ends at {end:?}",
        pauses[0]
    );
    let heard: Vec<(Duration, Option<String>)> = bench
        .player
        .served()
        .into_iter()
        .filter(|(at, _)| *at <= pauses[0])
        .collect();
    assert!(
        heard.len() > 3,
        "the landing reads and the polls before the pause"
    );
    assert!(
        heard
            .iter()
            .all(|(_, track)| track.as_deref() != Some(FOREIGN)),
        "other content was read before the pause: {heard:?}"
    );
    assert!(!bench.player.is_playing());
    let view = bench.handle.view().await.expect("the driver runs");
    assert_eq!(view.state, State::Runout { side: 0 });
    assert_eq!(view.fault, None);
}
