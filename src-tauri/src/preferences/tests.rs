//! The preferences file against a temporary directory.

use std::fs;

use serde_json::json;

use super::{FILE_NAME, Preferences, PreferencesFile};

fn file_in(dir: &tempfile::TempDir) -> PreferencesFile {
    PreferencesFile::new(dir.path().join(FILE_NAME))
}

#[test]
fn a_first_launch_gets_the_defaults_with_the_crt_effect_on() {
    let dir = tempfile::tempdir().unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(
        loaded.preferences,
        Preferences {
            always_on_top: false,
            accessible_font: false,
            crt: true,
        }
    );
    assert_eq!(loaded.preferences, Preferences::default());
    assert_eq!(loaded.problem, None, "a missing file is not a problem");
}

#[test]
fn saved_choices_come_back() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);
    let chosen = Preferences {
        always_on_top: true,
        accessible_font: true,
        crt: false,
    };

    file.save(&chosen).unwrap();
    let loaded = file_in(&dir).load();

    assert_eq!(loaded.preferences, chosen);
    assert_eq!(loaded.problem, None);
}

#[test]
fn the_file_uses_camel_case_keys() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);

    file.save(&Preferences {
        always_on_top: true,
        accessible_font: false,
        crt: true,
    })
    .unwrap();

    let text = fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
    let value: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(
        value,
        json!({ "alwaysOnTop": true, "accessibleFont": false, "crt": true })
    );
}

#[test]
fn an_unreadable_file_gives_the_defaults_and_a_warning() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), "{ not json").unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(loaded.preferences, Preferences::default());
    let problem = loaded.problem.expect("a warning for a broken file");
    assert!(problem.contains(FILE_NAME), "{problem}");
}

#[test]
fn a_file_with_the_wrong_types_gives_the_defaults_and_a_warning() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(
        dir.path().join(FILE_NAME),
        r#"{ "alwaysOnTop": "yes", "crt": false }"#,
    )
    .unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(loaded.preferences, Preferences::default());
    assert!(loaded.problem.is_some());
}

#[test]
fn a_file_missing_a_key_keeps_the_default_for_that_key_and_ignores_extras() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(
        dir.path().join(FILE_NAME),
        r#"{ "alwaysOnTop": true, "fromTheFuture": 1 }"#,
    )
    .unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(
        loaded.preferences,
        Preferences {
            always_on_top: true,
            accessible_font: false,
            crt: true,
        }
    );
    assert_eq!(loaded.problem, None);
}

#[test]
fn saving_creates_the_directory_and_leaves_no_temporary_file() {
    let dir = tempfile::tempdir().unwrap();
    let nested = dir.path().join("config").join("elepe");
    let file = PreferencesFile::new(nested.join(FILE_NAME));

    file.save(&Preferences::default()).unwrap();
    file.save(&Preferences {
        crt: false,
        ..Preferences::default()
    })
    .unwrap();

    let names: Vec<_> = fs::read_dir(&nested)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, [FILE_NAME]);
    assert!(!file.load().preferences.crt);
}

#[test]
fn a_failed_write_leaves_the_previous_file_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);
    let before = Preferences {
        always_on_top: true,
        ..Preferences::default()
    };
    file.save(&before).unwrap();
    // A directory in the temporary file's place makes the write fail before
    // the rename, which is the point of writing to a temporary file first.
    fs::create_dir(dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();

    let result = file.save(&Preferences {
        accessible_font: true,
        ..before
    });

    assert!(result.is_err());
    assert_eq!(file.load().preferences, before);
}
