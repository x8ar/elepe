//! `turntable_drop_needle` through Tauri's own argument handling, with the
//! mock runtime. The command declares no arguments (choosing a side or a track
//! is `turntable_choose_side` and `turntable_choose_track`), so a webview that
//! still sends the `side` and `track` of slice 4d must be tolerated, not read.
//!
//! Tauri 2.11.6 (`ipc/command.rs`) looks each declared argument up by name in
//! the JSON payload and never iterates over it, so a key the command does not
//! declare is never looked at, whatever its type.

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
        disc_number: None,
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
fn without_a_payload_or_with_an_empty_one_the_side_starts_at_its_first_track() -> TestResult {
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
fn the_arguments_of_slice_4d_are_tolerated_but_no_longer_honoured() -> TestResult {
    // A webview that was not reloaded may still name a side and a track. The
    // drop starts at the cued track of the side on the platter instead.
    for (name, body) in [
        ("side and track", json!({ "side": 0, "track": 1 })),
        ("another side", json!({ "side": 1 })),
        ("a track alone", json!({ "track": 2 })),
    ] {
        let (answer, calls) = drop_needle(InvokeBody::Json(body))?;

        assert_eq!(phase(&answer), Some("playing"), "{name}: {answer:?}");
        assert_eq!(calls, plays(0), "{name}: the keys are not read");
    }
    Ok(())
}

#[test]
fn nulls_and_keys_of_any_type_are_ignored() -> TestResult {
    let body = json!({ "side": null, "track": "1", "something": "else", "target": { "side": 1 } });

    let (answer, calls) = drop_needle(InvokeBody::Json(body))?;

    assert_eq!(phase(&answer), Some("playing"), "{answer:?}");
    assert_eq!(calls, plays(0), "nothing in the payload counts");
    Ok(())
}
