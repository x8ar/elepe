//! Composition root of the Surco desktop app.
//!
//! Wires the adapters to `surco-core` and exposes the narrow IPC surface to
//! the webview. Today that surface is the Spotify session (`auth_status`,
//! `auth_login`, `auth_logout`) and the shelf (`shelf_list`, `shelf_sync`,
//! `album_sides`); later slices add the turntable and history. Tokens never
//! leave `surco-spotify`.

use std::sync::Arc;

use surco_core::ports::LibraryPort;
use surco_spotify::auth::{AuthConfig, BrowserOpener, KeyringTokenStore, TokenStore};
use tauri::{AppHandle, Manager, Runtime};

use auth_backend::{AuthBackend, SpotifyBackend, UnavailableBackend, UnavailableLibrary};
use browser::SystemBrowser;
use commands::auth::{self, AuthService};
use commands::shelf::{self, ShelfService};

pub mod auth_backend;
pub mod browser;
pub mod commands;
pub mod runtime;
pub mod storage;

#[cfg(test)]
mod config_tests;

/// Builds the Spotify side (session and library reader) from the environment
/// and the OS credential store. Unusable settings do not stop the app: the
/// commands report them instead.
fn spotify<R: Runtime>(app: AppHandle<R>) -> (Arc<dyn AuthBackend>, Arc<dyn LibraryPort>) {
    let opener: Arc<dyn BrowserOpener> = Arc::new(SystemBrowser::new(app));
    let built = AuthConfig::from_env().and_then(|config| {
        let store: Arc<dyn TokenStore> = Arc::new(KeyringTokenStore::new()?);
        SpotifyBackend::new(config, store, opener)
    });
    match built {
        Ok(backend) => match backend.library() {
            Ok(library) => (Arc::new(backend), Arc::new(library)),
            Err(error) => {
                tracing::error!(%error, "the Spotify library client could not be built");
                (Arc::new(backend), Arc::new(UnavailableLibrary))
            }
        },
        Err(error) => (
            Arc::new(UnavailableBackend::new(error)),
            Arc::new(UnavailableLibrary),
        ),
    }
}

/// Starts the Tauri application.
///
/// # Panics
///
/// Panics if the Tauri runtime cannot start, which is unrecoverable for a
/// desktop app.
#[allow(clippy::expect_used)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let (auth, library) = spotify(app.handle().clone());
            let data_dir = app.path().app_data_dir()?;
            app.manage(AuthService(auth.clone()));
            app.manage(ShelfService::new(
                auth,
                library,
                storage::open_shelf(&data_dir),
            ));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::auth_status,
            auth::auth_login,
            auth::auth_logout,
            shelf::shelf_list,
            shelf::shelf_sync,
            shelf::album_sides,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the Surco application");
}
