//! Build script: lets Tauri generate its build-time context.
//!
//! The app manifest lists every command the webview may call. A command that
//! is not listed here cannot be invoked, even if it is registered, and each
//! listed command still needs an explicit permission in a capability file.

use tauri_build::{AppManifest, Attributes};

/// Keep in sync with `tauri::generate_handler!` in `src/lib.rs`; a test checks
/// that the default capability grants exactly these.
const COMMANDS: &[&str] = &[
    "auth_status",
    "auth_login",
    "auth_logout",
    "shelf_list",
    "shelf_sync",
    "album_sides",
    "turntable_state",
    "turntable_load",
    "turntable_choose_side",
    "turntable_choose_track",
    "turntable_drop_needle",
    "turntable_lift_needle",
    "turntable_flip",
    "turntable_eject",
];

fn main() -> Result<(), Box<dyn std::error::Error>> {
    tauri_build::try_build(Attributes::new().app_manifest(AppManifest::new().commands(COMMANDS)))?;
    Ok(())
}
