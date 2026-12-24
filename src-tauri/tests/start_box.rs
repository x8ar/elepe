//! Shows every box of a failed start with the system's own dialog, to read and
//! approve the texts. It waits for a person to close each one, so it is ignored
//! and runs only when asked for:
//!
//! ```text
//! cargo test -p elepe --test start_box -- --ignored
//! ```
//!
//! It starts no app and opens no folder. The identifier is only printed in the
//! box, and it is the released one, as the listener would read it.

use elepe_lib::start::{MessageBox, Notice, StartFailure, text};
use elepe_store::OpenFailure;

#[test]
#[ignore = "shows real message boxes and waits for them to be closed"]
fn every_box_of_a_failed_start_one_after_another() {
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
        StartFailure::Database(OpenFailure::NoPermission),
        StartFailure::Database(OpenFailure::DiskFull),
        StartFailure::Database(OpenFailure::CopyFailed),
        StartFailure::Database(OpenFailure::UpdateFailed),
        StartFailure::Database(OpenFailure::Other),
    ] {
        let body = text(failure, "x8ar.elepe");
        // Some failures say the same: each text is shown once.
        if shown.contains(&body) {
            println!("{failure:?}: the same box as an earlier one");
            continue;
        }
        println!("{failure:?}:\n{body}\n");
        MessageBox.show("Elepé", &body);
        shown.push(body);
    }
}
