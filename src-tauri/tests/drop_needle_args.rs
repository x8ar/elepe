//! `turntable_drop_needle` through Tauri's own argument handling, with the
//! mock runtime: what the webview may omit or add while the UI still sends the
//! `side` and `track` of slice 4d, and what it may not send at all.
//!
//! Tauri 2.11.6 (`ipc/command.rs`) looks each declared argument up by name in
//! the JSON payload: a missing key reads as `None` for an `Option`, and a key
//! the command does not declare is never looked at.

use std::error::Error;
use std::sync::Arc;

use elepe_core::model::{Album, Track};
use elepe_core::ports::ShelfRepo;
use elepe_core::testing::{FakePlayback, InMemoryShelf, PlaybackCall};
use elepe_lib::commands::turntable::{self, TurntableService};
use elepe_lib::runtime::{Event, EventSink, RuntimeClock, driver};
use serde_json::{Value, json};
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::noop_assets;
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context};
use tauri::webview::InvokeRequest;
use tauri::{App, WebviewUrl, WebviewWindowBuilder};

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

struct Silent;

impl EventSink for Silent {
    fn emit(&self, _event: Event) {}
}

fn track(n: u32) -> Track {
    Track {
        uri: format!("spotify:track:{n}"),
        title: format!("Track {n}"),
        duration_ms: 10 * 60_000,
    }
}

/// An app with the turntable command registered and a four-track record on
/// the platter, needle up.
fn app_with_a_record() -> TestResult<(App<MockRuntime>, Arc<FakePlayback>)> {
    let album = Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: (1..=4).map(track).collect(),
    };
    let repo = Arc::new(InMemoryShelf::default());
    let device = Arc::new(FakePlayback::new());
    let (handle, task) = driver(
        device.clone(),
        Arc::new(RuntimeClock::new()),
        Arc::new(Silent),
    );
    tauri::async_runtime::spawn(task.run());
    let service = TurntableService::new(handle, repo.clone());
    tauri::async_runtime::block_on(async {
        repo.upsert(&[album]).await?;
        service
            .load("lp")
            .await
            .map_err(|error| format!("{error:?}"))?;
        TestResult::Ok(())
    })?;
    let app = mock_builder()
        .manage(service)
        .invoke_handler(tauri::generate_handler![turntable::turntable_drop_needle])
        .build(mock_context(noop_assets()))?;
    Ok((app, device))
}

/// What the webview got back, and what the player was asked to do meanwhile.
type Outcome = (Result<Value, Value>, Vec<PlaybackCall>);

/// Invokes `turntable_drop_needle` with `body` as the webview would.
fn drop_needle(body: InvokeBody) -> TestResult<Outcome> {
    let (app, device) = app_with_a_record()?;
    let webview = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    let origin = if cfg!(any(windows, target_os = "android")) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    let request = InvokeRequest {
        cmd: "turntable_drop_needle".into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: origin.parse()?,
        body,
        headers: HeaderMap::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    let answer = match get_ipc_response(&webview, request) {
        Ok(body) => Ok(body.deserialize::<Value>()?),
        Err(error) => Err(error),
    };
    Ok((answer, device.calls()))
}

fn plays(offset: usize) -> Vec<PlaybackCall> {
    vec![PlaybackCall::Play {
        uris: vec!["spotify:track:1".into(), "spotify:track:2".into()],
        offset,
        position_ms: 0,
    }]
}

fn phase(answer: &Result<Value, Value>) -> Option<&str> {
    answer.as_ref().ok()?["phase"].as_str()
}

#[test]
fn without_a_payload_or_with_an_empty_one_the_arguments_read_as_none() -> TestResult {
    for (name, body) in [
        ("no payload", InvokeBody::default()),
        ("empty object", InvokeBody::Json(json!({}))),
    ] {
        let (answer, calls) = drop_needle(body)?;

        assert_eq!(phase(&answer), Some("playing"), "{name}: {answer:?}");
        assert_eq!(
            calls,
            plays(0),
            "{name}: the side starts at its first track"
        );
    }
    Ok(())
}

#[test]
fn the_legacy_arguments_still_reach_the_service() -> TestResult {
    let (answer, calls) = drop_needle(InvokeBody::Json(json!({ "side": 0, "track": 1 })))?;

    assert_eq!(phase(&answer), Some("playing"), "{answer:?}");
    assert_eq!(calls, plays(1));
    Ok(())
}

#[test]
fn nulls_and_keys_the_command_does_not_declare_are_ignored() -> TestResult {
    let body = json!({ "side": null, "track": 1, "something": "else", "target": { "side": 1 } });

    let (answer, calls) = drop_needle(InvokeBody::Json(body))?;

    assert_eq!(phase(&answer), Some("playing"), "{answer:?}");
    assert_eq!(calls, plays(1), "only the declared keys count");
    Ok(())
}

#[test]
fn an_argument_of_the_wrong_type_is_rejected_before_the_service_runs() -> TestResult {
    let (answer, calls) = drop_needle(InvokeBody::Json(json!({ "side": "A" })))?;

    assert!(answer.is_err(), "{answer:?}");
    assert_eq!(calls, [], "the player was asked for something");
    Ok(())
}
