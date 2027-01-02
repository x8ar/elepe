//! Composition root of the Elepé desktop app.
//!
//! Wires the adapters to `elepe-core` and exposes the narrow IPC surface to
//! the webview. Today that surface is the Spotify session (`auth_status`,
//! `auth_login`, `auth_login_cancel`, `auth_logout`,
//! `auth_delete_everything`), the shelf (`shelf_list`,
//! `shelf_sync`, `album_sides`), the turntable (`turntable_state`, `turntable_load`,
//! `turntable_choose_side`, `turntable_choose_track`, `turntable_drop_needle`,
//! `turntable_lift_needle`, `turntable_flip`, `turntable_eject`), the volume
//! (`volume_get`, `volume_set`), the display preferences (`preferences_get`,
//! `preferences_set`, `window_sizes`), the
//! listening history (`history_recent`, `history_albums`), the log folder
//! (`log_folder_open`), Spotify's page for developers
//! (`spotify_dashboard_open`) and the page of an album
//! (`spotify_album_open`), the notes of this version on GitHub
//! (`release_notes_open`), the terms of use (`terms_of_use_open`) and the
//! privacy page (`privacy_page_open`), what the screen says about itself
//! (`screen_ready`, `screen_failed`) and updates (`update_state`,
//! `update_check`, `update_start`, `update_not_now`, `update_skip`,
//! `update_news_seen`). Tokens never leave `elepe-spotify`. The turntable driver starts with the app but
//! plays nothing until the listener drops the needle.
//!
//! [`identity`] decides which folder and login this copy uses,
//! [`instance`] what a second launch of it does, [`log`] what it writes down
//! about itself, [`start`] what the listener sees when it cannot start, and
//! [`screen`] what they see when the screen stays blank or breaks.

use std::path::Path;
use std::sync::Arc;

use elepe_core::ports::{
    LibraryPort, ListenerData, PlaybackPort, QuotaPauseRepo, RecentPlaysPort, ShelfRepo,
};
use elepe_spotify::auth::{
    AuthConfig, AuthError, BrowserOpener, ClientIds, KeyringTokenStore, Login, TokenStore,
};
use tauri::{AppHandle, Context, Manager, RunEvent, Runtime, WebviewWindow, WebviewWindowBuilder};

use album_check::AlbumCheck;
use auth_backend::{
    AccountReader, AuthBackend, SpotifyBackend, UnavailableAccount, UnavailableBackend,
    UnavailableLibrary, UnavailablePlayback, UnavailableRecentPlays,
};
use browser::SystemBrowser;
use client_id::ClientIdStore;
use commands::auth::{self, AuthService};
use commands::elepe_pages::ElepePages;
use commands::history::{self, HistoryService};
use commands::listener_data::{self, ListenerDataService};
use commands::log::{FileManager, LogFolderService};
use commands::preferences::PreferencesService;
use commands::release_page::ReleasePage;
use commands::shelf::{self, ShelfService};
use commands::spotify_pages::SpotifyPages;
use commands::turntable::{self, EXIT_GRACE, TurntableService};
use commands::volume::{self, VolumeService};
use identity::Identity;
use preferences::{Preferences, PreferencesFile};
use runtime::{Poller, RecorderSink, RuntimeClock};
use screen::{MainWindow, ScreenWatch};
use start::StartFailure;
use store_gate::StoreGate;
use update::service::UpdateService;
use window::{Fit, FitWindow};

pub mod album_check;
pub mod auth_backend;
pub mod browser;
pub mod client_id;
pub mod commands;
pub mod database_key;
pub mod identity;
pub mod instance;
mod json_file;
pub mod log;
pub mod preferences;
pub mod runtime;
pub mod screen;
pub mod start;
pub mod storage;
pub mod store_gate;
pub mod turntable_host;
pub mod update;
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

/// Builds the Spotify side (session, library reader and player) from
/// `config`, the Client ID in `ids` and the entry of `login` in the OS
/// credential store. Its client keeps the quota pauses in `pauses`. An unusable
/// credential store does not stop the app: the commands report it instead.
fn spotify<R: Runtime>(
    app: AppHandle<R>,
    login: Login,
    (config, ids): (AuthConfig, ClientIds),
    pauses: Arc<dyn QuotaPauseRepo>,
    data_dir: &Path,
) -> Spotify {
    let file = Arc::new(ClientIdStore::in_dir(data_dir));
    let opener: Arc<dyn BrowserOpener> = Arc::new(SystemBrowser::new(app));
    let built = KeyringTokenStore::for_login(login)
        .map_err(AuthError::from)
        .and_then(|store| {
            let store: Arc<dyn TokenStore> = Arc::new(store);
            SpotifyBackend::new(config, ids, store, opener, file)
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

/// Registers the shelf and the check of an album at use, over the session, the
/// library and the stored `shelf`. What a sync reads is stored inside `gate`.
fn manage_shelf(
    app: &AppHandle,
    auth: Arc<dyn AuthBackend>,
    library: Arc<dyn LibraryPort>,
    shelf: Arc<dyn ShelfRepo>,
    gate: &StoreGate,
) {
    app.manage(AlbumCheck::new(
        library.clone(),
        shelf.clone(),
        Arc::new(RuntimeClock::new()),
    ));
    app.manage(ShelfService::new(auth, library, shelf).behind(gate.clone()));
}

/// Registers the deletion of everything about the listener, over the turntable
/// that [`manage_listening`] wired, whose record it puts back, and the covers
/// that `window` keeps. Those who store what Spotify says do it inside `gate`.
fn manage_deletion(window: &WebviewWindow, data: Arc<dyn ListenerData>, gate: StoreGate) {
    if let Some(listening) = update::listening(window.app_handle()) {
        let covers = Arc::new(window.clone());
        window.manage(ListenerDataService::new(data, listening, gate, covers));
    }
}

/// Registers the web pages the screen can ask for: the one that the guide's
/// "Open the page" shows, the one of "Full notes on GitHub", the terms of use
/// and the privacy page.
fn manage_pages(app: &AppHandle) {
    let browser = Arc::new(SystemBrowser::new(app.clone()));
    app.manage(SpotifyPages::new(browser.clone()));
    app.manage(ElepePages::new(browser.clone()));
    let version = app.package_info().version.clone();
    app.manage(ReleasePage::new(version, browser));
}

/// Registers the updates and their commands, over the turntable that
/// [`manage_listening`] wired. Only a release copy has a source of updates
/// ([`update::source_for`]): any other looks for nothing and answers every
/// request that updates are off. Nothing is looked for yet: see
/// [`UpdateService::run`].
pub fn manage_updates<R: Runtime>(app: &AppHandle<R>, identity: Identity, data_dir: &Path) {
    app.manage(UpdateService::new(
        app.package_info().version.clone(),
        update::source_for(app, identity),
        data_dir,
        Arc::new(RuntimeClock::new()),
    ));
    commands::update::tell_windows(app);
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
    for choice in &loaded.not_understood {
        // The key is one of our own, never a word from the file.
        tracing::warn!(
            code = choice.as_str(),
            "a saved display choice was not understood"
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

/// Creates the window from its settings, which tell Tauri not to create it
/// (`create` is false), so that a failure comes back here.
fn main_window<R: Runtime>(app: &AppHandle<R>) -> Result<WebviewWindow<R>, StartFailure> {
    start::open_window(
        || tauri::webview_version().is_ok(),
        || {
            let windows = &app.config().app.windows;
            let settings = windows.iter().find(|window| window.label == MAIN_WINDOW)?;
            WebviewWindowBuilder::from_config(app, settings)
                .ok()?
                .build()
                .ok()
        },
        |window| window.inner_size().is_ok(),
    )
}

/// Starts the Tauri application. A failure that stops the start shows the box
/// of [`start`] and ends the process.
pub fn run() {
    // Before anything that could panic.
    start::watch_panics();
    let identity = Identity::current();
    let settings: Context<tauri::Wry> = context(identity);
    let identifier = settings.config().identifier.clone();
    start::identified(&identifier);
    let built = tauri::Builder::default()
        // First, so that a second copy ends before anything else starts.
        .plugin(tauri_plugin_single_instance::init(instance::second_launch))
        // Second, so that only the running copy writes the log.
        .plugin(log::plugin(identity))
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            // Nothing here returns an error: Tauri would answer it with a panic.
            let identifier = app.config().identifier.clone();
            let Ok(data_dir) = identity::data_dir(app.handle()) else {
                start::fail(StartFailure::DataFolder, &identifier);
            };
            // The folder that Settings shows: the one of this copy's log.
            app.manage(LogFolderService::new(&data_dir, Arc::new(FileManager)));
            manage_pages(app.handle());
            // Before the window, so that what the screen says has somewhere
            // to go from its first word.
            let handle = app.handle().clone();
            app.manage(ScreenWatch::new(
                Arc::new(start::MessageBox),
                Arc::new(MainWindow(app.handle().clone())),
                move |code| handle.exit(code),
            ));
            // Before the database, the login and the poller, so that a start
            // that fails at the window has touched none of them.
            let window = main_window(app.handle())
                .unwrap_or_else(|failure| start::fail(failure, &identifier));
            // A database that cannot be used ends the start here, with the
            // window still hidden and Spotify not set up.
            let storage = storage::open(&data_dir, &identity.keys()).unwrap_or_else(|failure| {
                start::fail(StartFailure::Database(failure), &identifier)
            });
            // After the database too, so that a start that fails there has not
            // read the Client ID file.
            let settings =
                client_id::read_settings(&data_dir, identity, |name| std::env::var(name).ok());
            // After the storage, so that the client has the saved quota pauses
            // before anything asks Spotify.
            let spotify = spotify(
                app.handle().clone(),
                identity.login(),
                settings,
                storage.pauses.clone(),
                &data_dir,
            );
            app.manage(AuthService::new(spotify.auth.clone(), spotify.account));
            // Before the poller, which can be the first to find out where the
            // session stands.
            auth::tell_windows(app.handle());
            // Shared by those who store what Spotify says and by the deletion.
            let gate = StoreGate::default();
            // Read-only: copies Spotify's recently-played into the log, once
            // at startup and then every 15 minutes while logged in.
            tauri::async_runtime::spawn(
                Poller::new(spotify.auth.clone(), spotify.history, storage.plays.clone())
                    .behind(gate.clone())
                    .run(),
            );
            let shelf = storage.shelf.clone();
            manage_shelf(app.handle(), spotify.auth, spotify.library, shelf, &gate);
            let data = storage.data.clone();
            manage_listening(app.handle(), spotify.playback, storage);
            manage_deletion(&window, data, gate);
            manage_updates(app.handle(), identity, &data_dir);
            // Last: the window stays hidden until the saved always-on-top
            // choice is in force and it has its size and zoom.
            let file = PreferencesFile::in_dir(&data_dir);
            let fit = Arc::new(Fit::default());
            let saved = manage_preferences(app.handle(), file, &window, fit.clone());
            window::manage(&window, fit, saved.always_on_top);
            start::window_shown();
            start_timers(app.handle(), identity);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::auth_status,
            auth::auth_login,
            auth::auth_login_cancel,
            auth::auth_logout,
            listener_data::auth_delete_everything,
            commands::spotify_pages::spotify_dashboard_open,
            commands::spotify_pages::spotify_album_open,
            commands::release_page::release_notes_open,
            commands::elepe_pages::terms_of_use_open,
            commands::elepe_pages::privacy_page_open,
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
            commands::log::log_folder_open,
            commands::screen::screen_ready,
            commands::screen::screen_failed,
            commands::update::update_state,
            commands::update::update_check,
            commands::update::update_start,
            commands::update::update_not_now,
            commands::update::update_skip,
            commands::update::update_news_seen,
        ])
        .build(settings);
    // Before the log is open when the failure is early: then only the box says.
    let app = built.unwrap_or_else(|_| start::fail(StartFailure::App, &identifier));

    app.run(|handle, event| on_run_event(handle, &event));
}

/// Starts what counts its time from the showing of the window, and so is to be
/// called right after it: the wait for the screen, which a development copy
/// does not have, and the first look for an update, which a copy with no
/// source of updates never makes.
fn start_timers<R: Runtime>(app: &AppHandle<R>, identity: Identity) {
    let watch = app.state::<ScreenWatch>().inner().clone();
    tauri::async_runtime::spawn(watch.wait(identity));
    let updates = app.state::<UpdateService>().inner().clone();
    tauri::async_runtime::spawn(updates.run());
}

/// What the app does as it closes. Public so that its order can be tested.
pub fn on_run_event<R: Runtime>(handle: &AppHandle<R>, event: &RunEvent) {
    if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
        // First: an install that is putting things away must see the close
        // before anything of the goodbye below, and start no installer.
        if let Some(updates) = handle.try_state::<UpdateService>() {
            updates.close();
        }
        // No box for a screen once Elepé is closing: the put-back below can
        // outlast what is left of the wait.
        if let Some(watch) = handle.try_state::<ScreenWatch>() {
            watch.closing();
        }
    }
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
}
