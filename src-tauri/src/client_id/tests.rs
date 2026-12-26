//! The Client ID file and the variables, against temporary folders. The
//! variables are read through a lookup, never from the environment.

use std::fs;

use elepe_spotify::auth::{
    CLIENT_ID_VAR, ClientId, ClientIdFile, DEFAULT_REDIRECT_PORT, REDIRECT_PORT_VAR,
};
use serde_json::{Value, json};

use super::{ClientIdStore, FILE_NAME, Loaded, read_settings};
use crate::identity::Identity;

const FIRST: &str = "0123456789abcdef0123456789abcdef";
const SECOND: &str = "fedcba9876543210fedcba9876543210";
const KEPT: &str = "spotify.unreadable.json";

fn id(text: &str) -> ClientId {
    ClientId::parse(text).unwrap()
}

fn store_in(dir: &tempfile::TempDir) -> ClientIdStore {
    ClientIdStore::in_dir(dir.path())
}

fn folder_with(content: impl AsRef<[u8]>) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(FILE_NAME), content).unwrap();
    dir
}

fn value_of(dir: &tempfile::TempDir) -> Value {
    serde_json::from_str(&fs::read_to_string(dir.path().join(FILE_NAME)).unwrap()).unwrap()
}

fn names_in(path: &std::path::Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(path)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn nothing() -> Loaded {
    Loaded {
        client_id: None,
        problem: None,
    }
}

/// A lookup over `pairs`, in place of the environment.
fn lookup(pairs: &'static [(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    move |name| {
        pairs
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| (*value).to_owned())
    }
}

/// The Client ID in force at a start of a development copy over `dir` with the
/// variables of `pairs`.
fn in_force(dir: &tempfile::TempDir, pairs: &'static [(&str, &str)]) -> Option<ClientId> {
    read_settings(dir.path(), Identity::Development, lookup(pairs))
        .1
        .current()
}

/// The port a development copy tries first with the variables of `pairs`.
fn port_of(dir: &tempfile::TempDir, pairs: &'static [(&str, &str)]) -> u16 {
    read_settings(dir.path(), Identity::Development, lookup(pairs))
        .0
        .redirect_port
}

#[test]
fn a_missing_file_gives_no_id_and_no_problem() {
    let dir = tempfile::tempdir().unwrap();

    assert_eq!(store_in(&dir).load(), nothing());
    assert_eq!(names_in(dir.path()), Vec::<String>::new());
}

#[test]
fn a_saved_id_is_read_by_a_new_store() {
    let dir = tempfile::tempdir().unwrap();
    let nested = dir.path().join("x8ar.elepe");

    let before = ClientIdStore::in_dir(&nested).save(&id(FIRST)).unwrap();

    assert_eq!(before, None);
    assert_eq!(
        ClientIdStore::in_dir(&nested).load().client_id,
        Some(id(FIRST))
    );
    assert_eq!(names_in(&nested), [FILE_NAME]);
    let text = fs::read_to_string(nested.join(FILE_NAME)).unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap(),
        json!({ "clientId": FIRST })
    );
}

#[test]
fn a_save_answers_the_id_held_before_and_keeps_an_unknown_key() {
    let held = json!({ "clientId": FIRST, "fromTheFuture": { "list": [1, 2] } });
    let dir = folder_with(held.to_string());

    let before = store_in(&dir).save(&id(SECOND)).unwrap();

    assert_eq!(before, Some(id(FIRST)));
    let mut expected = held;
    expected["clientId"] = json!(SECOND);
    assert_eq!(value_of(&dir), expected);
}

#[test]
fn a_save_of_the_id_the_file_holds_leaves_it_as_it_is() {
    let held = format!(r#"{{"clientId":"{FIRST}","other":1}}"#);
    let dir = folder_with(&held);

    let before = store_in(&dir).save(&id(FIRST)).unwrap();

    assert_eq!(before, Some(id(FIRST)));
    let now = fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
    assert_eq!(now, held);
}

#[test]
fn an_id_with_spaces_around_it_is_read() {
    let dir = folder_with(json!({ "clientId": format!(" {FIRST}\n") }).to_string());

    assert_eq!(store_in(&dir).load().client_id, Some(id(FIRST)));
}

#[test]
fn a_key_that_is_missing_or_misshapen_is_no_id_and_is_replaced() {
    for held in [
        json!({ "other": 1 }),
        json!({ "other": 1, "clientId": null }),
        json!({ "other": 1, "clientId": 5 }),
        json!({ "other": 1, "clientId": "" }),
        json!({ "other": 1, "clientId": &FIRST[..31] }),
    ] {
        let dir = folder_with(held.to_string());

        assert_eq!(store_in(&dir).load(), nothing(), "{held}");
        assert_eq!(store_in(&dir).save(&id(FIRST)).unwrap(), None, "{held}");
        assert_eq!(value_of(&dir), json!({ "other": 1, "clientId": FIRST }));
        assert_eq!(names_in(dir.path()), [FILE_NAME], "nothing kept aside");
    }
}

#[test]
fn a_file_that_is_not_understood_gives_no_id_and_is_kept_aside_at_the_save() {
    for (content, kind) in [
        ("{ \"clientId\": 1, }", "InvalidData"),
        ("{", "UnexpectedEof"),
        ("[1]", "InvalidData"),
    ] {
        let dir = folder_with(content);

        let loaded = store_in(&dir).load();

        assert_eq!(loaded.client_id, None, "{content}");
        assert_eq!(loaded.problem.as_deref(), Some(kind), "{content}");
        assert_eq!(names_in(dir.path()), [FILE_NAME], "a start changes nothing");

        assert_eq!(store_in(&dir).save(&id(FIRST)).unwrap(), None);
        assert_eq!(fs::read_to_string(dir.path().join(KEPT)).unwrap(), content);
        assert_eq!(value_of(&dir), json!({ "clientId": FIRST }));
    }
}

#[test]
fn a_file_that_cannot_be_read_is_left_as_it_is() {
    let dir = tempfile::tempdir().unwrap();
    // A folder where the file should be.
    fs::create_dir(dir.path().join(FILE_NAME)).unwrap();

    let loaded = store_in(&dir).load();
    let saved = store_in(&dir).save(&id(FIRST));

    assert_eq!(loaded.client_id, None);
    assert!(loaded.problem.is_some());
    assert!(saved.is_err());
    assert_eq!(names_in(dir.path()), [FILE_NAME]);
    assert_eq!(names_in(&dir.path().join(FILE_NAME)), Vec::<String>::new());
}

#[test]
fn a_write_that_fails_leaves_the_old_file() {
    let held = json!({ "clientId": FIRST }).to_string();
    let dir = folder_with(&held);
    // A folder in the temporary file's place.
    fs::create_dir(dir.path().join(format!("{FILE_NAME}.tmp"))).unwrap();

    assert!(store_in(&dir).save(&id(SECOND)).is_err());
    assert_eq!(
        fs::read_to_string(dir.path().join(FILE_NAME)).unwrap(),
        held
    );
}

#[test]
fn a_folder_that_cannot_be_made_fails_the_save() {
    let dir = folder_with("x");
    // A file where the folder should be.
    let store = ClientIdStore::in_dir(&dir.path().join(FILE_NAME));

    assert!(store.save(&id(FIRST)).is_err());
    assert_eq!(fs::read_to_string(dir.path().join(FILE_NAME)).unwrap(), "x");
}

// --------------------------------------------------------------- the rules

const BOTH: &[(&str, &str)] = &[(CLIENT_ID_VAR, SECOND), (REDIRECT_PORT_VAR, "9001")];

#[test]
fn the_file_wins_over_the_variable() {
    let dir = folder_with(json!({ "clientId": FIRST }).to_string());

    assert_eq!(in_force(&dir, BOTH), Some(id(FIRST)));
    assert_eq!(port_of(&dir, BOTH), 9001);
}

#[test]
fn the_variable_is_used_only_when_the_file_gives_no_id_and_is_never_written() {
    for content in [None, Some(r#"{ "other": 1 }"#), Some("{ not json")] {
        let dir = tempfile::tempdir().unwrap();
        if let Some(content) = content {
            fs::write(dir.path().join(FILE_NAME), content).unwrap();
        }

        assert_eq!(in_force(&dir, BOTH), Some(id(SECOND)), "{content:?}");

        let left = fs::read_to_string(dir.path().join(FILE_NAME)).ok();
        assert_eq!(left.as_deref(), content);
    }
}

#[test]
fn a_variable_without_the_shape_is_no_id() {
    let dir = tempfile::tempdir().unwrap();

    for pairs in [
        &[][..],
        &[(CLIENT_ID_VAR, "   ")],
        &[(CLIENT_ID_VAR, "abc123")],
    ] {
        assert_eq!(in_force(&dir, pairs), None, "{pairs:?}");
    }
}

#[test]
fn a_port_variable_that_is_not_a_port_counts_as_unset() {
    let dir = tempfile::tempdir().unwrap();

    for pairs in [
        &[(REDIRECT_PORT_VAR, "eighty")][..],
        &[(REDIRECT_PORT_VAR, "0")],
    ] {
        assert_eq!(port_of(&dir, pairs), DEFAULT_REDIRECT_PORT, "{pairs:?}");
    }
}

/// Set, unset or wrong: a release copy never asks for either variable.
#[test]
fn a_release_copy_never_looks_a_variable_up() {
    let without = tempfile::tempdir().unwrap();
    let with = folder_with(json!({ "clientId": FIRST }).to_string());
    let broken = folder_with("{ not json");

    for (dir, held) in [(&without, None), (&with, Some(id(FIRST))), (&broken, None)] {
        let (config, ids) = read_settings(dir.path(), Identity::Release, |name| {
            panic!("a release copy read {name}")
        });

        assert_eq!(ids.current(), held);
        assert_eq!(config.redirect_port, DEFAULT_REDIRECT_PORT);
    }
}

/// An update from a copy that was connected through the variable: the start
/// reads only its own file and leaves every other one as it was.
#[test]
fn a_release_start_with_no_client_id_file_changes_nothing_in_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    for name in ["elepe.db", "preferences.json"] {
        fs::write(dir.path().join(name), name).unwrap();
    }

    let (_, ids) = read_settings(dir.path(), Identity::Release, lookup(BOTH));

    assert_eq!(ids.current(), None);
    assert_eq!(names_in(dir.path()), ["elepe.db", "preferences.json"]);
    for name in ["elepe.db", "preferences.json"] {
        assert_eq!(fs::read_to_string(dir.path().join(name)).unwrap(), name);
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

    use serde_json::json;

    use super::{ClientIdFile, FILE_NAME, FIRST, SECOND, folder_with, id, store_in};
    use crate::storage::io_code;

    fn hold(path: &Path) -> File {
        OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(path)
            .unwrap()
    }

    /// Runs `call` while the file is held and then let go after 100 ms, set up
    /// again when a busy machine lets it go too late.
    fn let_go_soon<T>(call: impl Fn(&tempfile::TempDir) -> T) -> T {
        for _ in 0..20 {
            let dir = folder_with(json!({ "clientId": FIRST }).to_string());
            let holder = hold(&dir.path().join(FILE_NAME));
            let held_since = Instant::now();
            let release = thread::spawn(move || {
                thread::sleep(Duration::from_millis(100));
                drop(holder);
                held_since.elapsed()
            });
            let result = call(&dir);
            if release.join().unwrap() < Duration::from_millis(200) {
                return result;
            }
        }
        panic!("the file was never let go in time")
    }

    #[test]
    fn a_file_let_go_within_the_wait_is_read_and_saved() {
        let loaded = let_go_soon(|dir| store_in(dir).load());
        assert_eq!(loaded.client_id, Some(id(FIRST)));

        let before = let_go_soon(|dir| store_in(dir).save(&id(SECOND)).unwrap());
        assert_eq!(before, Some(id(FIRST)));
    }

    #[test]
    fn a_file_held_longer_than_the_wait_is_neither_read_nor_replaced() {
        let content = json!({ "clientId": FIRST }).to_string();
        let dir = folder_with(&content);
        let holder = hold(&dir.path().join(FILE_NAME));

        let loaded = store_in(&dir).load();
        let error = store_in(&dir).save(&id(SECOND)).unwrap_err();
        drop(holder);

        assert_eq!(loaded.client_id, None);
        assert_eq!(loaded.problem.as_deref(), Some("InUse"));
        assert_eq!(io_code(&error), "InUse", "{error:?}");
        assert_eq!(
            std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap(),
            content
        );
    }
}
