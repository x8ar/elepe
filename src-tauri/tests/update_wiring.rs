//! Which copy gets a source of updates, through the wiring `run()` uses, under
//! Tauri's mock runtime.
//!
//! Nothing here looks: no timer is started and no request is made. As a second
//! guard, the address of the settings is replaced by one of this computer that
//! nothing answers, before any app is built.

use std::error::Error;
use std::sync::Arc;

use elepe_core::model::{Album, Track};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::testing::FakePlayback;
use elepe_core::turntable::Command;
use elepe_core::update::Phase;
use elepe_lib::commands::turntable::TurntableService;
use elepe_lib::database_key::MemoryKeyStore;
use elepe_lib::identity::Identity;
use elepe_lib::runtime::RecorderSink;
use elepe_lib::update::service::UpdateService;
use elepe_lib::update::source_for;
use elepe_lib::{manage_listening, manage_updates, storage};
use serde_json::{Value, json};
use tauri::test::{MockRuntime, mock_builder};
use tauri::{App, Context, Manager};
use tempfile::TempDir;

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

/// The settings of a copy of `identity`, with an address that leads nowhere.
fn settings(identity: Identity) -> TestResult<Context<MockRuntime>> {
    let mut context = elepe_lib::context::<MockRuntime>(identity);
    let section = context
        .config_mut()
        .plugins
        .0
        .get_mut("updater")
        .ok_or("no updater section")?;
    section["endpoints"] = json!(["https://127.0.0.1:9/latest.json"]);
    Ok(context)
}

/// The app after the turntable is wired and before the updates are.
fn listening(context: Context<MockRuntime>) -> TestResult<(App<MockRuntime>, TempDir)> {
    let dir = tempfile::tempdir()?;
    let storage =
        storage::open(dir.path(), &MemoryKeyStore::with(7)).map_err(|_| "the database")?;
    let app = mock_builder().build(context)?;
    manage_listening(app.handle(), Arc::new(FakePlayback::new()), storage);
    Ok((app, dir))
}

/// The app with its updates wired as `run()` wires them.
fn wired(
    identity: Identity,
    context: Context<MockRuntime>,
) -> TestResult<(App<MockRuntime>, TempDir)> {
    let (app, dir) = listening(context)?;
    manage_updates(app.handle(), identity, dir.path());
    Ok((app, dir))
}

fn phase(app: &App<MockRuntime>) -> Option<Phase> {
    app.state::<UpdateService>().snapshot().phase
}

#[test]
fn a_release_copy_has_a_source_of_updates_and_the_plugin() -> TestResult {
    let (app, _dir) = wired(Identity::Release, settings(Identity::Release)?)?;

    assert_eq!(phase(&app), Some(Phase::Idle));
    // Removing says whether it was there.
    assert!(app.handle().remove_plugin("updater"));
    Ok(())
}

#[test]
fn a_development_copy_has_neither_and_every_request_answers_off() -> TestResult {
    let (app, _dir) = wired(Identity::Development, settings(Identity::Development)?)?;
    let updates = app.state::<UpdateService>().inner().clone();

    assert_eq!(phase(&app), None);
    assert_eq!(tauri::async_runtime::block_on(updates.check()).phase, None);
    assert!(!app.handle().remove_plugin("updater"));
    Ok(())
}

/// A plugin that cannot be set up must not stop Elepé, nor leave a source that
/// would panic at its first look.
#[test]
fn a_release_copy_with_settings_it_cannot_use_starts_without_updates() -> TestResult {
    let mut context = settings(Identity::Release)?;
    context.config_mut().plugins.0.remove("updater");

    let (app, _dir) = wired(Identity::Release, context)?;

    assert_eq!(phase(&app), None);
    assert!(!app.handle().remove_plugin("updater"));
    Ok(())
}

/// The install puts away the record and the history of this app, not of others
/// made beside them.
#[test]
fn the_source_of_a_release_copy_holds_the_turntable_and_history_of_the_app() -> TestResult {
    let (app, _dir) = listening(settings(Identity::Release)?)?;

    let source = source_for(app.handle(), Identity::Release).ok_or("no source")?;

    let recorder = app.state::<Arc<RecorderSink>>();
    assert!(Arc::ptr_eq(&source.listening.history, recorder.inner()));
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
    let plan = pack(&album.tracks, PackingPolicy::default());
    tauri::async_runtime::block_on(async {
        source
            .listening
            .driver
            .command(Command::Load { album, plan })
            .await?;
        let shown = app.state::<TurntableService>().state().await;
        let shown: Value = serde_json::to_value(shown.map_err(|_| "no state")?)?;
        assert_eq!(shown["album_id"], "lp");
        TestResult::Ok(())
    })
}
