//! What stops Elepé from starting, and the box that says so.
//!
//! A release copy has no console, so a start that fails would otherwise end in
//! silence. The box is the system's own, which needs no window and no web
//! runtime. There are five such failures: the app cannot be built, there is no
//! data folder, the window cannot be created, the database cannot be opened or
//! brought up to date, and a panic on the main thread before the window is
//! shown. One start shows one box at most, and none once the window is shown.
//! What still lets the app open, such as unusable Spotify settings, is not one
//! of them.
//!
//! The box holds fixed text and a folder, written so that it has no user name in
//! it: the data folder for a database, so that the listener finds the files,
//! and the folder of the log for the rest. It never holds the text of an error.

use std::process;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use elepe_store::OpenFailure;

use crate::log::panic;

/// Why a start failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartFailure {
    /// The app could not be built.
    App,
    /// The system gave no place for the data folder.
    DataFolder,
    /// No web runtime was found.
    WebRuntime,
    /// The window could not be created.
    Window,
    /// A panic on the main thread before the window was shown.
    Panic,
    /// The database could not be opened or brought up to date.
    Database(OpenFailure),
}

impl StartFailure {
    /// The word of this failure in the log.
    pub const fn code(self) -> &'static str {
        match self {
            Self::App => "App",
            Self::DataFolder => "DataFolder",
            Self::WebRuntime => "WebRuntime",
            Self::Window => "Window",
            Self::Panic => "Panic",
            // The line before this one already names the case.
            Self::Database(_) => "Database",
        }
    }

    /// The reason the box gives, with its full stop. One reason ends with an
    /// address and has none.
    const fn reason(self) -> &'static str {
        match self {
            Self::App | Self::Panic => "Something went wrong while it was starting.",
            Self::DataFolder => "The folder for its data could not be found.",
            Self::WebRuntime | Self::Window => {
                "Its window could not be opened. \
                 The Microsoft Edge WebView2 Runtime may be missing or damaged."
            }
            Self::Database(failure) => database_reason(failure),
        }
    }
}

/// The reason for each case of a database. The maintainer approved every word.
const fn database_reason(failure: OpenFailure) -> &'static str {
    match failure {
        OpenFailure::Newer => {
            "Your shelf and history were saved by a newer version of Elepé. \
             Install the newest version to open them: \
             https://github.com/x8ar/elepe/releases"
        }
        OpenFailure::Locked | OpenFailure::Held => {
            "Another program is using the file with your shelf and history. \
             Close that program and open Elepé again. \
             If this keeps happening, restart your computer."
        }
        OpenFailure::Damaged => {
            "The file with your shelf and history is damaged and cannot be read. \
             Make a copy of the folder below before you try to fix anything."
        }
        OpenFailure::NoPermission => {
            "Windows does not let Elepé read or change the file with your shelf and history."
        }
        OpenFailure::DiskFull => {
            "There is no space left on the disk. Free some space and open Elepé again."
        }
        OpenFailure::CopyFailed => {
            "This version needs to update the file with your shelf and history, \
             and it could not make a copy first. The update was not made."
        }
        OpenFailure::UpdateFailed => {
            "The file with your shelf and history could not be updated for this version. \
             It is as it was before."
        }
        OpenFailure::Other => "The file with your shelf and history could not be opened.",
    }
}

/// Where the box is shown: a trait so the text and the count are tested
/// without a real one.
pub trait Notice: Send + Sync {
    /// Shows `text` under `title` and returns when it is closed.
    fn show(&self, title: &str, text: &str);
}

/// The system's message box. Only Windows has one here; elsewhere nothing is
/// shown.
#[derive(Debug, Clone, Copy)]
pub struct MessageBox;

impl Notice for MessageBox {
    #[cfg(windows)]
    fn show(&self, title: &str, text: &str) {
        let (title_of_box, text_of_box) = (title.to_owned(), text.to_owned());
        // On a thread of its own, while this one waits: a message box runs a
        // message loop, which on the main thread could enter Tauri's window
        // code again.
        match thread::Builder::new().spawn(move || dialog(title_of_box, text_of_box)) {
            // A box that failed has nothing left to report to.
            Ok(shown) => drop(shown.join()),
            Err(_) => dialog(title.to_owned(), text.to_owned()),
        }
    }

    #[cfg(not(windows))]
    fn show(&self, _title: &str, _text: &str) {}
}

#[cfg(windows)]
fn dialog(title: String, text: String) {
    rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title(title)
        .set_description(text)
        .show();
}

/// Whether a box may still be shown.
struct Gate(AtomicBool);

impl Gate {
    const fn new() -> Self {
        Self(AtomicBool::new(true))
    }

    /// Spends the one box: true the first time, and only while it is open.
    fn take(&self) -> bool {
        self.0.swap(false, Ordering::SeqCst)
    }

    fn close(&self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// The one box of this start.
static BOX: Gate = Gate::new();

/// The identifier in force, for a panic, which has no app to ask.
static IDENTIFIER: OnceLock<String> = OnceLock::new();

/// The text of the box for `failure`, in the copy named `identifier`. A
/// database failure points to the data folder, the others to the log in it, so
/// without a data folder there is nothing to point to.
pub fn text(failure: StartFailure, identifier: &str) -> String {
    let opening = opening(failure);
    match failure {
        StartFailure::DataFolder => opening,
        StartFailure::Database(_) => format!(
            "{opening}\n\nElepé did not delete anything. Your files are in this folder:\n\
             %LOCALAPPDATA%\\{identifier}"
        ),
        StartFailure::App
        | StartFailure::WebRuntime
        | StartFailure::Window
        | StartFailure::Panic => {
            format!("{opening}\n\nThe log is in this folder:\n%LOCALAPPDATA%\\{identifier}\\logs")
        }
    }
}

/// What the box says before it points to a folder.
fn opening(failure: StartFailure) -> String {
    format!("Elepé could not start.\n\n{}", failure.reason())
}

/// Shows the box for `failure` if none was shown yet, and says whether it did.
/// With no identifier there is no folder to name.
fn report(
    gate: &Gate,
    notice: &dyn Notice,
    failure: StartFailure,
    identifier: Option<&str>,
) -> bool {
    if !gate.take() {
        return false;
    }
    let body = identifier.map_or_else(|| opening(failure), |named| text(failure, named));
    notice.show("Elepé", &body);
    true
}

/// [`report`] for a panic, which stops the start on the main thread only.
fn report_panic(gate: &Gate, notice: &dyn Notice, on_main: bool, identifier: Option<&str>) -> bool {
    on_main && report(gate, notice, StartFailure::Panic, identifier)
}

/// Installs the panic hook, with the box behind it for a panic on this thread,
/// which must be the main one. The panic has its line in the log already, when
/// there is a log.
pub fn watch_panics() {
    let main = thread::current().id();
    panic::install(move || {
        let on_main = thread::current().id() == main;
        let identifier = IDENTIFIER.get().map(String::as_str);
        if report_panic(&BOX, &MessageBox, on_main, identifier) {
            process::exit(1);
        }
    });
}

/// Keeps the identifier in force for the box of a panic.
pub fn identified(identifier: &str) {
    let _ = IDENTIFIER.set(identifier.to_owned());
}

/// The window is shown: from here on no box appears.
pub fn window_shown() {
    BOX.close();
}

/// Records `failure`, shows the box and ends the process. Before the log is
/// open the line goes nowhere.
pub fn fail(failure: StartFailure, identifier: &str) -> ! {
    tracing::error!(code = failure.code(), "Elepé could not start");
    report(&BOX, &MessageBox, failure, Some(identifier));
    process::exit(1);
}

/// Takes the window steps of a start and says which one failed: the web runtime
/// is looked for, the window created, and then asked whether it exists, because
/// a creation that reports success may have made none.
pub fn open_window<W>(
    runtime_found: impl FnOnce() -> bool,
    create: impl FnOnce() -> Option<W>,
    exists: impl FnOnce(&W) -> bool,
) -> Result<W, StartFailure> {
    if !runtime_found() {
        return Err(StartFailure::WebRuntime);
    }
    create()
        .filter(|window| exists(window))
        .ok_or(StartFailure::Window)
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::path::Path;
    use std::sync::{Mutex, PoisonError};

    use elepe_store::OpenFailure;

    use super::{Gate, Notice, StartFailure, open_window, report, report_panic, text};
    use crate::log;
    use crate::log::fields::{self, Value};

    const ALL: [StartFailure; 14] = [
        StartFailure::App,
        StartFailure::DataFolder,
        StartFailure::WebRuntime,
        StartFailure::Window,
        StartFailure::Panic,
        StartFailure::Database(OpenFailure::Newer),
        StartFailure::Database(OpenFailure::Locked),
        StartFailure::Database(OpenFailure::Held),
        StartFailure::Database(OpenFailure::Damaged),
        StartFailure::Database(OpenFailure::NoPermission),
        StartFailure::Database(OpenFailure::DiskFull),
        StartFailure::Database(OpenFailure::CopyFailed),
        StartFailure::Database(OpenFailure::UpdateFailed),
        StartFailure::Database(OpenFailure::Other),
    ];

    const RELEASES: &str = "https://github.com/x8ar/elepe/releases";
    const IN_USE: &str = "Another program is using the file with your shelf and history. \
                          Close that program and open Elepé again. \
                          If this keeps happening, restart your computer.";

    /// The reason of each case of the database, as the maintainer approved it.
    /// Only the first ends with no full stop: it ends with an address.
    const DATABASE_REASONS: [(OpenFailure, &str); 9] = [
        (
            OpenFailure::Newer,
            "Your shelf and history were saved by a newer version of Elepé. \
             Install the newest version to open them: \
             https://github.com/x8ar/elepe/releases",
        ),
        (OpenFailure::Locked, IN_USE),
        (OpenFailure::Held, IN_USE),
        (
            OpenFailure::Damaged,
            "The file with your shelf and history is damaged and cannot be read. \
             Make a copy of the folder below before you try to fix anything.",
        ),
        (
            OpenFailure::NoPermission,
            "Windows does not let Elepé read or change the file with your shelf and history.",
        ),
        (
            OpenFailure::DiskFull,
            "There is no space left on the disk. Free some space and open Elepé again.",
        ),
        (
            OpenFailure::CopyFailed,
            "This version needs to update the file with your shelf and history, \
             and it could not make a copy first. The update was not made.",
        ),
        (
            OpenFailure::UpdateFailed,
            "The file with your shelf and history could not be updated for this version. \
             It is as it was before.",
        ),
        (
            OpenFailure::Other,
            "The file with your shelf and history could not be opened.",
        ),
    ];

    const WENT_WRONG: &str = "Something went wrong while it was starting.";
    const NO_FOLDER: &str = "The folder for its data could not be found.";
    const NO_WINDOW: &str = "Its window could not be opened. \
                             The Microsoft Edge WebView2 Runtime may be missing or damaged.";

    /// The boxes a test was asked to show.
    #[derive(Default)]
    struct Shown(Mutex<Vec<(String, String)>>);

    impl Shown {
        fn boxes(&self) -> Vec<(String, String)> {
            self.0
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
        }
    }

    impl Notice for Shown {
        fn show(&self, title: &str, text: &str) {
            self.0
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push((title.to_owned(), text.to_owned()));
        }
    }

    /// The whole text is fixed, so nothing of an error, a place in the code or
    /// a path of the user can be in it.
    #[test]
    fn each_failure_says_why_and_where_the_log_is() {
        let reasons = [
            (StartFailure::App, WENT_WRONG),
            (StartFailure::WebRuntime, NO_WINDOW),
            (StartFailure::Window, NO_WINDOW),
            (StartFailure::Panic, WENT_WRONG),
        ];

        for (failure, reason) in reasons {
            for identifier in ["x8ar.elepe", "x8ar.elepe.dev"] {
                assert_eq!(
                    text(failure, identifier),
                    format!(
                        "Elep\u{e9} could not start.\n\n{reason}\n\n\
                         The log is in this folder:\n%LOCALAPPDATA%\\{identifier}\\logs"
                    ),
                    "{failure:?}"
                );
            }
        }
    }

    /// The whole text is fixed here too: no user name, no text of an error,
    /// no place in the code.
    #[test]
    fn each_database_failure_says_why_and_where_the_files_are() {
        for (failure, reason) in DATABASE_REASONS {
            for identifier in ["x8ar.elepe", "x8ar.elepe.dev"] {
                assert_eq!(
                    text(StartFailure::Database(failure), identifier),
                    format!(
                        "Elep\u{e9} could not start.\n\n{reason}\n\n\
                         Elep\u{e9} did not delete anything. Your files are in this folder:\n\
                         %LOCALAPPDATA%\\{identifier}"
                    ),
                    "{failure:?}"
                );
            }
        }
    }

    /// What holds for the nine together: a lock and a held file read the same,
    /// only a newer database sends the listener to the releases page, and none
    /// of them speaks of a playlist.
    #[test]
    fn locked_and_held_share_a_text_and_only_newer_gives_the_address() {
        let body = |failure| text(StartFailure::Database(failure), "x8ar.elepe");

        assert_eq!(body(OpenFailure::Locked), body(OpenFailure::Held));
        for (failure, _) in DATABASE_REASONS {
            let body = body(failure);
            assert_eq!(
                body.contains(RELEASES),
                failure == OpenFailure::Newer,
                "{failure:?}"
            );
            assert!(!body.to_lowercase().contains("playlist"), "{failure:?}");
        }
    }

    #[test]
    fn a_database_failure_is_the_word_database_in_the_log() {
        for (failure, _) in DATABASE_REASONS {
            assert_eq!(StartFailure::Database(failure).code(), "Database");
        }
    }

    #[test]
    fn two_database_failures_show_one_box() {
        let (gate, shown) = (Gate::new(), Shown::default());
        let first = StartFailure::Database(OpenFailure::Damaged);

        assert!(report(&gate, &shown, first, Some("x8ar.elepe")));
        assert!(!report(
            &gate,
            &shown,
            StartFailure::Database(OpenFailure::Other),
            Some("x8ar.elepe")
        ));

        assert_eq!(
            shown.boxes(),
            [("Elep\u{e9}".to_owned(), text(first, "x8ar.elepe"))]
        );
    }

    /// The log is kept in the data folder, so there is none to point to.
    #[test]
    fn with_no_data_folder_the_box_names_no_log() {
        assert_eq!(
            text(StartFailure::DataFolder, "x8ar.elepe"),
            format!("Elep\u{e9} could not start.\n\n{NO_FOLDER}")
        );
    }

    #[test]
    fn the_folder_of_the_box_is_the_folder_of_the_log() {
        let folder = log::folder(Path::new("data"));
        let name = folder.file_name().unwrap().to_str().unwrap();

        assert!(text(StartFailure::App, "x").ends_with(&format!("\\x\\{name}")));
    }

    #[test]
    fn every_failure_has_a_word_the_log_keeps() {
        for failure in ALL {
            assert!(
                fields::allows("code", Value::Text(failure.code())),
                "{failure:?}"
            );
        }
    }

    #[test]
    fn a_missing_web_runtime_stops_before_a_window_is_asked_for() {
        let asked = Cell::new(false);

        let result = open_window(
            || false,
            || {
                asked.set(true);
                Some("window")
            },
            |_| true,
        );

        assert_eq!(result, Err(StartFailure::WebRuntime));
        assert!(!asked.get());
    }

    #[test]
    fn a_window_that_is_not_created_or_does_not_exist_is_a_failure() {
        assert_eq!(
            open_window(|| true, || None::<&str>, |_| true),
            Err(StartFailure::Window)
        );
        assert_eq!(
            open_window(|| true, || Some("window"), |_| false),
            Err(StartFailure::Window)
        );
        assert_eq!(
            open_window(|| true, || Some("window"), |window| *window == "window"),
            Ok("window")
        );
    }

    #[test]
    fn two_failures_show_one_box() {
        let (gate, shown) = (Gate::new(), Shown::default());

        assert!(report(
            &gate,
            &shown,
            StartFailure::Window,
            Some("x8ar.elepe")
        ));
        assert!(!report(
            &gate,
            &shown,
            StartFailure::App,
            Some("x8ar.elepe")
        ));
        assert!(!report_panic(&gate, &shown, true, Some("x8ar.elepe")));

        assert_eq!(
            shown.boxes(),
            [(
                "Elep\u{e9}".to_owned(),
                text(StartFailure::Window, "x8ar.elepe")
            )]
        );
    }

    #[test]
    fn a_panic_on_the_main_thread_before_the_window_shows_the_box() {
        let (gate, shown) = (Gate::new(), Shown::default());

        assert!(report_panic(&gate, &shown, true, Some("x8ar.elepe")));

        assert_eq!(
            shown.boxes(),
            [(
                "Elep\u{e9}".to_owned(),
                text(StartFailure::Panic, "x8ar.elepe")
            )]
        );
    }

    /// Off the main thread the app goes on, so the box is still owed to a
    /// later failure.
    #[test]
    fn a_panic_off_the_main_thread_shows_none_and_spends_nothing() {
        let (gate, shown) = (Gate::new(), Shown::default());

        assert!(!report_panic(&gate, &shown, false, Some("x8ar.elepe")));
        assert_eq!(shown.boxes(), []);

        assert!(report(
            &gate,
            &shown,
            StartFailure::Window,
            Some("x8ar.elepe")
        ));
    }

    #[test]
    fn a_panic_after_the_window_is_shown_shows_none() {
        let (gate, shown) = (Gate::new(), Shown::default());

        gate.close();

        assert!(!report_panic(&gate, &shown, true, Some("x8ar.elepe")));
        assert_eq!(shown.boxes(), []);
    }

    /// A panic before the settings are read: there is no identifier to name a
    /// folder with, and a box is still owed.
    #[test]
    fn with_no_identifier_yet_the_box_names_no_folder() {
        let (gate, shown) = (Gate::new(), Shown::default());

        assert!(report_panic(&gate, &shown, true, None));

        assert_eq!(
            shown.boxes(),
            [(
                "Elep\u{e9}".to_owned(),
                format!("Elep\u{e9} could not start.\n\n{WENT_WRONG}")
            )]
        );
    }

    /// The body of `run()` and what follows it.
    fn run_source() -> &'static str {
        let (_, run) = include_str!("lib.rs").split_once("pub fn run() {").unwrap();
        run
    }

    /// Where the one `words` of `run()` is.
    fn at(words: &str) -> usize {
        assert_eq!(run_source().matches(words).count(), 1, "{words}");
        run_source().find(words).unwrap()
    }

    /// Nothing public shows the order of `setup`. A start that fails at the
    /// window has touched neither the database nor the login; the client needs
    /// the saved quota pauses; and the box is owed until the window shows.
    #[test]
    fn the_window_comes_before_the_database_and_the_database_before_spotify() {
        let window = at("main_window(app.handle())");
        let storage = at("storage::open(");
        let failed = at("start::fail(StartFailure::Database(");
        let spotify = at("let spotify = spotify(");
        let shown = at("window::manage(");
        let closed = at("start::window_shown();");

        assert!(window < storage && storage < spotify && spotify < shown && shown < closed);
        // A database that fails ends the start before Spotify is set up.
        assert!(storage < failed && failed < spotify);
    }

    /// An error returned from `setup` is a panic of Tauri's, and `build` is
    /// matched so that its error reaches the box.
    #[test]
    fn neither_setup_nor_build_leaves_an_error_to_tauri() {
        let (_, setup) = run_source().split_once(".setup(").unwrap();
        let (setup, _) = setup.split_once(".invoke_handler(").unwrap();

        assert!(!setup.contains("?;"), "{setup}");
        assert!(!run_source().contains(".expect("));
    }
}
