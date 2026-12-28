//! The requests of updates through Tauri's own argument handling, with the
//! mock runtime: a choice reads a version and nothing else, and a yes runs on
//! the async runtime, which the download it starts needs.

use std::error::Error;
use std::sync::{Arc, mpsc};
use std::time::Duration;

use elepe_core::model::UtcMillis;
use elepe_core::testing::{
    FakeClock, FakePlayback, FakeUpdateSource, InMemoryListenLog, InMemoryShelf,
};
use elepe_core::update::parse_version;
use elepe_lib::commands::turntable::TurntableService;
use elepe_lib::commands::update;
use elepe_lib::runtime::{Event, EventSink, RuntimeClock, driver, recorder};
use elepe_lib::update::install::{Listening, Source};
use elepe_lib::update::service::UpdateService;
use serde_json::{Value, json};
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::noop_assets;
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context};
use tauri::webview::InvokeRequest;
use tauri::{Listener, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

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
fn the_five_requests_answer_through_the_bridge() -> TestResult {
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
            update::update_skip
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
