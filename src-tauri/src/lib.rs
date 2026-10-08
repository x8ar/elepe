//! Composition root of the Surco desktop app.
//!
//! Wires the adapters to `surco-core` and exposes the narrow IPC surface to
//! the webview. Today that surface is the Spotify session (`auth_status`,
//! `auth_login`, `auth_logout`); later slices add the shelf, turntable and
//! history. Tokens never leave `surco-spotify`.

use std::sync::Arc;

use surco_spotify::auth::{AuthConfig, BrowserOpener, KeyringTokenStore, TokenStore};
use tauri::{AppHandle, Manager, Runtime};

use auth_backend::{AuthBackend, SpotifyBackend, UnavailableBackend};
use browser::SystemBrowser;
use commands::auth::{self, AuthService};

pub mod auth_backend;
pub mod browser;
pub mod commands;

#[cfg(test)]
mod config_tests;

/// Builds the auth backend from the environment and the OS credential store.
/// Unusable settings do not stop the app: the commands report them instead.
fn auth_backend<R: Runtime>(app: AppHandle<R>) -> Arc<dyn AuthBackend> {
    let opener: Arc<dyn BrowserOpener> = Arc::new(SystemBrowser::new(app));
    let built = AuthConfig::from_env().and_then(|config| {
        let store: Arc<dyn TokenStore> = Arc::new(KeyringTokenStore::new()?);
        SpotifyBackend::new(config, store, opener)
    });
    match built {
        Ok(backend) => Arc::new(backend),
        Err(error) => Arc::new(UnavailableBackend::new(error)),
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
            app.manage(AuthService(auth_backend(app.handle().clone())));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::auth_status,
            auth::auth_login,
            auth::auth_logout,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the Surco application");
}
