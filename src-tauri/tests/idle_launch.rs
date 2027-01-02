//! Launching the app, through Tauri's mock runtime and the same wiring the
//! real app uses (`manage_listening`): the turntable starts idle, the history
//! commands answer from the database, and the player is never asked to play
//! or pause. Opening Elepé must never start sound.
//!
//! The real `run()` cannot be used here (it builds the real runtime and
//! reads the OS credential store), so this covers everything after the
//! Spotify ports are built, with a recording player standing in for Spotify.
//! A `tauri-driver` end-to-end run was judged not worth its infrastructure
//! (see the slice 5a notes in the change's apply-progress).

use std::error::Error;
use std::path::Path;
use std::sync::Arc;

use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::ports::{AlbumListenStatus, PlayRecord, PlaySource};
use elepe_core::testing::{FakePlayback, PlaybackCall};
use elepe_lib::commands::{history, turntable, volume};
use elepe_lib::database_key::MemoryKeyStore;
use elepe_lib::manage_listening;
use elepe_lib::storage;
use elepe_store::OpenFailure;
use serde_json::{Value, json};
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::noop_assets;
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context};
use tauri::webview::{InvokeRequest, WebviewWindow};
use tauri::{App, WebviewUrl, WebviewWindowBuilder};

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

/// 2023-11-14T22:13:20Z.
const T0: i64 = 1_700_000_000_000;

/// The storage of `dir`, or the word of the case that stopped it.
fn opened(dir: &Path) -> TestResult<storage::Storage> {
    Ok(storage::open(dir, &MemoryKeyStore::with(7)).map_err(OpenFailure::code)?)
}

/// The database of an earlier run: one play and one album heard in full.
fn seed(dir: &Path) -> TestResult {
    let before = opened(dir)?;
    let album = Album {
        id: "lp".into(),
        uri: "spotify:album:lp".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: vec![Track {
            uri: "spotify:track:1".into(),
            title: "One".into(),
            duration_ms: 60_000,
            disc_number: None,
        }],
    };
    tauri::async_runtime::block_on(async {
        before.shelf.upsert(&[album]).await?;
        before
            .plays
            .insert(&[PlayRecord {
                track_uri: "spotify:track:9".into(),
                title: "Heard yesterday".into(),
                artists: vec!["Artist".into()],
                played_at: UtcMillis(T0),
                context_uri: None,
                source: PlaySource::RecentlyPlayed,
            }])
            .await?;
        let listen = before
            .listens
            .start_album("lp", UtcMillis(T0 - 1_000))
            .await?;
        before
            .listens
            .finish_album(listen, AlbumListenStatus::Complete, UtcMillis(T0))
            .await?;
        TestResult::Ok(())
    })
}

/// The app as it is right after launch over the database in `dir`, and the
/// player it would talk to.
fn launched(dir: &Path) -> TestResult<(App<MockRuntime>, Arc<FakePlayback>)> {
    let device = Arc::new(FakePlayback::new());
    let app = mock_builder()
        .invoke_handler(tauri::generate_handler![
            turntable::turntable_state,
            volume::volume_get,
            volume::volume_set,
            history::history_recent,
            history::history_albums,
        ])
        .build(mock_context(noop_assets()))?;
    manage_listening(app.handle(), device.clone(), opened(dir)?);
    Ok((app, device))
}

fn window(app: &App<MockRuntime>) -> TestResult<WebviewWindow<MockRuntime>> {
    Ok(WebviewWindowBuilder::new(app, "main", WebviewUrl::default()).build()?)
}

/// Invokes `command` as the webview would and returns what it answered.
fn invoke(
    window: &WebviewWindow<MockRuntime>,
    command: &str,
    body: Value,
) -> TestResult<Result<Value, Value>> {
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
        body: InvokeBody::Json(body),
        headers: HeaderMap::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    Ok(match get_ipc_response(window, request) {
        Ok(body) => Ok(body.deserialize::<Value>()?),
        Err(error) => Err(error),
    })
}

#[test]
fn a_first_launch_is_idle_with_an_empty_history_and_asks_the_player_for_nothing() -> TestResult {
    let dir = tempfile::tempdir()?;
    let (app, device) = launched(dir.path())?;
    let window = window(&app)?;

    let state = invoke(&window, "turntable_state", json!({}))?;
    let recent = invoke(&window, "history_recent", json!({ "limit": 10 }))?;
    let albums = invoke(&window, "history_albums", json!({}))?;

    assert_eq!(state.map(|s| s["phase"].clone()), Ok(json!("idle")));
    assert_eq!(recent, Ok(json!([])));
    assert_eq!(albums, Ok(json!([])));
    assert_eq!(device.calls(), [], "the player was asked for something");
    Ok(())
}

#[test]
fn a_launch_over_an_earlier_history_shows_it_and_still_plays_nothing() -> TestResult {
    let dir = tempfile::tempdir()?;
    seed(dir.path())?;
    let (app, device) = launched(dir.path())?;
    let window = window(&app)?;

    let state = invoke(&window, "turntable_state", json!({}))?;
    let recent = invoke(&window, "history_recent", json!({ "limit": 10 }))?;
    let albums = invoke(&window, "history_albums", json!({}))?;

    assert_eq!(state.map(|s| s["phase"].clone()), Ok(json!("idle")));
    assert_eq!(
        recent,
        Ok(json!([{
            "title": "Heard yesterday",
            "artists": ["Artist"],
            "played_at": "2023-11-14T22:13:20.000Z"
        }]))
    );
    assert_eq!(
        albums,
        Ok(json!([{
            "album_id": "lp",
            "title": "Record",
            "artists": ["Artist"],
            "completed_at": "2023-11-14T22:13:20.000Z"
        }]))
    );
    assert_eq!(device.calls(), [], "the player was asked for something");
    Ok(())
}

#[test]
fn the_volume_commands_reach_the_player_and_never_the_turntable() -> TestResult {
    let dir = tempfile::tempdir()?;
    let (app, device) = launched(dir.path())?;
    let window = window(&app)?;

    let before = invoke(&window, "volume_get", json!({}))?;
    let set = invoke(&window, "volume_set", json!({ "percent": 300 }))?;
    let state = invoke(&window, "turntable_state", json!({}))?;

    assert_eq!(before, Ok(json!({ "state": "no_device" })));
    assert_eq!(set, Ok(json!({ "state": "level", "percent": 100 })));
    assert_eq!(state.map(|s| s["phase"].clone()), Ok(json!("idle")));
    assert_eq!(device.calls(), [PlaybackCall::SetVolume(100)]);
    Ok(())
}
