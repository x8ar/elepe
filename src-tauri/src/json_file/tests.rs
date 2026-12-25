//! The shared file rules against temporary folders.

use std::fs;

use serde_json::{Map, Value, json};

use super::JsonFile;

const NAME: &str = "held.json";
const KEPT: &str = "held.unreadable.json";

fn file_in(dir: &tempfile::TempDir) -> JsonFile {
    JsonFile::new(dir.path().join(NAME))
}

fn folder_with(content: &str) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(NAME), content).unwrap();
    dir
}

fn value_of(dir: &tempfile::TempDir) -> Value {
    serde_json::from_str(&fs::read_to_string(dir.path().join(NAME)).unwrap()).unwrap()
}

fn names_in(path: &std::path::Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(path)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn set(held: &mut Map<String, Value>) {
    held.insert("mine".to_owned(), json!(1));
}

/// Saves the one key. Gives the outcome and how often a file was kept aside.
fn save(file: &JsonFile) -> (std::io::Result<()>, u32) {
    let mut kept = 0;
    let outcome = file.save(KEPT, set, |_| kept += 1);
    (outcome, kept)
}

#[test]
fn a_missing_file_holds_nothing() {
    let dir = tempfile::tempdir().unwrap();

    let held = file_in(&dir).load().unwrap().unwrap();

    assert!(held.is_empty());
    assert_eq!(names_in(dir.path()), Vec::<String>::new());
}

#[test]
fn a_file_that_is_not_an_object_is_not_understood() {
    for content in ["{ not json", "{", "[1]", "null"] {
        let dir = folder_with(content);

        let read = file_in(&dir).load();

        assert!(matches!(read, Ok(Err(_))), "{content}: {read:?}");
        assert_eq!(
            fs::read_to_string(dir.path().join(NAME)).unwrap(),
            content,
            "a read changes nothing"
        );
    }
}

#[test]
fn a_file_that_cannot_be_read_is_the_other_failure() {
    let dir = tempfile::tempdir().unwrap();
    // A folder where the file should be.
    fs::create_dir(dir.path().join(NAME)).unwrap();

    assert!(file_in(&dir).load().is_err());
}

#[test]
fn a_save_changes_what_the_file_holds_and_keeps_the_rest() {
    let dir = folder_with(r#"{ "other": [1, 2] }"#);

    let (outcome, kept) = save(&file_in(&dir));

    outcome.unwrap();
    assert_eq!(kept, 0);
    assert_eq!(value_of(&dir), json!({ "other": [1, 2], "mine": 1 }));
    assert_eq!(names_in(dir.path()), [NAME], "no temporary file is left");
}

#[test]
fn a_save_creates_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let nested = dir.path().join("a").join("b");

    save(&JsonFile::new(nested.join(NAME))).0.unwrap();

    assert_eq!(names_in(&nested), [NAME]);
}

#[test]
fn a_broken_file_is_kept_aside_under_the_name_of_the_caller() {
    let dir = folder_with("{ not json");

    let (outcome, kept) = save(&file_in(&dir));

    outcome.unwrap();
    assert_eq!(kept, 1);
    assert_eq!(
        fs::read_to_string(dir.path().join(KEPT)).unwrap(),
        "{ not json"
    );
    assert_eq!(value_of(&dir), json!({ "mine": 1 }));
    assert_eq!(names_in(dir.path()), [NAME, KEPT]);
}

#[test]
fn a_file_that_cannot_be_read_is_neither_changed_nor_written() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join(NAME)).unwrap();

    let outcome = file_in(&dir).save(
        KEPT,
        |_| panic!("nothing was read, so nothing is changed"),
        |_| panic!("nothing is kept aside"),
    );

    assert!(outcome.is_err());
    assert_eq!(names_in(dir.path()), [NAME]);
    assert_eq!(names_in(&dir.path().join(NAME)), Vec::<String>::new());
}

#[test]
fn a_write_that_fails_leaves_the_old_file() {
    for content in [r#"{ "other": 2 }"#, "{ not json"] {
        let dir = folder_with(content);
        // A folder in the temporary file's place.
        fs::create_dir(dir.path().join(format!("{NAME}.tmp"))).unwrap();

        let (outcome, kept) = save(&file_in(&dir));

        assert!(outcome.is_err());
        assert_eq!(kept, 0, "{content}");
        assert_eq!(fs::read_to_string(dir.path().join(NAME)).unwrap(), content);
        assert!(!dir.path().join(KEPT).exists());
    }
}

/// A file that another program holds, which only Windows can show.
#[cfg(windows)]
mod held {
    use std::fs::{File, OpenOptions};
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::Path;
    use std::thread;
    use std::time::{Duration, Instant};

    use super::{NAME, file_in, folder_with, save, value_of};
    use crate::storage::io_code;

    /// The share mode of a holder that lets nobody else in.
    const NOBODY: u32 = 0;

    fn hold(path: &Path) -> File {
        OpenOptions::new()
            .read(true)
            .share_mode(NOBODY)
            .open(path)
            .unwrap()
    }

    /// Runs `call` while the file is held and then let go after 100 ms. On a
    /// busy machine the close alone can take longer than the wait, which is
    /// another case, so this one is set up again.
    fn let_go_soon<T>(call: impl Fn(&tempfile::TempDir) -> T) -> (tempfile::TempDir, T) {
        for _ in 0..20 {
            let dir = folder_with(r#"{ "other": 2 }"#);
            let holder = hold(&dir.path().join(NAME));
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
        let (_dir, read) = let_go_soon(|dir| file_in(dir).load());

        assert_eq!(read.unwrap().unwrap()["other"], 2);
    }

    #[test]
    fn a_save_waits_for_a_file_to_be_let_go() {
        let (dir, outcome) = let_go_soon(|dir| save(&file_in(dir)).0);

        outcome.unwrap();
        assert_eq!(value_of(&dir)["mine"], 1);
    }

    #[test]
    fn the_wait_ends_after_250_ms() {
        let dir = folder_with("{}");
        let holder = hold(&dir.path().join(NAME));

        for save_it in [false, true] {
            let started = Instant::now();
            let error = if save_it {
                save(&file_in(&dir)).0.unwrap_err()
            } else {
                file_in(&dir).load().unwrap_err()
            };
            let took = started.elapsed();

            assert_eq!(io_code(&error), "InUse", "{error:?}");
            assert!(took >= Duration::from_millis(200), "{took:?}");
            // Loose, for a busy machine. The point is that it gives up.
            assert!(took < Duration::from_secs(2), "{took:?}");
        }
        drop(holder);
    }
}
