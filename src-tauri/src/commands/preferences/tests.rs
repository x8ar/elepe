//! The preferences use cases against a temporary directory and a fake window.

use std::fs;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::PreferencesService;
use crate::commands::error::ErrorCode;
use crate::preferences::{FILE_NAME, Preferences, PreferencesFile};
use crate::window::AlwaysOnTop;

/// A window that records what it was asked and can be made to refuse.
#[derive(Default)]
struct FakeWindow {
    asked: Mutex<Vec<bool>>,
    refuses: bool,
}

impl AlwaysOnTop for FakeWindow {
    fn set_always_on_top(&self, on_top: bool) -> Result<(), String> {
        self.asked.lock().unwrap().push(on_top);
        if self.refuses {
            Err("the window is gone".into())
        } else {
            Ok(())
        }
    }
}

struct Fixture {
    dir: tempfile::TempDir,
    window: Arc<FakeWindow>,
}

impl Fixture {
    fn new() -> Self {
        Self::with(FakeWindow::default())
    }

    fn with(window: FakeWindow) -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
            window: Arc::new(window),
        }
    }

    fn file(&self) -> PreferencesFile {
        PreferencesFile::new(self.dir.path().join(FILE_NAME))
    }

    /// The service as the app starts it, over whatever the file holds.
    fn service(&self) -> PreferencesService {
        let file = self.file();
        let loaded = file.load().preferences;
        PreferencesService::new(file, loaded, self.window.clone())
    }

    fn asked(&self) -> Vec<bool> {
        self.window.asked.lock().unwrap().clone()
    }
}

#[test]
fn get_answers_the_defaults_on_a_first_launch() {
    let fixture = Fixture::new();

    assert_eq!(
        fixture.service().get(),
        Preferences {
            always_on_top: false,
            accessible_font: false,
            crt: true,
            window_scale: None,
        }
    );
    assert_eq!(
        fixture.asked(),
        Vec::<bool>::new(),
        "reading changes nothing on the window"
    );
}

#[test]
fn set_pins_the_window_saves_and_answers_what_it_stored() {
    let fixture = Fixture::new();
    let service = fixture.service();
    let chosen = Preferences {
        always_on_top: true,
        accessible_font: true,
        crt: false,
        window_scale: Some(2),
    };

    let stored = service.set(chosen);

    assert_eq!(stored, Ok(chosen));
    assert_eq!(service.get(), chosen);
    assert_eq!(fixture.asked(), [true]);
    assert_eq!(fixture.file().load().preferences, chosen, "saved on disk");
}

#[test]
fn a_choice_survives_a_restart() {
    let fixture = Fixture::new();
    fixture
        .service()
        .set(Preferences {
            accessible_font: true,
            ..Preferences::default()
        })
        .unwrap();

    let restarted = fixture.service();

    assert!(restarted.get().accessible_font);
    assert!(restarted.get().crt, "the other keys keep their value");
}

#[test]
fn set_unpins_the_window_when_the_choice_is_off() {
    let fixture = Fixture::new();
    let service = fixture.service();

    service
        .set(Preferences {
            always_on_top: true,
            ..Preferences::default()
        })
        .unwrap();
    service.set(Preferences::default()).unwrap();

    assert_eq!(fixture.asked(), [true, false]);
    assert!(!service.get().always_on_top);
}

#[test]
fn a_window_that_refuses_changes_nothing_and_saves_nothing() {
    let fixture = Fixture::with(FakeWindow {
        refuses: true,
        ..FakeWindow::default()
    });
    let service = fixture.service();

    let error = service
        .set(Preferences {
            always_on_top: true,
            ..Preferences::default()
        })
        .unwrap_err();

    assert_eq!(error.code, ErrorCode::Unexpected);
    assert_eq!(service.get(), Preferences::default());
    assert!(!fixture.dir.path().join(FILE_NAME).exists());
}

#[test]
fn a_failed_save_is_reported_but_the_choice_holds_for_this_session() {
    let fixture = Fixture::new();
    let service = fixture.service();
    fs::create_dir(fixture.dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();
    let chosen = Preferences {
        always_on_top: true,
        ..Preferences::default()
    };

    let error = service.set(chosen).unwrap_err();

    assert_eq!(error.code, ErrorCode::Storage);
    assert!(error.retryable);
    assert_eq!(
        service.get(),
        chosen,
        "the window is pinned, so the app says so"
    );
    assert_eq!(fixture.asked(), [true]);
}

#[test]
fn errors_carry_fixed_copy_and_never_a_path_or_os_text() {
    let fixture = Fixture::new();
    let service = fixture.service();
    fs::create_dir(fixture.dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();

    let error = service.set(Preferences::default()).unwrap_err();
    let text = serde_json::to_string(&error).unwrap();

    assert!(
        !text.contains(&*fixture.dir.path().to_string_lossy()),
        "{text}"
    );
    assert!(!text.contains("Access"), "{text}");
}

#[test]
fn the_dto_uses_camel_case_keys_and_nothing_else() {
    let value: Value = serde_json::to_value(Preferences::default()).unwrap();

    assert_eq!(
        value,
        json!({
            "alwaysOnTop": false,
            "accessibleFont": false,
            "crt": true,
            "windowScale": null
        })
    );
}

#[test]
fn the_dto_accepts_a_partial_payload() {
    let parsed: Preferences = serde_json::from_value(json!({ "crt": false })).unwrap();

    assert_eq!(
        parsed,
        Preferences {
            crt: false,
            ..Preferences::default()
        }
    );
    assert_eq!(parsed.window_scale, None, "an absent key is automatic");
}

#[test]
fn the_dto_carries_a_window_size_as_a_number_or_null() {
    let two: Preferences = serde_json::from_value(json!({ "windowScale": 2 })).unwrap();
    let automatic: Preferences = serde_json::from_value(json!({ "windowScale": null })).unwrap();

    assert_eq!(two.window_scale, Some(2));
    assert_eq!(automatic.window_scale, None);
}
