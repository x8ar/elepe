//! Composition root of the Surco desktop app.
//!
//! Later slices wire the Spotify and SQLite adapters to `surco-core` here and
//! expose the narrow IPC surface to the webview. For now the shell only opens
//! the window and exposes no commands.

#[cfg(test)]
mod config_tests;

/// Starts the Tauri application.
///
/// # Panics
///
/// Panics if the Tauri runtime cannot start, which is unrecoverable for a
/// desktop app.
#[allow(clippy::expect_used)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the Surco application");
}
