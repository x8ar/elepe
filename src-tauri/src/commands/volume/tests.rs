//! The volume use cases against a scripted device: no network, database or
//! Tauri runtime. Volume talks to the player directly and never to the
//! turntable.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::model::{Album, Track};
use elepe_core::ports::{DeviceVolume, PlaybackSnapshot, PortError, PortErrorKind, ShelfRepo};
use elepe_core::testing::{FakePlayback, InMemoryShelf, PlaybackCall};
use serde_json::{Value, json};

use super::{VolumeService, VolumeView, read, view_of};
use crate::commands::error::ErrorCode;
use crate::commands::turntable::{Phase, TurntableService};
use crate::runtime::{Event, EventSink, RuntimeClock, driver};

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

fn snapshot(volume: DeviceVolume) -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing: true,
        track_uri: Some("spotify:track:1".into()),
        progress_ms: 1_000,
        volume,
    }
}

fn service() -> (VolumeService, Arc<FakePlayback>) {
    let device = Arc::new(FakePlayback::new());
    (VolumeService::new(device.clone()), device)
}

// --- the views ---

#[test]
fn a_device_volume_becomes_one_of_three_views() {
    assert_eq!(view_of(None), VolumeView::NoDevice);
    assert_eq!(
        view_of(Some(DeviceVolume::Unsupported)),
        VolumeView::Unsupported
    );
    assert_eq!(
        view_of(Some(DeviceVolume::Percent(40))),
        VolumeView::Level { percent: 40 }
    );
}

#[test]
fn the_wire_shape_names_the_state_and_carries_only_the_percent() {
    let wire = |view: VolumeView| serde_json::to_value(view).unwrap();

    assert_eq!(wire(VolumeView::NoDevice), json!({ "state": "no_device" }));
    assert_eq!(
        wire(VolumeView::Unsupported),
        json!({ "state": "unsupported" })
    );
    assert_eq!(
        wire(VolumeView::Level { percent: 40 }),
        json!({ "state": "level", "percent": 40 })
    );
}

// --- volume_get ---

#[tokio::test]
async fn reading_the_volume_asks_the_player_and_changes_nothing() {
    let cases = [
        (Ok(None), VolumeView::NoDevice),
        (
            Ok(Some(snapshot(DeviceVolume::Unsupported))),
            VolumeView::Unsupported,
        ),
        (
            Ok(Some(snapshot(DeviceVolume::Percent(30)))),
            VolumeView::Level { percent: 30 },
        ),
    ];
    for (answer, expected) in cases {
        let (service, device) = service();
        device.push_state(answer);

        assert_eq!(service.get().await.unwrap(), expected);
        assert_eq!(device.calls(), [], "reading is not a command");
    }
}

#[tokio::test]
async fn reading_the_volume_reports_the_idle_device_s_level() {
    let (service, device) = service();
    device.set_idle_device(DeviceVolume::Percent(40));

    assert_eq!(
        service.get().await.unwrap(),
        VolumeView::Level { percent: 40 }
    );
    assert_eq!(device.calls(), [], "reading is not a command");
}

#[tokio::test]
async fn a_player_that_cannot_be_read_is_an_error_the_ui_can_name() {
    let (service, device) = service();
    device.push_state(Err(PortError::new(PortErrorKind::Network, "down")));

    let error = service.get().await.unwrap_err();

    assert_eq!((error.code, error.retryable), (ErrorCode::Network, true));
}

// --- volume_set ---

#[tokio::test]
async fn setting_the_volume_sends_it_and_answers_the_new_level() {
    let (service, device) = service();

    let view = service.set(35).await.unwrap();

    assert_eq!(view, VolumeView::Level { percent: 35 });
    assert_eq!(device.calls(), [PlaybackCall::SetVolume(35)]);
}

#[tokio::test]
async fn a_percent_above_100_is_clamped_in_rust() {
    for (asked, sent) in [(101, 100), (250, 100), (u32::MAX, 100), (0, 0), (100, 100)] {
        let (service, device) = service();

        let view = service.set(asked).await.unwrap();

        assert_eq!(view, VolumeView::Level { percent: sent }, "{asked}");
        assert_eq!(device.calls(), [PlaybackCall::SetVolume(sent)], "{asked}");
    }
}

/// Every kind of failure and the code and retry hint the UI receives.
fn failures() -> Vec<(PortErrorKind, ErrorCode, bool)> {
    vec![
        (PortErrorKind::NoActiveDevice, ErrorCode::NoDevice, false),
        (
            PortErrorKind::PremiumRequired,
            ErrorCode::PremiumRequired,
            false,
        ),
        (PortErrorKind::Unauthorized, ErrorCode::LoggedOut, false),
        (
            PortErrorKind::RateLimited { retry_after: None },
            ErrorCode::RateLimited,
            true,
        ),
        (
            PortErrorKind::QuotaExceeded { retry_after: None },
            ErrorCode::QuotaExceeded,
            false,
        ),
        (PortErrorKind::Network, ErrorCode::Network, true),
        (
            PortErrorKind::Unsupported,
            ErrorCode::VolumeUnsupported,
            false,
        ),
        (PortErrorKind::Storage, ErrorCode::Unexpected, false),
        (PortErrorKind::Unexpected, ErrorCode::Unexpected, false),
    ]
}

#[tokio::test]
async fn a_failed_change_goes_through_the_fault_table_and_leaks_nothing() {
    for (kind, code, retryable) in failures() {
        let (service, device) = service();
        device.fail_volume_with(PortError::new(
            kind.clone(),
            "Bearer abc.def at /home/someone/elepe.db",
        ));

        let error = service.set(50).await.unwrap_err();

        assert_eq!((error.code, error.retryable), (code, retryable), "{kind:?}");
        assert!(!error.message.is_empty(), "{kind:?}");
        assert!(!error.message.contains("abc.def"), "{error:?}");
        assert!(!error.message.contains("someone"), "{error:?}");
    }
}

#[test]
fn the_new_codes_serialize_as_screaming_snake_case() {
    for (code, wire) in [
        (ErrorCode::NoDevice, "NO_DEVICE"),
        (ErrorCode::PremiumRequired, "PREMIUM_REQUIRED"),
        (ErrorCode::VolumeUnsupported, "VOLUME_UNSUPPORTED"),
    ] {
        assert_eq!(serde_json::to_value(code).unwrap(), Value::from(wire));
    }
}

// --- volume is not part of the turntable ---

fn lp() -> Album {
    Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: (1..=4)
            .map(|n| Track {
                uri: format!("spotify:track:{n}"),
                title: format!("Track {n}"),
                duration_ms: 600_000,
                disc_number: None,
            })
            .collect(),
    }
}

#[tokio::test(start_paused = true)]
async fn a_volume_change_never_reaches_the_driver_and_is_not_a_skip() {
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[lp()]).await.unwrap();
    let device = Arc::new(FakePlayback::new());
    let (handle, task) = driver(
        device.clone(),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tokio::spawn(task.run());
    let turntable = TurntableService::new(handle, repo);
    let volume = VolumeService::new(device.clone());
    turntable.load("lp").await.unwrap();
    turntable.drop_needle().await.unwrap();
    device.push_state(Ok(Some(snapshot(DeviceVolume::Percent(50)))));
    tokio::time::sleep(Duration::from_secs(15)).await;
    let before = turntable.state().await.unwrap();

    volume.set(80).await.unwrap();
    volume.set(20).await.unwrap();
    let after = turntable.state().await.unwrap();

    assert_eq!(after.phase, Phase::Playing);
    assert_eq!(after.fault, None);
    assert_eq!(after.side, before.side);
    let sent: Vec<_> = device
        .calls()
        .into_iter()
        .filter(|call| matches!(call, PlaybackCall::SetVolume(_)))
        .collect();
    assert_eq!(
        sent,
        [PlaybackCall::SetVolume(80), PlaybackCall::SetVolume(20)]
    );
    assert!(
        !device.calls().contains(&PlaybackCall::Pause),
        "{:?}",
        device.calls()
    );
}

// --- the read the window's focus asks for ---

/// The volume use cases and a turntable over one player, with `lp` on the
/// platter and the needle up.
async fn with_a_record_on() -> (VolumeService, TurntableService, Arc<FakePlayback>) {
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[lp()]).await.unwrap();
    let device = Arc::new(FakePlayback::new());
    let (handle, task) = driver(
        device.clone(),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tokio::spawn(task.run());
    let turntable = TurntableService::new(handle, repo);
    turntable.load("lp").await.unwrap();
    (VolumeService::new(device.clone()), turntable, device)
}

/// Lowers the needle and lets the side play past its first moments.
async fn playing(turntable: &TurntableService, device: &FakePlayback) {
    device.push_state(Ok(Some(snapshot(DeviceVolume::Percent(50)))));
    turntable.drop_needle().await.unwrap();
    tokio::time::sleep(Duration::from_secs(10)).await;
}

#[tokio::test(start_paused = true)]
async fn a_focus_read_answers_what_the_driver_saw() {
    let (volume, turntable, device) = with_a_record_on().await;
    playing(&turntable, &device).await;
    device.push_state(Ok(Some(PlaybackSnapshot {
        progress_ms: 10_000,
        ..snapshot(DeviceVolume::Percent(65))
    })));

    let answer = read(&volume, &turntable, true).await.unwrap();

    assert_eq!(answer, Some(VolumeView::Level { percent: 65 }));
    assert_eq!(
        turntable.state().await.unwrap().volume,
        Some(VolumeView::Level { percent: 65 }),
        "the turntable saw the same read"
    );
}

#[tokio::test(start_paused = true)]
async fn a_focus_read_with_nothing_to_show_is_null() {
    let (volume, turntable, device) = with_a_record_on().await;
    playing(&turntable, &device).await;
    read(&volume, &turntable, true).await.unwrap();
    let before = turntable.state().await.unwrap();

    // Too soon after the one before it.
    let answer = read(&volume, &turntable, true).await.unwrap();

    assert_eq!(answer, None);
    assert_eq!(serde_json::to_value(answer).unwrap(), Value::Null);
    assert_eq!(turntable.state().await.unwrap().volume, before.volume);
}

#[tokio::test(start_paused = true)]
async fn a_focus_read_with_the_needle_up_reads_only_the_volume() {
    let (volume, turntable, device) = with_a_record_on().await;
    device.push_state(Ok(Some(snapshot(DeviceVolume::Percent(30)))));
    let before = turntable.state().await.unwrap();

    let answer = read(&volume, &turntable, true).await.unwrap();

    assert_eq!(answer, Some(VolumeView::Level { percent: 30 }));
    assert_eq!(turntable.state().await.unwrap(), before);
    assert_eq!(device.calls(), [], "nothing was started or paused");
}

/// The fader's other reads, after a drop or a load, are never turned away.
#[tokio::test(start_paused = true)]
async fn a_read_that_is_not_for_the_focus_is_never_turned_away() {
    let (volume, turntable, device) = with_a_record_on().await;
    device.push_state(Ok(Some(snapshot(DeviceVolume::Percent(30)))));
    read(&volume, &turntable, true).await.unwrap();

    let answer = read(&volume, &turntable, false).await.unwrap();

    assert_eq!(answer, Some(VolumeView::Level { percent: 30 }));
}
