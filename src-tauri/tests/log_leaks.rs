//! Plants a secret of every sort, runs the app's own error paths and flows,
//! and reads back the files of the log.
//!
//! It fails when a planted value is in the log, when a line of ours needed the
//! safety net (`(withheld)`), and when a line that should be there is not: an
//! empty log must not pass. The level is debug, so the lines below the shipped
//! level are checked too. A line long enough to be cut fails as well: the cut
//! part could hold what is looked for.
//!
//! It is one test in a binary of its own, because it sets the global
//! subscriber: `tracing` decides once for the whole process which lines are on,
//! and the flows write from tasks and threads of their own.
//!
//! Not every line is reached. Among those that are not: the two lines of
//! `lib.rs` for a Spotify setup that fails and for the exit, which nothing
//! public leads to; the lines of the window and the history recorder; and the
//! rarer lines of the player, the quota and the login. `log_lines.rs` reads the
//! source of all of them and refuses a formatted message or a printed value.
//! The request trace of the HTTP client is below debug; see
//! `crates/elepe-spotify/tests/redaction.rs`.
//!
//! The preferences flow comes first and is checked line by line, so a line
//! that should not be there fails it too.

use std::collections::BTreeSet;
use std::error::Error;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::{Album, Track, UtcMillis};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{
    AlbumListenStatus, Clock, HeardAlbum, ListenId, ListenLog, PlayRecord, PlaybackPort, PortError,
    PortErrorKind, PortResult, RecentPlaysPort, SideListen,
};
use elepe_core::testing::{FakePlayback, FakeUpdateSource, InMemoryListenLog};
use elepe_core::turntable::Command;
use elepe_core::update::{Phase, Problem, parse_version};
use elepe_core::{error::DomainError, ports::LibraryPort};
use elepe_lib::album_check::AlbumCheck;
use elepe_lib::auth_backend::{AuthBackend, SpotifyBackend, UnavailableBackend};
use elepe_lib::client_id::{self, ClientIdStore};
use elepe_lib::commands::auth::{AuthService, EnteredClientId, LoginAnswer};
use elepe_lib::commands::error::IpcError;
use elepe_lib::commands::preferences::PreferencesService;
use elepe_lib::commands::screen;
use elepe_lib::commands::shelf::ShelfService;
use elepe_lib::database_key::MemoryKeyStore;
use elepe_lib::identity::Identity;
use elepe_lib::log;
use elepe_lib::log::layer::layer;
use elepe_lib::log::writer::{MAX_LINE, Writer};
use elepe_lib::manage_preferences;
use elepe_lib::preferences::{FILE_NAME, Preferences, PreferencesFile};
use elepe_lib::runtime::{DriverHandle, Event, EventSink, Poller, RuntimeClock, driver, recorder};
use elepe_lib::screen::{ScreenWatch, TopWindow};
use elepe_lib::start::{BoxContent, Notice};
use elepe_lib::storage::{self, Storage};
use elepe_lib::update::install::{Listening, Source};
use elepe_lib::update::service::UpdateService;
use elepe_lib::window::Fit;
use elepe_spotify::auth::{
    AuthConfig, AuthError, BrowserError, BrowserOpener, CLIENT_ID_VAR, ClientId, ClientIdFile,
    ClientIds, MemoryTokenStore, REDIRECT_PORT_VAR, RefreshToken, SpotifyAuth, TokenStore,
    TokenStoreError,
};
use elepe_spotify::history::SpotifyRecentPlays;
use elepe_spotify::http::{ClientConfig, HttpError, RetryPolicy, SpotifyHttp};
use elepe_spotify::library::SpotifyLibrary;
use elepe_spotify::playback::SpotifyPlayback;
use elepe_spotify::profile::SpotifyProfile;
use elepe_store::{OpenFailure, StoreError};
use serde_json::{Value, json};
use tauri::http::HeaderMap;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets};
use tauri::webview::InvokeRequest;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tracing_subscriber::filter::LevelFilter;
use tracing_subscriber::layer::SubscriberExt;
use url::Url;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

type TestResult<T = ()> = Result<T, Box<dyn Error>>;

// What the log must never hold. Every value is invented.
const ACCESS: &str = "planted-access-token-0001";
const REFRESH: &str = "planted-refresh-token-0002";
const CODE: &str = "plantedAuthCode0003";
const CLIENT_ID: &str = "plantedclientid0004";
const ALBUM_ID: &str = "plantedAlbum0005";
const TRACK_ID: &str = "plantedTrack0006";
const DEVICE_ID: &str = "plantedDevice0007";
const TITLE: &str = "Planted Title Record";
const ARTIST: &str = "Planted Artist Band";
const ACCOUNT: &str = "Planted Account Name";
const USER: &str = "Planted Listener";
const MARKER: &str = "plantedMarker0012";
/// Entered in the box: a text without the shape, one that Spotify does not
/// know (a secret has the same shape as an ID), and two IDs it accepts.
const REFUSED_TEXT: &str = "plantedSecretText0013";
const SECRET_SHAPED: &str = "5ec7e7005ec7e7005ec7e7005ec7e700";
const ENTERED_ID: &str = "aa11bb22cc33dd44ee55ff6677889900";
const OTHER_ID: &str = "99887766554433221100ffeeddccbbaa";
/// A Client ID with the accepted shape, to save.
const SAVED_ID: &str = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
const FILE: &str = r"C:\Users\Planted Listener\AppData\Roaming\elepe\elepe.db";

/// One error text with every planted value an error could quote.
fn secrets() -> String {
    format!(
        "{FILE} {ACCESS} {REFRESH} {CODE} {CLIENT_ID} spotify:album:{ALBUM_ID} \
         spotify:track:{TRACK_ID} {TITLE} {ARTIST} {ACCOUNT}"
    )
}

/// A holder of the planted Client ID.
fn ids() -> ClientIds {
    ClientIds::new(Some(ClientId::unchecked(CLIENT_ID)))
}

/// The values that only exist once the test runs: the login's `state` and its
/// PKCE pair, and the folders of the test's own files, which are under the real
/// user's folder.
#[derive(Clone, Default)]
struct Planted(Arc<Mutex<Vec<String>>>);

impl Planted {
    fn add(&self, value: impl Into<String>) {
        locked(&self.0).push(value.into());
    }

    fn all(&self) -> Vec<String> {
        let fixed = [
            ACCESS, REFRESH, CODE, CLIENT_ID, ALBUM_ID, TRACK_ID, DEVICE_ID, TITLE, ARTIST,
            ACCOUNT, USER, FILE, MARKER, SAVED_ID,
        ];
        let mut all: Vec<String> = fixed.iter().map(|value| (*value).to_owned()).collect();
        all.extend(locked(&self.0).iter().cloned());
        all
    }
}

/// A planted value as a line could hold it: as written, as a debug text escapes
/// it, with `/` for `\`, and URL-encoded.
fn forms(value: &str) -> [String; 5] {
    let form: String = url::form_urlencoded::byte_serialize(value.as_bytes()).collect();
    [
        value.to_owned(),
        value.replace('\\', r"\\"),
        value.replace('\\', "/"),
        form.replace('+', "%20"),
        form,
    ]
}

fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the files of the log in `folder` hold, the oldest first.
fn kept(folder: &std::path::Path) -> String {
    ["elepe.2.log", "elepe.1.log", "elepe.log"]
        .map(|name| std::fs::read_to_string(folder.join(name)).unwrap_or_default())
        .concat()
}

/// What the fake browser does with the authorize address.
#[derive(Clone, Copy, Default)]
enum Browser {
    #[default]
    Approve,
    /// A forged `state` first, then the right answer.
    WrongStateFirst,
    CannotOpen,
}

#[derive(Default)]
struct FakeBrowser {
    mode: Mutex<Browser>,
    planted: Planted,
}

impl FakeBrowser {
    fn set(&self, mode: Browser) {
        *locked(&self.mode) = mode;
    }
}

impl BrowserOpener for FakeBrowser {
    fn open(&self, url: &Url) -> Result<(), BrowserError> {
        let query = |name: &str| {
            url.query_pairs()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.into_owned())
                .ok_or_else(|| BrowserError::new("the address lacks a part"))
        };
        let state = query("state")?;
        self.planted.add(state.clone());
        self.planted.add(query("code_challenge")?);
        let states = match *locked(&self.mode) {
            Browser::Approve => vec![state],
            Browser::WrongStateFirst => vec!["plantedForgedState0008".to_owned(), state],
            Browser::CannotOpen => {
                return Err(BrowserError::new(format!("cannot open {url} {FILE}")));
            }
        };
        let redirect =
            Url::parse(&query("redirect_uri")?).map_err(|e| BrowserError::new(e.to_string()))?;
        let port = redirect.port().unwrap_or_default();
        let path = redirect.path().to_owned();
        // The listener is bound already, so this waits in its queue until the
        // login accepts it.
        std::thread::spawn(move || {
            for state in states {
                let callback = format!(
                    "GET {path}?code={CODE}&state={state} HTTP/1.1\r\nHost: 127.0.0.1\r\n\
                     Connection: close\r\n\r\n"
                );
                if let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) {
                    let _ = stream.write_all(callback.as_bytes());
                    let _ = stream.read_to_end(&mut Vec::new());
                }
            }
        });
        Ok(())
    }
}

/// A token store that can refuse, with an error that quotes what it was given.
#[derive(Default)]
struct Store {
    inner: MemoryTokenStore,
    refuses_to_save: AtomicBool,
    refuses_to_clear: AtomicBool,
}

impl TokenStore for Store {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        self.inner.load()
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        if self.refuses_to_save.load(Ordering::SeqCst) {
            return Err(TokenStoreError(secrets()));
        }
        self.inner.save(token)
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        if self.refuses_to_clear.load(Ordering::SeqCst) {
            return Err(TokenStoreError(secrets()));
        }
        self.inner.clear()
    }
}

/// What the flows share: the accounts service and Spotify on one local server,
/// the token store and the browser.
struct World {
    server: MockServer,
    store: Arc<Store>,
    browser: Arc<FakeBrowser>,
}

impl World {
    async fn new(planted: Planted) -> Self {
        Self {
            server: MockServer::start().await,
            store: Arc::default(),
            browser: Arc::new(FakeBrowser {
                planted,
                ..FakeBrowser::default()
            }),
        }
    }

    fn config(&self) -> TestResult<AuthConfig> {
        Ok(AuthConfig {
            redirect_port: 0,
            token_url: Url::parse(&format!("{}/api/token", self.server.uri()))?,
            login_timeout: Duration::from_secs(5),
            ..AuthConfig::default()
        })
    }

    /// The session as the commands see it, with nothing cached.
    fn backend(&self) -> TestResult<Arc<SpotifyBackend>> {
        Ok(Arc::new(SpotifyBackend::new(
            self.config()?,
            ids(),
            self.store.clone(),
            self.browser.clone(),
            // Never written: these flows enter no ID.
            Arc::new(ClientIdStore::in_dir(std::path::Path::new("unused"))),
        )?))
    }

    /// A client of the API on the local server, signed in through the store.
    fn client(&self) -> TestResult<Arc<SpotifyHttp>> {
        let tokens = SpotifyAuth::new(
            self.config()?,
            ids(),
            self.store.clone(),
            self.browser.clone(),
        )?;
        let config = ClientConfig {
            base_url: Url::parse(&format!("{}/v1/", self.server.uri()))?,
            retry: RetryPolicy {
                max_retries: 1,
                backoff_base: Duration::from_millis(1),
                max_wait: Duration::from_secs(1),
            },
            ..ClientConfig::default()
        };
        Ok(Arc::new(SpotifyHttp::new(Arc::new(tokens), config)?))
    }

    async fn answer(&self, verb: &str, route: &str, response: ResponseTemplate) {
        Mock::given(method(verb))
            .and(path(route))
            .respond_with(response)
            .mount(&self.server)
            .await;
    }

    /// Forgets every answer and gives the token endpoint this one.
    async fn token_answers(&self, response: ResponseTemplate) {
        self.server.reset().await;
        self.answer("POST", "/api/token", response).await;
    }

    async fn requests(&self, verb: &str, route: &str) -> usize {
        self.server
            .received_requests()
            .await
            .unwrap_or_default()
            .iter()
            .filter(|r| r.method.as_str() == verb && r.url.path() == route)
            .count()
    }
}

fn json_answer(status: u16, body: &Value) -> ResponseTemplate {
    ResponseTemplate::new(status).set_body_json(body)
}

fn tokens() -> ResponseTemplate {
    json_answer(
        200,
        &json!({ "access_token": ACCESS, "refresh_token": REFRESH, "expires_in": 3600 }),
    )
}

/// An error of the API whose message quotes the secrets.
fn refusal(status: u16) -> ResponseTemplate {
    json_answer(
        status,
        &json!({ "error": { "status": status, "message": secrets() } }),
    )
}

/// A recently-played reader that fails with one error.
struct FailingRecent(PortError);

#[async_trait]
impl RecentPlaysPort for FailingRecent {
    async fn recently_played(&self, _after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
        Err(self.0.clone())
    }
}

/// Every error type, in every variant that holds text, through the lines that
/// write one: a failed command, and the poller's two warnings.
async fn errors(world: &World, data: &Storage) -> TestResult {
    let auth_errors = [
        AuthError::MissingClientId,
        AuthError::ClientIdEmpty,
        AuthError::ClientIdShape,
        AuthError::ClientIdUnknown,
        AuthError::ClientIdNotSaved,
        AuthError::InvalidConfig(secrets()),
        AuthError::LoginInProgress,
        AuthError::Bind(secrets()),
        AuthError::Browser(secrets()),
        AuthError::Timeout,
        AuthError::Denied,
        AuthError::InvalidCallback,
        AuthError::Provider(secrets()),
        AuthError::LoggedOut,
        AuthError::Entropy(secrets()),
        AuthError::Network(secrets()),
        AuthError::Decode(secrets()),
        AuthError::Store(TokenStoreError(secrets())),
    ];
    let idle = Arc::new(FailingRecent(PortError::new(
        PortErrorKind::Network,
        secrets(),
    )));
    for error in auth_errors {
        let _ = IpcError::from(&error);
        let session = Arc::new(UnavailableBackend::new(error));
        Poller::new(session, idle.clone(), data.plays.clone())
            .poll_once()
            .await;
    }

    let http_errors = [
        HttpError::Api {
            status: 400,
            message: secrets(),
        },
        HttpError::Network(secrets()),
        HttpError::Decode(secrets()),
        HttpError::InvalidRequest(secrets()),
    ];
    let store_errors = [
        StoreError::Corrupt(secrets()),
        StoreError::NotFound(secrets()),
        StoreError::Task(secrets()),
    ];
    let port_errors = http_errors
        .map(PortError::from)
        .into_iter()
        .chain(store_errors.map(PortError::from));
    world.store.inner.save(&RefreshToken::new(REFRESH))?;
    world.token_answers(tokens()).await;
    let signed_in = world.backend()?;
    for error in port_errors {
        let _ = IpcError::from(&error);
        let recent = Arc::new(FailingRecent(error));
        Poller::new(signed_in.clone(), recent, data.plays.clone())
            .poll_once()
            .await;
    }

    for error in [
        DomainError::BlankSide('C'),
        DomainError::InvalidTransition {
            state: "idle",
            command: "flip",
        },
    ] {
        let _ = IpcError::from(&error);
    }
    Ok(())
}

/// A cancel while the code is being exchanged, so the code is in flight.
async fn cancel_flow(world: &World, service: &AuthService) -> TestResult {
    let (arrived, mut exchange) = tokio::sync::mpsc::unbounded_channel();
    world.server.reset().await;
    Mock::given(method("POST"))
        .and(path("/api/token"))
        .respond_with(move |_: &wiremock::Request| {
            let _ = arrived.send(());
            tokens().set_delay(Duration::from_secs(30))
        })
        .mount(&world.server)
        .await;
    let (answer, ()) = tokio::join!(service.login(None), async {
        exchange.recv().await;
        service.cancel_login().await;
    });
    assert!(matches!(answer, Ok(LoginAnswer::Cancelled { .. })));
    Ok(())
}

/// The argument of `auth_login` as the webview sends it.
fn typed(text: &str) -> TestResult<EnteredClientId> {
    Ok(serde_json::from_value(json!(text))?)
}

/// A Client ID entered in the box: the two refusals, a change that forgets the
/// old login, the four answers of the check, and a cancel.
async fn change_flow(world: &World, folder: &std::path::Path) -> TestResult {
    std::fs::create_dir_all(folder)?;
    let file = ClientIdStore::in_dir(folder);
    file.save(&ClientId::unchecked(SAVED_ID))?;
    let held = || std::fs::read_to_string(file.path());
    let before = held()?;
    let session = |config: AuthConfig| -> TestResult<AuthService> {
        let backend = SpotifyBackend::new(
            config,
            ClientIds::new(Some(ClientId::unchecked(SAVED_ID))),
            world.store.clone(),
            world.browser.clone(),
            Arc::new(file.clone()),
        )?;
        let profile = Arc::new(SpotifyProfile::new(world.client()?));
        Ok(AuthService::new(Arc::new(backend), profile))
    };
    world.store.inner.save(&RefreshToken::new(REFRESH))?;
    let service = session(world.config()?)?;

    // Refused for its shape, then by Spotify: the file stays as it was.
    assert!(service.login(Some(typed(REFUSED_TEXT)?)).await.is_err());
    let unknown = json!({ "error": "invalid_client", "error_description": secrets() });
    world.token_answers(json_answer(400, &unknown)).await;
    assert!(service.login(Some(typed(SECRET_SHAPED)?)).await.is_err());
    // Nobody answers the check.
    let nowhere = AuthConfig {
        token_url: Url::parse("http://127.0.0.1:1/api/token")?,
        ..world.config()?
    };
    assert!(
        session(nowhere)?
            .login(Some(typed(ENTERED_ID)?))
            .await
            .is_err()
    );
    assert_eq!(held()?, before);

    // Known: saved, the old login forgotten, and the browser asked.
    let known = json!({ "error": "invalid_grant", "error_description": secrets() });
    world.token_answers(json_answer(400, &known)).await;
    let _ = service.login(Some(typed(ENTERED_ID)?)).await;
    // Anything else goes on too, to a login that is cancelled.
    cancel_flow(world, &service).await?;
    world.token_answers(tokens()).await;
    let _ = service.login(Some(typed(OTHER_ID)?)).await;
    Ok(())
}

/// Login and logout, and every way the session can go wrong.
async fn login_flow(world: &World) -> TestResult {
    world.store.inner.clear()?;
    let backend = world.backend()?;
    let profile = Arc::new(SpotifyProfile::new(world.client()?));
    let service = AuthService::new(backend.clone(), profile);
    world.token_answers(tokens()).await;
    let _ = service.status().await;
    cancel_flow(world, &service).await?;
    world.token_answers(tokens()).await;

    // A login whose account name cannot be read.
    world.answer("GET", "/v1/me", refusal(403)).await;
    let _ = service.login(None).await;
    let _ = service.logout().await;

    world.browser.set(Browser::WrongStateFirst);
    let _ = service.login(None).await;
    // A press while connected stops after its check.
    let _ = service.logout().await;
    world.browser.set(Browser::CannotOpen);
    let _ = service.login(None).await;
    world.browser.set(Browser::Approve);

    let oauth = json!({ "error": TITLE, "error_description": secrets() });
    world.token_answers(json_answer(400, &oauth)).await;
    let _ = service.login(None).await;

    world.token_answers(tokens()).await;
    world.store.refuses_to_save.store(true, Ordering::SeqCst);
    let _ = service.login(None).await;
    world.store.refuses_to_save.store(false, Ordering::SeqCst);

    // A stored login whose refresh fails, and then is rejected.
    world.store.inner.save(&RefreshToken::new(REFRESH))?;
    world
        .token_answers(ResponseTemplate::new(500).set_body_string(secrets()))
        .await;
    let _ = world.backend()?.status().await;
    let rejected = json!({ "error": "invalid_grant", "error_description": secrets() });
    world.token_answers(json_answer(400, &rejected)).await;
    world.store.refuses_to_clear.store(true, Ordering::SeqCst);
    let _ = world.backend()?.status().await;
    let _ = service.logout().await;
    world.store.refuses_to_clear.store(false, Ordering::SeqCst);
    let _ = world.backend()?.status().await;
    told_flow(world).await
}

/// The one sender of `auth://changed`, whose second event of a login carries
/// the account name.
async fn told_flow(world: &World) -> TestResult {
    world.store.inner.save(&RefreshToken::new(REFRESH))?;
    world.token_answers(tokens()).await;
    world
        .answer(
            "GET",
            "/v1/me",
            json_answer(200, &json!({ "id": "planted", "display_name": ACCOUNT })),
        )
        .await;
    let backend = world.backend()?;
    let profile = Arc::new(SpotifyProfile::new(world.client()?));
    let service = Arc::new(AuthService::new(backend.clone(), profile));
    let (send, mut heard) = tokio::sync::mpsc::unbounded_channel();
    let changes = service.changes();
    let telling = service.clone();
    let task = tokio::spawn(async move {
        telling
            .tell(changes, |snapshot| {
                let _ = send.send(serde_json::to_string(snapshot).unwrap_or_default());
            })
            .await;
    });
    backend.status().await?;
    loop {
        let event = tokio::time::timeout(Duration::from_secs(5), heard.recv()).await?;
        if event.ok_or("the sender ended")?.contains(ACCOUNT) {
            break;
        }
    }
    task.abort();
    Ok(())
}

fn saved_albums() -> Value {
    let track = |id: &str, number: u32, playable: bool| {
        json!({
            "uri": format!("spotify:track:{id}"),
            "name": TITLE,
            "duration_ms": 180_000,
            "disc_number": 1,
            "track_number": number,
            "is_playable": playable,
        })
    };
    json!({
        "items": [{ "album": {
            "id": ALBUM_ID,
            "uri": format!("spotify:album:{ALBUM_ID}"),
            "name": TITLE,
            "artists": [{ "name": ARTIST }],
            "images": [],
            "tracks": {
                "items": [track(TRACK_ID, 1, true), track("plantedHidden0009", 2, false)],
                "total": 2,
                "next": null,
            },
        }}],
        "next": null,
    })
}

/// The shelf, the album check and the history poller, over the real adapters.
async fn shelf_flow(world: &World, data: &Storage) -> TestResult {
    world.store.inner.save(&RefreshToken::new(REFRESH))?;
    world.token_answers(tokens()).await;
    world
        .answer("GET", "/v1/me/albums", json_answer(200, &saved_albums()))
        .await;
    let http = world.client()?;
    let library: Arc<dyn LibraryPort> = Arc::new(SpotifyLibrary::new(http.clone()));
    let shelf = ShelfService::new(world.backend()?, library.clone(), data.shelf.clone());
    shelf.sync().await.map_err(|_| "the sync did not work")?;
    let _ = shelf.album_sides("plantedUnknownAlbum0010").await;

    // A reply that cannot be decoded and quotes a title.
    world.token_answers(tokens()).await;
    world
        .answer(
            "GET",
            "/v1/me/albums",
            json_answer(200, &json!({ "items": TITLE })),
        )
        .await;
    let _ = shelf.sync().await;

    // A request that fails, with the album's ID in its path.
    world.token_answers(tokens()).await;
    let tracks = format!("/v1/albums/{ALBUM_ID}/tracks");
    world.answer("GET", &tracks, refusal(500)).await;
    let check = AlbumCheck::new(library, data.shelf.clone(), Arc::new(RuntimeClock::new()));
    check.before_use(ALBUM_ID).await;

    world.token_answers(tokens()).await;
    world.answer("GET", "/v1/me/albums", refusal(401)).await;
    let _ = shelf.sync().await;

    let played = json!({ "items": [{
        "track": {
            "uri": format!("spotify:track:{TRACK_ID}"),
            "name": TITLE,
            "artists": [{ "name": ARTIST }],
        },
        "played_at": "2026-01-02T03:04:05.000Z",
        "context": { "uri": format!("spotify:album:{ALBUM_ID}") },
    }]});
    let recent = "/v1/me/player/recently-played";
    world.token_answers(tokens()).await;
    world.answer("GET", recent, json_answer(200, &played)).await;
    let history = Arc::new(SpotifyRecentPlays::new(world.client()?));
    let poller = Poller::new(world.backend()?, history, data.plays.clone());
    poller.poll_once().await;
    world.token_answers(tokens()).await;
    world
        .answer(
            "GET",
            recent,
            refusal(429).insert_header("Retry-After", "30"),
        )
        .await;
    poller.poll_once().await;
    Ok(())
}

/// The clock of the app, which the test can move ahead instead of waiting.
struct SkewedClock {
    real: RuntimeClock,
    ahead_ms: AtomicU64,
}

impl Clock for SkewedClock {
    fn now_utc(&self) -> UtcMillis {
        let ahead = i64::try_from(self.ahead_ms.load(Ordering::SeqCst)).unwrap_or(0);
        UtcMillis(self.real.now_utc().0 + ahead)
    }

    fn monotonic(&self) -> Duration {
        self.real.monotonic() + Duration::from_millis(self.ahead_ms.load(Ordering::SeqCst))
    }
}

struct NoEvents;

impl EventSink for NoEvents {
    fn emit(&self, _event: Event) {}
}

fn record() -> Album {
    let track = |id: &str| Track {
        uri: format!("spotify:track:{id}"),
        title: TITLE.into(),
        duration_ms: 180_000,
        disc_number: None,
    };
    Album {
        id: ALBUM_ID.into(),
        uri: format!("spotify:album:{ALBUM_ID}"),
        title: TITLE.into(),
        artists: vec![ARTIST.into()],
        image_url: None,
        tracks: vec![track(TRACK_ID), track("plantedSecond0011")],
    }
}

/// The player as Spotify reports it, playing the first track of the record.
fn playing() -> ResponseTemplate {
    json_answer(
        200,
        &json!({
            "is_playing": true,
            "progress_ms": 1_000,
            "shuffle_state": true,
            "repeat_state": "context",
            "item": { "uri": format!("spotify:track:{TRACK_ID}"), "name": TITLE },
            "device": {
                "id": DEVICE_ID,
                "name": ACCOUNT,
                "supports_volume": true,
                "volume_percent": 50,
            },
        }),
    )
}

async fn player_answers(world: &World, play: ResponseTemplate, pause: ResponseTemplate) {
    world.token_answers(tokens()).await;
    world.answer("PUT", "/v1/me/player/play", play).await;
    world.answer("PUT", "/v1/me/player/pause", pause).await;
    for mode in ["shuffle", "repeat"] {
        let route = format!("/v1/me/player/{mode}");
        world
            .answer("PUT", &route, ResponseTemplate::new(204))
            .await;
    }
}

/// Waits until the server has had one read of the player, and until the driver
/// has no read under way.
async fn player_was_read(world: &World, handle: &DriverHandle) -> TestResult {
    tokio::time::timeout(Duration::from_secs(10), async {
        while world.requests("GET", "/v1/me/player").await == 0 {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await?;
    handle.settled().await?;
    Ok(())
}

/// Load, drop, a refused start, a refused read, a lift whose pause fails and is
/// tried again, and the record going back.
async fn playback_flow(world: &World) -> TestResult {
    world.store.inner.save(&RefreshToken::new(REFRESH))?;
    let playback: Arc<dyn PlaybackPort> = Arc::new(SpotifyPlayback::new(world.client()?));
    let clock = Arc::new(SkewedClock {
        real: RuntimeClock::new(),
        ahead_ms: AtomicU64::new(0),
    });
    let (handle, task) = driver(playback, clock.clone(), Arc::new(NoEvents));
    tokio::spawn(task.run());
    let album = record();
    let plan = pack(&album.tracks, PackingPolicy::default());
    let drop_needle = Command::DropNeedle { track: None };

    if let Err(refused) = handle.command(Command::Flip).await {
        let _ = IpcError::from(&refused);
    }
    handle.command(Command::Load { album, plan }).await?;

    let accepted = ResponseTemplate::new(204);
    player_answers(world, refusal(403), accepted.clone()).await;
    world.answer("GET", "/v1/me/player", playing()).await;
    handle.command(drop_needle.clone()).await?;

    // The drop that works, and then the read of where the needle landed.
    player_answers(world, accepted.clone(), accepted.clone()).await;
    world.answer("GET", "/v1/me/player", playing()).await;
    handle.command(drop_needle).await?;
    player_was_read(world, &handle).await?;

    player_answers(world, accepted.clone(), accepted.clone()).await;
    world.answer("GET", "/v1/me/player", refusal(403)).await;
    handle.look().await?;
    handle.settled().await?;

    player_answers(world, accepted.clone(), refusal(500)).await;
    world.answer("GET", "/v1/me/player", playing()).await;
    handle.command(Command::LiftNeedle).await?;

    // The owed pause is due 5 s after the failure.
    player_answers(world, accepted.clone(), accepted).await;
    world.answer("GET", "/v1/me/player", playing()).await;
    clock.ahead_ms.store(6_000, Ordering::SeqCst);
    handle.settled().await?;
    if world.requests("PUT", "/v1/me/player/pause").await != 1 {
        return Err("the pause was not tried again".into());
    }

    world.server.reset().await;
    world
        .answer("PUT", "/v1/me/player/shuffle", refusal(403))
        .await;
    world
        .answer("PUT", "/v1/me/player/repeat", ResponseTemplate::new(204))
        .await;
    handle.command(Command::Eject).await?;
    Ok(())
}

/// What the key of every database here is made of.
const KEY_BYTE: u8 = 0xa7;

/// A connection beside the app's own, with its key.
fn connect(folder: &std::path::Path) -> TestResult<rusqlite::Connection> {
    let conn = rusqlite::Connection::open(folder.join(storage::DATABASE_FILE))?;
    conn.pragma_update(None, "key", format!("x'{}'", "a7".repeat(32)))?;
    Ok(conn)
}

/// A database as schema 2 left it, which holds planted values.
fn older_database(folder: &std::path::Path) -> TestResult {
    std::fs::create_dir_all(folder)?;
    let conn = connect(folder)?;
    conn.execute_batch(include_str!(
        "../../crates/elepe-store/src/migrations/001_initial.sql"
    ))?;
    conn.execute_batch(include_str!(
        "../../crates/elepe-store/src/migrations/002_play_details.sql"
    ))?;
    conn.execute(
        "INSERT INTO albums (spotify_id, uri, title, artists, total_tracks)
             VALUES (?1, ?1, ?2, ?3, 1)",
        [ALBUM_ID, TITLE, ARTIST],
    )?;
    conn.pragma_update(None, "user_version", 2)?;
    Ok(())
}

/// A folder that cannot be made, a database that cannot be opened, one of a
/// newer program and one that is damaged, all under a folder named like the
/// listener. Each gives no storage but its case. An older one is copied and
/// updated, and one whose update fails is started twice, so its copy serves
/// again. It gives the line each of them must have written, with nothing after
/// the values: the two of the updated one come last, in their order.
fn database_flow(files: &std::path::Path) -> TestResult<[String; 7]> {
    let keys = MemoryKeyStore::with(KEY_BYTE);
    let blocked = files.join("blocked");
    std::fs::create_dir_all(&blocked)?;
    std::fs::write(blocked.join(USER), "a file where a folder should be")?;
    let folder = blocked.join(USER).join("elepe");
    let Err(refused) = std::fs::create_dir_all(&folder) else {
        return Err("the folder was made".into());
    };
    let blocked_case = storage::open(&folder, &keys).err();

    let taken = files.join(USER).join("elepe");
    std::fs::create_dir_all(taken.join(storage::DATABASE_FILE))?;
    let taken_case = storage::open(&taken, &keys).err();

    let newer = files.join(USER).join("newer");
    drop(storage::open(&newer, &keys));
    connect(&newer)?.pragma_update(None, "user_version", 99)?;
    let newer_case = storage::open(&newer, &keys).err();

    let damaged = files.join(USER).join("damaged");
    std::fs::create_dir_all(&damaged)?;
    std::fs::write(damaged.join(storage::DATABASE_FILE), [0x5a; 4096])?;
    let damaged_case = storage::open(&damaged, &keys).err();

    let cases = [blocked_case, taken_case, newer_case, damaged_case];
    let expected = [
        OpenFailure::Other,
        OpenFailure::Other,
        OpenFailure::Newer,
        OpenFailure::Damaged,
    ];
    if cases != expected.map(Some) {
        return Err(format!("the cases were {cases:?}").into());
    }

    let older = files.join(USER).join("older");
    older_database(&older)?;
    storage::open(&older, &keys).map_err(OpenFailure::code)?;

    let stuck = files.join(USER).join("stuck");
    older_database(&stuck)?;
    // The column the next script adds is there already, so that script fails.
    connect(&stuck)?.execute_batch("ALTER TABLE album_tracks ADD COLUMN disc_number INTEGER")?;
    for _ in 0..2 {
        let case = storage::open(&stuck, &keys).err();
        if case != Some(OpenFailure::UpdateFailed) {
            return Err(format!("the case was {case:?}").into());
        }
    }

    let line = "ERROR the database could not be opened code=";
    Ok([
        format!("{line}Other kind={:?}\n", refused.kind()),
        format!("{line}Other kind=IsADirectory\n"),
        format!("{line}Newer kind=Version\n"),
        format!("{line}Damaged kind=NotADatabase\n"),
        "INFO a copy of the database was made before a schema change outcome=Reused\n".to_owned(),
        "INFO a copy of the database was made before a schema change outcome=New\n".to_owned(),
        "INFO the database schema was updated\n".to_owned(),
    ])
}

/// Starts the app over the preferences in `folder`, as a launch does, changes
/// one choice if `saves`, and gives the lines all that wrote, without their
/// times.
fn preferences_run(
    log: &std::path::Path,
    folder: &std::path::Path,
    saves: bool,
) -> TestResult<Vec<String>> {
    let before = kept(log).len();
    let app = mock_builder().build(mock_context(noop_assets()))?;
    let window = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    let in_force = manage_preferences(
        app.handle(),
        PreferencesFile::new(folder.join(FILE_NAME)),
        &window,
        Arc::new(Fit::default()),
    );
    if saves {
        let service = app.state::<PreferencesService>();
        // A save that fails is one of the cases, and its line says so.
        let _ = service.set(Preferences {
            accessible_font: !in_force.accessible_font,
            ..in_force
        });
    }
    Ok(kept(log)[before..]
        .lines()
        .filter_map(|line| line.split_once(' ').map(|(_, rest)| rest.to_owned()))
        .collect())
}

/// Every line about the preferences file, from a folder named like the
/// listener, with a planted marker as a key the app does not know and as values
/// it does not understand. The differences that are normal between versions
/// write nothing.
fn preferences_flow(files: &std::path::Path) -> TestResult {
    let log = files.join("data").join("logs");
    let folder = files.join(USER).join("choices");
    std::fs::create_dir_all(&folder)?;
    let file = folder.join(FILE_NAME);
    let temporary = folder.join(format!("{FILE_NAME}.tmp"));
    let not_read = "WARN the display preferences were not read kind=";

    // A file cut short, which a save then keeps aside.
    std::fs::write(&file, format!(r#"{{ "{MARKER}": {MARKER}"#))?;
    assert_eq!(
        preferences_run(&log, &folder, true)?,
        [
            format!("{not_read}InvalidData"),
            "WARN the display preferences were not understood and were kept aside".to_owned(),
        ]
    );

    let held =
        format!(r#"{{ "{MARKER}": "{MARKER}", "crt": "{MARKER}", "windowScale": "{MARKER}" }}"#);
    std::fs::write(&file, &held)?;
    let choice = "WARN a saved display choice was not understood code=";
    assert_eq!(
        preferences_run(&log, &folder, true)?,
        [format!("{choice}crt"), format!("{choice}windowScale")]
    );

    // A folder where the temporary file goes, so that the save fails.
    std::fs::write(&file, "{}")?;
    std::fs::create_dir(&temporary)?;
    let Err(refused) = std::fs::File::create(&temporary) else {
        return Err("a folder was written over".into());
    };
    assert_eq!(
        preferences_run(&log, &folder, true)?,
        [
            format!(
                "WARN the preferences could not be saved kind={:?}",
                refused.kind()
            ),
            // The line every failed command writes.
            "WARN a command failed code=Storage".to_owned(),
        ]
    );
    std::fs::remove_dir(&temporary)?;

    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;

        let holder = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&file)?;
        assert_eq!(
            preferences_run(&log, &folder, false)?,
            [format!("{not_read}InUse")]
        );
        drop(holder);
    }

    // Another version's file: a key missing, one unknown, a size of 7.
    std::fs::write(&file, r#"{ "fromTheFuture": 1, "windowScale": 7 }"#)?;
    assert_eq!(preferences_run(&log, &folder, true)?, Vec::<String>::new());
    Ok(())
}

/// Reads the Client ID as a start of the `identity` copy over `folder` does,
/// with `port` in the port variable, saves a planted one if `saves`, and gives
/// the lines all that wrote, without their times.
fn started(
    log: &std::path::Path,
    folder: &std::path::Path,
    identity: Identity,
    port: Option<&str>,
    saves: bool,
) -> Vec<String> {
    let before = kept(log).len();
    let _ = client_id::read_settings(folder, identity, |name| match name {
        CLIENT_ID_VAR => Some(CLIENT_ID.to_owned()),
        REDIRECT_PORT_VAR => port.map(str::to_owned),
        _ => None,
    });
    if saves {
        // A save that fails is one of the cases, and its line says so.
        let _ = ClientIdStore::in_dir(folder).save(&ClientId::unchecked(SAVED_ID));
    }
    kept(log)[before..]
        .lines()
        .filter_map(|line| line.split_once(' ').map(|(_, rest)| rest.to_owned()))
        .collect()
}

/// A start of a development copy with no port variable.
fn client_id_run(log: &std::path::Path, folder: &std::path::Path, saves: bool) -> Vec<String> {
    started(log, folder, Identity::Development, None, saves)
}

/// Every line about the Client ID file, from a folder named like the listener,
/// with a planted ID, and a planted marker as an unknown key and as a value.
fn client_id_flow(files: &std::path::Path) -> TestResult {
    let log = files.join("data").join("logs");
    let folder = files.join(USER).join("setup");
    std::fs::create_dir_all(&folder)?;
    let file = folder.join(client_id::FILE_NAME);
    let temporary = folder.join(format!("{}.tmp", client_id::FILE_NAME));
    let not_read = "WARN the Client ID file was not read kind=";

    assert_eq!(client_id_run(&log, &folder, false), Vec::<String>::new());

    // Only a development copy reads the port variable, so only it can say
    // that the value is not a port.
    let port = |identity| started(&log, &folder, identity, Some(MARKER), false);
    assert_eq!(port(Identity::Release), Vec::<String>::new());
    assert_eq!(
        port(Identity::Development),
        ["WARN the port variable is not a port and is not used"]
    );
    let blank = started(&log, &folder, Identity::Development, Some("  "), false);
    assert_eq!(blank, Vec::<String>::new());

    std::fs::write(&file, format!(r#"{{ "{MARKER}": {MARKER}"#))?;
    assert_eq!(
        client_id_run(&log, &folder, true),
        [
            format!("{not_read}InvalidData"),
            "WARN the Client ID file was not understood and was kept aside kind=InvalidData"
                .to_owned(),
        ]
    );

    let held = format!(r#"{{ "{MARKER}": "{MARKER}", "clientId": "{MARKER}" }}"#);
    std::fs::write(&file, held)?;
    assert_eq!(client_id_run(&log, &folder, true), Vec::<String>::new());

    // A folder where the temporary file goes, so that the save fails. The file
    // holds another ID by then, so there is something to write.
    std::fs::write(&file, format!(r#"{{ "clientId": "{OTHER_ID}" }}"#))?;
    std::fs::create_dir(&temporary)?;
    let Err(refused) = std::fs::File::create(&temporary) else {
        return Err("a folder was written over".into());
    };
    assert_eq!(
        client_id_run(&log, &folder, true),
        [format!(
            "WARN the Client ID could not be saved kind={:?}",
            refused.kind()
        )]
    );
    std::fs::remove_dir(&temporary)?;

    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;

        let holder = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&file)?;
        assert_eq!(
            client_id_run(&log, &folder, false),
            [format!("{not_read}InUse")]
        );
        drop(holder);
    }
    Ok(())
}

/// A box that is never drawn.
struct NoBox;

impl Notice for NoBox {
    fn show(&self, _title: &str, _content: &BoxContent) {}
}

impl TopWindow for NoBox {
    fn chosen(&self) -> bool {
        false
    }

    fn set_on_top(&self, _on_top: bool) {}
}

/// The two signals of the screen, sent through Tauri's own argument handling by
/// a page that adds everything an error could quote. Neither command takes an
/// argument, so none of it is read. Then a wait that no screen answers.
async fn screen_flow() -> TestResult {
    let app = mock_builder()
        .manage(ScreenWatch::new(Arc::new(NoBox), Arc::new(NoBox), |_| {}))
        .invoke_handler(tauri::generate_handler![
            screen::screen_ready,
            screen::screen_failed
        ])
        .build(mock_context(noop_assets()))?;
    let webview = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    let origin = if cfg!(any(windows, target_os = "android")) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    for command in ["screen_ready", "screen_failed"] {
        let request = InvokeRequest {
            cmd: command.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: origin.parse()?,
            body: InvokeBody::Json(json!({ "error": secrets(), "stack": MARKER })),
            headers: HeaderMap::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        if let Err(refused) = get_ipc_response(&webview, request) {
            return Err(format!("{command} was refused: {refused}").into());
        }
    }
    tokio::time::pause();
    ScreenWatch::new(Arc::new(NoBox), Arc::new(NoBox), |_| {})
        .wait(Identity::Release)
        .await;
    tokio::time::resume();
    Ok(())
}

/// `source` with a turntable that has nothing on it.
fn idle(source: Arc<FakeUpdateSource>) -> Source {
    let clock = Arc::new(RuntimeClock::new());
    let (history, recording) = recorder(Arc::new(InMemoryListenLog::default()), clock.clone());
    tokio::spawn(recording.run());
    let history = Arc::new(history);
    let (driver, task) = driver(Arc::new(FakePlayback::new()), clock, history.clone());
    tokio::spawn(task.run());
    Source {
        updates: source,
        listening: Listening { driver, history },
    }
}

/// A history that refuses every write, with everything an error could quote.
struct Refusing;

#[async_trait]
impl ListenLog for Refusing {
    async fn start_album(&self, _album_id: &str, _at: UtcMillis) -> PortResult<ListenId> {
        Err(PortError::new(PortErrorKind::Storage, secrets()))
    }

    async fn record_side(&self, _listen: ListenId, _side: SideListen) -> PortResult<()> {
        Err(PortError::new(PortErrorKind::Storage, secrets()))
    }

    async fn finish_album(
        &self,
        _listen: ListenId,
        _status: AlbumListenStatus,
        _at: UtcMillis,
    ) -> PortResult<()> {
        Err(PortError::new(PortErrorKind::Storage, secrets()))
    }

    async fn heard_in_full(&self, _limit: usize) -> PortResult<Vec<HeardAlbum>> {
        Ok(Vec::new())
    }
}

/// A yes while a side plays, a needle dropped during the download, and an
/// install that the history stops, over a record with planted names.
async fn install_flow(files: &std::path::Path) -> TestResult {
    let folder = files.join(USER).join("install");
    std::fs::create_dir_all(&folder)?;
    let offered = parse_version(&format!("1.2.0+{MARKER}")).map_err(|_| "a version")?;
    let source = Arc::new(FakeUpdateSource::default());
    source.push_look(Ok(Some(offered.clone())));
    let clock = Arc::new(RuntimeClock::new());
    let (history, recording) = recorder(Arc::new(Refusing), clock.clone());
    tokio::spawn(recording.run());
    let history = Arc::new(history);
    let (driver, task) = driver(
        Arc::new(FakePlayback::new()),
        clock.clone(),
        history.clone(),
    );
    tokio::spawn(task.run());
    let listening = Listening {
        driver: driver.clone(),
        history,
    };
    let service = UpdateService::new(
        parse_version("1.1.0").map_err(|_| "a version")?,
        Some(Source {
            updates: source.clone(),
            listening,
        }),
        &folder,
        clock,
    );
    service.check().await;
    let album = record();
    let plan = pack(&album.tracks, PackingPolicy::default());
    driver.command(Command::Load { album, plan }).await?;
    driver.command(Command::DropNeedle { track: None }).await?;
    service.start(&offered, true);

    for side_plays in [true, false] {
        source.hold();
        service.start(&offered, false);
        if !side_plays {
            driver.command(Command::LiftNeedle).await?;
        }
        tokio::task::yield_now().await;
        source.finish_download(Ok(offered.clone()));
        while matches!(
            service.snapshot().phase,
            Some(Phase::Downloading | Phase::Installing)
        ) {
            tokio::task::yield_now().await;
        }
    }
    Ok(())
}

/// Looks and downloads over a fake source. The planted values are where an
/// update could carry them: in the file, broken or with values that are not
/// understood, and in the build part of the offered version.
async fn update_flow(files: &std::path::Path) -> TestResult {
    let folder = files.join(USER).join("update");
    std::fs::create_dir_all(&folder)?;
    let file = folder.join("update.json");
    let offered = parse_version(&format!("1.2.0+{MARKER}")).map_err(|_| "a version")?;
    let service = |source: &Arc<FakeUpdateSource>| -> TestResult<UpdateService> {
        let installed = parse_version("1.1.0").map_err(|_| "a version")?;
        let clock = Arc::new(RuntimeClock::new());
        Ok(UpdateService::new(
            installed,
            Some(idle(source.clone())),
            &folder,
            clock,
        ))
    };
    let downloaded = |service: UpdateService| async move {
        while service.snapshot().phase == Some(Phase::Downloading) {
            tokio::task::yield_now().await;
        }
    };

    // A file that is not JSON, a look that fails, and a download that does.
    std::fs::write(&file, secrets())?;
    let source = Arc::new(FakeUpdateSource::default());
    source.push_look(Err(Problem::Unreachable));
    source.push_look(Ok(Some(offered.clone())));
    source.fail_downloads_with(Problem::BadSignature);
    let failing = service(&source)?;
    failing.check().await;
    failing.check().await;
    failing.start(&offered, false);
    downloaded(failing).await;

    // Values that are not understood, and a download that ends well.
    let values = json!({ "lastCheck": MARKER, "skippedVersion": secrets(), MARKER: FILE });
    std::fs::write(&file, values.to_string())?;
    let source = Arc::new(FakeUpdateSource::default());
    source.push_look(Ok(Some(offered.clone())));
    let ending = service(&source)?;
    ending.check().await;
    ending.start(&offered, false);
    downloaded(ending).await;

    // Skipped, and then closed during a download.
    let skipping = service(&source)?;
    skipping.check().await;
    skipping.skip(&offered);
    let closing = service(&source)?;
    closing.check().await;
    source.hold();
    closing.start(&offered, false);
    closing.close();

    // A folder where the file should be: not read and not saved.
    std::fs::remove_file(&file)?;
    std::fs::create_dir(&file)?;
    service(&source)?.close();
    let unsaved = service(&Arc::new(FakeUpdateSource::default()))?;
    unsaved.check().await;
    Ok(())
}

/// The sentences the flows must have written. `a command failed` belongs to the
/// shelf and playback flows as much as to the errors.
const EXPECTED: [&str; 51] = [
    "the screen is ready",
    "the screen reported that it failed",
    "the screen was not ready in time",
    "the port variable is not a port and is not used",
    "a Client ID was checked with Spotify outcome=known",
    "a Client ID was checked with Spotify outcome=unknown",
    "a Client ID was checked with Spotify outcome=no_answer",
    "a Client ID was checked with Spotify outcome=other",
    "the Client ID changed; the stored login was forgotten",
    "no stored Spotify login",
    "opening the system browser for Spotify login",
    "login completed",
    "logged out",
    "the listener cancelled a connection",
    "login redirect carried an unexpected state",
    "the login could not be saved",
    "the stored login could not be cleared",
    "the login could not be refreshed",
    "access token refreshed",
    "Spotify rejected the stored refresh token; clearing it",
    "the account name could not be read",
    "a command failed",
    "the session could not be read; not polling recently-played",
    "recently-played could not be polled",
    "recently-played polled",
    "shelf synced",
    "left out tracks the listener cannot play",
    "shelf sync failed",
    "an album check failed",
    "retrying Spotify call",
    "Spotify call failed after every retry",
    "Spotify did not accept the login; refreshing it",
    "Spotify did not accept the refreshed login",
    "Spotify rate limit; reads wait",
    "the player did not start the side",
    "the player could not be read",
    "the player did not pause",
    "a failed pause is no longer owed",
    "could not restore a player mode",
    "the player's own settings were not put back",
    "the update file was not read",
    "the update file was not understood kind=",
    "the update file was not understood and was kept aside",
    "the update file was not saved",
    "a look for an update ended code=Offer",
    "a look for an update failed code=Unreachable",
    "the download of an update failed code=BadSignature",
    "the download of an update ended code=Done",
    "the download of an update ended code=Closed",
    "an update was not installed code=SidePlaying",
    "an update was not installed code=HistoryNotWritten",
];

#[tokio::test]
async fn nothing_planted_reaches_the_log() -> TestResult {
    let planted = Planted::default();
    let files = tempfile::tempdir()?;
    // The real writer, over the folder the app would use.
    let folder = log::folder(&files.path().join("data"));
    tracing::subscriber::set_global_default(
        tracing_subscriber::registry()
            .with(layer(Writer::open(folder.clone()), LevelFilter::DEBUG)),
    )?;
    // As the test writes it and as the system resolves it.
    for own in [files.path().to_owned(), files.path().canonicalize()?] {
        planted.add(own.to_string_lossy());
    }
    let data = storage::open(&files.path().join("data"), &MemoryKeyStore::with(KEY_BYTE))
        .map_err(OpenFailure::code)?;
    planted.add("a7".repeat(32));
    let world = World::new(planted.clone()).await;
    for entered in [REFUSED_TEXT, SECRET_SHAPED, ENTERED_ID, OTHER_ID] {
        planted.add(entered);
    }

    preferences_flow(files.path())?;
    client_id_flow(files.path())?;
    let database_lines = database_flow(files.path())?;
    errors(&world, &data).await?;
    login_flow(&world).await?;
    change_flow(&world, &files.path().join(USER).join("change")).await?;
    shelf_flow(&world, &data).await?;
    playback_flow(&world).await?;
    screen_flow().await?;
    update_flow(files.path()).await?;
    install_flow(files.path()).await?;

    let all = kept(&files.path().join("data").join("logs"));
    let lines: Vec<&str> = all.lines().collect();
    let found: BTreeSet<String> = planted
        .all()
        .iter()
        .flat_map(|value| forms(value))
        .filter(|form| all.contains(form.as_str()))
        .collect();
    assert!(found.is_empty(), "planted values {found:?} in:\n{all}");
    let withheld: Vec<&&str> = lines
        .iter()
        .filter(|line| line.contains("(withheld)"))
        .collect();
    assert!(withheld.is_empty(), "values withheld: {withheld:#?}");
    let cut: Vec<&&str> = lines.iter().filter(|line| line.len() >= MAX_LINE).collect();
    assert!(cut.is_empty(), "lines that may be cut: {cut:#?}");
    let cancels: Vec<&&str> = lines
        .iter()
        .filter(|line| line.contains("the listener cancelled a connection"))
        .collect();
    assert!(
        matches!(cancels[..], [first, second] if first.contains("INFO") && second.contains("INFO")),
        "one information line for each of the two cancels: {cancels:#?}"
    );
    let missing: Vec<&str> = EXPECTED
        .into_iter()
        .chain(database_lines.iter().map(String::as_str))
        .filter(|sentence| !all.contains(sentence))
        .collect();
    assert!(missing.is_empty(), "missing {missing:?} in:\n{all}");
    let [.., copied, updated] = &database_lines;
    assert!(all.find(copied) < all.find(updated), "{all}");
    for file in [
        "backups",
        "elepe-schema",
        "elepe-unfinished",
        "preferences.json",
        "preferences.unreadable",
        "spotify.json",
        "spotify.unreadable",
        "update.json",
        "update.unreadable",
    ] {
        assert!(!all.contains(file), "{file} in:\n{all}");
    }
    Ok(())
}
