//! What a panic leaves in the log: the place it happened at, and its message
//! only when that is a fixed string.
//!
//! The hook runs on whatever thread panicked, which may be in the middle of a
//! line, so it goes around `tracing` and hands its line straight to the writer.
//! It takes the writer from a static that the log plugin fills; before that
//! there is no log and nothing is written. A panic inside the hook would end the
//! process at once, so nothing here may panic or wait for long.

use std::any::Any;
use std::panic::{self, PanicHookInfo};
use std::sync::{Arc, OnceLock};

use super::layer::now;
use super::writer::Writer;

static WRITER: OnceLock<Arc<Writer>> = OnceLock::new();

/// The most of a message a line holds.
const LONGEST_MESSAGE: usize = 200;

/// Gives the hook the writer of the log. Only the first one is kept.
pub fn write_to(writer: Arc<Writer>) {
    let _ = WRITER.set(writer);
}

/// Installs the hook. A panic is written to the log, then handed to the hook
/// that was there before, so that a terminal still shows it, and then `after`
/// runs.
pub fn install(after: impl Fn() + Send + Sync + 'static) {
    let previous = panic::take_hook();
    panic::set_hook(Box::new(move |info| {
        record(info);
        previous(info);
        after();
    }));
}

/// Writes the line of one panic, if there is a log.
fn record(info: &PanicHookInfo<'_>) {
    let Some(writer) = WRITER.get() else {
        return;
    };
    let at = info.location().map_or_else(
        || UNKNOWN.to_owned(),
        |location| {
            let place = place(location.file());
            if place == UNKNOWN {
                place
            } else {
                format!("{place}:{}", location.line())
            }
        },
    );
    let mut line = format!("{} ERROR panic at {at}", now().to_rfc3339());
    if let Some(message) = message(info.payload()) {
        line.push_str(": ");
        line.push_str(&message);
    }
    writer.line_from_panic(&line);
}

/// What is written for a place that cannot be cut safely.
const UNKNOWN: &str = "unknown";

/// The place of `file`, cut to the crate's folder and the path inside its `src`,
/// as `tauri-2.12.1/src/app.rs`. Nothing above that folder is kept: it holds the
/// user's name in the path of a dependency. It is [`UNKNOWN`] when what is left
/// could still name the user or a folder of theirs.
fn place(file: &str) -> String {
    let parts: Vec<&str> = file.split(['/', '\\']).collect();
    let Some(src) = parts.iter().rposition(|part| *part == "src") else {
        return UNKNOWN.to_owned();
    };
    let part = |back: usize| src.checked_sub(back).and_then(|index| parts.get(index));
    let start = if part(1) == Some(&"registry") {
        // A dependency with no `src` of its own: what follows the registry's
        // one is the index, then the crate's folder.
        src + 2
    } else if part(2).is_some_and(|above| {
        above.eq_ignore_ascii_case("users") || above.eq_ignore_ascii_case("home")
    }) {
        // What comes before `src` is the user's own folder.
        return UNKNOWN.to_owned();
    } else {
        src.saturating_sub(1)
    };
    // A file built into `target` sits below the project's folders, which are
    // below this `src` only when one of them has that name.
    if parts.iter().skip(src).any(|part| *part == "target") {
        return UNKNOWN.to_owned();
    }
    parts
        .get(start..)
        .filter(|kept| !kept.is_empty())
        .map_or_else(|| UNKNOWN.to_owned(), |kept| kept.join("/"))
}

/// The message of a panic, only when it is a fixed string: a message built from
/// values arrives as a `String`, and could quote any of them. It is one line,
/// cut at [`LONGEST_MESSAGE`] bytes.
fn message(payload: &dyn Any) -> Option<String> {
    let text: &&'static str = payload.downcast_ref()?;
    let cut = text.floor_char_boundary(LONGEST_MESSAGE);
    Some(text.get(..cut)?.replace(char::is_control, " "))
}

#[cfg(test)]
mod tests {
    use std::any::Any;
    use std::fs;
    use std::panic;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::thread;
    use std::time::{Duration, Instant};

    use super::{WRITER, install, message, place};
    use crate::identity::Identity;

    /// What no line may hold: the user name in the paths below.
    const USER: &str = "planted-name";

    #[test]
    fn the_place_is_cut_to_the_crate_and_the_path_inside_its_src() {
        let cases = [
            // A dependency, built under the user's folder.
            (
                r"C:\Users\planted-name\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\tauri-2.12.1\src\app.rs",
                "tauri-2.12.1/src/app.rs",
            ),
            (
                "/home/planted-name/.cargo/registry/src/index.crates.io-0f/tokio-1.53.2/src/runtime/task.rs",
                "tokio-1.53.2/src/runtime/task.rs",
            ),
            // A dependency with no `src` of its own.
            (
                r"C:\Users\planted-name\.cargo\registry\src\index.crates.io-0f\flat-1.0.0\lib.rs",
                "flat-1.0.0/lib.rs",
            ),
            (
                r"C:\Users\planted-name\.cargo\git\checkouts\repo-0f\abc1234\src\lib.rs",
                "abc1234/src/lib.rs",
            ),
            // Our own crates, as the compiler names members of the workspace.
            (r"src-tauri\src\lib.rs", "src-tauri/src/lib.rs"),
            (
                r"crates\elepe-core\src\model\time.rs",
                "elepe-core/src/model/time.rs",
            ),
            ("src/lib.rs", "src/lib.rs"),
            // The standard library.
            (
                r"/rustc/0123456789abcdef0123456789abcdef01234567\library\core\src\slice\index.rs",
                "core/src/slice/index.rs",
            ),
            (
                r"C:\Users\planted-name\.rustup\toolchains\stable\lib\rustlib\src\rust\library\std\src\sync\poison.rs",
                "std/src/sync/poison.rs",
            ),
        ];

        for (file, expected) in cases {
            assert_eq!(place(file), expected, "{file}");
        }
    }

    #[test]
    fn a_place_that_cannot_be_cut_safely_is_unknown() {
        let cases = [
            r"C:\Users\planted-name\elepe.rs",
            "lib.rs",
            "",
            // What comes before `src` is the user's own folder.
            r"C:\Users\planted-name\src\main.rs",
            "/home/planted-name/src/main.rs",
            // A generated file of a project that sits in a folder named `src`.
            r"C:\Users\planted-name\src\elepe\target\debug\build\x-0f\out\made.rs",
            r"D:\planted-name\src\elepe\target\release\build\made.rs",
        ];

        for file in cases {
            assert_eq!(place(file), "unknown", "{file}");
        }
    }

    #[test]
    fn only_a_fixed_string_is_a_message() {
        let fixed: Box<dyn Any> = Box::new("a fixed message");
        assert_eq!(message(&*fixed).as_deref(), Some("a fixed message"));

        let formatted: Box<dyn Any> = Box::new(String::from("cannot play planted title"));
        assert_eq!(message(&*formatted), None);
        let other: Box<dyn Any> = Box::new(7_u32);
        assert_eq!(message(&*other), None);
    }

    #[test]
    fn a_message_is_one_line_of_at_most_200_bytes() {
        let broken: Box<dyn Any> = Box::new("one\r\ntwo\nthree\tfour");
        assert_eq!(message(&*broken).as_deref(), Some("one  two three four"));

        // The limit falls in the middle of a two-byte letter.
        let long: &'static str =
            Box::leak(format!("{}\u{e9}tail", "a".repeat(199)).into_boxed_str());
        let long: Box<dyn Any> = Box::new(long);
        assert_eq!(message(&*long), Some("a".repeat(199)));
    }

    const SCENARIO: &str = "ELEPE_PANIC_TEST_SCENARIO";
    const FOLDER: &str = "ELEPE_PANIC_TEST_FOLDER";
    const DONE: &str = "done";
    /// What the hook that was there before found in the log.
    const PREVIOUS: &str = "previous";
    /// Written after the previous hook ran.
    const AFTER: &str = "after";

    fn log(dir: &Path) -> String {
        fs::read_to_string(dir.join("logs").join("elepe.log")).unwrap_or_default()
    }

    /// The other half of the tests below: it does nothing unless one of them
    /// started it, in a process of its own, because the hook and the log are the
    /// whole process's.
    #[test]
    fn a_child_process_that_panics() {
        let Ok(scenario) = std::env::var(SCENARIO) else {
            return;
        };
        let dir = PathBuf::from(std::env::var_os(FOLDER).unwrap());
        let seen = dir.clone();
        panic::set_hook(Box::new(move |_| {
            let _ = fs::write(seen.join(PREVIOUS), log(&seen));
        }));
        let after = dir.clone();
        install(move || {
            if after.join(PREVIOUS).exists() {
                let _ = fs::write(after.join(AFTER), "");
            }
        });
        if scenario != "no log" {
            crate::log::turn_on(Identity::Release, &dir, "1.0.0");
        }

        match scenario.as_str() {
            "task" => {
                let task = tauri::async_runtime::spawn(async {
                    panic!("a fixed message in a task");
                });
                assert!(tauri::async_runtime::block_on(task).is_err());
            }
            "data" => {
                let title = String::from("planted title");
                let thread = thread::spawn(move || panic!("cannot play {title}"));
                assert!(thread.join().is_err());
            }
            "writer locked" => {
                let _held = WRITER.get().unwrap().hold();
                assert!(panic::catch_unwind(|| panic!("while the log is being written")).is_err());
            }
            _ => {
                let thread = thread::spawn(|| panic!("with no log"));
                assert!(thread.join().is_err());
            }
        }
        fs::write(dir.join(DONE), "").unwrap();
    }

    /// Runs `scenario` in a child process and gives back its folder. A child
    /// that hangs, or ends any other way than well, fails the test.
    fn child(scenario: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "log::panic::tests::a_child_process_that_panics"])
            .env(SCENARIO, scenario)
            .env(FOLDER, dir.path())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(30);
        let status = loop {
            if let Some(status) = child.try_wait().unwrap() {
                break Some(status);
            }
            if Instant::now() > deadline {
                child.kill().unwrap();
                child.wait().unwrap();
                break None;
            }
            thread::sleep(Duration::from_millis(10));
        };
        let status = status.expect("the child hung");
        assert!(status.success(), "{scenario}: {status}");
        assert!(dir.path().join(DONE).exists(), "the child did not run");
        dir
    }

    /// The panic lines of the log, without their times.
    fn panics(dir: &Path) -> Vec<String> {
        log(dir)
            .lines()
            .filter(|line| line.contains(" ERROR "))
            .map(|line| {
                let (time, rest) = line.split_once(' ').unwrap();
                assert_eq!(time.len(), "2026-10-08T12:34:56.789Z".len(), "{line}");
                rest.to_owned()
            })
            .collect()
    }

    /// The line without the number at the end of its place, which moves with the
    /// source.
    fn without_line_number(line: &str) -> String {
        let (start, rest) = line.split_once(".rs:").expect("a place");
        let rest = rest.trim_start_matches(|c: char| c.is_ascii_digit());
        format!("{start}.rs{rest}")
    }

    #[test]
    fn a_panic_in_a_spawned_task_leaves_a_line_before_the_previous_hook_runs() {
        let dir = child("task");

        let lines = panics(dir.path());
        let [line] = lines.as_slice() else {
            panic!("{lines:?}")
        };
        assert_eq!(
            without_line_number(line),
            "ERROR panic at src-tauri/src/log/panic.rs: a fixed message in a task"
        );
        // The previous hook found the line already written, and `after` ran
        // after it.
        let seen = fs::read_to_string(dir.path().join(PREVIOUS)).unwrap();
        assert!(seen.contains("ERROR panic at "), "{seen}");
        assert!(dir.path().join(AFTER).exists());
    }

    #[test]
    fn a_message_built_from_data_is_not_written() {
        let dir = child("data");

        let lines = panics(dir.path());
        let [line] = lines.as_slice() else {
            panic!("{lines:?}")
        };
        assert_eq!(
            without_line_number(line),
            "ERROR panic at src-tauri/src/log/panic.rs"
        );
        let all = log(dir.path());
        assert!(!all.contains("planted title"), "{all}");
        assert!(!all.contains(USER), "{all}");
    }

    #[test]
    fn a_panic_while_the_writer_is_locked_gives_up_and_does_not_hang() {
        let dir = child("writer locked");

        assert_eq!(panics(dir.path()), Vec::<String>::new());
        assert!(dir.path().join(AFTER).exists());
    }

    #[test]
    fn a_panic_with_no_log_writes_nothing_and_panics_no_further() {
        let dir = child("no log");

        assert!(!dir.path().join("logs").exists());
        assert!(dir.path().join(AFTER).exists());
    }
}
