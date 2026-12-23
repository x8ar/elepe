//! The host against a recording stand-in for the windows: no webview.

use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use elepe_core::model::{Album, Track};
use elepe_core::ports::{AlbumListenStatus, ShelfRepo};
use elepe_core::testing::{FakePlayback, InMemoryListenLog, InMemoryShelf, PlaybackCall};
use elepe_core::turntable::{Fault, SideListen, State};
use serde_json::{Value, json};

use super::{Broadcast, ForwardingSink, forward, start_with};
use crate::commands::turntable::{Phase, TurntableSnapshot};
use crate::runtime::{Event, EventSink, PlayerVolume, TurntableView};

fn view(state: State, fault: Option<Fault>) -> TurntableView {
    TurntableView {
        state,
        album_id: Some("lp".into()),
        position: None,
        fault,
        has_next_side: false,
        polling_suspended: false,
        volume: PlayerVolume::NotSeen,
        unpaused: None,
    }
}

#[derive(Default)]
struct Windows {
    heard: Mutex<Vec<TurntableSnapshot>>,
}

impl Windows {
    fn heard(&self) -> Vec<TurntableSnapshot> {
        self.heard
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}

impl Broadcast for Windows {
    fn broadcast(&self, snapshot: TurntableSnapshot) {
        self.heard
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(snapshot);
    }
}

#[test]
fn a_state_change_is_forwarded_as_the_snapshot_the_commands_return() {
    let forwarded = forward(&Event::State(view(State::Runout { side: 1 }, None)));

    let snapshot = forwarded.expect("state changes reach the webview");
    assert_eq!((snapshot.phase, snapshot.side), (Phase::Runout, Some(1)));
    assert_eq!(snapshot.album_id.as_deref(), Some("lp"));
}

#[test]
fn history_and_pause_failures_are_not_forwarded() {
    let listen = SideListen {
        album_id: "lp".into(),
        placement: 1,
        side: 'A',
        completed: true,
        skipped: false,
    };
    let others = [
        Event::SideListened(listen),
        Event::AlbumHeardInFull {
            album_id: "lp".into(),
            placement: 1,
        },
        Event::RecordPutBack {
            album_id: "lp".into(),
            placement: 1,
        },
        Event::PauseFailed(Fault::NoDevice),
    ];

    for event in others {
        assert_eq!(forward(&event), None, "{event:?}");
    }
}

#[test]
fn the_windows_hear_every_state_change_and_nothing_else() {
    let windows = Arc::new(Windows::default());
    let sink = ForwardingSink::new(windows.clone());

    sink.emit(Event::State(view(
        State::NeedleUp { side: 0 },
        Some(Fault::NoDevice),
    )));
    sink.emit(Event::PauseFailed(Fault::NoDevice));
    sink.emit(Event::State(view(State::Idle, None)));

    let heard = windows.heard();
    assert_eq!(
        heard.iter().map(|s| s.phase).collect::<Vec<_>>(),
        [Phase::NeedleUp, Phase::Idle]
    );
    let payload: Value = serde_json::to_value(&heard[0]).unwrap();
    assert_eq!(payload["fault"], json!("no_device"));
}

fn lp() -> Album {
    let track = |n: u32| Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms: 600_000,
        disc_number: None,
    };
    Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: (1..=4).map(track).collect(),
    }
}

#[tokio::test]
async fn starting_the_turntable_plays_nothing_and_leaves_it_idle() {
    let device = Arc::new(FakePlayback::new());
    let windows = Arc::new(Windows::default());

    let listens = Arc::new(InMemoryListenLog::default());

    let (service, recorder) = start_with(
        windows.clone(),
        device.clone(),
        Arc::new(InMemoryShelf::default()),
        listens.clone(),
    );
    let snapshot = service.state().await.unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    recorder.flush().await;

    assert_eq!(snapshot.phase, Phase::Idle);
    assert!(
        device.calls().is_empty(),
        "the player was asked for something: {:?}",
        device.calls()
    );
    assert!(windows.heard().is_empty(), "nothing has happened yet");
    assert_eq!(listens.listens(), [], "nothing has been listened to");
}

#[tokio::test]
async fn a_command_reaches_the_player_and_the_windows_through_the_running_driver() {
    let device = Arc::new(FakePlayback::new());
    let windows = Arc::new(Windows::default());
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[lp()]).await.unwrap();
    let (service, _) = start_with(
        windows.clone(),
        device.clone(),
        repo,
        Arc::new(InMemoryListenLog::default()),
    );

    service.load("lp").await.unwrap();
    service.drop_needle().await.unwrap();

    assert_eq!(
        windows.heard().iter().map(|s| s.phase).collect::<Vec<_>>(),
        [Phase::Cued, Phase::Playing]
    );
    assert!(matches!(
        device.calls().as_slice(),
        [PlaybackCall::Play { .. }]
    ));
}

#[tokio::test]
async fn a_record_put_back_mid_side_reaches_the_listen_log_and_the_windows() {
    let device = Arc::new(FakePlayback::new());
    let windows = Arc::new(Windows::default());
    let repo = Arc::new(InMemoryShelf::default());
    repo.upsert(&[lp()]).await.unwrap();
    let listens = Arc::new(InMemoryListenLog::default());
    let (service, recorder) = start_with(windows.clone(), device, repo, listens.clone());

    service.load("lp").await.unwrap();
    service.drop_needle().await.unwrap();
    service.eject().await.unwrap();
    recorder.flush().await;

    let stored = listens.listens();
    assert_eq!(stored.len(), 1);
    assert_eq!(stored[0].album_id, "lp");
    assert_eq!(stored[0].status, AlbumListenStatus::Abandoned);
    assert_eq!(
        stored[0]
            .sides
            .iter()
            .map(|side| (side.side_label, side.completed))
            .collect::<Vec<_>>(),
        [('A', false)]
    );
    assert_eq!(
        windows.heard().iter().map(|s| s.phase).collect::<Vec<_>>(),
        [Phase::Cued, Phase::Playing, Phase::Idle]
    );
}
