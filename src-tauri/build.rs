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
    "auth_login_cancel",
    "auth_logout",
    "auth_delete_everything",
    "spotify_dashboard_open",
    "spotify_album_open",
    "release_notes_open",
    "terms_of_use_open",
    "privacy_page_open",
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
    "volume_get",
    "volume_set",
    "history_recent",
    "history_albums",
    "preferences_get",
    "preferences_set",
    "window_sizes",
    "log_folder_open",
    "screen_ready",
    "screen_failed",
    "update_state",
    "update_check",
    "update_start",
    "update_not_now",
    "update_skip",
    "update_news_seen",
];

fn windows_msvc() -> bool {
    std::env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").is_ok_and(|env| env == "msvc")
}

/// The box of a failed start calls `TaskDialogIndirect`, which only version 6
/// of the Windows common controls has. Loaded at its first call and not at the
/// start of the process, a binary that asks for no version 6 (the library's
/// unit tests, or a program with a bad manifest) still starts, and shows the
/// plain box. `LNK4199` only says that a binary imports nothing from it.
fn delay_load_common_controls() {
    if !windows_msvc() {
        return;
    }
    for argument in ["/DELAYLOAD:comctl32.dll", "delayimp.lib", "/IGNORE:4199"] {
        println!("cargo:rustc-link-arg={argument}");
    }
}

/// Tauri's mock runtime imports a function that only exists in version 6 of
/// the Windows common controls, which a binary must ask for in a manifest. The
/// app binary gets one from `tauri-build`; the integration tests, which start
/// a mock app, get this one. Without it they fail to start with
/// `STATUS_ENTRYPOINT_NOT_FOUND`.
fn embed_common_controls_manifest_in_tests() {
    if !windows_msvc() {
        return;
    }
    // The linker runs from the workspace root, so the path must be absolute.
    let Ok(dir) = std::env::var("CARGO_MANIFEST_DIR") else {
        return;
    };
    let manifest = std::path::Path::new(&dir).join("tests/common-controls.manifest");
    println!("cargo:rerun-if-changed={}", manifest.display());
    println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
    println!(
        "cargo:rustc-link-arg-tests=/MANIFESTINPUT:{}",
        manifest.display()
    );
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    embed_common_controls_manifest_in_tests();
    delay_load_common_controls();
    tauri_build::try_build(Attributes::new().app_manifest(AppManifest::new().commands(COMMANDS)))?;
    Ok(())
}
