//! `update.json` against a temporary directory.

use std::fs;

use elepe_core::model::UtcMillis;
use elepe_core::update::{Version, parse_version};
use serde_json::{Value, json};

use super::{FILE_NAME, Remembered, UpdateFile};
use crate::test_log::Log;

const KEPT_ASIDE: &str = "update.unreadable.json";

const AT: UtcMillis = UtcMillis(1_766_620_800_000);

fn version(text: &str) -> Version {
    parse_version(text).unwrap()
}

/// A folder whose `update.json` holds `content`, and the log of this thread
/// started afresh.
fn folder(content: impl AsRef<[u8]>) -> tempfile::TempDir {
    Log::listen();
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), content).unwrap();
    dir
}

fn json_of(dir: &tempfile::TempDir, name: &str) -> Value {
    serde_json::from_slice(&fs::read(dir.path().join(name)).unwrap()).unwrap()
}

fn loaded(dir: &tempfile::TempDir) -> Remembered {
    UpdateFile::in_dir(dir.path()).load()
}

#[test]
fn a_missing_file_remembers_nothing_and_writes_no_line() {
    Log::listen();
    let dir = tempfile::tempdir().unwrap();

    assert_eq!(loaded(&dir), Remembered::default());

    assert_eq!(Log::lines(), [""; 0]);
    assert!(!dir.path().join(FILE_NAME).exists());
}

#[test]
fn the_values_are_saved_under_their_keys_and_come_back() {
    Log::listen();
    let dir = tempfile::tempdir().unwrap();
    let file = UpdateFile::in_dir(dir.path());

    file.save_last_check(AT);
    file.save_skipped(&version("1.2.0"));
    file.save_news_seen(&version("1.1.0"));

    assert_eq!(
        json_of(&dir, FILE_NAME),
        json!({
            "lastCheck": 1_766_620_800_000_i64,
            "skippedVersion": "1.2.0",
            "newsSeen": "1.1.0",
        })
    );
    assert_eq!(
        loaded(&dir),
        Remembered {
            last_check: Some(AT),
            skipped: Some(version("1.2.0")),
            news_seen: Some(version("1.1.0")),
        }
    );
    assert_eq!(Log::lines(), [""; 0]);
}

#[test]
fn a_save_keeps_the_keys_it_does_not_know_and_the_other_value() {
    let dir = folder(r#"{"later": [1], "lastCheck": "soon"}"#);

    UpdateFile::in_dir(dir.path()).save_skipped(&version("1.2.0"));

    assert_eq!(
        json_of(&dir, FILE_NAME),
        json!({ "later": [1], "lastCheck": "soon", "skippedVersion": "1.2.0" })
    );
}

#[test]
fn a_value_that_is_not_understood_is_absent_and_the_other_holds() {
    let skipped = Some(version("1.2.0"));
    for value in [json!("soon"), json!(1.5), json!(null), json!([1])] {
        let dir = folder(json!({ "lastCheck": value, "skippedVersion": "1.2.0" }).to_string());

        let remembered = loaded(&dir);

        assert_eq!(remembered.last_check, None, "{value}");
        assert_eq!(remembered.skipped, skipped, "{value}");
        assert_eq!(
            Log::lines(),
            [
                r#"WARN elepe_lib::update::file: the update file was not understood kind="InvalidData""#
            ],
            "{value}"
        );
    }
    for value in [json!(7), json!("latest"), json!(null)] {
        let dir = folder(json!({ "lastCheck": AT.0, "skippedVersion": value }).to_string());

        let remembered = loaded(&dir);

        assert_eq!(remembered.last_check, Some(AT), "{value}");
        assert_eq!(remembered.skipped, None, "{value}");
        assert_eq!(Log::lines_with("was not understood"), 1, "{value}");
    }
}

#[test]
fn a_file_that_is_not_an_object_of_json_is_kept_aside_before_the_next_save() {
    for content in ["not json {", "[1]"] {
        let dir = folder(content);

        assert_eq!(loaded(&dir), Remembered::default());
        assert_eq!(Log::lines_with("was not understood kind="), 1, "{content}");
        assert!(
            !dir.path().join(KEPT_ASIDE).exists(),
            "a load moves nothing"
        );

        UpdateFile::in_dir(dir.path()).save_last_check(AT);

        let kept = fs::read_to_string(dir.path().join(KEPT_ASIDE)).unwrap();
        assert_eq!(kept, content);
        assert_eq!(json_of(&dir, FILE_NAME), json!({ "lastCheck": AT.0 }));
        assert_eq!(
            Log::lines_with("was not understood and was kept aside kind="),
            1
        );
    }
}

#[test]
fn a_file_that_cannot_be_read_is_never_replaced() {
    Log::listen();
    let dir = tempfile::tempdir().unwrap();
    // A folder where the file should be cannot be read as one.
    fs::create_dir(dir.path().join(FILE_NAME)).unwrap();

    assert_eq!(loaded(&dir), Remembered::default());
    UpdateFile::in_dir(dir.path()).save_skipped(&version("1.2.0"));

    assert!(dir.path().join(FILE_NAME).is_dir());
    assert!(!dir.path().join(KEPT_ASIDE).exists());
    assert_eq!(Log::lines_with("the update file was not read kind="), 1);
    assert_eq!(Log::lines_with("the update file was not saved kind="), 1);
}

/// Another program holds the file and shares it with nobody.
#[cfg(windows)]
#[test]
fn a_held_file_is_never_replaced() {
    use std::os::windows::fs::OpenOptionsExt as _;

    let dir = folder(r#"{"skippedVersion": "1.2.0"}"#);
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(dir.path().join(FILE_NAME))
        .unwrap();

    assert_eq!(loaded(&dir), Remembered::default());
    UpdateFile::in_dir(dir.path()).save_skipped(&version("1.3.0"));
    drop(held);

    assert_eq!(
        json_of(&dir, FILE_NAME),
        json!({ "skippedVersion": "1.2.0" })
    );
    assert_eq!(
        Log::lines_with(r#"the update file was not read kind="InUse""#),
        1
    );
    assert_eq!(
        Log::lines_with(r#"the update file was not saved kind="InUse""#),
        1
    );
}
