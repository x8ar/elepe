//! The preferences file against a temporary directory.

use std::fs;

use serde_json::{Value, json};

use super::{FILE_NAME, Loaded, Preferences, PreferencesFile};

fn file_in(dir: &tempfile::TempDir) -> PreferencesFile {
    PreferencesFile::new(dir.path().join(FILE_NAME))
}

/// No choice listed as not understood.
const NOTHING: [&str; 0] = [];

/// What a start reads from a file that holds `content`.
fn loaded_from(content: impl AsRef<[u8]>) -> Loaded {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), content).unwrap();
    file_in(&dir).load()
}

/// Every choice unlike its default. There is no `..` on purpose: a new choice
/// does not build until it is added here.
const UNLIKE_THE_DEFAULTS: Preferences = Preferences {
    always_on_top: true,
    accessible_font: true,
    crt: false,
    window_scale: Some(2),
};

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
            window_scale: None,
        }
    );
    assert_eq!(loaded.preferences, Preferences::default());
    assert_eq!(loaded.problem, None, "a missing file is not a problem");
    assert_eq!(loaded.not_understood, NOTHING);
}

#[test]
fn saved_choices_come_back() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);
    let chosen = Preferences {
        always_on_top: true,
        accessible_font: true,
        crt: false,
        window_scale: Some(3),
    };

    file.save(&chosen, &Preferences::default()).unwrap();
    let loaded = file_in(&dir).load();

    assert_eq!(loaded.preferences, chosen);
    assert_eq!(loaded.problem, None);
}

#[test]
fn the_file_uses_camel_case_keys() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);

    file.save(
        &Preferences {
            always_on_top: true,
            accessible_font: false,
            crt: true,
            window_scale: None,
        },
        &Preferences::default(),
    )
    .unwrap();

    let text = fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
    let value: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(
        value,
        json!({
            "alwaysOnTop": true,
            "accessibleFont": false,
            "crt": true,
            "windowScale": null
        })
    );
}

#[test]
fn an_unreadable_file_gives_the_defaults_and_a_warning() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), "{ not json").unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(loaded.preferences, Preferences::default());
    // A kind only: neither the file's name nor its text.
    assert_eq!(loaded.problem.as_deref(), Some("InvalidData"));
}

#[test]
fn a_file_cut_short_gives_the_kind_of_an_early_end() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), "{").unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(loaded.problem.as_deref(), Some("UnexpectedEof"));
}

#[test]
fn a_file_that_cannot_be_opened_gives_the_kind_of_the_failure() {
    let dir = tempfile::tempdir().unwrap();
    // A folder where the file should be.
    let path = dir.path().join(FILE_NAME);
    fs::create_dir(&path).unwrap();
    let kind = fs::read_to_string(&path).unwrap_err().kind();

    let loaded = file_in(&dir).load();

    assert_eq!(loaded.preferences, Preferences::default());
    assert_eq!(loaded.problem, Some(format!("{kind:?}")));
}

#[test]
fn a_value_not_understood_costs_only_its_own_choice() {
    let all = serde_json::to_value(UNLIKE_THE_DEFAULTS).unwrap();
    let defaults = serde_json::to_value(Preferences::default()).unwrap();
    for (key, default) in defaults.as_object().unwrap() {
        assert_ne!(&all[key], default, "{key} is like its default");
        for bad in [json!("soft"), json!([2])] {
            let mut held = all.clone();
            held[key] = bad.clone();
            let mut expected = all.clone();
            expected[key] = default.clone();

            let loaded = loaded_from(held.to_string());

            let read = serde_json::to_value(loaded.preferences).unwrap();
            assert_eq!(read, expected, "{key} {bad}");
            assert_eq!(loaded.not_understood, [key.as_str()], "{bad}");
            assert_eq!(loaded.problem, None, "{key} {bad}");
        }
    }
}

#[test]
fn a_number_in_place_of_a_switch_is_not_understood() {
    let loaded = loaded_from(r#"{ "accessibleFont": 1, "crt": false }"#);

    assert!(!loaded.preferences.accessible_font);
    assert!(!loaded.preferences.crt);
    assert_eq!(loaded.not_understood, ["accessibleFont"]);
}

/// The listener's file must be an object. A list is not, also when its values
/// would fit the four choices in turn.
#[test]
fn a_file_that_is_not_an_object_gives_the_defaults_and_a_warning() {
    for held in ["[true, true, false, 2]", "2", r#""crt""#, "null"] {
        let loaded = loaded_from(held);

        assert_eq!(loaded.preferences, Preferences::default(), "{held}");
        assert_eq!(loaded.problem.as_deref(), Some("InvalidData"), "{held}");
        assert_eq!(loaded.not_understood, NOTHING, "{held}");
    }
}

#[test]
fn a_file_that_is_not_utf_8_is_not_understood() {
    let loaded = loaded_from(b"{ \"crt\": \"\xff\" }");

    assert_eq!(loaded.preferences, Preferences::default());
    assert_eq!(loaded.problem.as_deref(), Some("InvalidData"));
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
            window_scale: None,
        }
    );
    assert_eq!(loaded.problem, None);
    assert_eq!(
        loaded.not_understood, NOTHING,
        "a missing key and an unknown one are normal"
    );
}

#[test]
fn saving_creates_the_directory_and_leaves_no_temporary_file() {
    let dir = tempfile::tempdir().unwrap();
    let nested = dir.path().join("config").join("elepe");
    let file = PreferencesFile::new(nested.join(FILE_NAME));

    file.save(&Preferences::default(), &Preferences::default())
        .unwrap();
    file.save(
        &Preferences {
            crt: false,
            ..Preferences::default()
        },
        &Preferences::default(),
    )
    .unwrap();

    let names: Vec<_> = fs::read_dir(&nested)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, [FILE_NAME]);
    assert!(!file.load().preferences.crt);
}

/// The app gives the preferences the folder it also gives the database.
#[test]
fn preferences_land_in_the_folder_they_are_given() {
    let dir = tempfile::tempdir().unwrap();
    let chosen = Preferences {
        crt: false,
        ..Preferences::default()
    };

    PreferencesFile::in_dir(dir.path())
        .save(&chosen, &Preferences::default())
        .unwrap();

    assert_eq!(file_in(&dir).load().preferences, chosen);
}

#[test]
fn a_failed_write_leaves_the_previous_file_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);
    let before = Preferences {
        always_on_top: true,
        ..Preferences::default()
    };
    file.save(&before, &Preferences::default()).unwrap();
    // A directory in the temporary file's place makes the write fail before
    // the rename, which is the point of writing to a temporary file first.
    fs::create_dir(dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();

    let result = file.save(
        &Preferences {
            accessible_font: true,
            ..before
        },
        &Preferences::default(),
    );

    assert!(result.is_err());
    assert_eq!(file.load().preferences, before);
}

/// The file as it was before the window size: the three old keys and nothing
/// else. It must keep every choice and read the new one as automatic.
#[test]
fn a_file_from_before_the_window_size_reads_as_automatic_and_keeps_its_other_choices() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(
        dir.path().join(FILE_NAME),
        r#"{"alwaysOnTop":true,"accessibleFont":true,"crt":false}"#,
    )
    .unwrap();

    let loaded = file_in(&dir).load();

    assert_eq!(
        loaded.preferences,
        Preferences {
            always_on_top: true,
            accessible_font: true,
            crt: false,
            window_scale: None,
        }
    );
    assert_eq!(loaded.problem, None, "an older file is not a problem");
}

#[test]
fn a_saved_window_size_comes_back() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);

    for scale in [2, 3, 4] {
        let chosen = Preferences {
            window_scale: Some(scale),
            ..Preferences::default()
        };
        file.save(&chosen, &Preferences::default()).unwrap();

        assert_eq!(file_in(&dir).load().preferences, chosen, "{scale}x");
    }
}

#[test]
fn the_file_writes_window_scale_null_when_automatic() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);

    file.save(&Preferences::default(), &Preferences::default())
        .unwrap();
    let automatic: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(dir.path().join(FILE_NAME)).unwrap()).unwrap();
    file.save(
        &Preferences {
            window_scale: Some(2),
            ..Preferences::default()
        },
        &Preferences::default(),
    )
    .unwrap();
    let chosen: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(dir.path().join(FILE_NAME)).unwrap()).unwrap();

    assert_eq!(automatic["windowScale"], json!(null));
    assert_eq!(chosen["windowScale"], json!(2));
}

/// A hand-edited file cannot ask for 1x (never offered), for nothing, or for a
/// size above the cap; those read as automatic. 2x to 4x are kept.
#[test]
fn a_window_size_outside_2_to_4_reads_as_automatic() {
    let dir = tempfile::tempdir().unwrap();
    for (written, expected) in [
        (0, None),
        (1, None),
        (2, Some(2)),
        (3, Some(3)),
        (4, Some(4)),
        (5, None),
        (400, None),
    ] {
        fs::write(
            dir.path().join(FILE_NAME),
            format!(r#"{{ "crt": false, "windowScale": {written} }}"#),
        )
        .unwrap();

        let loaded = file_in(&dir).load();

        assert_eq!(loaded.preferences.window_scale, expected, "{written}");
        assert!(!loaded.preferences.crt, "the other choices stay, {written}");
        assert_eq!(loaded.problem, None, "{written}");
    }
}

/// However large or small, a whole number that is no size is no choice, and
/// normal between versions.
#[test]
fn a_whole_number_that_is_no_window_size_reads_as_automatic() {
    for written in [
        "1",
        "7",
        "-1",
        "4294967296",
        "1000000000000000000000000000000",
    ] {
        let loaded = loaded_from(format!(r#"{{ "crt": false, "windowScale": {written} }}"#));

        assert_eq!(loaded.preferences.window_scale, None, "{written}");
        assert!(!loaded.preferences.crt, "{written}");
        assert_eq!(loaded.not_understood, NOTHING, "{written}");
        assert_eq!(loaded.problem, None, "{written}");
    }
}

#[test]
fn a_window_size_that_is_no_whole_number_is_not_understood() {
    for written in ["2.5", r#""big""#, "true"] {
        let loaded = loaded_from(format!(r#"{{ "crt": false, "windowScale": {written} }}"#));

        assert_eq!(loaded.preferences.window_scale, None, "{written}");
        assert!(!loaded.preferences.crt, "{written}");
        assert_eq!(loaded.not_understood, ["windowScale"], "{written}");
        assert_eq!(loaded.problem, None, "{written}");
    }
}

#[test]
fn normalising_keeps_a_window_size_of_2_to_4_and_drops_the_rest() {
    for (given, expected) in [
        (None, None),
        (Some(1), None),
        (Some(2), Some(2)),
        (Some(5), None),
    ] {
        let preferences = Preferences {
            window_scale: given,
            ..Preferences::default()
        };

        assert_eq!(preferences.normalised().window_scale, expected, "{given:?}");
    }
}

/// Saves over a file that holds `content`, for a session that had what was read
/// from it in force and then changed one thing. Gives what the file holds then.
fn saved_over(content: &Value, change: impl FnOnce(&mut Preferences)) -> Value {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), content.to_string()).unwrap();
    let file = file_in(&dir);
    let saved = file.load().preferences;
    let mut chosen = saved;
    change(&mut chosen);

    file.save(&chosen, &saved).unwrap();

    serde_json::from_str(&fs::read_to_string(dir.path().join(FILE_NAME)).unwrap()).unwrap()
}

/// A file as a later version might leave it.
fn from_a_later_version() -> Value {
    json!({
        "alwaysOnTop": false,
        "accessibleFont": false,
        "crt": "soft",
        "windowScale": 7,
        "fromTheFuture": { "list": [1, 2] }
    })
}

#[test]
fn a_save_keeps_what_the_listener_did_not_change() {
    let held = saved_over(&from_a_later_version(), |chosen| {
        chosen.always_on_top = true;
    });

    let mut expected = from_a_later_version();
    expected["alwaysOnTop"] = json!(true);
    assert_eq!(held, expected);
}

#[test]
fn a_value_not_understood_is_replaced_when_that_choice_changes() {
    let held = saved_over(&from_a_later_version(), |chosen| chosen.crt = false);
    assert_eq!(held["crt"], json!(false));
    assert_eq!(held["windowScale"], json!(7));

    let held = saved_over(&from_a_later_version(), |chosen| {
        chosen.window_scale = Some(2);
    });
    assert_eq!(held["windowScale"], json!(2));
    assert_eq!(held["crt"], json!("soft"));
}

#[test]
fn a_save_adds_the_keys_the_file_lacks() {
    let held = saved_over(&json!({ "alwaysOnTop": false }), |chosen| {
        chosen.always_on_top = true;
    });

    assert_eq!(
        held,
        json!({
            "alwaysOnTop": true,
            "accessibleFont": false,
            "crt": true,
            "windowScale": null
        })
    );
}

#[test]
fn a_save_with_no_file_writes_the_four_choices() {
    let dir = tempfile::tempdir().unwrap();

    file_in(&dir)
        .save(&UNLIKE_THE_DEFAULTS, &UNLIKE_THE_DEFAULTS)
        .unwrap();

    assert_eq!(file_in(&dir).load().preferences, UNLIKE_THE_DEFAULTS);
}

#[test]
fn a_file_that_cannot_be_read_is_not_written_over() {
    let dir = tempfile::tempdir().unwrap();
    // A folder where the file should be.
    let path = dir.path().join(FILE_NAME);
    fs::create_dir(&path).unwrap();

    let result = file_in(&dir).save(&UNLIKE_THE_DEFAULTS, &Preferences::default());

    assert!(result.is_err());
    assert_eq!(fs::read_dir(&path).unwrap().count(), 0);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

/// A copy of a broken file, kept by a save.
const KEPT: &str = "preferences.unreadable.json";

/// Files that are not understood at all: not JSON (a comma too many), cut
/// short, not an object, and not UTF-8.
const BROKEN: [&[u8]; 4] = [
    b"{ \"crt\": false, }",
    b"{ \"crt\": fal",
    b"[true, true, false, 2]",
    b"{ \"crt\": \"\xff\" }",
];

#[test]
fn a_start_leaves_a_broken_file_unchanged() {
    for broken in BROKEN {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(FILE_NAME), broken).unwrap();

        let loaded = file_in(&dir).load();

        assert!(loaded.problem.is_some());
        assert_eq!(fs::read(dir.path().join(FILE_NAME)).unwrap(), broken);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}

#[test]
fn a_save_keeps_a_broken_file_aside() {
    for broken in BROKEN {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(FILE_NAME), broken).unwrap();
        // The choices in force, not the defaults, and one of them just changed.
        let saved = Preferences {
            crt: false,
            ..Preferences::default()
        };
        let chosen = Preferences {
            accessible_font: true,
            ..saved
        };

        file_in(&dir).save(&chosen, &saved).unwrap();

        assert_eq!(fs::read(dir.path().join(KEPT)).unwrap(), broken);
        let text = fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&text).unwrap(),
            serde_json::to_value(chosen).unwrap()
        );
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2, "no .tmp");
    }
}

#[test]
fn a_second_broken_file_replaces_the_kept_one() {
    let dir = tempfile::tempdir().unwrap();
    let file = file_in(&dir);
    for broken in ["first {", "second {"] {
        fs::write(dir.path().join(FILE_NAME), broken).unwrap();

        file.save(&Preferences::default(), &Preferences::default())
            .unwrap();

        assert_eq!(fs::read_to_string(dir.path().join(KEPT)).unwrap(), broken);
    }
}

#[test]
fn a_broken_file_that_cannot_be_kept_aside_stays() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), "{ not json").unwrap();
    // A folder that holds a file cannot be replaced by a rename.
    fs::create_dir(dir.path().join(KEPT)).unwrap();
    fs::write(dir.path().join(KEPT).join("inside"), "x").unwrap();

    let result = file_in(&dir).save(&UNLIKE_THE_DEFAULTS, &Preferences::default());

    assert!(result.is_err());
    assert_eq!(
        fs::read_to_string(dir.path().join(FILE_NAME)).unwrap(),
        "{ not json"
    );
}

/// A file that another program holds, which only Windows can show.
#[cfg(windows)]
mod held {
    use std::fs::{self, File, OpenOptions};
    use std::io;
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::Path;
    use std::thread;
    use std::time::{Duration, Instant};

    use super::{FILE_NAME, KEPT, Preferences, UNLIKE_THE_DEFAULTS, file_in};
    use crate::storage::io_code;

    /// The share mode of a holder that lets nobody else in.
    const NOBODY: u32 = 0;
    /// Lets others read and write, but not rename or delete: the file can be
    /// read and cannot be replaced.
    const NOT_REPLACED: u32 = 1 | 2;

    const HELD: &str = r#"{ "accessibleFont": true }"#;

    fn hold(path: &Path, share: u32) -> File {
        OpenOptions::new()
            .read(true)
            .share_mode(share)
            .open(path)
            .unwrap()
    }

    /// A folder with a preferences file that holds `content`.
    fn folder_with(content: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(FILE_NAME), content).unwrap();
        dir
    }

    fn text_of(dir: &tempfile::TempDir, name: &str) -> String {
        fs::read_to_string(dir.path().join(name)).unwrap()
    }

    fn save(dir: &tempfile::TempDir) -> io::Result<()> {
        file_in(dir).save(&UNLIKE_THE_DEFAULTS, &Preferences::default())
    }

    /// Runs `call` over a folder whose preferences file holds `content`, while
    /// `name` in it is held and then let go after 100 ms, well within the wait.
    ///
    /// On a busy Windows machine, closing a handle can by itself take longer
    /// than the wait. The file was then not let go in time, which is another
    /// case, so this one is set up again.
    fn let_go_soon<T>(
        content: &str,
        name: &str,
        share: u32,
        call: impl Fn(&tempfile::TempDir) -> T,
    ) -> (tempfile::TempDir, T) {
        for _ in 0..20 {
            let dir = folder_with(content);
            let path = dir.path().join(name);
            if !path.exists() {
                fs::write(&path, "left over").unwrap();
            }
            let holder = hold(&path, share);
            let held_since = Instant::now();
            let release = thread::spawn(move || {
                thread::sleep(Duration::from_millis(100));
                drop(holder);
                held_since.elapsed()
            });
            let result = call(&dir);
            if release.join().unwrap() < Duration::from_millis(200) {
                return (dir, result);
            }
        }
        panic!("the file was never let go in time")
    }

    #[test]
    fn a_file_let_go_within_the_wait_is_read() {
        let (_dir, loaded) = let_go_soon(HELD, FILE_NAME, NOBODY, |dir| file_in(dir).load());

        assert_eq!(loaded.problem, None);
        assert!(loaded.preferences.accessible_font);
    }

    #[test]
    fn a_save_waits_for_a_file_to_be_let_go() {
        for (name, share) in [
            (FILE_NAME, NOBODY),
            (FILE_NAME, NOT_REPLACED),
            // What another program holds may be the temporary file.
            ("preferences.json.tmp", NOBODY),
        ] {
            let (dir, result) = let_go_soon(HELD, name, share, save);

            assert!(result.is_ok(), "{name} {share}: {result:?}");
            let loaded = file_in(&dir).load();
            assert_eq!(loaded.preferences, UNLIKE_THE_DEFAULTS, "{name} {share}");
        }
    }

    #[test]
    fn a_broken_file_let_go_within_the_wait_is_kept_aside() {
        let (dir, result) = let_go_soon("{ not json", FILE_NAME, NOT_REPLACED, save);

        assert!(result.is_ok(), "{result:?}");
        assert_eq!(text_of(&dir, KEPT), "{ not json");
        assert_eq!(file_in(&dir).load().preferences, UNLIKE_THE_DEFAULTS);
    }

    #[test]
    fn a_file_held_longer_than_the_wait_is_neither_read_nor_replaced() {
        let dir = folder_with(HELD);
        let holder = hold(&dir.path().join(FILE_NAME), NOBODY);

        let started = Instant::now();
        let loaded = file_in(&dir).load();
        let load_took = started.elapsed();
        let started = Instant::now();
        let error = save(&dir).unwrap_err();
        let save_took = started.elapsed();
        drop(holder);

        assert_eq!(loaded.preferences, Preferences::default());
        assert_eq!(loaded.problem.as_deref(), Some("InUse"));
        assert_eq!(io_code(&error), "InUse", "{error:?}");
        assert_eq!(text_of(&dir, FILE_NAME), HELD);
        for took in [load_took, save_took] {
            assert!(took >= Duration::from_millis(200), "{took:?}");
            // Loose, for a busy machine. The point is that it gives up.
            assert!(took < Duration::from_secs(2), "{took:?}");
        }
    }

    /// The rename is what fails here: the file is read, and not replaced.
    #[test]
    fn a_file_that_cannot_be_replaced_keeps_its_content() {
        for content in [HELD, "{ not json"] {
            let dir = folder_with(content);
            let holder = hold(&dir.path().join(FILE_NAME), NOT_REPLACED);

            let error = save(&dir).unwrap_err();
            drop(holder);

            eprintln!("refused rename over {content}: {:?}", error.raw_os_error());
            assert!(
                matches!(error.raw_os_error(), Some(5 | 32 | 33)),
                "{error:?}"
            );
            assert_eq!(text_of(&dir, FILE_NAME), content);
            assert!(!dir.path().join(KEPT).exists(), "{content}");
        }
    }

    /// The proxy for "no permission": a folder where the file should be gives
    /// error 5 on a read, and that is not waited for.
    #[test]
    fn a_read_that_is_refused_is_not_waited_for() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(FILE_NAME)).unwrap();
        assert_eq!(
            fs::read(dir.path().join(FILE_NAME))
                .unwrap_err()
                .raw_os_error(),
            Some(5)
        );

        let started = Instant::now();
        let loaded = file_in(&dir).load();
        let saved = save(&dir);
        let took = started.elapsed();

        assert_eq!(loaded.problem.as_deref(), Some("PermissionDenied"));
        assert!(saved.is_err());
        assert!(took < Duration::from_millis(250), "{took:?}");
    }
}
