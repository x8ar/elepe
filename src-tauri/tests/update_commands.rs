//! The requests of updates through Tauri's own argument handling, with the
//! mock runtime: a choice reads a version and nothing else, and a yes runs on
//! the async runtime, which the download it starts needs. And what closing the
//! app does to them.

use std::error::Error;
use std::sync::{Arc, Mutex, OnceLock, mpsc};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{DeviceVolume, PlaybackPort, PlaybackSnapshot, PortResult};
use elepe_core::testing::{
    FakeClock, FakePlayback, FakeUpdateSource, InMemoryListenLog, InMemoryShelf,
};
use elepe_core::turntable::Command;
use elepe_core::update::{UpdateAnswer, Version, parse_version};
use elepe_lib::commands::turntable::TurntableService;
use elepe_lib::commands::update;
use elepe_lib::on_run_event;
use elepe_lib::runtime::{Event, EventSink, RuntimeClock, driver, recorder};
use elepe_lib::update::install::{Listening, Source};
use elepe_lib::update::service::UpdateService;
use serde_json::{Value, json};
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::noop_assets;
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context};
use tauri::webview::InvokeRequest;
use tauri::{Listener, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

/// `source` with a turntable that has nothing on it.
fn idle(source: Arc<FakeUpdateSource>) -> Source {
    let clock = Arc::new(RuntimeClock::new());
    let (history, recording) = recorder(Arc::new(InMemoryListenLog::default()), clock.clone());
    tauri::async_runtime::spawn(recording.run());
    let history = Arc::new(history);
    let (driver, task) = driver(Arc::new(FakePlayback::new()), clock, history.clone());
    tauri::async_runtime::spawn(task.run());
    Source {
        updates: source,
        listening: Listening { driver, history },
    }
}

fn invoke(webview: &WebviewWindow<MockRuntime>, command: &str, args: Value) -> TestResult<Value> {
    let origin = if cfg!(any(windows, target_os = "android")) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    let request = InvokeRequest {
        cmd: command.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: origin.parse()?,
        body: InvokeBody::Json(args),
        headers: HeaderMap::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    match get_ipc_response(webview, request) {
        Ok(body) => Ok(body.deserialize::<Value>()?),
        Err(error) => Err(format!("{command} was refused: {error}").into()),
    }
}

#[test]
fn the_six_requests_answer_through_the_bridge() -> TestResult {
    let dir = tempfile::tempdir()?;
    let source = Arc::new(FakeUpdateSource::default());
    let offered = parse_version("1.2.0").map_err(|_| "a version")?;
    source.push_look(Ok(Some(offered.clone())));
    source.push_look(Ok(Some(offered)));
    let service = UpdateService::new(
        parse_version("1.1.0").map_err(|_| "a version")?,
        Some(idle(source.clone())),
        dir.path(),
        Arc::new(FakeClock::new(UtcMillis(0))),
    );
    let (handle, task) = driver(
        Arc::new(FakePlayback::new()),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tauri::async_runtime::spawn(task.run());
    let app = mock_builder()
        .manage(service)
        .manage(TurntableService::new(
            handle,
            Arc::new(InMemoryShelf::default()),
        ))
        .invoke_handler(tauri::generate_handler![
            update::update_state,
            update::update_check,
            update::update_start,
            update::update_not_now,
            update::update_skip,
            update::update_news_seen
        ])
        .build(mock_context(noop_assets()))?;
    let webview = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    // What a page could add to name another file: none of it is read.
    let choice = json!({
        "version": "1.2.0",
        "url": "https://example.invalid/setup.exe",
        "path": "setup.exe",
        "signature": "made up",
    });

    assert_eq!(
        invoke(&webview, "update_state", json!({}))?["phase"],
        "idle"
    );
    assert_eq!(
        invoke(&webview, "update_news_seen", json!({}))?["news"],
        false
    );
    assert_eq!(
        invoke(&webview, "update_check", json!({}))?["offered"],
        "1.2.0"
    );
    assert_eq!(
        invoke(&webview, "update_not_now", choice.clone())?["phase"],
        "idle"
    );
    invoke(&webview, "update_check", json!({}))?;
    source.hold();
    assert_eq!(invoke(&webview, "update_start", choice.clone())?, "started");
    assert_eq!(
        invoke(&webview, "update_skip", choice)?["phase"],
        "downloading"
    );
    Ok(())
}

#[test]
fn a_change_reaches_the_windows() -> TestResult {
    let dir = tempfile::tempdir()?;
    let source = Arc::new(FakeUpdateSource::default());
    source.push_look(Ok(Some(parse_version("1.2.0").map_err(|_| "a version")?)));
    let service = UpdateService::new(
        parse_version("1.1.0").map_err(|_| "a version")?,
        Some(idle(source)),
        dir.path(),
        Arc::new(FakeClock::new(UtcMillis(0))),
    );
    let app = mock_builder()
        .manage(service.clone())
        .build(mock_context(noop_assets()))?;
    let (heard, events) = mpsc::channel();
    app.listen_any(update::STATE_EVENT, move |event| {
        // The test may be over.
        let _ = heard.send(event.payload().to_owned());
    });

    update::tell_windows(app.handle());
    tauri::async_runtime::block_on(service.check());

    // Looking may be told too, or be over before it is read.
    loop {
        let payload = events.recv_timeout(Duration::from_secs(10))?;
        let snapshot: Value = serde_json::from_str(&payload)?;
        if snapshot["phase"] == "offered" {
            assert_eq!(snapshot["offered"], "1.2.0");
            return Ok(());
        }
    }
}

/// A player that, when the record is put back, asks the service for an update.
#[derive(Default)]
struct Asking {
    player: FakePlayback,
    service: OnceLock<(UpdateService, Version)>,
    answered: Mutex<Vec<Option<UpdateAnswer>>>,
}

#[async_trait]
impl PlaybackPort for Asking {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        self.player.play_side(uris, offset, position_ms).await
    }

    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        self.player.prime(context_uri, track_uri, position_ms).await
    }

    async fn pause(&self) -> PortResult<()> {
        self.player.pause().await
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        self.player.set_volume(percent).await
    }

    async fn volume(&self) -> PortResult<Option<DeviceVolume>> {
        self.player.volume().await
    }

    async fn release(&self) -> PortResult<()> {
        if let Some((service, version)) = self.service.get()
            && let Ok(mut answered) = self.answered.lock()
        {
            answered.push(service.start(version, false));
        }
        self.player.release().await
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        self.player.state().await
    }
}

#[test]
fn the_exit_closes_the_updates_before_anything_else() -> TestResult {
    let dir = tempfile::tempdir()?;
    let source = Arc::new(FakeUpdateSource::default());
    let offered = parse_version("1.2.0").map_err(|_| "a version")?;
    source.push_look(Ok(Some(offered.clone())));
    let service = UpdateService::new(
        parse_version("1.1.0").map_err(|_| "a version")?,
        Some(idle(source)),
        dir.path(),
        Arc::new(FakeClock::new(UtcMillis(0))),
    );
    tauri::async_runtime::block_on(service.check());
    let player = Arc::new(Asking::default());
    let (handle, task) = driver(
        player.clone(),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tauri::async_runtime::spawn(task.run());
    // A record is on, so closing puts it back.
    let album = Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: vec![Track {
            uri: "spotify:track:1".into(),
            title: "Track 1".into(),
            duration_ms: 60_000,
            disc_number: None,
        }],
    };
    let plan = pack(&album.tracks, PackingPolicy::default());
    tauri::async_runtime::block_on(handle.command(Command::Load { album, plan }))?;
    let app = mock_builder()
        .manage(service.clone())
        .manage(TurntableService::new(
            handle,
            Arc::new(InMemoryShelf::default()),
        ))
        .build(mock_context(noop_assets()))?;
    let _ = player.service.set((service, offered));

    on_run_event(app.handle(), &RunEvent::Exit);

    let answered = player.answered.lock().map_err(|_| "poisoned")?;
    assert_eq!(*answered, [None], "closed before the record was put back");
    Ok(())
}
