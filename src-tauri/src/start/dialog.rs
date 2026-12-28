//! The box on Windows: the task dialog, which can hold links, and the plain
//! message box of the system for when that one cannot be shown.
//!
//! The task dialog exists only in version 6 of the Windows common controls,
//! which the app asks for in its manifest. `build.rs` delays the loading of
//! that library, so that a binary that asks for no version 6 still starts and
//! can say so in the plain box.

use std::thread;

use winsafe::{self as w, co};

use super::{BoxContent, Target};

/// Shows `content` under `title` and returns when it is closed.
pub(super) fn show(title: &str, content: &BoxContent) {
    let (title_of_box, content_of_box) = (title.to_owned(), content.clone());
    // On a thread of its own, while this one waits: a dialog runs a message
    // loop, which on the main thread could enter Tauri's window code again.
    match thread::Builder::new().spawn(move || draw(&title_of_box, &content_of_box)) {
        // A box that failed has nothing left to report to.
        Ok(shown) => drop(shown.join()),
        Err(_) => draw(title, content),
    }
}

/// The box with links, or else the plain one.
fn draw(title: &str, content: &BoxContent) {
    present(
        || with_links(title, content),
        || plain(title, &content.plain()),
    );
}

/// The plain box when the one with links says it was not shown.
pub(super) fn present(linked: impl FnOnce() -> bool, plain: impl FnOnce()) {
    if !linked() {
        plain();
    }
}

/// Whether the common controls of this process have the task dialog. Asking
/// for a function that a delayed library lacks would end the process, so this
/// is asked before it is called.
pub(super) fn links_can_be_shown() -> bool {
    w::HINSTANCE::LoadLibrary("comctl32.dll")
        .and_then(|library| library.GetProcAddress("TaskDialogIndirect").map(drop))
        .is_ok()
}

/// The task dialog. False when it could not be shown.
pub(super) fn with_links(title: &str, content: &BoxContent) -> bool {
    if !links_can_be_shown() {
        return false;
    }
    let linked = content.linked();
    let followed = content.clone();
    w::TaskDialogIndirect(&w::TASKDIALOGCONFIG {
        flags: co::TDF::ENABLE_HYPERLINKS
            | co::TDF::ALLOW_DIALOG_CANCELLATION
            | co::TDF::SIZE_TO_CONTENT,
        common_buttons: co::TDCBF::OK,
        window_title: Some(title),
        main_icon: w::IconIdTd::Td(co::TD_ICON::ERROR),
        main_instruction: Some(content.heading()),
        content: Some(&linked),
        callback: Some(Box::new(move |_, notification| {
            if let w::Tdn::HyperlinkClicked(word) = notification {
                follow(&followed, &word);
            }
            co::HRESULT::S_OK
        })),
        ..Default::default()
    })
    .is_ok()
}

/// Opens what the link `word` names. One that cannot be opened does nothing:
/// the address and the folder can still be read.
fn follow(content: &BoxContent, word: &str) {
    // No app may exist yet, so the folder is asked for as Tauri asks for it
    // and the opener is used without its plugin.
    let opened = match content.target(word, dirs::data_local_dir().as_deref()) {
        Some(Target::Page(address)) => tauri_plugin_opener::open_url(address, None::<&str>),
        Some(Target::Folder(folder)) => tauri_plugin_opener::open_path(folder, None::<&str>),
        None => return,
    };
    drop(opened);
}

fn plain(title: &str, text: &str) {
    rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title(title)
        .set_description(text)
        .show();
}
