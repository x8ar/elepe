//! The local log: which lines it keeps and what of them it writes.
//!
//! The core and the adapters only call `tracing` and never learn where a line
//! goes. [`layer`] takes the lines of our own crates and makes one text line of
//! each, [`fields`] says which values that line may hold, and [`writer`] keeps
//! the lines in the `logs` folder of the copy that is running. [`plugin`] puts
//! them together when the app starts. A panic goes to the same file through
//! the hook of [`panic`].
//!
//! The log stays on the listener's machine: nothing reads it back or sends it.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::Runtime;
use tauri::plugin::TauriPlugin;
use tracing::Subscriber;
use tracing_subscriber::layer::SubscriberExt;

use crate::identity::{self, Identity};

pub mod fields;
pub mod layer;
pub mod panic;
pub mod writer;

/// The folder of the log inside the data folder `data_dir`.
pub fn folder(data_dir: &Path) -> PathBuf {
    data_dir.join("logs")
}

/// The plugin that turns the log on, for the copy `identity`.
///
/// Register it after the single instance plugin, so that a second copy ends
/// before it, and only the running copy writes. When the data folder cannot be
/// had there is no log, and the start goes on as it would with one.
pub fn plugin<R: Runtime>(identity: Identity) -> TauriPlugin<R> {
    tauri::plugin::Builder::new("elepe-log")
        .setup(move |app, _| {
            if let Ok(data_dir) = identity::data_dir(app) {
                turn_on(identity, &data_dir, &app.package_info().version.to_string());
            }
            Ok(())
        })
        .build()
}

/// Makes this process write its lines and its panics into the log of the copy
/// whose files are in `data_dir`, and writes the first line.
fn turn_on(identity: Identity, data_dir: &Path, version: &str) {
    let lines = Arc::new(writer(data_dir));
    // Refused only when something else has taken the lines already.
    if tracing::subscriber::set_global_default(subscriber(lines.clone())).is_ok() {
        panic::write_to(lines);
        started(identity, version);
    }
}

/// The writer of the log of the copy whose files are in `data_dir`.
fn writer(data_dir: &Path) -> writer::Writer {
    writer::Writer::open(folder(data_dir))
}

/// What keeps the lines in `lines`.
fn subscriber(lines: Arc<writer::Writer>) -> impl Subscriber + Send + Sync {
    tracing_subscriber::registry().with(layer::layer(lines, layer::LEVEL))
}

/// The first line of a run.
fn started(identity: Identity, version: &str) {
    let copy = match identity {
        Identity::Release => "release",
        Identity::Development => "development",
    };
    let windows = windows_build();
    tracing::info!(
        version = version,
        copy = copy,
        windows = windows.as_deref(),
        "Elepé started"
    );
}

/// The version of Windows, as `10.0.26100.4652`.
#[cfg(windows)]
#[allow(
    clippy::unnecessary_wraps,
    reason = "the other systems give no version"
)]
fn windows_build() -> Option<String> {
    let system = windows_version::OsVersion::current();
    let revision = windows_version::revision();
    Some(format!(
        "{}.{}.{}.{revision}",
        system.major, system.minor, system.build
    ))
}

/// Elsewhere the line has no such field.
#[cfg(not(windows))]
fn windows_build() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use std::fs;

    use std::sync::Arc;

    use super::{started, subscriber, writer};
    use crate::identity::Identity;

    /// The Windows version is a field of the line on Windows only.
    fn assert_windows_field(rest: &str) {
        if cfg!(windows) {
            let version = rest.strip_prefix(" windows=").expect("the Windows version");
            let parts: Vec<u32> = version
                .split('.')
                .map(|part| part.parse().expect("a number"))
                .collect();
            assert_eq!(parts.len(), 4, "{version}");
        } else {
            assert_eq!(rest, "");
        }
    }

    /// One test for both copies: a scoped subscriber can miss a callsite that
    /// another thread reached first.
    #[test]
    fn each_copy_writes_its_start_line_into_the_logs_folder_of_its_data_folder() {
        let version = env!("CARGO_PKG_VERSION");

        for (identity, copy) in [
            (Identity::Release, "release"),
            (Identity::Development, "development"),
        ] {
            let data_dir = tempfile::tempdir().unwrap();

            let lines = Arc::new(writer(data_dir.path()));
            tracing::subscriber::with_default(subscriber(lines), || {
                started(identity, version);
            });

            let file = data_dir.path().join("logs").join("elepe.log");
            let text = fs::read_to_string(file).unwrap_or_default();
            let line = text.strip_suffix('\n').expect("one whole line");
            assert!(!line.contains('\n'), "{text}");
            let (time, rest) = line.split_once(' ').unwrap();
            assert_eq!(time.len(), "2026-10-08T12:34:56.789Z".len());
            let start = format!("INFO Elepé started version={version} copy={copy}");
            assert_windows_field(rest.strip_prefix(&start).expect(rest));
        }
    }

    /// The log creates its folder before the database is opened. A data folder
    /// that cannot be made must fail there as it did without a log.
    #[test]
    fn a_data_folder_that_cannot_be_made_fails_as_it_did_without_a_log() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join("in-the-way");
        fs::write(&blocker, "x").unwrap();
        let data_dir = blocker.join("elepe");
        let before = fs::create_dir_all(&data_dir).unwrap_err().kind();

        drop(writer(&data_dir));

        assert_eq!(fs::create_dir_all(&data_dir).unwrap_err().kind(), before);
        assert_eq!(fs::read_to_string(&blocker).unwrap(), "x");
    }

    /// A panic before the hook is installed would leave no line. Nothing public
    /// shows the order.
    #[test]
    fn the_panic_hook_is_the_first_thing_run_does() {
        let source = include_str!("../lib.rs");
        let (_, body) = source.split_once("pub fn run() {").unwrap();
        let first = body
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty() && !line.starts_with("//"))
            .unwrap();

        assert!(first.starts_with("start::watch_panics();"), "{first}");
    }

    /// A second copy ends inside the single instance plugin, so what is
    /// registered after it never runs there. Nothing public shows the order.
    #[test]
    fn the_log_opens_after_the_single_instance_check_and_before_the_opener() {
        let source = include_str!("../lib.rs");
        let at = |plugin: &str| {
            assert_eq!(source.matches(plugin).count(), 1, "{plugin}");
            source.find(plugin).unwrap()
        };

        let single = at(".plugin(tauri_plugin_single_instance::init(");
        let log = at(".plugin(log::plugin(");
        let opener = at(".plugin(tauri_plugin_opener::init(");

        assert!(single < log && log < opener);
    }
}
