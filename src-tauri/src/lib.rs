//! Composition root of the Elepé desktop app.
//!
//! Wires the adapters to `elepe-core` and exposes the narrow IPC surface to
//! the webview. Today that surface is the Spotify session (`auth_status`,
//! `auth_login`, `auth_logout`), the shelf (`shelf_list`, `shelf_sync`,
//! `album_sides`), the turntable (`turntable_state`, `turntable_load`,
//! `turntable_choose_side`, `turntable_choose_track`, `turntable_drop_needle`,
//! `turntable_lift_needle`, `turntable_flip`, `turntable_eject`), the volume
//! (`volume_get`, `volume_set`), the display preferences (`preferences_get`,
//! `preferences_set`, `window_sizes`) and the
//! listening history (`history_recent`, `history_albums`). Tokens never leave
//! `elepe-spotify`. The turntable driver starts with the app but plays
//! nothing until the listener drops the needle.
//!
//! [`identity`] decides which folder and login this copy uses,
//! [`instance`] what a second launch of it does, and [`log`] what it writes
//! down about itself.

use std::sync::Arc;

use elepe_core::ports::{LibraryPort, PlaybackPort, QuotaPauseRepo, RecentPlaysPort};
use elepe_spotify::auth::{AuthConfig, BrowserOpener, KeyringTokenStore, Login, TokenStore};
use tauri::{AppHandle, Context, Manager, RunEvent, Runtime, WebviewWindow};

use album_check::AlbumCheck;
use auth_backend::{
    AccountReader, AuthBackend, SpotifyBackend, UnavailableAccount, UnavailableBackend,
    UnavailableLibrary, UnavailablePlayback, UnavailableRecentPlays,
};
use browser::SystemBrowser;
use commands::auth::{self, AuthService};
use commands::history::{self, HistoryService};
use commands::preferences::PreferencesService;
use commands::shelf::{self, ShelfService};
use commands::turntable::{self, EXIT_GRACE, TurntableService};
use commands::volume::{self, VolumeService};
use identity::Identity;
use preferences::{Preferences, PreferencesFile};
use runtime::{Poller, RecorderSink, RuntimeClock};
use window::{Fit, FitWindow};

pub mod album_check;
pub mod auth_backend;
pub mod browser;
pub mod commands;
pub mod identity;
pub mod instance;
pub mod log;
pub mod preferences;
pub mod runtime;
pub mod storage;
pub mod turntable_host;
pub mod window;

#[cfg(test)]
mod config_tests;
#[cfg(test)]
mod test_log;

/// The label of the one window, as in `tauri.conf.json`.
pub const MAIN_WINDOW: &str = "main";

/// The Spotify side of the app.
struct Spotify {
    auth: Arc<dyn AuthBackend>,
    library: Arc<dyn LibraryPort>,
    playback: Arc<dyn PlaybackPort>,
    history: Arc<dyn RecentPlaysPort>,
    account: Arc<dyn AccountReader>,
}

/// Builds the Spotify side (session, library reader and player) from the
/// environment and the entry of `login` in the OS credential store. Its client
/// keeps the quota pauses in `pauses`. Unusable settings do not stop the app:
/// the commands report them instead.
fn spotify<R: Runtime>(
    app: AppHandle<R>,
    login: Login,
    pauses: Arc<dyn QuotaPauseRepo>,
) -> Spotify {
    let opener: Arc<dyn BrowserOpener> = Arc::new(SystemBrowser::new(app));
    let built = AuthConfig::from_env().and_then(|config| {
        let store: Arc<dyn TokenStore> = Arc::new(KeyringTokenStore::for_login(login)?);
        SpotifyBackend::new(config, store, opener)
    });
    match built {
        Ok(backend) => match backend.ports(pauses, Arc::new(RuntimeClock::new())) {
            Ok(ports) => Spotify {
                library: Arc::new(ports.library),
                playback: Arc::new(ports.playback),
                history: Arc::new(ports.history),
                account: Arc::new(ports.profile),
                auth: Arc::new(backend),
            },
            Err(error) => {
                tracing::error!(code = error.code(), "the Spotify client could not be built");
                Spotify {
                    auth: Arc::new(backend),
                    library: Arc::new(UnavailableLibrary),
                    playback: Arc::new(UnavailablePlayback),
                    history: Arc::new(UnavailableRecentPlays),
                    account: Arc::new(UnavailableAccount),
                }
            }
        },
        Err(error) => {
            tracing::error!(code = error.code(), "Spotify could not be set up");
            Spotify {
                auth: Arc::new(UnavailableBackend::new(error)),
                library: Arc::new(UnavailableLibrary),
                playback: Arc::new(UnavailablePlayback),
                history: Arc::new(UnavailableRecentPlays),
                account: Arc::new(UnavailableAccount),
            }
        }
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
    // The commands that set the volume share the driver's player but not its
    // channel: volume never becomes a turntable command.
    app.manage(VolumeService::new(playback.clone()));
    let (turntable, recorder) =
        turntable_host::start(app, playback, storage.shelf, storage.listens);
    app.manage(turntable);
    app.manage(recorder);
}

/// Reads the saved display preferences and registers what the preferences
/// commands use, over `window`. A broken file is logged and replaced by the
/// defaults in memory (it is not rewritten until the listener changes
/// something). Returns what is in force, so the caller can apply it before the
/// window shows.
///
/// `fit` is the one the window is kept at: it is seeded with the saved window
/// size here (the window is not placed yet, so that only stores it), and the
/// service hands it every size chosen later, so a choice in Settings and the
/// re-fit on focus and move act on the same `Fit`.
pub fn manage_preferences<R: Runtime>(
    app: &AppHandle<R>,
    file: PreferencesFile,
    window: &WebviewWindow<R>,
    fit: Arc<Fit>,
) -> Preferences {
    let loaded = file.load();
    if let Some(problem) = &loaded.problem {
        tracing::warn!(
            kind = problem.as_str(),
            "the display preferences were not read"
        );
    }
    fit.choose(window, loaded.preferences.window_scale);
    app.manage(PreferencesService::new(
        file,
        loaded.preferences,
        Arc::new(window.clone()),
        Arc::new(FitWindow::new(window.clone(), fit)),
    ));
    loaded.preferences
}

/// The build-time context: the settings of `tauri.conf.json` and the embedded
/// UI, with `identity` in force. `run()` and the tests share it, so tests see
/// what the app sees.
pub fn context<R: Runtime>(identity: Identity) -> Context<R> {
    let mut context = tauri::generate_context!();
    identity.apply(&mut context);
    context
}

/// Starts the Tauri application.
///
/// # Panics
///
/// Panics if the Tauri runtime cannot start, which is unrecoverable for a
/// desktop app.
#[allow(clippy::expect_used)]
pub fn run() {
    // Before anything that could panic.
    log::panic::install(|| {});
    let identity = Identity::current();
    let app = tauri::Builder::default()
        // First, so that a second copy ends before anything else starts.
        .plugin(tauri_plugin_single_instance::init(instance::second_launch))
        // Second, so that only the running copy writes the log.
        .plugin(log::plugin(identity))
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            let data_dir = identity::data_dir(app.handle())?;
            let storage = storage::open(&data_dir);
            // After the storage, so that the client has the saved quota pauses
            // before anything asks Spotify.
            let spotify = spotify(
                app.handle().clone(),
                identity.login(),
                storage.pauses.clone(),
            );
            // Read-only: copies Spotify's recently-played into the log, once
            // at startup and then every 15 minutes while logged in.
            tauri::async_runtime::spawn(
                Poller::new(spotify.auth.clone(), spotify.history, storage.plays.clone()).run(),
            );
            app.manage(AuthService::new(spotify.auth.clone(), spotify.account));
            app.manage(AlbumCheck::new(
                spotify.library.clone(),
                storage.shelf.clone(),
                Arc::new(RuntimeClock::new()),
            ));
            app.manage(ShelfService::new(
                spotify.auth,
                spotify.library,
                storage.shelf.clone(),
            ));
            manage_listening(app.handle(), spotify.playback, storage);
            // Last: the window stays hidden until the saved always-on-top
            // choice is in force and it has its size and zoom.
            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                let file = PreferencesFile::in_dir(&data_dir);
                let fit = Arc::new(Fit::default());
                let saved = manage_preferences(app.handle(), file, &window, fit.clone());
                window::manage(&window, fit, saved.always_on_top);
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
            volume::volume_get,
            volume::volume_set,
            history::history_recent,
            history::history_albums,
            commands::preferences::preferences_get,
            commands::preferences::preferences_set,
            commands::preferences::window_sizes,
        ])
        .build(context(identity))
        .expect("error while building the Elepé application");

    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            // Closing the app lifts the needle and puts the record back, so the
            // listener's own player settings are handed back.
            if let Some(service) = handle.try_state::<TurntableService>() {
                tauri::async_runtime::block_on(service.put_back_for_exit());
                // The put-back is only history once the recorder has written it.
                if let Some(recorder) = handle.try_state::<Arc<RecorderSink>>()
                    && !tauri::async_runtime::block_on(recorder.flush_within(EXIT_GRACE))
                {
                    tracing::warn!("the listening history was not written before the app closed");
                }
            }
            // The last line of a run: a log without it ended in a crash or a
            // forced close.
            tracing::info!("Elepé closed");
        }
    });
}
