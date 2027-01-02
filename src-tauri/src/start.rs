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
//! The box holds fixed text, the releases address, so that the listener can
//! always download the newest version, and a folder, written so that it has no
//! user name in it: the data folder for a database, so that the listener finds
//! the files, and the folder of the log for the rest. It never holds the text of
//! an error. The folder and the address are links where the system can show
//! them.
//!
//! The box of a screen that stays blank or breaks, which [`crate::screen`]
//! shows with the window open, is the same kind of value with its own words.

#[cfg(windows)]
mod dialog;

use std::path::{Path, PathBuf};
use std::process;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use elepe_store::OpenFailure;

use crate::log::{self, panic};

/// Where every box sends the listener for the newest version.
const RELEASES: &str = "https://github.com/x8ar/elepe/releases";

/// The line before the address, in every box whose reason does not hold it.
const DOWNLOAD: &str = "You can download the newest version here:";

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
             Install the newest version to open them:\n\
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
        OpenFailure::NoKey => {
            "Windows did not give Elepé the key that opens your shelf and history. \
             Restart your computer and open Elepé again."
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

/// The folder a box names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Folder {
    /// Where the listener's files are.
    Data,
    /// The log, inside the data folder.
    Log,
}

/// What a link of the box opens.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// A web page, in the browser.
    Page(&'static str),
    /// A folder, in the file manager.
    Folder(PathBuf),
}

/// What one box says: a heading, the words under it and what its links open.
/// Every box holds the releases address, and some name a folder of the running
/// copy.
#[derive(Debug, Clone)]
pub struct BoxContent {
    heading: &'static str,
    /// The words under the heading, as the plain box says them.
    body: String,
    folder: Option<NamedFolder>,
}

/// A folder the body names: how it is written there, and which one it is.
#[derive(Debug, Clone)]
struct NamedFolder {
    words: String,
    identifier: String,
    folder: Folder,
}

impl BoxContent {
    /// The heading of every box of a failed start, and its first line where
    /// there is no heading.
    pub const START_HEADING: &'static str = "Elepé could not start.";

    /// The box for `failure` in the copy named `identifier`. With no
    /// identifier there is no folder to name.
    pub fn failed_start(failure: StartFailure, identifier: Option<&str>) -> Self {
        let reason = failure.reason();
        // The reason of a newer database already ends with the address.
        let reason = if failure == StartFailure::Database(OpenFailure::Newer) {
            reason.to_owned()
        } else {
            format!("{reason}\n\n{DOWNLOAD}\n{RELEASES}")
        };
        // The log is kept in the data folder, so without one there is nothing
        // to point to.
        let folder = match failure {
            StartFailure::DataFolder => None,
            StartFailure::Database(_) => Some(Folder::Data),
            StartFailure::App
            | StartFailure::WebRuntime
            | StartFailure::Window
            | StartFailure::Panic => Some(Folder::Log),
        };
        let Some((folder, identifier)) = folder.zip(identifier) else {
            return Self {
                heading: Self::START_HEADING,
                body: reason,
                folder: None,
            };
        };
        let (closing, below) = match folder {
            Folder::Data => (
                "Elepé did not delete anything. Your files are in this folder:",
                "",
            ),
            Folder::Log => ("The log is in this folder:", "\\logs"),
        };
        let words = format!("%LOCALAPPDATA%\\{identifier}{below}");
        Self {
            heading: Self::START_HEADING,
            body: format!("{reason}\n\n{closing}\n{words}"),
            folder: Some(NamedFolder {
                words,
                identifier: identifier.to_owned(),
                folder,
            }),
        }
    }

    /// The box for a screen that did not appear or stopped working. The
    /// maintainer approved every word.
    pub fn screen_not_shown() -> Self {
        Self {
            heading: "Elepé could not show its screen.",
            body: format!(
                "Download the newest version and install it over this one. \
                 Your shelf and history are kept.\n{RELEASES}"
            ),
            folder: None,
        }
    }

    /// The first line of the box, set apart where there are headings.
    pub fn heading(&self) -> &'static str {
        self.heading
    }

    /// The whole text, for a box with no heading and no links.
    pub fn plain(&self) -> String {
        format!("{}\n\n{}", self.heading, self.body)
    }

    /// The text under the heading, with the address and the folder as links of
    /// the Windows task dialog. A link carries a fixed word, never its target.
    pub fn linked(&self) -> String {
        let link = |word: &str, words: &str| format!("<a href=\"{word}\">{words}</a>");
        let body = self.body.replace(RELEASES, &link("releases", RELEASES));
        match &self.folder {
            Some(named) => body.replace(&named.words, &link("folder", &named.words)),
            None => body,
        }
    }

    /// What the link `word` of this box opens, where `local` is the folder of
    /// the local data of every program. Any other word opens nothing.
    pub fn target(&self, word: &str, local: Option<&Path>) -> Option<Target> {
        match word {
            "releases" => Some(Target::Page(RELEASES)),
            "folder" => {
                let named = self.folder.as_ref()?;
                let data = local?.join(&named.identifier);
                Some(Target::Folder(match named.folder {
                    Folder::Data => data,
                    Folder::Log => log::folder(&data),
                }))
            }
            _ => None,
        }
    }
}

/// Where the box is shown: a trait so the text and the count are tested
/// without a real one.
pub trait Notice: Send + Sync {
    /// Shows `content` under `title` and returns when it is closed.
    fn show(&self, title: &str, content: &BoxContent);

    /// Brings the open box forward and gives it the keyboard. False when
    /// there is no box to be seen yet, or no more.
    fn raise(&self) -> bool {
        true
    }
}

/// The system's own box: the task dialog, with links, or else the plain message
/// box. Only Windows has one here; elsewhere nothing is shown.
#[derive(Debug, Clone, Copy)]
pub struct MessageBox;

impl Notice for MessageBox {
    #[cfg(windows)]
    fn show(&self, title: &str, content: &BoxContent) {
        dialog::show(title, content);
    }

    #[cfg(not(windows))]
    fn show(&self, _title: &str, _content: &BoxContent) {}

    // Elsewhere there is no box to look for: the trait's own answer holds.
    #[cfg(windows)]
    fn raise(&self) -> bool {
        dialog::raise()
    }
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

/// The words of the box for `failure`, in the copy named `identifier`. A
/// database failure points to the data folder, the others to the log in it, so
/// without a data folder there is nothing to point to.
pub fn text(failure: StartFailure, identifier: &str) -> String {
    BoxContent::failed_start(failure, Some(identifier)).plain()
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
    notice.show("Elepé", &BoxContent::failed_start(failure, identifier));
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

    use super::{
        BoxContent, Gate, Notice, StartFailure, Target, open_window, report, report_panic, text,
    };
    use crate::log;
    use crate::log::fields::{self, Value};

    const ALL: [StartFailure; 15] = [
        StartFailure::App,
        StartFailure::DataFolder,
        StartFailure::WebRuntime,
        StartFailure::Window,
        StartFailure::Panic,
        StartFailure::Database(OpenFailure::Newer),
        StartFailure::Database(OpenFailure::Locked),
        StartFailure::Database(OpenFailure::Held),
        StartFailure::Database(OpenFailure::Damaged),
        StartFailure::Database(OpenFailure::NoKey),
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
    const DATABASE_REASONS: [(OpenFailure, &str); 10] = [
        (
            OpenFailure::Newer,
            "Your shelf and history were saved by a newer version of Elepé. \
             Install the newest version to open them:\n\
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
            OpenFailure::NoKey,
            "Windows did not give Elepé the key that opens your shelf and history. \
             Restart your computer and open Elepé again.",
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
    /// The two lines that say where to get the program, word for word as the
    /// maintainer approved them.
    const DOWNLOAD: &str = "You can download the newest version here:\n\
                            https://github.com/x8ar/elepe/releases";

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
        fn show(&self, title: &str, content: &BoxContent) {
            self.0
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push((title.to_owned(), content.plain()));
        }
    }

    /// The links of a box with links: each word and the text it stands on.
    fn links(markup: &str) -> Vec<(&str, &str)> {
        markup
            .split("<a href=\"")
            .skip(1)
            .map(|rest| {
                let (word, rest) = rest.split_once("\">").unwrap();
                (word, rest.split_once("</a>").unwrap().0)
            })
            .collect()
    }

    fn boxed(failure: StartFailure) -> BoxContent {
        BoxContent::failed_start(failure, Some("x8ar.elepe"))
    }

    /// Every box has a link to the releases page, and every box that names a
    /// folder has a link on it.
    #[test]
    fn each_box_links_the_address_and_the_folder_it_names() {
        const DATA: &str = "%LOCALAPPDATA%\\x8ar.elepe";
        const LOGS: &str = "%LOCALAPPDATA%\\x8ar.elepe\\logs";

        for failure in ALL {
            let expected: &[(&str, &str)] = match failure {
                StartFailure::DataFolder => &[("releases", RELEASES)],
                StartFailure::Database(_) => &[("releases", RELEASES), ("folder", DATA)],
                _ => &[("releases", RELEASES), ("folder", LOGS)],
            };

            assert_eq!(links(&boxed(failure).linked()), expected, "{failure:?}");
        }
        for failure in ALL {
            let unnamed = BoxContent::failed_start(failure, None).linked();
            assert_eq!(links(&unnamed), [("releases", RELEASES)], "{failure:?}");
        }
    }

    /// The box with links says what the plain one says: its heading, and under
    /// it the same words once the links are taken off.
    #[test]
    fn the_box_with_links_says_the_words_of_the_plain_one() {
        for failure in ALL {
            let content = boxed(failure);
            let mut body = content.linked();
            for word in ["releases", "folder"] {
                body = body.replace(&format!("<a href=\"{word}\">"), "");
            }
            body = body.replace("</a>", "");

            assert_eq!(
                format!("{}\n\n{body}", BoxContent::START_HEADING),
                content.plain(),
                "{failure:?}"
            );
            assert_eq!(content.plain(), text(failure, "x8ar.elepe"), "{failure:?}");
        }
        assert_eq!(BoxContent::START_HEADING, "Elep\u{e9} could not start.");
    }

    #[test]
    fn a_link_word_gives_its_fixed_target() {
        let local = Path::new("local");
        let data = local.join("x8ar.elepe");
        let target = |failure, word| boxed(failure).target(word, Some(local));
        let newer = StartFailure::Database(OpenFailure::Newer);

        assert_eq!(target(newer, "releases"), Some(Target::Page(RELEASES)));
        assert_eq!(target(newer, "folder"), Some(Target::Folder(data.clone())));
        assert_eq!(
            target(StartFailure::Window, "folder"),
            Some(Target::Folder(log::folder(&data)))
        );
    }

    #[test]
    fn every_box_opens_the_releases_page() {
        for failure in ALL {
            for content in [boxed(failure), BoxContent::failed_start(failure, None)] {
                for local in [Some(Path::new("local")), None] {
                    assert_eq!(
                        content.target("releases", local),
                        Some(Target::Page(RELEASES)),
                        "{failure:?}"
                    );
                }
            }
        }
    }

    /// Nothing a link could carry becomes an address or a path.
    #[test]
    fn any_other_word_gives_no_target() {
        let local = Some(Path::new("local"));
        for failure in ALL {
            for word in ["", "Folder", "logs", RELEASES, "C:\\Windows", "file:///x"] {
                assert_eq!(boxed(failure).target(word, local), None, "{word}");
            }
        }
        // A word of a link the box does not have, and no folder to name.
        assert_eq!(
            boxed(StartFailure::DataFolder).target("folder", local),
            None
        );
        assert_eq!(boxed(StartFailure::App).target("folder", None), None);
        let unnamed = BoxContent::failed_start(StartFailure::App, None);
        assert_eq!(unnamed.target("folder", local), None);
    }

    /// The plain box is what is left when the one with links cannot be shown,
    /// and there is never a second box after one that was.
    #[cfg(windows)]
    #[test]
    fn the_plain_box_is_shown_once_and_only_when_the_other_cannot_be() {
        for (linked, expected) in [(false, 1), (true, 0)] {
            let plain = Cell::new(0);

            super::dialog::present(|| linked, || plain.set(plain.get() + 1));

            assert_eq!(plain.get(), expected, "with links shown: {linked}");
        }
    }

    /// Only a dialog of this process, and one that is to be seen, is ever
    /// brought forward: never a window of another program.
    #[cfg(windows)]
    #[test]
    fn a_box_is_a_dialog_of_this_process_that_is_to_be_seen() {
        use super::dialog::is_own_box;

        assert!(is_own_box(7, 7, "#32770", true));
        assert!(!is_own_box(8, 7, "#32770", true));
        assert!(!is_own_box(7, 7, "Tauri Window", true));
        assert!(!is_own_box(7, 7, "#32770", false));
    }

    /// A test binary asks for no version 6 of the common controls, as a
    /// program with a bad manifest would not. It calls the task dialog's own
    /// function, so this binary holds the import: it starts all the same, and
    /// is told that no box with links was shown.
    #[cfg(windows)]
    #[test]
    fn without_version_6_of_the_common_controls_there_are_no_links() {
        assert!(!super::dialog::links_can_be_shown());
        assert!(!super::dialog::with_links(
            "Elep\u{e9}",
            &boxed(StartFailure::Window)
        ));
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
                        "Elep\u{e9} could not start.\n\n{reason}\n\n{DOWNLOAD}\n\n\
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
            // The box of a newer database already holds the address.
            let download = match failure {
                OpenFailure::Newer => String::new(),
                _ => format!("{DOWNLOAD}\n\n"),
            };
            for identifier in ["x8ar.elepe", "x8ar.elepe.dev"] {
                assert_eq!(
                    text(StartFailure::Database(failure), identifier),
                    format!(
                        "Elep\u{e9} could not start.\n\n{reason}\n\n{download}\
                         Elep\u{e9} did not delete anything. Your files are in this folder:\n\
                         %LOCALAPPDATA%\\{identifier}"
                    ),
                    "{failure:?}"
                );
            }
        }
    }

    /// What holds for the nine together: a lock and a held file read the same,
    /// each gives the address once, only a newer database without the download
    /// lines, and none of them speaks of a playlist.
    #[test]
    fn locked_and_held_share_a_text_and_each_gives_the_address_once() {
        let body = |failure| text(StartFailure::Database(failure), "x8ar.elepe");

        assert_eq!(body(OpenFailure::Locked), body(OpenFailure::Held));
        for (failure, _) in DATABASE_REASONS {
            let body = body(failure);
            assert_eq!(body.matches(RELEASES).count(), 1, "{failure:?}");
            assert_eq!(
                body.contains(DOWNLOAD),
                failure != OpenFailure::Newer,
                "{failure:?}"
            );
            let lower = body.to_lowercase();
            assert!(!lower.contains("playlist"), "{failure:?}");
            assert!(!lower.contains("elepe_"), "{failure:?}");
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
            format!("Elep\u{e9} could not start.\n\n{NO_FOLDER}\n\n{DOWNLOAD}")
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
                format!("Elep\u{e9} could not start.\n\n{WENT_WRONG}\n\n{DOWNLOAD}")
            )]
        );
    }

    /// The box of a screen that did not appear, word for word as approved.
    const SCREEN_BOX: &str = "Elep\u{e9} could not show its screen.\n\n\
                              Download the newest version and install it over this one. \
                              Your shelf and history are kept.\n\
                              https://github.com/x8ar/elepe/releases";

    /// No folder and no internal text: the three approved lines are the whole
    /// box.
    #[test]
    fn the_screen_box_holds_the_approved_words_and_nothing_else() {
        let content = BoxContent::screen_not_shown();

        assert_eq!(content.plain(), SCREEN_BOX);
        assert_eq!(content.heading(), "Elep\u{e9} could not show its screen.");
    }

    #[test]
    fn the_screen_box_links_the_address_only() {
        let content = BoxContent::screen_not_shown();
        let linked = content.linked();

        assert_eq!(links(&linked), [("releases", RELEASES)]);
        let body = linked
            .replace("<a href=\"releases\">", "")
            .replace("</a>", "");
        assert_eq!(format!("{}\n\n{body}", content.heading()), SCREEN_BOX);
        let local = Some(Path::new("local"));
        assert_eq!(
            content.target("releases", local),
            Some(Target::Page(RELEASES))
        );
        for word in ["folder", "logs", RELEASES, ""] {
            assert_eq!(content.target(word, local), None, "{word}");
        }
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
