//! The turntable use cases against a real driver and a scripted device: no
//! network, database or Tauri runtime. Time is paused, so nothing waits.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::model::{Album, Track};
use elepe_core::ports::{PlaybackSnapshot, PortError, PortErrorKind, ShelfRepo};
use elepe_core::testing::{FakePlayback, InMemoryShelf, PlaybackCall};
use elepe_core::turntable::{Fault, Position, State};
use serde_json::{Value, json};

use super::{FaultCode, Phase, TurntableService, TurntableSnapshot, snapshot_from};
use crate::commands::error::ErrorCode;
use crate::runtime::{Event, EventSink, RuntimeClock, TurntableView, driver};

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

fn track(n: u32, minutes: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms: minutes * 60_000,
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
        service: TurntableService::new(handle, repo),
        device,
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
        (Fault::Unexpected, FaultCode::Unexpected),
    ];
    for (fault, code) in cases {
        let snapshot = snapshot_from(&view(State::NeedleUp { side: 0 }, Some(fault), None));

        assert_eq!(snapshot.fault, Some(code), "{fault:?}");
    }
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
            "polling_suspended": false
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

    let snapshot = rig.service.drop_needle(None, None).await.unwrap();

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
async fn naming_another_side_turns_the_record_before_dropping_the_needle() {
    let rig = loaded().await;

    let snapshot = rig.service.drop_needle(Some(1), None).await.unwrap();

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
async fn naming_the_side_already_facing_up_plays_it_without_turning() {
    let rig = loaded().await;

    let snapshot = rig.service.drop_needle(Some(0), Some(1)).await.unwrap();

    assert_eq!((snapshot.phase, snapshot.side), (Phase::Playing, Some(0)));
    assert_eq!(
        rig.device.calls(),
        [PlaybackCall::Play {
            uris: uris(&[1, 2]),
            offset: 1,
            position_ms: 0
        }]
    );
}

// The window of slice 4d still drops the needle through these arguments, so
// the paths it uses are pinned until the UI switches to the choose commands.

#[tokio::test(start_paused = true)]
async fn the_confirmed_needle_lift_still_drops_on_the_named_track() {
    let rig = loaded().await;
    rig.service.drop_needle(None, None).await.unwrap();
    rig.service.lift_needle().await.unwrap();

    let snapshot = rig.service.drop_needle(None, Some(1)).await.unwrap();

    assert_eq!((snapshot.phase, snapshot.side), (Phase::Playing, Some(0)));
    assert_eq!(
        rig.device.calls().last(),
        Some(&PlaybackCall::Play {
            uris: uris(&[1, 2]),
            offset: 1,
            position_ms: 0
        })
    );
}

#[tokio::test(start_paused = true)]
async fn naming_another_side_with_the_needle_up_turns_the_record_before_dropping() {
    let rig = loaded().await;
    rig.service.drop_needle(None, None).await.unwrap();
    rig.service.lift_needle().await.unwrap();

    let snapshot = rig.service.drop_needle(Some(1), None).await.unwrap();

    assert_eq!((snapshot.phase, snapshot.side), (Phase::Playing, Some(1)));
    assert_eq!(
        rig.device.calls().last(),
        Some(&PlaybackCall::Play {
            uris: uris(&[3, 4]),
            offset: 0,
            position_ms: 0
        }),
        "the lifted place on side A is gone and side B starts from its first track"
    );
}

#[tokio::test(start_paused = true)]
async fn a_side_or_track_the_record_does_not_have_is_refused_and_nothing_plays() {
    let rig = loaded().await;

    let no_side = rig.service.drop_needle(Some(9), None).await.unwrap_err();
    let no_track = rig.service.drop_needle(None, Some(9)).await.unwrap_err();

    assert_eq!(no_side.code, ErrorCode::UnknownTarget);
    assert_eq!(no_track.code, ErrorCode::UnknownTarget);
    assert_untouched(&rig.device);
    assert_eq!(rig.service.state().await.unwrap().phase, Phase::Cued);
}

#[tokio::test(start_paused = true)]
async fn a_blank_side_cannot_be_played() {
    // One track longer than a side: side A holds it, side B is blank.
    let rig = rig(vec![album("single", vec![track(1, 40)])]).await;
    rig.service.load("single").await.unwrap();

    let error = rig.service.drop_needle(Some(1), None).await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NothingToPlay);
    assert_untouched(&rig.device);
}

#[tokio::test(start_paused = true)]
async fn the_side_cannot_be_changed_while_it_plays() {
    let rig = loaded().await;
    rig.service.drop_needle(None, None).await.unwrap();

    let error = rig.service.drop_needle(Some(1), None).await.unwrap_err();

    assert_eq!(error.code, ErrorCode::NotAllowed);
    assert_eq!(rig.service.state().await.unwrap().side, Some(0));
}

#[tokio::test(start_paused = true)]
async fn lifting_the_needle_pauses_and_dropping_it_resumes() {
    let rig = loaded().await;
    rig.service.drop_needle(None, None).await.unwrap();

    let lifted = rig.service.lift_needle().await.unwrap();
    let resumed = rig.service.drop_needle(None, None).await.unwrap();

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
    rig.service.drop_needle(None, None).await.unwrap();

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
    })));
    rig.service.drop_needle(None, None).await.unwrap();
    tokio::time::sleep(Duration::from_secs(30)).await;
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
    let playing = rig.service.drop_needle(None, None).await.unwrap();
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
    rig.service.drop_needle(None, None).await.unwrap();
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
    rig.service.drop_needle(None, None).await.unwrap();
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

    let snapshot = rig.service.drop_needle(None, None).await.unwrap();

    assert_eq!(snapshot.phase, Phase::NeedleUp);
    assert_eq!(snapshot.fault, Some(FaultCode::NoDevice));
}

#[tokio::test(start_paused = true)]
async fn missing_premium_is_reported_as_its_own_fault() {
    let rig = loaded().await;
    rig.device
        .fail_commands_with(PortError::new(PortErrorKind::PremiumRequired, "free"));

    let snapshot = rig.service.drop_needle(None, None).await.unwrap();

    assert_eq!(snapshot.fault, Some(FaultCode::PremiumRequired));
}

#[tokio::test(start_paused = true)]
async fn putting_the_record_back_returns_the_turntable_to_idle() {
    let rig = loaded().await;
    rig.service.drop_needle(None, None).await.unwrap();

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
    rig.service.drop_needle(None, None).await.unwrap();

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
