//! Shows the box of a screen that did not appear, then every box of a failed
//! start, with the system's own dialog, to read and approve the texts. It waits
//! for a person to close each one, so it is ignored and runs only when asked
//! for:
//!
//! ```text
//! cargo test -p elepe --test start_box -- --ignored
//! ```
//!
//! It starts no app. The identifier is the released one, as the listener would
//! read it. The links work: the address opens the releases page, and the folder
//! is the released copy's own, which opens only if it is there.

use elepe_lib::start::{BoxContent, MessageBox, Notice, StartFailure};
use elepe_store::OpenFailure;

#[test]
#[ignore = "shows real message boxes and waits for them to be closed"]
fn every_box_one_after_another() {
    let screen = BoxContent::screen_not_shown();
    println!("Screen:\n{}\n", screen.plain());
    MessageBox.show("Elepé", &screen);

    let mut shown: Vec<String> = Vec::new();

    for failure in [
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
    ] {
        let content = BoxContent::failed_start(failure, Some("x8ar.elepe"));
        let body = content.plain();
        // Some failures say the same: each text is shown once.
        if shown.contains(&body) {
            println!("{failure:?}: the same box as an earlier one");
            continue;
        }
        println!("{failure:?}:\n{body}\n");
        MessageBox.show("Elepé", &content);
        shown.push(body);
    }
}
