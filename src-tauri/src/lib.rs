//! Composition root of the Elepé desktop app.
//!
//! Wires the adapters to `elepe-core` and exposes the narrow IPC surface to
//! the webview. Today that surface is the Spotify session (`auth_status`,
//! `auth_login`, `auth_logout`), the shelf (`shelf_list`, `shelf_sync`,
//! `album_sides`), the turntable (`turntable_state`, `turntable_load`,
//! `turntable_choose_side`, `turntable_choose_track`, `turntable_drop_needle`,
//! `turntable_lift_needle`, `turntable_flip`, `turntable_eject`) and the
//! listening history (`history_recent`, `history_albums`). Tokens never leave
//! `elepe-spotify`. The turntable driver starts with the app but plays
//! nothing until the listener drops the needle.

use std::sync::Arc;

use elepe_core::ports::{LibraryPort, PlaybackPort, RecentPlaysPort};
use elepe_spotify::auth::{AuthConfig, BrowserOpener, KeyringTokenStore, TokenStore};
use tauri::{AppHandle, Manager, RunEvent, Runtime};

use auth_backend::{
    AuthBackend, SpotifyBackend, UnavailableBackend, UnavailableLibrary, UnavailablePlayback,
    UnavailableRecentPlays,
};
use browser::SystemBrowser;
use commands::auth::{self, AuthService};
use commands::history::{self, HistoryService};
use commands::shelf::{self, ShelfService};
use commands::turntable::{self, EXIT_GRACE, TurntableService};
use runtime::{Poller, RecorderSink};

pub mod auth_backend;
pub mod browser;
pub mod commands;
pub mod runtime;
pub mod storage;
pub mod turntable_host;
pub mod window;

#[cfg(test)]
mod config_tests;

/// The label of the one window, as in `tauri.conf.json`.
pub const MAIN_WINDOW: &str = "main";

/// The Spotify side of the app.
struct Spotify {
    auth: Arc<dyn AuthBackend>,
    library: Arc<dyn LibraryPort>,
    playback: Arc<dyn PlaybackPort>,
    history: Arc<dyn RecentPlaysPort>,
}

/// Builds the Spotify side (session, library reader and player) from the
/// environment and the OS credential store. Unusable settings do not stop the
/// app: the commands report them instead.
fn spotify<R: Runtime>(app: AppHandle<R>) -> Spotify {
    let opener: Arc<dyn BrowserOpener> = Arc::new(SystemBrowser::new(app));
    let built = AuthConfig::from_env().and_then(|config| {
        let store: Arc<dyn TokenStore> = Arc::new(KeyringTokenStore::new()?);
        SpotifyBackend::new(config, store, opener)
    });
    match built {
        Ok(backend) => match backend.ports() {
            Ok(ports) => Spotify {
                library: Arc::new(ports.library),
                playback: Arc::new(ports.playback),
                history: Arc::new(ports.history),
                auth: Arc::new(backend),
            },
            Err(error) => {
                tracing::error!(%error, "the Spotify client could not be built");
                Spotify {
                    auth: Arc::new(backend),
                    library: Arc::new(UnavailableLibrary),
                    playback: Arc::new(UnavailablePlayback),
                    history: Arc::new(UnavailableRecentPlays),
                }
            }
        },
        Err(error) => Spotify {
            auth: Arc::new(UnavailableBackend::new(error)),
            library: Arc::new(UnavailableLibrary),
            playback: Arc::new(UnavailablePlayback),
            history: Arc::new(UnavailableRecentPlays),
        },
    }
}

/// Registers what the listener uses once a record is on the platter: the
/// turntable, the recorder behind it and the history commands. It starts the
/// driver but sends it nothing, so launching the app plays nothing.
pub fn manage_listening<R: Runtime>(
    app: &AppHandle<R>,
    playback: Arc<dyn PlaybackPort>,
    storage: storage::Storage,
) {
    app.manage(HistoryService::new(
        storage.plays,
        storage.listens.clone(),
        storage.shelf.clone(),
    ));
    let (turntable, recorder) =
        turntable_host::start(app, playback, storage.shelf, storage.listens);
    app.manage(turntable);
    app.manage(recorder);
}

/// Starts the Tauri application.
///
/// # Panics
///
/// Panics if the Tauri runtime cannot start, which is unrecoverable for a
/// desktop app.
#[allow(clippy::expect_used)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let spotify = spotify(app.handle().clone());
            let data_dir = app.path().app_data_dir()?;
            let storage = storage::open(&data_dir);
            // Read-only: copies Spotify's recently-played into the log, once
            // at startup and then every 15 minutes while logged in.
            tauri::async_runtime::spawn(
                Poller::new(spotify.auth.clone(), spotify.history, storage.plays.clone()).run(),
            );
            app.manage(AuthService(spotify.auth.clone()));
            app.manage(ShelfService::new(
                spotify.auth,
                spotify.library,
                storage.shelf.clone(),
            ));
            manage_listening(app.handle(), spotify.playback, storage);
            // Last: the window stays hidden until it has its size and zoom.
            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                window::manage(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::auth_status,
            auth::auth_login,
            auth::auth_logout,
            shelf::shelf_list,
            shelf::shelf_sync,
            shelf::album_sides,
            turntable::turntable_state,
            turntable::turntable_load,
            turntable::turntable_choose_side,
            turntable::turntable_choose_track,
            turntable::turntable_drop_needle,
            turntable::turntable_lift_needle,
            turntable::turntable_flip,
            turntable::turntable_eject,
            history::history_recent,
            history::history_albums,
        ])
        .build(tauri::generate_context!())
        .expect("error while building the Elepé application");

    app.run(|handle, event| {
        // Closing the app lifts the needle and puts the record back, so the
        // listener's own player settings are handed back.
        if matches!(event, RunEvent::Exit)
            && let Some(service) = handle.try_state::<TurntableService>()
        {
            tauri::async_runtime::block_on(service.put_back_for_exit());
            // The put-back is only history once the recorder has written it.
            if let Some(recorder) = handle.try_state::<Arc<RecorderSink>>()
                && !tauri::async_runtime::block_on(recorder.flush_within(EXIT_GRACE))
            {
                tracing::warn!("the listening history was not written before the app closed");
            }
        }
    });
}
