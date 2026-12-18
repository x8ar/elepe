//! Where the needle lands: the driver reads the player shortly after each
//! start and the turntable decides what the read means.

use elepe_core::ports::{DeviceVolume, PortErrorKind};
use elepe_core::turntable::{Command, State};

use super::sim::Call;
use super::{bench, elapse, ms, secs, short_record, side_uris};
use crate::runtime::PlayerVolume;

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
