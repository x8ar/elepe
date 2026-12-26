//! Spotify authentication: Authorization Code with PKCE.
//!
//! [`SpotifyAuth`] runs the whole session lifecycle:
//!
//! 1. [`login`](SpotifyAuth::login) asks Spotify whether it knows the client
//!    ID. [`login_with`](SpotifyAuth::login_with) takes one the listener
//!    entered, saves it through a [`ClientIdFile`] once it passed and forgets
//!    the login of another one. Then it binds a loopback listener on `127.0.0.1`,
//!    opens the authorize URL in the system browser through a
//!    [`BrowserOpener`], waits up to ten minutes for the redirect that carries
//!    its `state` and exchanges the code for tokens. No client secret is
//!    involved. The page the browser got stays for a minute, for a reload.
//!    [`cancel`](SpotifyAuth::cancel) ends a login at any moment of it, and
//!    nothing of a cancelled one is stored.
//!
//! A stored login is tried before the browser, in a task that a cancel does
//! not stop, so a token Spotify replaces is never lost. A login cancelled at
//! that moment leaves the session logged out until the next one.
//!
//! The Client ID is read from [`ClientIds`] at each use. Without one the
//! stored login is neither read nor used.
//! 2. The refresh token goes to a [`TokenStore`] (the OS credential store in
//!    production); the access token stays in memory only.
//! 3. As an [`AccessTokenProvider`] it hands out the access token, refreshing
//!    it a minute before it expires or when the API answered `401`. A refresh
//!    token Spotify rejects is deleted and the session returns to logged out.
//!    If the store by then holds another token, that one is kept and tried.
//! 4. [`logout`](SpotifyAuth::logout) deletes both tokens.
//!
//! # Redirect URI and the loopback port
//!
//! Spotify compares redirect URIs exactly and rejects `localhost`, so the
//! listener uses `http://127.0.0.1:<port>/callback`. The registered address is
//! `http://127.0.0.1:8898/callback`: [`DEFAULT_REDIRECT_PORT`] is tried first,
//! or the port in [`AuthConfig::redirect_port`], which a development copy and
//! the examples take from `ELEPE_SPOTIFY_REDIRECT_PORT`. When that one cannot
//! be used, a free port takes its place for that login, with the same path.
//!
//! No token, authorization code or raw provider body appears in an
//! [`AuthError`], a log line or a `Debug` output.

mod attempt;
mod check;
mod client_id;
mod error;
mod loopback;
mod pkce;
mod session;
mod token_store;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use elepe_core::ports::SessionStatus;
use reqwest::StatusCode;
use reqwest::header::CONTENT_TYPE;
use reqwest::redirect::Policy;
use serde::Deserialize;
use tokio::sync::{OwnedMutexGuard, watch};
use tracing::{debug, error, info, warn};
use url::Url;

use crate::http::{AccessToken, AccessTokenProvider, TokenError};
use attempt::{Attempt, Running};
use check::Checked;
use loopback::{Loopback, PageTask};
use pkce::{AuthorizeRequest, Pkce};
use session::Board;

pub use client_id::{ClientId, ClientIdFile, ClientIdRefused, ClientIds};
pub use error::{AuthError, LoginStep};
pub use session::{SessionReport, SessionState};
pub use token_store::{
    DEVELOPMENT_KEYRING_SERVICE, KEYRING_ACCOUNT, KEYRING_SERVICE, KeyringTokenStore, Login,
    MemoryTokenStore, RefreshToken, TokenStore, TokenStoreError,
};

/// Environment variable holding the Spotify client ID.
pub const CLIENT_ID_VAR: &str = "ELEPE_SPOTIFY_CLIENT_ID";

/// Environment variable overriding the loopback redirect port.
pub const REDIRECT_PORT_VAR: &str = "ELEPE_SPOTIFY_REDIRECT_PORT";

/// Loopback port used when none is configured. Register
/// `http://127.0.0.1:8898/callback` as a redirect URI in the Spotify dashboard.
pub const DEFAULT_REDIRECT_PORT: u16 = 8898;

/// Scopes the v1 features need: library, playback control and history.
pub const DEFAULT_SCOPES: [&str; 5] = [
    "user-library-read",
    "user-read-playback-state",
    "user-modify-playback-state",
    "user-read-currently-playing",
    "user-read-recently-played",
];

const AUTHORIZE_URL: &str = "https://accounts.spotify.com/authorize";
const TOKEN_URL: &str = "https://accounts.spotify.com/api/token";

/// The OAuth error code Spotify uses when the user declines consent.
const ACCESS_DENIED: &str = "access_denied";

/// The OAuth error code of a revoked, expired or malformed refresh token.
const INVALID_GRANT: &str = "invalid_grant";

/// The OAuth error code of a client ID Spotify does not know.
const INVALID_CLIENT: &str = "invalid_client";

/// Total time allowed for one call to the token endpoint.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);

/// Longest provider error code kept in a message.
const MAX_ERROR_CODE_LEN: usize = 64;

/// Opens URLs in the system browser. The Tauri shell implements it with
/// `tauri-plugin-opener`; tests implement it by calling the redirect URI.
pub trait BrowserOpener: Send + Sync {
    /// Opens `url` in the user's default browser.
    fn open(&self, url: &Url) -> Result<(), BrowserError>;
}

/// The system browser could not be opened.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct BrowserError(String);

impl BrowserError {
    /// Creates an error with a message that is safe to show.
    pub fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

/// Authentication settings. The defaults target the real Spotify accounts
/// service. The client ID is not one of them: see [`ClientIds`].
#[derive(Debug, Clone)]
pub struct AuthConfig {
    /// Loopback redirect port; `0` lets the OS pick one.
    pub redirect_port: u16,
    /// Scopes to request.
    pub scopes: Vec<String>,
    /// The `/authorize` endpoint.
    pub authorize_url: Url,
    /// The `/api/token` endpoint.
    pub token_url: Url,
    /// How long a login waits for the browser to come back.
    pub login_timeout: Duration,
    /// A cached access token is renewed this long before it expires.
    pub refresh_margin: Duration,
}

impl Default for AuthConfig {
    #[allow(clippy::expect_used, reason = "parsing compile-time constant URLs")]
    fn default() -> Self {
        Self {
            redirect_port: DEFAULT_REDIRECT_PORT,
            scopes: DEFAULT_SCOPES.iter().map(|s| (*s).to_owned()).collect(),
            authorize_url: Url::parse(AUTHORIZE_URL).expect("AUTHORIZE_URL is a valid URL"),
            token_url: Url::parse(TOKEN_URL).expect("TOKEN_URL is a valid URL"),
            login_timeout: Duration::from_mins(10),
            refresh_margin: Duration::from_secs(60),
        }
    }
}

impl AuthConfig {
    /// Reads the settings and the client ID from the process environment.
    pub fn from_env() -> (Self, Option<ClientId>) {
        Self::from_lookup(|name| std::env::var(name).ok())
    }

    /// Reads the settings and the client ID through `lookup`, so tests need no
    /// real environment. Blank values count as unset, and so does a port that
    /// is not a number from 1 to 65535. The ID is given as it is: whoever uses
    /// it judges its shape.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> (Self, Option<ClientId>) {
        let present = |name: &str| {
            lookup(name)
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
        };
        let mut config = Self::default();
        if let Some(port) = present(REDIRECT_PORT_VAR)
            .and_then(|raw| raw.parse().ok())
            .filter(|port| *port != 0)
        {
            config.redirect_port = port;
        }
        (config, present(CLIENT_ID_VAR).map(ClientId::unchecked))
    }
}

/// A short-lived access token and when it stops being usable.
struct Session {
    token: AccessToken,
    expires_at: Instant,
}

/// The body of a successful token endpoint response. It has no `Debug`
/// implementation on purpose.
#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
}

/// The OAuth error body: only the machine-readable code is ever read.
#[derive(Deserialize)]
struct OAuthError {
    error: String,
}

/// The Spotify session: login, refresh and logout.
pub struct SpotifyAuth {
    /// What a refresh needs, shared with the task that tries the stored login.
    core: Arc<Core>,
    /// Where an entered Client ID is kept, if anywhere.
    file: Option<Arc<dyn ClientIdFile>>,
    opener: Arc<dyn BrowserOpener>,
    /// Rejects a second login while one is under way. Held for the whole of
    /// it, so whoever gets it knows that nothing of that login runs any more,
    /// except a try of the stored login that was cancelled.
    login_gate: tokio::sync::Mutex<()>,
    /// The page of the last login that got its answer, while it is served.
    page: Mutex<Option<PageTask>>,
}

/// The session itself: what a refresh reads and writes.
struct Core {
    config: AuthConfig,
    ids: ClientIds,
    store: Arc<dyn TokenStore>,
    http: reqwest::Client,
    session: Mutex<Option<Session>>,
    /// Serialises refreshes so concurrent callers share one round trip. Login
    /// takes it to save its tokens and logout to delete them, so a refresh
    /// that began earlier cannot undo either.
    ///
    /// Locks are taken in this order: `login_gate`, this one, `attempt`,
    /// `session`. The gates are async. The other two are plain locks, never
    /// held across an `await`.
    refresh_gate: Arc<tokio::sync::Mutex<()>>,
    /// The step of the login under way, whether it was cancelled and whether
    /// the session is on hold.
    attempt: Attempt,
    /// Whether the log already says that no login is stored. The app asks for
    /// the session every minute while logged out, so it is said once until a
    /// login is stored again. Read and written under `refresh_gate`.
    said_no_login: AtomicBool,
    /// Where the session stands, for whoever watches it.
    board: Board,
}

impl SpotifyAuth {
    /// Creates the service. Nothing touches the network or the store yet.
    pub fn new(
        config: AuthConfig,
        ids: ClientIds,
        store: Arc<dyn TokenStore>,
        opener: Arc<dyn BrowserOpener>,
    ) -> Result<Self, AuthError> {
        let http = reqwest::Client::builder()
            .redirect(Policy::none())
            .timeout(REQUEST_TIMEOUT)
            .build()
            .map_err(|e| AuthError::InvalidConfig(format!("HTTP client setup failed: {e}")))?;
        let session = match ids.current() {
            None => SessionState::NoClientId,
            Some(_) => SessionState::Unchecked,
        };
        Ok(Self {
            core: Arc::new(Core {
                config,
                ids,
                store,
                http,
                session: Mutex::new(None),
                refresh_gate: Arc::default(),
                attempt: Attempt::default(),
                said_no_login: AtomicBool::new(false),
                board: Board::new(session),
            }),
            file: None,
            opener,
            login_gate: tokio::sync::Mutex::new(()),
            page: Mutex::new(None),
        })
    }

    /// Keeps an accepted Client ID in `file`. Without one,
    /// [`login_with`](Self::login_with) answers
    /// [`AuthError::ClientIdNotSaved`].
    #[must_use]
    pub fn with_client_id_file(mut self, file: Arc<dyn ClientIdFile>) -> Self {
        self.file = Some(file);
        self
    }

    /// The session as it is and every change of it, whoever finds it out.
    pub fn changes(&self) -> watch::Receiver<SessionReport> {
        self.core.board.watch()
    }

    /// Runs the interactive login with the Client ID in force. On success the
    /// refresh token is stored and an access token is held in memory. A login
    /// that [`cancel`](Self::cancel) ended answers [`AuthError::Cancelled`].
    pub async fn login(&self) -> Result<(), AuthError> {
        self.run(None).await
    }

    /// [`login`](Self::login) with a Client ID the listener entered. It is
    /// judged here and checked with Spotify, and only then saved and put in
    /// force. When it differs from the saved one, the stored login is
    /// forgotten before the browser opens.
    pub async fn login_with(&self, text: &str) -> Result<(), AuthError> {
        self.run(Some(text)).await
    }

    /// One connection, which [`cancel`](Self::cancel) can end.
    async fn run(&self, text: Option<&str>) -> Result<(), AuthError> {
        let _gate = self
            .login_gate
            .try_lock()
            .map_err(|_| AuthError::LoginInProgress)?;
        let attempt = self.core.attempt.begin();
        // Also when the login fails or is dropped where it is.
        let _step = StepTold(&self.core.board);
        // A cancel drops the login where it is, with its listener or request.
        let outcome = tokio::select! {
            biased;
            step = attempt.cancelled() => Err(AuthError::Cancelled(step)),
            outcome = self.connect(&attempt, text) => outcome,
        };
        match attempt.cancelled_at() {
            // Whatever failed after a cancel is not told.
            Some(step) if outcome.is_err() => Err(AuthError::Cancelled(step)),
            _ => outcome,
        }
    }

    /// Ends the login under way, and answers once its port is free and another
    /// one can start. Does nothing when none is under way.
    pub async fn cancel(&self) {
        if !self.core.attempt.cancel() {
            return;
        }
        if self.core.attempt.is_held() {
            // The session was not found out yet, or was never lost. Either
            // way it now reads as logged out.
            self.core.board.nothing_stored();
        }
        let _gate = self.login_gate.lock().await;
        self.close_page().await;
    }

    /// The login itself, from the check to the stored token.
    async fn connect(&self, attempt: &Running<'_>, text: Option<&str>) -> Result<(), AuthError> {
        // One ID for the whole login: the check, the address and the exchange.
        let (client_id, entered) = match text {
            Some(text) => (ClientId::parse(text)?, true),
            None => (self.core.client_id()?, false),
        };
        self.core.board.login_step(Some(LoginStep::Checking));
        self.check_client_id(&client_id).await?;
        // A refresh under the ID in force ends first, so it cannot store a
        // token after a change.
        let turn = Arc::clone(&self.core.refresh_gate).lock_owned().await;
        let next = attempt.keep(|| self.take_over(&client_id, entered))?;
        // Only a session that connected meanwhile has nothing left to try.
        if next == LoginStep::Finishing || self.try_stored(turn).await? {
            return Ok(());
        }
        attempt.advance(LoginStep::Waiting)?;
        self.core.board.login_step(Some(LoginStep::Waiting));

        // The page of an earlier login may still hold the port.
        self.close_page().await;
        let loopback = Loopback::bind(self.core.config.redirect_port).await?;
        let redirect_uri = loopback.redirect_uri();
        let pkce = Pkce::generate()?;
        let state = pkce::new_state()?;
        let authorize = AuthorizeRequest {
            endpoint: &self.core.config.authorize_url,
            client_id: client_id.as_str(),
            redirect_uri: &redirect_uri,
            scopes: &self.core.config.scopes,
            challenge: &pkce.challenge,
            state: &state,
        }
        .url();

        debug!("opening the system browser for Spotify login");
        self.opener
            .open(&authorize)
            .map_err(|e| AuthError::Browser(e.to_string()))?;
        let (callback, page) = loopback
            .accept_callback(&state, self.core.config.login_timeout)
            .await?;
        *self.page_slot() = Some(page);
        attempt.reach(LoginStep::Finishing);
        self.core.board.login_step(Some(LoginStep::Finishing));
        if let Some(code) = callback.error {
            return Err(if code == ACCESS_DENIED {
                AuthError::Denied
            } else {
                AuthError::Provider(sanitize_code(&code))
            });
        }
        let code = callback
            .code
            .filter(|c| !c.is_empty())
            .ok_or(AuthError::InvalidCallback)?;

        let tokens = self
            .core
            .request_tokens(&[
                ("grant_type", "authorization_code"),
                ("code", &code),
                ("redirect_uri", &redirect_uri),
                ("client_id", client_id.as_str()),
                ("code_verifier", &pkce.verifier),
            ])
            .await?;
        let refresh = tokens.refresh_token.as_deref().ok_or_else(|| {
            AuthError::Decode("the token response carried no refresh token".into())
        })?;
        let _turn = self.core.refresh_gate.lock().await;
        attempt.finish(|| {
            self.core.save_login(&RefreshToken::new(refresh))?;
            self.core.said_no_login.store(false, Ordering::Relaxed);
            self.core.remember(&tokens);
            self.core.board.connected();
            Ok(())
        })?;
        info!("login completed");
        Ok(())
    }

    /// Asks Spotify about the ID before anything is opened or kept. Only a
    /// clear refusal or no answer stops the login.
    async fn check_client_id(&self, client_id: &ClientId) -> Result<(), AuthError> {
        let url = &self.core.config.token_url;
        match check::check(&self.core.http, url, client_id).await? {
            Checked::Known | Checked::Other => Ok(()),
            Checked::Unknown => {
                // It says something about the session only for the ID in force.
                if self.core.ids.current().as_ref() == Some(client_id) {
                    self.core.board.session(SessionState::ClientIdUnknown);
                }
                Err(AuthError::ClientIdUnknown)
            }
            Checked::NoAnswer => Err(AuthError::Network(
                "no answer to the check of the client ID".into(),
            )),
        }
    }

    /// The step that counts, once the check passed: saves an entered ID, puts
    /// it in force and forgets the login of another one. It says what follows:
    /// the try of the stored login, or the end when the app got connected
    /// meanwhile, and then nothing changes. It runs under `refresh_gate` and
    /// the attempt lock.
    fn take_over(&self, client_id: &ClientId, entered: bool) -> Result<LoginStep, AuthError> {
        if self.core.board.current() == SessionState::LoggedIn {
            return Ok(LoginStep::Finishing);
        }
        // The file first: a failed save leaves everything as it was.
        let before = if entered {
            let file = self.file.as_ref().ok_or(AuthError::ClientIdNotSaved)?;
            file.save(client_id)
                .map_err(|_| AuthError::ClientIdNotSaved)?
        } else {
            None
        };
        if self.core.ids.current().as_ref() != Some(client_id) {
            self.core.ids.set(Some(client_id.clone()));
            *self.core.session_slot() = None;
        }
        if matches!(
            self.core.board.current(),
            SessionState::NoClientId | SessionState::ClientIdUnknown
        ) {
            self.core
                .board
                .session(SessionState::LoggedOut { ended: false });
        }
        if before.is_some_and(|before| before != *client_id) {
            self.core.clear_login()?;
            info!("the Client ID changed; the stored login was forgotten");
        }
        Ok(LoginStep::Trying)
    }

    /// Tries the stored login in a task of its own, which holds `turn` until
    /// it is done. It always finishes, so a token that Spotify replaced is
    /// never lost, also when the login is cancelled. `true` when it connected,
    /// `false` when the browser is needed.
    async fn try_stored(&self, turn: OwnedMutexGuard<()>) -> Result<bool, AuthError> {
        self.core.board.login_step(Some(LoginStep::Trying));
        let session = Arc::clone(&self.core);
        let tried = tokio::spawn(async move {
            let _turn = turn;
            session.refresh_now(true).await
        });
        match tried.await {
            Ok(Ok(_)) => Ok(true),
            Ok(Err(AuthError::LoggedOut)) => Ok(false),
            Ok(Err(AuthError::Provider(code))) if code == INVALID_CLIENT => {
                Err(AuthError::ClientIdUnknown)
            }
            Ok(Err(other)) => Err(other),
            // Only a panic ends it early.
            Err(_) => Err(AuthError::Decode(
                "the try of the stored login did not finish".into(),
            )),
        }
    }

    /// Deletes the stored refresh token and the in-memory access token.
    /// Harmless when already logged out.
    ///
    /// The access token is dropped at once. The rest waits for a refresh in
    /// flight, which could otherwise bring both tokens back.
    pub async fn logout(&self) -> Result<(), AuthError> {
        *self.core.session_slot() = None;
        self.close_page().await;
        let _turn = self.core.refresh_gate.lock().await;
        *self.core.session_slot() = None;
        self.core.clear_login()?;
        self.core.board.session(match self.core.client_id() {
            Ok(_) => SessionState::LoggedOut { ended: false },
            Err(_) => SessionState::NoClientId,
        });
        info!("logged out");
        Ok(())
    }

    /// Whether a session exists. A stored refresh token is exchanged for an
    /// access token on the way, so a revoked session reads as logged out. With
    /// no client ID there is none, and the store is not asked.
    pub async fn status(&self) -> Result<SessionStatus, AuthError> {
        if self.core.ids.current().is_none() {
            return Ok(SessionStatus::LoggedOut);
        }
        match self.core.ensure_token(false).await {
            Ok(_) => Ok(SessionStatus::LoggedIn),
            Err(AuthError::LoggedOut) => Ok(SessionStatus::LoggedOut),
            Err(other) => Err(other),
        }
    }

    /// How long the cached access token stays valid, or `None` without one.
    /// Diagnostic only: the token itself is never exposed.
    pub fn session_expires_in(&self) -> Option<Duration> {
        self.core
            .session_slot()
            .as_ref()
            .map(|s| s.expires_at.saturating_duration_since(Instant::now()))
    }

    fn page_slot(&self) -> MutexGuard<'_, Option<PageTask>> {
        self.page.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Stops serving the page of an earlier login and frees its port.
    async fn close_page(&self) {
        let page = self.page_slot().take();
        if let Some(page) = page {
            page.stop().await;
        }
    }
}

impl Core {
    fn client_id(&self) -> Result<ClientId, AuthError> {
        self.ids.current().ok_or(AuthError::MissingClientId)
    }

    /// The stored refresh token, or [`AuthError::LoggedOut`] without one.
    fn stored_login(&self) -> Result<RefreshToken, AuthError> {
        let Some(stored) = self.store.load()? else {
            if !self.said_no_login.swap(true, Ordering::Relaxed) {
                info!("no stored Spotify login");
            }
            self.tell_nothing_stored();
            return Err(AuthError::LoggedOut);
        };
        self.said_no_login.store(false, Ordering::Relaxed);
        Ok(stored)
    }

    /// Publishes `session`, unless it is on hold.
    fn tell(&self, session: SessionState) {
        self.attempt.unless_held(|| self.board.session(session));
    }

    fn tell_nothing_stored(&self) {
        self.attempt.unless_held(|| self.board.nothing_stored());
    }

    fn save_login(&self, token: &RefreshToken) -> Result<(), AuthError> {
        self.store
            .save(token)
            .inspect_err(|_| error!("the login could not be saved"))?;
        Ok(())
    }

    fn clear_login(&self) -> Result<(), AuthError> {
        self.store
            .clear()
            .inspect_err(|_| error!("the stored login could not be cleared"))?;
        Ok(())
    }

    fn session_slot(&self) -> MutexGuard<'_, Option<Session>> {
        // A poisoned lock only means another thread panicked mid-update of a
        // plain `Option`; the value is still usable.
        self.session.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn cached(&self) -> Option<AccessToken> {
        let margin = self.config.refresh_margin;
        self.session_slot()
            .as_ref()
            .filter(|s| s.expires_at > Instant::now() + margin)
            .map(|s| s.token.clone())
    }

    fn remember(&self, tokens: &TokenResponse) {
        *self.session_slot() = Some(Session {
            token: AccessToken::new(tokens.access_token.clone()),
            expires_at: Instant::now() + Duration::from_secs(tokens.expires_in),
        });
    }

    /// The cached token, or one freshly refreshed. `force` skips the cache.
    /// While the session is on hold there is none, and nothing is read.
    async fn ensure_token(&self, force: bool) -> Result<AccessToken, AuthError> {
        if self.attempt.is_held() {
            return Err(AuthError::LoggedOut);
        }
        if !force && let Some(token) = self.cached() {
            return Ok(token);
        }
        let _turn = self.refresh_gate.lock().await;
        // It may have been put on hold while this waited.
        if self.attempt.is_held() {
            return Err(AuthError::LoggedOut);
        }
        if !force {
            // Another caller may have refreshed while we waited.
            if let Some(token) = self.cached() {
                return Ok(token);
            }
        }
        self.refresh_now(false).await
    }

    /// Exchanges the stored login for an access token. The caller holds
    /// `refresh_gate`. `trying` says that a connection tries the stored login:
    /// its rejection may only mean that it belongs to another app. A session
    /// put on hold meanwhile still keeps what Spotify replaced, and nothing
    /// else is remembered or told.
    async fn refresh_now(&self, trying: bool) -> Result<AccessToken, AuthError> {
        // Before the store: with no ID the stored login is not even read.
        let client_id = self.client_id()?;
        let mut stored = self.stored_login()?;
        let mut tried_newer = false;

        let tokens = loop {
            let answer = self
                .request_tokens(&[
                    ("grant_type", "refresh_token"),
                    ("refresh_token", stored.expose()),
                    ("client_id", client_id.as_str()),
                ])
                .await;
            match answer {
                Ok(tokens) => break tokens,
                Err(AuthError::Provider(code)) if code == INVALID_GRANT => {
                    *self.session_slot() = None;
                }
                Err(other) => {
                    if matches!(&other, AuthError::Provider(code) if code == INVALID_CLIENT) {
                        self.tell(SessionState::ClientIdUnknown);
                    }
                    warn!(code = other.code(), "the login could not be refreshed");
                    return Err(other);
                }
            }
            // Only the rejected token may be deleted. Another one in the store
            // is a newer login, which is tried once.
            match self.store.load()? {
                Some(current) if current == stored => {
                    warn!("Spotify rejected the stored refresh token; clearing it");
                    self.clear_login()?;
                    self.tell(SessionState::LoggedOut { ended: !trying });
                }
                Some(newer) if !tried_newer => {
                    warn!("Spotify rejected an old refresh token; trying the newer one");
                    stored = newer;
                    tried_newer = true;
                    continue;
                }
                Some(_) => {
                    warn!("Spotify rejected an old refresh token; keeping the newer one");
                }
                None => {
                    warn!("Spotify rejected the refresh token; none is stored now");
                    self.tell_nothing_stored();
                }
            }
            return Err(AuthError::LoggedOut);
        };
        if let Some(rotated) = tokens.refresh_token.as_deref() {
            self.save_login(&RefreshToken::new(rotated))?;
        }
        self.attempt.connected_unless_held(|ends_a_try| {
            self.remember(&tokens);
            if ends_a_try {
                self.board.connected();
            } else {
                self.board.session(SessionState::LoggedIn);
            }
        });
        debug!("access token refreshed");
        Ok(AccessToken::new(tokens.access_token))
    }

    /// Posts a form to the token endpoint and classifies the answer.
    async fn request_tokens(&self, form: &[(&str, &str)]) -> Result<TokenResponse, AuthError> {
        let body = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs(form)
            .finish();
        let response = self
            .http
            .post(self.config.token_url.clone())
            .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|e| AuthError::Network(e.without_url().to_string()))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|e| AuthError::Network(e.without_url().to_string()))?;

        if status.is_success() {
            return serde_json::from_slice(&bytes).map_err(|_| {
                AuthError::Decode("the token response had an unexpected shape".into())
            });
        }
        // A 429 says only that Spotify is busy, whatever its body says.
        if status.is_client_error()
            && status != StatusCode::TOO_MANY_REQUESTS
            && let Ok(OAuthError { error }) = serde_json::from_slice(&bytes)
        {
            return Err(AuthError::Provider(sanitize_code(&error)));
        }
        Err(AuthError::Network(format!(
            "the token endpoint answered {status}"
        )))
    }
}

/// Tells the watchers that no login is under way once its own ends.
struct StepTold<'a>(&'a Board);

impl Drop for StepTold<'_> {
    fn drop(&mut self) {
        self.0.login_step(None);
    }
}

/// Keeps only what an OAuth error code may contain, so a provider message
/// can never smuggle a secret into an error.
fn sanitize_code(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        .take(MAX_ERROR_CODE_LEN)
        .collect()
}

impl From<AuthError> for TokenError {
    fn from(error: AuthError) -> Self {
        match error {
            AuthError::LoggedOut => Self::LoggedOut,
            other => Self::Unavailable(other.code()),
        }
    }
}

#[async_trait]
impl AccessTokenProvider for SpotifyAuth {
    async fn access_token(&self) -> Result<AccessToken, TokenError> {
        Ok(self.core.ensure_token(false).await?)
    }

    async fn refresh(&self) -> Result<AccessToken, TokenError> {
        Ok(self.core.ensure_token(true).await?)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        move |name| map.get(name).cloned()
    }

    #[test]
    fn config_reads_client_id_and_port_from_the_lookup() {
        let (config, client_id) = AuthConfig::from_lookup(lookup(&[
            (CLIENT_ID_VAR, "  abc123 "),
            (REDIRECT_PORT_VAR, "9001"),
        ]));

        assert_eq!(client_id, Some(ClientId::unchecked("abc123")));
        assert_eq!(config.redirect_port, 9001);
    }

    #[test]
    fn config_defaults_to_the_documented_port_and_no_client_id() {
        let (config, client_id) = AuthConfig::from_lookup(lookup(&[(CLIENT_ID_VAR, "   ")]));

        assert_eq!(client_id, None);
        assert_eq!(config.redirect_port, DEFAULT_REDIRECT_PORT);
    }

    #[test]
    fn a_bad_or_zero_port_counts_as_unset() {
        for port in ["eighty", "0", "65536", "-1", "  "] {
            let (config, _) = AuthConfig::from_lookup(lookup(&[(REDIRECT_PORT_VAR, port)]));

            assert_eq!(config.redirect_port, DEFAULT_REDIRECT_PORT, "{port:?}");
        }
        for (port, read) in [(" 1 ", 1), ("65535", 65535)] {
            let (config, _) = AuthConfig::from_lookup(lookup(&[(REDIRECT_PORT_VAR, port)]));

            assert_eq!(config.redirect_port, read, "{port:?}");
        }
    }

    #[test]
    fn provider_codes_keep_only_identifier_characters_and_a_bounded_length() {
        assert_eq!(sanitize_code("invalid_grant"), "invalid_grant");
        assert_eq!(sanitize_code("bad code=SECRET value"), "badcodeSECRETvalue");
        assert_eq!(sanitize_code(&"x".repeat(500)).len(), MAX_ERROR_CODE_LEN);
    }
}
