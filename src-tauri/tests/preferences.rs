//! The preferences commands through Tauri's mock runtime and the same wiring
//! the real app uses (`manage_preferences`): the saved choices are what the
//! webview reads at start-up, a change is stored for the next run, and the
//! payload is the one the typed client sends.
//!
//! The mock runtime does not track the always-on-top flag or visibility, so
//! the order of "pin, then show" is covered with a fake window in
//! `window::tests`; what is covered here is that the service the commands use
//! starts from the file.

use std::error::Error;
use std::path::Path;
use std::sync::Arc;

use elepe_lib::manage_preferences;
use elepe_lib::preferences::{FILE_NAME, Preferences, PreferencesFile};
use elepe_lib::window::Fit;
use serde_json::{Value, json};
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::noop_assets;
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context};
use tauri::webview::{InvokeRequest, WebviewWindow};
use tauri::{App, WebviewUrl, WebviewWindowBuilder};

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

/// The app as it is right after launch with its preferences in `dir`, its
/// window and the fit the window shares with the preferences.
fn launched_with_fit(
    dir: &Path,
) -> TestResult<(App<MockRuntime>, WebviewWindow<MockRuntime>, Arc<Fit>)> {
    let app = mock_builder()
        .invoke_handler(tauri::generate_handler![
            elepe_lib::commands::preferences::preferences_get,
            elepe_lib::commands::preferences::preferences_set,
            elepe_lib::commands::preferences::window_sizes,
        ])
        .build(mock_context(noop_assets()))?;
    let window = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    let fit = Arc::new(Fit::default());
    manage_preferences(
        app.handle(),
        PreferencesFile::new(dir.join(FILE_NAME)),
        &window,
        fit.clone(),
    );
    Ok((app, window, fit))
}

/// The app as it is right after launch with its preferences in `dir`, and its
/// window.
fn launched(dir: &Path) -> TestResult<(App<MockRuntime>, WebviewWindow<MockRuntime>)> {
    let (app, window, _fit) = launched_with_fit(dir)?;
    Ok((app, window))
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
fn a_first_launch_reads_the_defaults_with_the_crt_effect_on() -> TestResult {
    let dir = tempfile::tempdir()?;
    let (_app, window) = launched(dir.path())?;

    let answer = invoke(&window, "preferences_get", json!({}))?;

    assert_eq!(
        answer,
        Ok(json!({
            "alwaysOnTop": false,
            "accessibleFont": false,
            "crt": true,
            "windowScale": null
        }))
    );
    Ok(())
}

#[test]
fn a_launch_over_saved_choices_reads_them() -> TestResult {
    let dir = tempfile::tempdir()?;
    PreferencesFile::new(dir.path().join(FILE_NAME)).save(
        &Preferences {
            always_on_top: true,
            accessible_font: true,
            crt: false,
            window_scale: None,
        },
        &Preferences::default(),
    )?;
    let (_app, window) = launched(dir.path())?;

    let answer = invoke(&window, "preferences_get", json!({}))?;

    assert_eq!(
        answer,
        Ok(json!({
            "alwaysOnTop": true,
            "accessibleFont": true,
            "crt": false,
            "windowScale": null
        }))
    );
    Ok(())
}

#[test]
fn a_launch_over_a_broken_file_still_reads_the_defaults() -> TestResult {
    let dir = tempfile::tempdir()?;
    std::fs::write(dir.path().join(FILE_NAME), "not json at all")?;
    let (_app, window) = launched(dir.path())?;

    let answer = invoke(&window, "preferences_get", json!({}))?;

    assert_eq!(
        answer,
        Ok(json!({
            "alwaysOnTop": false,
            "accessibleFont": false,
            "crt": true,
            "windowScale": null
        }))
    );
    Ok(())
}

#[test]
fn a_launch_over_one_value_not_understood_reads_the_other_three() -> TestResult {
    let dir = tempfile::tempdir()?;
    std::fs::write(
        dir.path().join(FILE_NAME),
        r#"{ "alwaysOnTop": true, "accessibleFont": true, "crt": "soft", "windowScale": 2 }"#,
    )?;
    let (_app, window) = launched(dir.path())?;

    let answer = invoke(&window, "preferences_get", json!({}))?;

    assert_eq!(
        answer,
        Ok(json!({
            "alwaysOnTop": true,
            "accessibleFont": true,
            "crt": true,
            "windowScale": 2
        }))
    );
    Ok(())
}

#[test]
fn a_change_made_through_the_command_is_what_the_next_launch_reads() -> TestResult {
    let dir = tempfile::tempdir()?;
    {
        let (_app, window) = launched(dir.path())?;
        let answer = invoke(
            &window,
            "preferences_set",
            json!({ "preferences": {
                "alwaysOnTop": true, "accessibleFont": true, "crt": false, "windowScale": null
            } }),
        )?;
        assert_eq!(
            answer,
            Ok(json!({
                "alwaysOnTop": true,
                "accessibleFont": true,
                "crt": false,
                "windowScale": null
            }))
        );
    }

    let (_app, window) = launched(dir.path())?;
    let answer = invoke(&window, "preferences_get", json!({}))?;

    assert_eq!(
        answer,
        Ok(json!({
            "alwaysOnTop": true,
            "accessibleFont": true,
            "crt": false,
            "windowScale": null
        }))
    );
    Ok(())
}

#[test]
fn a_saved_window_size_is_read_at_launch() -> TestResult {
    let dir = tempfile::tempdir()?;
    PreferencesFile::new(dir.path().join(FILE_NAME)).save(
        &Preferences {
            window_scale: Some(2),
            ..Preferences::default()
        },
        &Preferences::default(),
    )?;
    let (_app, window) = launched(dir.path())?;

    let answer = invoke(&window, "preferences_get", json!({}))?;

    assert_eq!(
        answer,
        Ok(json!({
            "alwaysOnTop": false,
            "accessibleFont": false,
            "crt": true,
            "windowScale": 2
        }))
    );
    Ok(())
}

#[test]
fn the_launch_seeds_the_fit_with_the_saved_window_size() -> TestResult {
    let dir = tempfile::tempdir()?;
    PreferencesFile::new(dir.path().join(FILE_NAME)).save(
        &Preferences {
            window_scale: Some(3),
            ..Preferences::default()
        },
        &Preferences::default(),
    )?;

    let (_app, _window, fit) = launched_with_fit(dir.path())?;

    assert_eq!(fit.choice(), Some(3));
    Ok(())
}

#[test]
fn a_launch_with_no_saved_size_leaves_the_fit_on_automatic() -> TestResult {
    let dir = tempfile::tempdir()?;

    let (_app, _window, fit) = launched_with_fit(dir.path())?;

    assert_eq!(fit.choice(), None);
    Ok(())
}

#[test]
fn a_window_size_set_through_preferences_set_reaches_the_fit_and_is_what_the_next_launch_reads()
-> TestResult {
    let dir = tempfile::tempdir()?;
    {
        let (_app, window, fit) = launched_with_fit(dir.path())?;
        let answer = invoke(
            &window,
            "preferences_set",
            json!({ "preferences": {
                "alwaysOnTop": false, "accessibleFont": false, "crt": true, "windowScale": 2
            } }),
        )?;
        assert_eq!(
            answer,
            Ok(json!({
                "alwaysOnTop": false,
                "accessibleFont": false,
                "crt": true,
                "windowScale": 2
            }))
        );
        assert_eq!(fit.choice(), Some(2), "the fit the window re-fits with");
    }

    let (_app, _window, fit) = launched_with_fit(dir.path())?;

    assert_eq!(fit.choice(), Some(2));
    Ok(())
}

#[test]
fn a_window_size_nobody_offers_reaches_the_fit_as_automatic() -> TestResult {
    let dir = tempfile::tempdir()?;
    let (_app, window, fit) = launched_with_fit(dir.path())?;

    let answer = invoke(
        &window,
        "preferences_set",
        json!({ "preferences": {
            "alwaysOnTop": false, "accessibleFont": false, "crt": true, "windowScale": 1
        } }),
    )?;

    assert_eq!(
        answer.map(|stored| stored["windowScale"].clone()),
        Ok(json!(null))
    );
    assert_eq!(fit.choice(), None);
    Ok(())
}

/// The mock runtime has no real monitor, so only the shape is checked; the
/// list itself is covered in `window::tests`.
#[test]
fn window_sizes_answers_an_object_with_a_multiples_array() -> TestResult {
    let dir = tempfile::tempdir()?;
    let (_app, window) = launched(dir.path())?;

    let answer = invoke(&window, "window_sizes", json!({}))?;

    let sizes = answer.expect("the command is registered and allowed");
    assert!(sizes["multiples"].is_array(), "{sizes}");
    Ok(())
}
