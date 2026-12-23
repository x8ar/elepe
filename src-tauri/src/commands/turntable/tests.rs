//! The turntable use cases against a real driver and a scripted device: no
//! network, database or Tauri runtime. Time is paused, so nothing waits.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::{Album, Track};
use elepe_core::ports::{
    DeviceVolume, LibraryPort, Page, PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind,
    PortResult, SavedAlbum, ShelfRepo,
};
use elepe_core::testing::{FakeLibrary, FakePlayback, InMemoryShelf, PlaybackCall};
use elepe_core::turntable::{Fault, Position, State, Unpaused};
use serde_json::{Value, json};
use tokio::time::{Instant, sleep};

use super::{FaultCode, Phase, TurntableService, TurntableSnapshot, load_checked, snapshot_from};
use crate::album_check::AlbumCheck;
use crate::commands::error::ErrorCode;
use crate::commands::volume::VolumeView;
use crate::runtime::{Event, EventSink, PlayerVolume, RuntimeClock, TurntableView, driver};

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

fn track(n: u32, minutes: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms: minutes * 60_000,
        disc_number: None,
    }
}

fn album(id: &str, tracks: Vec<Track>) -> Album {
    Album {
        id: id.into(),
        uri: format!("spotify:album:{id}"),
        title: format!("Record {id}"),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks,
    }
}

/// Four ten-minute tracks: side A holds tracks 1 and 2, side B tracks 3 and 4.
fn lp() -> Album {
    album(
        "lp",
        vec![track(1, 10), track(2, 10), track(3, 10), track(4, 10)],
    )
}

fn uris(numbers: &[u32]) -> Vec<String> {
    numbers
        .iter()
        .map(|n| format!("spotify:track:{n}"))
        .collect()
}

/// The player was never asked for anything.
fn assert_untouched(device: &FakePlayback) {
    assert!(
        device.calls().is_empty(),
        "the player was asked for something: {:?}",
        device.calls()
    );
}

struct Rig {
    service: TurntableService,
    device: Arc<FakePlayback>,
    repo: Arc<InMemoryShelf>,
}

async fn rig(albums: Vec<Album>) -> Rig {
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&albums).await.unwrap();
    let device = Arc::new(FakePlayback::new());
    let (handle, task) = driver(
        device.clone(),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tokio::spawn(task.run());
    Rig {
        service: TurntableService::new(handle, repo.clone()),
        device,
        repo,
    }
}

async fn loaded() -> Rig {
    let rig = rig(vec![lp()]).await;
    rig.service.load("lp").await.unwrap();
    rig
}

// --- the snapshot ---

fn view(state: State, fault: Option<Fault>, position: Option<Position>) -> TurntableView {
    TurntableView {
        state,
        album_id: Some("lp".into()),
        position,
        fault,
        has_next_side: true,
        polling_suspended: false,
        volume: PlayerVolume::NotSeen,
        unpaused: None,
    }
}

#[test]
fn an_empty_platter_is_idle_with_nothing_else_to_show() {
    let empty = TurntableView {
        state: State::Idle,
        album_id: None,
        position: None,
        fault: None,
        has_next_side: false,
        polling_suspended: false,
        volume: PlayerVolume::NotSeen,
        unpaused: None,
    };

    assert_eq!(
        snapshot_from(&empty),
        TurntableSnapshot {
            phase: Phase::Idle,
            album_id: None,
            side: None,
            track: None,
            track_ms: None,
            side_ms: None,
            fault: None,
            has_next_side: false,
            polling_suspended: false,
            volume: None,
        }
    );
}

#[test]
fn a_playing_side_reports_where_the_needle_is() {
    let position = Position {
        side: 1,
        track: 2,
        track_ms: 1_234,
        side_ms: 5_678,
    };

    let snapshot = snapshot_from(&view(State::Playing { side: 1 }, None, Some(position)));

    assert_eq!(
        snapshot,
        TurntableSnapshot {
            phase: Phase::Playing,
            album_id: Some("lp".into()),
            side: Some(1),
            track: Some(2),
            track_ms: Some(1_234),
            side_ms: Some(5_678),
            fault: None,
            has_next_side: true,
            polling_suspended: false,
            volume: None,
        }
    );
}

#[test]
fn every_state_has_its_own_phase_and_side() {
    let cases = [
        (State::Idle, Phase::Idle, None),
        (State::Cued { side: 0 }, Phase::Cued, Some(0)),
        (State::Playing { side: 1 }, Phase::Playing, Some(1)),
        (State::NeedleUp { side: 1 }, Phase::NeedleUp, Some(1)),
        (State::Runout { side: 2 }, Phase::Runout, Some(2)),
    ];
    for (state, phase, side) in cases {
        let snapshot = snapshot_from(&view(state, None, None));

        assert_eq!((snapshot.phase, snapshot.side), (phase, side), "{state:?}");
    }
}

#[test]
fn every_fault_has_its_own_code() {
    let cases = [
        (Fault::NoDevice, FaultCode::NoDevice),
        (Fault::PremiumRequired, FaultCode::PremiumRequired),
        (Fault::Unauthorized, FaultCode::LoggedOut),
        (Fault::RateLimited, FaultCode::RateLimited),
        (Fault::QuotaExceeded, FaultCode::QuotaExceeded),
        (Fault::Unreachable, FaultCode::Unreachable),
        (Fault::VolumeUnsupported, FaultCode::Unexpected),
        (Fault::Unexpected, FaultCode::Unexpected),
    ];
    for (fault, code) in cases {
        let snapshot = snapshot_from(&view(State::NeedleUp { side: 0 }, Some(fault), None));

        assert_eq!(snapshot.fault, Some(code), "{fault:?}");
    }
}

/// The two things to say of a pause that did not arrive, and their codes.
const UNPAUSED: [(Unpaused, FaultCode, &str); 2] = [
    (
        Unpaused::WillRetry,
        FaultCode::PauseWillRetry,
        "pause_will_retry",
    ),
    (Unpaused::GivenUp, FaultCode::PauseGivenUp, "pause_given_up"),
];

#[test]
fn a_pause_that_did_not_arrive_has_its_own_code_with_a_record_on_or_not() {
    for (unpaused, code, name) in UNPAUSED {
        for state in [State::NeedleUp { side: 0 }, State::Idle] {
            let snapshot = snapshot_from(&TurntableView {
                unpaused: Some(unpaused),
                ..view(state, None, None)
            });

            assert_eq!(snapshot.fault, Some(code), "{unpaused:?} {state:?}");
            assert_eq!(serde_json::to_value(snapshot).unwrap()["fault"], name);
        }
    }
}

#[test]
fn a_fault_of_the_listeners_own_command_wins_over_the_owed_pause() {
    for (unpaused, ..) in UNPAUSED {
        let snapshot = snapshot_from(&TurntableView {
            unpaused: Some(unpaused),
            ..view(State::NeedleUp { side: 0 }, Some(Fault::RateLimited), None)
        });

        assert_eq!(snapshot.fault, Some(FaultCode::RateLimited), "{unpaused:?}");
    }
}

#[test]
fn the_snapshot_carries_the_volume_the_driver_saw() {
    let with = |volume| TurntableView {
        volume,
        ..view(State::Playing { side: 0 }, None, None)
    };

    assert_eq!(
        snapshot_from(&with(PlayerVolume::NoDevice)).volume,
        Some(VolumeView::NoDevice)
    );
    assert_eq!(
        snapshot_from(&with(PlayerVolume::Device(DeviceVolume::Unsupported))).volume,
        Some(VolumeView::Unsupported)
    );
    assert_eq!(
        snapshot_from(&with(PlayerVolume::Device(DeviceVolume::Percent(40)))).volume,
        Some(VolumeView::Level { percent: 40 })
    );
}

#[test]
fn the_snapshot_volume_is_null_until_a_poll_sees_the_player() {
    let not_seen = TurntableView {
        volume: PlayerVolume::NotSeen,
        ..view(State::Cued { side: 0 }, None, None)
    };

    let snapshot = snapshot_from(&not_seen);

    assert_eq!(snapshot.volume, None);
    assert_eq!(
        serde_json::to_value(snapshot).unwrap()["volume"],
        Value::Null
    );
}

#[tokio::test(start_paused = true)]
async fn a_poll_brings_the_volume_to_the_turntable_snapshot() {
    let rig = loaded().await;
    rig.device.push_state(Ok(Some(PlaybackSnapshot {
        is_playing: true,
        track_uri: Some("spotify:track:1".into()),
        progress_ms: 10_000,
        volume: DeviceVolume::Percent(65),
    })));
    rig.service.drop_needle().await.unwrap();
    assert_eq!(
        rig.service.state().await.unwrap().volume,
        None,
        "nothing has been polled yet"
    );

    tokio::time::sleep(Duration::from_secs(31)).await;

    assert_eq!(
        rig.service.state().await.unwrap().volume,
        Some(VolumeView::Level { percent: 65 })
    );
}

#[tokio::test(start_paused = true)]
async fn a_poll_that_finds_no_player_still_reports_no_device() {
    let rig = loaded().await;
    rig.device.push_state(Ok(None));
    rig.service.drop_needle().await.unwrap();

    tokio::time::sleep(Duration::from_secs(31)).await;

    assert_eq!(
        rig.service.state().await.unwrap().volume,
        Some(VolumeView::NoDevice)
    );
}

#[test]
fn a_position_too_long_for_the_wire_saturates_instead_of_wrapping() {
    let position = Position {
        side: 0,
        track: 0,
        track_ms: 5_000_000_000,
        side_ms: 5_000_000_001,
    };

    let snapshot = snapshot_from(&view(State::Playing { side: 0 }, None, Some(position)));

    assert_eq!(
        (snapshot.track_ms, snapshot.side_ms),
        (Some(u32::MAX), Some(u32::MAX))
    );
}

#[test]
fn the_wire_shape_has_exactly_these_fields_and_names_its_values() {
    let snapshot = snapshot_from(&view(
        State::NeedleUp { side: 0 },
        Some(Fault::NoDevice),
        None,
    ));

    let wire: Value = serde_json::to_value(snapshot).unwrap();

    assert_eq!(
        wire,
        json!({
            "phase": "needle_up",
            "album_id": "lp",
            "side": 0,
            "track": null,
            "track_ms": null,
            "side_ms": null,
            "fault": "no_device",
            "has_next_side": true,
            "polling_suspended": false,
            "volume": null
        })
    );
}

// --- the use cases ---

#[tokio::test(start_paused = true)]
async fn a_fresh_turntable_is_idle_and_asks_the_player_for_nothing() {
    let rig = rig(vec![lp()]).await;

    let snapshot = rig.service.state().await.unwrap();

    assert_eq!(snapshot.phase, Phase::Idle);
    assert_eq!(snapshot.album_id, None);
    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn loading_a_record_cues_side_a_and_starts_nothing() {
    let rig = rig(vec![lp()]).await;

    let snapshot = rig.service.load("lp").await.unwrap();

    assert_eq!(snapshot.phase, Phase::Cued);
    assert_eq!(snapshot.album_id.as_deref(), Some("lp"));
    assert_eq!(snapshot.side, Some(0));
    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn an_album_that_is_not_on_the_shelf_cannot_be_loaded() {
    let rig = rig(vec![lp()]).await;

    let error = rig.service.load("missing").await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotFound);
    assert_eq!(rig.service.state().await.unwrap().phase, Phase::Idle);
}

#[tokio::test(start_paused = true)]
async fn an_album_without_tracks_has_nothing_to_play() {
    let rig = rig(vec![album("empty", vec![])]).await;

    let error = rig.service.load("empty").await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NothingToPlay);
}

#[tokio::test(start_paused = true)]
async fn a_second_record_cannot_go_on_while_one_is_on() {
    let rig = loaded().await;

    let error = rig.service.load("lp").await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotAllowed);
}

#[tokio::test(start_paused = true)]
async fn dropping_the_needle_plays_exactly_the_cued_side() {
    let rig = loaded().await;

    let snapshot = rig.service.drop_needle().await.unwrap();

    assert_eq!(snapshot.phase, Phase::Playing);
    assert_eq!(
        rig.device.calls(),
        [PlaybackCall::Play {
            uris: uris(&[1, 2]),
            offset: 0,
            position_ms: 0
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn choosing_a_side_then_dropping_the_needle_plays_only_that_side() {
    let rig = loaded().await;
    rig.service.choose_side(1).await.unwrap();
    assert_untouched(&rig.device);

    let snapshot = rig.service.drop_needle().await.unwrap();

    assert_eq!((snapshot.phase, snapshot.side), (Phase::Playing, Some(1)));
    assert_eq!(
        rig.device.calls(),
        [PlaybackCall::Play {
            uris: uris(&[3, 4]),
            offset: 0,
            position_ms: 0
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn lifting_the_needle_pauses_and_dropping_it_resumes() {
    let rig = loaded().await;
    rig.service.drop_needle().await.unwrap();

    let lifted = rig.service.lift_needle().await.unwrap();
    let resumed = rig.service.drop_needle().await.unwrap();

    assert_eq!(lifted.phase, Phase::NeedleUp);
    assert_eq!(resumed.phase, Phase::Playing);
    let calls = rig.device.calls();
    assert_eq!(calls[1], PlaybackCall::Pause);
    assert_eq!(calls.len(), 3);
}

#[tokio::test(start_paused = true)]
async fn the_needle_cannot_be_lifted_when_nothing_plays() {
    let rig = loaded().await;

    let error = rig.service.lift_needle().await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotAllowed);
    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn the_record_cannot_be_flipped_before_the_runout() {
    let rig = loaded().await;
    rig.service.drop_needle().await.unwrap();

    let error = rig.service.flip().await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotAllowed);
}

// --- choosing a side or a track ---

/// Drops the needle and lets the player wander off the side: a runout.
async fn run_out(rig: &Rig) {
    rig.device.push_state(Ok(Some(PlaybackSnapshot {
        is_playing: false,
        track_uri: Some("spotify:track:unrelated".into()),
        progress_ms: 0,
        volume: DeviceVolume::Unsupported,
    })));
    rig.service.drop_needle().await.unwrap();
    // Past the first poll, which is at 30 s.
    tokio::time::sleep(Duration::from_secs(31)).await;
    assert_eq!(rig.service.state().await.unwrap().phase, Phase::Runout);
}

#[tokio::test(start_paused = true)]
async fn choosing_a_side_while_cued_turns_the_record_and_plays_nothing() {
    let rig = loaded().await;

    let snapshot = rig.service.choose_side(1).await.unwrap();

    assert_eq!(
        (
            snapshot.phase,
            snapshot.side,
            snapshot.track,
            snapshot.side_ms
        ),
        (Phase::Cued, Some(1), Some(0), Some(0))
    );
    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn choosing_a_track_cues_the_needle_there_and_the_drop_plays_from_it() {
    let rig = loaded().await;

    let cued = rig.service.choose_track(1).await.unwrap();

    assert_eq!(
        (cued.phase, cued.side, cued.track, cued.side_ms),
        (Phase::Cued, Some(0), Some(1), Some(600_000))
    );
    assert_untouched(&rig.device);
    let playing = rig.service.drop_needle().await.unwrap();
    assert_eq!(playing.phase, Phase::Playing);
    assert_eq!(
        rig.device.calls(),
        [PlaybackCall::Play {
            uris: uris(&[1, 2]),
            offset: 1,
            position_ms: 0
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn choosing_with_the_needle_up_leaves_the_player_as_it_is() {
    let rig = loaded().await;
    rig.service.drop_needle().await.unwrap();
    rig.service.lift_needle().await.unwrap();
    let calls = rig.device.calls();

    let side = rig.service.choose_side(1).await.unwrap();
    let track = rig.service.choose_track(1).await.unwrap();

    assert_eq!((side.phase, side.side), (Phase::Cued, Some(1)));
    assert_eq!((track.phase, track.track), (Phase::Cued, Some(1)));
    assert_eq!(rig.device.calls(), calls, "choosing is silent");
}

#[tokio::test(start_paused = true)]
async fn another_side_can_be_chosen_at_runout_without_confirmation() {
    let rig = loaded().await;
    run_out(&rig).await;
    let calls = rig.device.calls();

    let snapshot = rig.service.choose_side(0).await.unwrap();

    assert_eq!((snapshot.phase, snapshot.side), (Phase::Cued, Some(0)));
    assert_eq!(rig.device.calls(), calls);
}

#[tokio::test(start_paused = true)]
async fn a_side_or_track_that_does_not_exist_or_is_blank_cannot_be_chosen() {
    let record = loaded().await;
    let no_side = record.service.choose_side(9).await.unwrap_err();
    let huge = record.service.choose_side(u32::MAX).await.unwrap_err();
    let no_track = record.service.choose_track(9).await.unwrap_err();
    assert_eq!(no_side.code, ErrorCode::UnknownTarget);
    assert_eq!(huge.code, ErrorCode::UnknownTarget);
    assert_eq!(no_track.code, ErrorCode::UnknownTarget);
    assert_eq!(record.service.state().await.unwrap().side, Some(0));

    // One track longer than a side: side A holds it, side B is blank.
    let single = rig(vec![album("single", vec![track(1, 40)])]).await;
    single.service.load("single").await.unwrap();
    let blank = single.service.choose_side(1).await.unwrap_err();
    assert_eq!(blank.code, ErrorCode::NothingToPlay);
    assert_untouched(&single.device);
}

#[tokio::test(start_paused = true)]
async fn nothing_can_be_chosen_while_a_side_plays_and_it_keeps_playing() {
    let rig = loaded().await;
    rig.service.drop_needle().await.unwrap();
    let calls = rig.device.calls();

    let side = rig.service.choose_side(1).await.unwrap_err();
    let track = rig.service.choose_track(1).await.unwrap_err();

    assert_eq!(side.code, ErrorCode::NotAllowed);
    assert_eq!(track.code, ErrorCode::NotAllowed);
    let snapshot = rig.service.state().await.unwrap();
    assert_eq!((snapshot.phase, snapshot.side), (Phase::Playing, Some(0)));
    assert_eq!(rig.device.calls(), calls);
}

#[tokio::test(start_paused = true)]
async fn nothing_can_be_chosen_with_no_record_and_no_track_at_runout() {
    let empty = rig(vec![lp()]).await;
    let idle_side = empty.service.choose_side(0).await.unwrap_err();
    let idle_track = empty.service.choose_track(0).await.unwrap_err();
    assert_eq!(idle_side.code, ErrorCode::NotAllowed);
    assert_eq!(idle_track.code, ErrorCode::NotAllowed);
    assert_untouched(&empty.device);

    let rig = loaded().await;
    run_out(&rig).await;
    let at_runout = rig.service.choose_track(0).await.unwrap_err();
    assert_eq!(at_runout.code, ErrorCode::NotAllowed);
    assert_eq!(rig.service.state().await.unwrap().phase, Phase::Runout);
}

#[tokio::test(start_paused = true)]
async fn the_side_that_plays_and_the_one_flip_offers_are_those_of_the_pressing() {
    let rig = loaded().await;
    // A refresh lands while the record is on: stored with its release discs,
    // the album would now pack on four sides of one track each.
    let mut refreshed = lp();
    for (track, disc) in refreshed.tracks.iter_mut().zip([1, 2, 2, 2]) {
        track.disc_number = Some(disc);
    }
    rig.repo.upsert(&[refreshed]).await.unwrap();

    run_out(&rig).await;
    let after_a = rig.service.state().await.unwrap();
    rig.service.flip().await.unwrap();
    run_out(&rig).await;
    let after_b = rig.service.state().await.unwrap();
    let flip_past_b = rig.service.flip().await.unwrap_err();

    assert_eq!(
        (after_a.phase, after_a.has_next_side),
        (Phase::Runout, true)
    );
    assert_eq!(
        (after_b.side, after_b.has_next_side),
        (Some(1), false),
        "the pressing has two sides, not four"
    );
    assert_eq!(flip_past_b.code, ErrorCode::NotAllowed);
    let plays: Vec<PlaybackCall> = rig
        .device
        .calls()
        .into_iter()
        .filter(|call| matches!(call, PlaybackCall::Play { .. }))
        .collect();
    assert_eq!(
        plays,
        [
            PlaybackCall::Play {
                uris: uris(&[1, 2]),
                offset: 0,
                position_ms: 0
            },
            PlaybackCall::Play {
                uris: uris(&[3, 4]),
                offset: 0,
                position_ms: 0
            }
        ],
        "no track of another packing is requested"
    );
}

#[tokio::test(start_paused = true)]
async fn flipping_on_the_last_side_is_refused_and_the_record_stays_on() {
    let rig = loaded().await;
    run_out(&rig).await;
    rig.service.flip().await.unwrap();
    run_out(&rig).await;
    let calls = rig.device.calls();

    let error = rig.service.flip().await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotAllowed);
    let snapshot = rig.service.state().await.unwrap();
    assert_eq!(
        (
            snapshot.phase,
            snapshot.album_id.as_deref(),
            snapshot.has_next_side
        ),
        (Phase::Runout, Some("lp"), false)
    );
    assert_eq!(rig.device.calls(), calls, "the player was left alone");
}

#[tokio::test(start_paused = true)]
async fn a_missing_device_is_a_fault_on_the_turntable_not_a_failed_command() {
    let rig = loaded().await;
    rig.device
        .fail_commands_with(PortError::new(PortErrorKind::NoActiveDevice, "closed"));

    let snapshot = rig.service.drop_needle().await.unwrap();

    assert_eq!(snapshot.phase, Phase::NeedleUp);
    assert_eq!(snapshot.fault, Some(FaultCode::NoDevice));
}

#[tokio::test(start_paused = true)]
async fn missing_premium_is_reported_as_its_own_fault() {
    let rig = loaded().await;
    rig.device
        .fail_commands_with(PortError::new(PortErrorKind::PremiumRequired, "free"));

    let snapshot = rig.service.drop_needle().await.unwrap();

    assert_eq!(snapshot.fault, Some(FaultCode::PremiumRequired));
}

#[tokio::test(start_paused = true)]
async fn putting_the_record_back_returns_the_turntable_to_idle() {
    let rig = loaded().await;
    rig.service.drop_needle().await.unwrap();

    let snapshot = rig.service.eject().await.unwrap();

    assert_eq!(snapshot.phase, Phase::Idle);
    assert_eq!(snapshot.album_id, None);
    assert_eq!(
        rig.device.calls().last(),
        Some(&PlaybackCall::Release),
        "the player's own settings must be handed back"
    );
}

#[tokio::test(start_paused = true)]
async fn closing_the_app_with_a_side_playing_pauses_it_and_hands_the_player_back() {
    let rig = loaded().await;
    rig.service.drop_needle().await.unwrap();

    rig.service.put_back_for_exit().await;

    let calls = rig.device.calls();
    assert_eq!(&calls[1..], [PlaybackCall::Pause, PlaybackCall::Release]);
    assert_eq!(rig.service.state().await.unwrap().phase, Phase::Idle);
}

#[tokio::test(start_paused = true)]
async fn closing_the_app_with_nothing_on_the_platter_touches_nothing() {
    let rig = rig(vec![lp()]).await;

    rig.service.put_back_for_exit().await;

    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn a_stopped_driver_does_not_hold_up_closing_the_app() {
    let repo: Arc<dyn ShelfRepo> = Arc::new(InMemoryShelf::default());
    let device = Arc::new(FakePlayback::new());
    let (handle, task) = driver(device, Arc::new(RuntimeClock::new()), Arc::new(Silent));
    drop(task);
    let service = TurntableService::new(handle, repo);

    tokio::time::timeout(Duration::from_secs(1), service.put_back_for_exit())
        .await
        .expect("closing must not wait for a driver that is gone");
    let error = service.state().await.unwrap_err();

    assert_eq!(error.code, ErrorCode::TurntableStopped);
}

// --- closing with a pause owed or a read under way ---

/// The fake player, with reads that take as long as a test says and pauses
/// that it can refuse, one by one.
#[derive(Default)]
struct Slow {
    device: FakePlayback,
    refusals: Mutex<VecDeque<PortError>>,
    read_takes: Mutex<Duration>,
    reads_sent: AtomicUsize,
    reads_answered: AtomicUsize,
}

impl Slow {
    fn refuse_next_pause(&self, kind: PortErrorKind) {
        self.refusals
            .lock()
            .unwrap()
            .push_back(PortError::new(kind, "scripted"));
    }

    fn reads_take(&self, latency: Duration) {
        *self.read_takes.lock().unwrap() = latency;
    }

    /// The reads sent, and those of them that ran to their end.
    fn reads(&self) -> (usize, usize) {
        (
            self.reads_sent.load(Ordering::Relaxed),
            self.reads_answered.load(Ordering::Relaxed),
        )
    }

    fn pauses(&self) -> usize {
        let calls = self.device.calls();
        calls.iter().filter(|c| **c == PlaybackCall::Pause).count()
    }
}

#[async_trait]
impl PlaybackPort for Slow {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        self.device.play_side(uris, offset, position_ms).await
    }

    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        self.device.prime(context_uri, track_uri, position_ms).await
    }

    async fn pause(&self) -> PortResult<()> {
        self.device.pause().await?;
        self.refusals
            .lock()
            .unwrap()
            .pop_front()
            .map_or(Ok(()), Err)
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        self.device.set_volume(percent).await
    }

    async fn release(&self) -> PortResult<()> {
        self.device.release().await
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        self.reads_sent.fetch_add(1, Ordering::Relaxed);
        let takes = *self.read_takes.lock().unwrap();
        sleep(takes).await;
        self.reads_answered.fetch_add(1, Ordering::Relaxed);
        self.device.state().await
    }
}

/// A record on a [`Slow`] player, side A playing for a second.
async fn playing_slow() -> (TurntableService, Arc<Slow>) {
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[lp()]).await.unwrap();
    let player = Arc::new(Slow::default());
    let (handle, task) = driver(
        player.clone(),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tokio::spawn(task.run());
    let service = TurntableService::new(handle, repo);
    service.load("lp").await.unwrap();
    service.drop_needle().await.unwrap();
    sleep(Duration::from_secs(1)).await;
    (service, player)
}

/// The needle lifted with its pause refused with `kind`, and a player that
/// will read as still playing the side.
async fn owing(kind: PortErrorKind) -> (TurntableService, Arc<Slow>) {
    let (service, player) = playing_slow().await;
    player.refuse_next_pause(kind);
    service.lift_needle().await.unwrap();
    player.device.push_state(Ok(Some(PlaybackSnapshot {
        is_playing: true,
        track_uri: Some("spotify:track:1".into()),
        progress_ms: 1_000,
        volume: DeviceVolume::Percent(50),
    })));
    (service, player)
}

/// How long closing took.
async fn close(service: &TurntableService) -> Duration {
    let started = Instant::now();
    service.put_back_for_exit().await;
    started.elapsed()
}

#[tokio::test(start_paused = true)]
async fn the_empty_platter_still_says_that_spotify_did_not_pause() {
    let wait = PortErrorKind::RateLimited {
        retry_after: Some(Duration::from_secs(20)),
    };
    let (service, _) = owing(wait).await;

    let snapshot = service.eject().await.unwrap();

    assert_eq!(snapshot.phase, Phase::Idle);
    assert_eq!(snapshot.fault, Some(FaultCode::PauseWillRetry));
}

#[tokio::test(start_paused = true)]
async fn closing_waits_for_the_owed_pause() {
    let (service, player) = owing(PortErrorKind::Network).await;
    player.reads_take(Duration::from_secs(1));

    let took = close(&service).await;

    assert_eq!(took, Duration::from_secs(1));
    assert_eq!(player.pauses(), 2);
}

#[tokio::test(start_paused = true)]
async fn closing_waits_at_most_three_seconds() {
    let (service, player) = owing(PortErrorKind::Network).await;
    player.reads_take(Duration::from_mins(1));

    let took = close(&service).await;

    assert_eq!(took, Duration::from_secs(3));
    assert_eq!(player.pauses(), 1);
}

#[tokio::test(start_paused = true)]
async fn closing_lets_a_read_under_way_finish() {
    // The poll sent at 30 s takes two seconds. The record is put back at
    // once, and that drops the read, which may be renewing the login.
    let (service, player) = playing_slow().await;
    player.reads_take(Duration::from_secs(2));
    sleep(Duration::from_secs(30)).await;
    let (sent, answered) = player.reads();
    assert_eq!(sent, answered + 1, "a read is under way");

    let took = close(&service).await;

    assert_eq!(took, Duration::from_secs(1));
    assert_eq!(player.reads(), (sent, sent));
}

#[tokio::test(start_paused = true)]
async fn closing_waits_for_a_read_that_a_press_had_dropped() {
    let (service, player) = playing_slow().await;
    player.reads_take(Duration::from_secs(2));
    sleep(Duration::from_secs(30)).await;
    service.lift_needle().await.unwrap();
    let (sent, answered) = player.reads();
    assert_eq!(sent, answered + 1, "a read is under way");

    let took = close(&service).await;

    assert_eq!(took, Duration::from_secs(1));
    assert_eq!(player.reads(), (sent, sent));
}

/// Nothing to wait for: nothing owed and no read, a try that Spotify has
/// asked to hold back, or the eject's own pause just refused.
#[tokio::test(start_paused = true)]
async fn closing_is_at_once_with_nothing_to_wait_for() {
    let (playing, _) = playing_slow().await;
    assert_eq!(close(&playing).await, Duration::ZERO, "playing");

    let (lifted, _) = playing_slow().await;
    lifted.lift_needle().await.unwrap();
    assert_eq!(close(&lifted).await, Duration::ZERO, "lifted");

    let wait = PortErrorKind::RateLimited {
        retry_after: Some(Duration::from_secs(20)),
    };
    let (held, player) = owing(wait).await;
    let before = player.reads();
    assert_eq!(close(&held).await, Duration::ZERO, "held by a wait");
    assert_eq!(player.reads(), before);

    let (refused, player) = playing_slow().await;
    player.refuse_next_pause(PortErrorKind::Network);
    assert_eq!(close(&refused).await, Duration::ZERO, "the eject's pause");
    assert_eq!(player.pauses(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_pause_owed_after_logout_is_not_repeated() {
    let (service, player) = playing_slow().await;
    player.refuse_next_pause(PortErrorKind::Network);
    service.lift_needle().await.unwrap();
    let (sent, _) = player.reads();
    // The session is gone by the time of the next try.
    player
        .device
        .push_state(Err(PortError::new(PortErrorKind::Unauthorized, "gone")));

    sleep(Duration::from_mins(10)).await;

    assert_eq!(player.reads(), (sent + 1, sent + 1), "one try");
    assert_eq!(player.pauses(), 1);
}

// --- the check at use ---

/// A provider that cannot be reached.
struct Offline;

#[async_trait]
impl LibraryPort for Offline {
    async fn saved_albums(&self, _cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
        Err(PortError::new(PortErrorKind::Network, "offline"))
    }

    async fn album_tracks(&self, _album_id: &str) -> PortResult<Vec<Track>> {
        Err(PortError::new(PortErrorKind::Network, "offline"))
    }
}

/// A check over the rig's shelf.
fn check(rig: &Rig, library: impl LibraryPort + 'static) -> AlbumCheck {
    AlbumCheck::new(
        Arc::new(library),
        rig.repo.clone(),
        Arc::new(RuntimeClock::new()),
    )
}

/// The provider's answer for `album`.
fn provider(album: Album) -> FakeLibrary {
    FakeLibrary::new(1).with_album(album)
}

#[tokio::test(start_paused = true)]
async fn a_record_put_on_from_the_crate_is_checked_and_the_hidden_track_is_not_sent() {
    let rig = rig(vec![lp()]).await;
    let without_2 = album("lp", vec![track(1, 10), track(3, 10), track(4, 10)]);
    let check = check(&rig, provider(without_2));

    load_checked(&check, &rig.service, "lp").await.unwrap();
    rig.service.drop_needle().await.unwrap();

    let pressed = rig.service.pressed_sides("lp").await.unwrap().unwrap();
    let titles: Vec<&str> = pressed
        .sides
        .iter()
        .flat_map(|side| &side.tracks)
        .map(|t| t.title.as_str())
        .collect();
    assert_eq!(titles, ["Track 1", "Track 3", "Track 4"]);
    let calls = rig.device.calls();
    let [PlaybackCall::Play { uris: sent, .. }] = calls.as_slice() else {
        panic!("one play request, got {calls:?}");
    };
    assert!(!sent.contains(&"spotify:track:2".to_owned()), "{sent:?}");
}

#[tokio::test(start_paused = true)]
async fn offline_the_record_is_pressed_on_its_stored_one_disc_sides() {
    let rig = rig(vec![lp()]).await;
    let check = check(&rig, Offline);

    let snapshot = load_checked(&check, &rig.service, "lp").await.unwrap();
    rig.service.drop_needle().await.unwrap();

    assert_eq!(snapshot.phase, Phase::Cued);
    let pressed = rig.service.pressed_sides("lp").await.unwrap().unwrap();
    let letters: Vec<&str> = pressed.sides.iter().map(|s| s.label.as_str()).collect();
    assert_eq!(letters, ["A", "B"]);
    assert_eq!(
        rig.device.calls(),
        [PlaybackCall::Play {
            uris: uris(&[1, 2]),
            offset: 0,
            position_ms: 0
        }]
    );
}

#[tokio::test(start_paused = true)]
async fn an_album_whose_every_track_is_hidden_has_nothing_to_play() {
    let rig = rig(vec![lp()]).await;
    let check = check(&rig, provider(album("lp", vec![])));

    let error = load_checked(&check, &rig.service, "lp").await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NothingToPlay);
    assert_eq!(error.message, "That record has nothing to play.");
    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn a_load_while_a_record_is_on_checks_nothing() {
    let rig = rig(vec![lp(), album("b", vec![track(8, 10), track(9, 10)])]).await;
    let check = check(&rig, provider(album("b", vec![track(8, 10)])));
    rig.service.load("lp").await.unwrap();

    let error = load_checked(&check, &rig.service, "b").await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotAllowed);
    let stored = rig.repo.get("b").await.unwrap().unwrap();
    assert_eq!(stored.tracks.len(), 2);
}
