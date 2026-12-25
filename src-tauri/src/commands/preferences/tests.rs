//! The preferences use cases against a temporary directory and a fake window.

use std::fs;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::PreferencesService;
use crate::commands::error::ErrorCode;
use crate::preferences::{FILE_NAME, Preferences, PreferencesFile};
use crate::window::{AlwaysOnTop, WindowSizing};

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

/// A sizing that records the choices it was handed and reports a fixed list.
#[derive(Default)]
struct FakeSizing {
    applied: Mutex<Vec<Option<u32>>>,
    multiples: Vec<u32>,
}

impl WindowSizing for FakeSizing {
    fn apply(&self, choice: Option<u32>) {
        self.applied.lock().unwrap().push(choice);
    }

    fn multiples(&self) -> Vec<u32> {
        self.multiples.clone()
    }
}

struct Fixture {
    dir: tempfile::TempDir,
    window: Arc<FakeWindow>,
    sizing: Arc<FakeSizing>,
}

impl Fixture {
    fn new() -> Self {
        Self::with(FakeWindow::default())
    }

    fn with(window: FakeWindow) -> Self {
        Self::over(window, FakeSizing::default())
    }

    fn over(window: FakeWindow, sizing: FakeSizing) -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
            window: Arc::new(window),
            sizing: Arc::new(sizing),
        }
    }

    fn file(&self) -> PreferencesFile {
        PreferencesFile::new(self.dir.path().join(FILE_NAME))
    }

    /// The service as the app starts it, over whatever the file holds.
    fn service(&self) -> PreferencesService {
        let file = self.file();
        let loaded = file.load().preferences;
        PreferencesService::new(file, loaded, self.window.clone(), self.sizing.clone())
    }

    /// Puts `content` in the preferences file, as another version or a hand
    /// would.
    fn write(&self, content: &str) {
        fs::write(self.dir.path().join(FILE_NAME), content).unwrap();
    }

    /// What the preferences file holds.
    fn held(&self) -> Value {
        let text = fs::read_to_string(self.dir.path().join(FILE_NAME)).unwrap();
        serde_json::from_str(&text).unwrap()
    }

    /// A folder where the temporary file goes, so that a save fails.
    fn block_writing(&self) {
        fs::create_dir(self.dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();
    }

    fn unblock_writing(&self) {
        fs::remove_dir(self.dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();
    }

    /// A folder where the preferences file goes: it exists and cannot be read.
    fn block_reading(&self) {
        fs::create_dir(self.dir.path().join(FILE_NAME)).unwrap();
    }

    fn unblock_reading(&self) {
        fs::remove_dir(self.dir.path().join(FILE_NAME)).unwrap();
    }

    fn asked(&self) -> Vec<bool> {
        self.window.asked.lock().unwrap().clone()
    }

    fn sized(&self) -> Vec<Option<u32>> {
        self.sizing.applied.lock().unwrap().clone()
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

#[test]
fn set_hands_the_chosen_window_size_to_the_sizing_and_answers_what_it_stored() {
    let fixture = Fixture::new();
    let service = fixture.service();
    let chosen = Preferences {
        window_scale: Some(3),
        ..Preferences::default()
    };

    let stored = service.set(chosen);

    assert_eq!(stored, Ok(chosen));
    assert_eq!(fixture.sized(), [Some(3)]);
    assert_eq!(service.get().window_scale, Some(3));
    assert_eq!(fixture.file().load().preferences, chosen, "saved on disk");
}

#[test]
fn set_hands_automatic_to_the_sizing_when_the_choice_is_cleared() {
    let fixture = Fixture::new();
    let service = fixture.service();

    service
        .set(Preferences {
            window_scale: Some(2),
            ..Preferences::default()
        })
        .unwrap();
    service.set(Preferences::default()).unwrap();

    assert_eq!(fixture.sized(), [Some(2), None]);
    assert_eq!(fixture.file().load().preferences.window_scale, None);
}

/// A caller cannot ask for 1x, 0 or a size that never fits, however the
/// payload was built: such a choice is stored and applied as automatic.
#[test]
fn set_stores_a_window_size_outside_2_to_4_as_automatic_and_applies_that() {
    for outside in [0, 1, 5, 400] {
        let fixture = Fixture::new();
        let service = fixture.service();

        let stored = service
            .set(Preferences {
                window_scale: Some(outside),
                ..Preferences::default()
            })
            .unwrap();

        assert_eq!(stored.window_scale, None, "{outside}");
        assert_eq!(service.get().window_scale, None, "{outside}");
        assert_eq!(fixture.sized(), [None], "{outside}");
        assert_eq!(fixture.file().load().preferences.window_scale, None);
    }
}

#[test]
fn a_refused_pin_applies_no_size_and_saves_nothing() {
    let fixture = Fixture::with(FakeWindow {
        refuses: true,
        ..FakeWindow::default()
    });
    let service = fixture.service();

    let result = service.set(Preferences {
        always_on_top: true,
        window_scale: Some(2),
        ..Preferences::default()
    });

    assert!(result.is_err());
    assert_eq!(fixture.sized(), Vec::<Option<u32>>::new());
    assert_eq!(service.get(), Preferences::default());
    assert!(!fixture.dir.path().join(FILE_NAME).exists());
}

#[test]
fn a_failed_save_still_leaves_the_size_applied_for_this_session() {
    let fixture = Fixture::new();
    let service = fixture.service();
    fs::create_dir(fixture.dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();

    let error = service
        .set(Preferences {
            window_scale: Some(2),
            ..Preferences::default()
        })
        .unwrap_err();

    assert_eq!(error.code, ErrorCode::Storage);
    assert_eq!(
        fixture.sized(),
        [Some(2)],
        "the window already has the size"
    );
    assert_eq!(service.get().window_scale, Some(2));
}

#[test]
fn get_applies_nothing() {
    let fixture = Fixture::new();
    let service = fixture.service();

    let _ = service.get();
    let _ = service.sizes();

    assert_eq!(fixture.sized(), Vec::<Option<u32>>::new());
    assert_eq!(fixture.asked(), Vec::<bool>::new());
}

#[test]
fn sizes_answers_what_the_sizing_reports() {
    let fixture = Fixture::over(
        FakeWindow::default(),
        FakeSizing {
            multiples: vec![4, 3, 2],
            ..FakeSizing::default()
        },
    );

    assert_eq!(fixture.service().sizes().multiples, [4, 3, 2]);
}

#[test]
fn the_sizes_dto_is_an_object_with_a_multiples_array() {
    let fixture = Fixture::over(
        FakeWindow::default(),
        FakeSizing {
            multiples: vec![3, 2],
            ..FakeSizing::default()
        },
    );

    let value = serde_json::to_value(fixture.service().sizes()).unwrap();

    assert_eq!(value, json!({ "multiples": [3, 2] }));
}

/// Changes one thing from what is in force, as a key in Settings does.
fn press(service: &PreferencesService, change: impl FnOnce(&mut Preferences)) -> Preferences {
    let mut chosen = service.get();
    change(&mut chosen);
    service.set(chosen).unwrap();
    chosen
}

/// A value this version does not understand is shown as its default. Keeping
/// that default is no change, so the value stays.
#[test]
fn a_value_not_understood_stays_until_that_choice_changes() {
    let fixture = Fixture::new();
    fixture.write(r#"{ "crt": "soft" }"#);
    let service = fixture.service();

    press(&service, |chosen| chosen.always_on_top = true);
    assert_eq!(fixture.held()["crt"], json!("soft"));

    press(&service, |chosen| chosen.crt = false);
    assert_eq!(fixture.held()["crt"], json!(false));

    press(&service, |chosen| chosen.crt = true);
    assert_eq!(fixture.held()["crt"], json!(true));
}

#[test]
fn a_window_size_out_of_range_stays_until_a_size_is_chosen() {
    let fixture = Fixture::new();
    fixture.write(r#"{ "windowScale": 7 }"#);
    let service = fixture.service();

    press(&service, |chosen| chosen.accessible_font = true);
    assert_eq!(fixture.held()["windowScale"], json!(7));
    assert_eq!(service.get().window_scale, None);

    press(&service, |chosen| chosen.window_scale = Some(2));
    assert_eq!(fixture.held()["windowScale"], json!(2));
}

/// The defaults of a failed start are not choices: only what the listener
/// presses goes in, and the rest of the file comes back at the next start.
#[test]
fn a_file_not_read_at_start_keeps_what_the_listener_did_not_change() {
    let fixture = Fixture::new();
    fixture.block_reading();
    let service = fixture.service();
    fixture.unblock_reading();
    fixture.write(r#"{ "accessibleFont": true, "crt": false }"#);

    press(&service, |chosen| chosen.always_on_top = true);

    assert_eq!(
        fixture.held(),
        json!({
            "alwaysOnTop": true,
            "accessibleFont": true,
            "crt": false,
            "windowScale": null
        })
    );
    assert!(!service.get().accessible_font, "not until the next start");
    assert!(service.get().crt, "not until the next start");

    press(&service, |chosen| chosen.window_scale = Some(2));

    assert_eq!(fixture.held()["accessibleFont"], json!(true));
    assert_eq!(fixture.held()["crt"], json!(false));
    let restarted = fixture.service().get();
    assert!(restarted.accessible_font);
    assert!(!restarted.crt);
}

#[test]
fn a_file_missing_or_broken_at_start_and_good_at_the_save_keeps_its_choices() {
    for at_start in [None, Some("{ not json")] {
        let fixture = Fixture::new();
        if let Some(content) = at_start {
            fixture.write(content);
        }
        let service = fixture.service();
        fixture.write(r#"{ "accessibleFont": true }"#);

        press(&service, |chosen| chosen.always_on_top = true);

        assert_eq!(
            fixture.held()["accessibleFont"],
            json!(true),
            "{at_start:?}"
        );
        assert!(!service.get().accessible_font, "{at_start:?}");
    }
}

#[test]
fn a_change_made_by_hand_stays_unless_that_choice_is_changed() {
    let fixture = Fixture::new();
    fixture.write(r#"{ "accessibleFont": false, "crt": true }"#);
    let service = fixture.service();
    fixture.write(r#"{ "accessibleFont": true, "crt": false }"#);

    press(&service, |chosen| chosen.always_on_top = true);

    assert_eq!(fixture.held()["accessibleFont"], json!(true));
    assert_eq!(fixture.held()["crt"], json!(false));
    assert!(!service.get().accessible_font, "it shows at the next start");

    press(&service, |chosen| chosen.crt = false);
    press(&service, |chosen| chosen.crt = true);

    assert_eq!(fixture.held()["crt"], json!(true));
    assert_eq!(fixture.held()["accessibleFont"], json!(true));
}

/// The file never had the change that failed, so going back leaves nothing to
/// write.
#[test]
fn going_back_after_a_failed_save_leaves_nothing_pending() {
    let fixture = Fixture::new();
    fixture.write(r#"{ "crt": "soft" }"#);
    let service = fixture.service();
    fixture.block_writing();
    let mut off = service.get();
    off.crt = false;
    assert!(service.set(off).is_err());
    fixture.unblock_writing();

    press(&service, |chosen| chosen.crt = true);

    assert_eq!(fixture.held()["crt"], json!("soft"));
}

#[test]
fn a_failed_save_goes_out_with_the_next_one() {
    let fixture = Fixture::new();
    fixture.write("{}");
    let service = fixture.service();
    fixture.block_writing();
    let mut wanted = service.get();
    wanted.accessible_font = true;
    assert!(service.set(wanted).is_err());
    assert!(service.get().accessible_font, "it holds for the session");
    fixture.unblock_writing();
    // What another version wrote meanwhile does not undo the pending choice.
    fixture.write(r#"{ "accessibleFont": false }"#);

    press(&service, |chosen| chosen.always_on_top = true);

    assert_eq!(fixture.held()["accessibleFont"], json!(true));
    assert_eq!(fixture.held()["alwaysOnTop"], json!(true));
}

#[test]
fn a_file_gone_at_the_save_is_written_with_the_four_choices_in_force() {
    let fixture = Fixture::new();
    fixture.write(r#"{ "accessibleFont": true }"#);
    let service = fixture.service();
    fs::remove_file(fixture.dir.path().join(FILE_NAME)).unwrap();

    press(&service, |chosen| chosen.always_on_top = true);

    assert_eq!(
        fixture.held(),
        json!({
            "alwaysOnTop": true,
            "accessibleFont": true,
            "crt": true,
            "windowScale": null
        })
    );
}

#[test]
fn a_file_still_unreadable_at_the_save_is_not_replaced() {
    let fixture = Fixture::new();
    fixture.block_reading();
    let service = fixture.service();
    let mut chosen = service.get();
    chosen.always_on_top = true;

    let error = service.set(chosen).unwrap_err();

    assert_eq!(error.code, ErrorCode::Storage);
    assert!(service.get().always_on_top, "it holds for the session");
    let path = fixture.dir.path().join(FILE_NAME);
    assert!(path.is_dir(), "what was there is still there");
    let names = fs::read_dir(fixture.dir.path()).unwrap().count();
    assert_eq!(names, 1, "nothing was written");
}

#[test]
fn a_broken_file_that_cannot_be_kept_aside_fails_the_save_and_the_choice_holds() {
    let fixture = Fixture::new();
    fixture.write("{ not json");
    let kept = fixture.dir.path().join("preferences.unreadable.json");
    fs::create_dir(&kept).unwrap();
    fs::write(kept.join("inside"), "x").unwrap();
    let service = fixture.service();
    let mut chosen = service.get();
    chosen.accessible_font = true;

    let error = service.set(chosen).unwrap_err();

    assert_eq!(error.code, ErrorCode::Storage);
    assert!(service.get().accessible_font, "it holds for the session");
    let path = fixture.dir.path().join(FILE_NAME);
    assert_eq!(fs::read_to_string(path).unwrap(), "{ not json");
}
