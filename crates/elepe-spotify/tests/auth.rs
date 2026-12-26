//! Contract tests for the PKCE login, refresh and logout flows.
//!
//! The Spotify accounts service is a `wiremock` server and the loopback
//! listener is real: a fake browser reads the authorize URL it is asked to
//! open and calls the redirect URI the way a browser would.

mod common;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use common::{Log, TestResult};
use elepe_core::ports::SessionStatus;
use elepe_spotify::auth::{
    AuthConfig, AuthError, BrowserError, BrowserOpener, ClientId, ClientIdFile, ClientIds,
    LoginStep, MemoryTokenStore, RefreshToken, SessionReport, SessionState, SpotifyAuth,
    TokenStore, TokenStoreError,
};
use elepe_spotify::http::{AccessTokenProvider, ApiRequest, ClientConfig, SpotifyHttp, TokenError};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Notify, mpsc, oneshot};
use tokio::time::timeout;
use url::Url;
use wiremock::matchers::{body_string_contains, header, method, path};
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

/// What the fake browser does when asked to open the authorize URL.
#[derive(Clone, Copy)]
enum Behaviour {
    Approve,
    /// An old tab answers twice with another `state`, then the right answer
    /// arrives.
    OldTabsFirst,
    Deny,
    DoNothing,
}

/// What happened, in order, where several fakes write it.
type Journal = Arc<Mutex<Vec<&'static str>>>;

fn note(journal: &Journal, what: &'static str) {
    if let Ok(mut journal) = journal.lock() {
        journal.push(what);
    }
}

struct FakeBrowser {
    journal: Journal,
    behaviour: Behaviour,
    opened: Mutex<Vec<Url>>,
    /// Told each time an address is opened, so no test has to poll for it.
    opening: Notify,
}

impl FakeBrowser {
    fn new(behaviour: Behaviour) -> Arc<Self> {
        Arc::new(Self {
            journal: Journal::default(),
            behaviour,
            opened: Mutex::new(Vec::new()),
            opening: Notify::new(),
        })
    }

    /// Ends once an address was opened that no earlier call has seen.
    async fn has_opened(&self) -> Result<(), tokio::time::error::Elapsed> {
        timeout(LIMIT, self.opening.notified()).await
    }

    /// The `redirect_uri` and `state` of the address opened last.
    fn redirect(&self) -> Result<(Url, String), Box<dyn std::error::Error>> {
        let opened = self.opened();
        let query = query_of(opened.last().ok_or("nothing was opened")?);
        let redirect = query.get("redirect_uri").ok_or("no redirect_uri")?;
        let state = query.get("state").ok_or("no state")?;
        Ok((Url::parse(redirect)?, state.clone()))
    }

    fn opened(&self) -> Vec<Url> {
        self.opened
            .lock()
            .map(|urls| urls.clone())
            .unwrap_or_default()
    }
}

fn query_of(url: &Url) -> HashMap<String, String> {
    url.query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect()
}

impl BrowserOpener for FakeBrowser {
    fn open(&self, url: &Url) -> Result<(), BrowserError> {
        note(&self.journal, "open");
        if let Ok(mut opened) = self.opened.lock() {
            opened.push(url.clone());
        }
        let query = query_of(url);
        let (Some(redirect), Some(state)) = (query.get("redirect_uri"), query.get("state")) else {
            return Err(BrowserError::new("authorize URL lacks redirect or state"));
        };
        self.opening.notify_one();
        let mut callback = Url::parse(redirect).map_err(|e| BrowserError::new(e.to_string()))?;
        match self.behaviour {
            Behaviour::DoNothing => return Ok(()),
            Behaviour::Approve => {
                callback
                    .query_pairs_mut()
                    .append_pair("code", "auth-code")
                    .append_pair("state", state);
            }
            Behaviour::OldTabsFirst => {
                let mut old = callback.clone();
                old.query_pairs_mut()
                    .append_pair("code", "old-code")
                    .append_pair("state", "forged-state");
                callback
                    .query_pairs_mut()
                    .append_pair("code", "auth-code")
                    .append_pair("state", state);
                tokio::spawn(async move {
                    let _ = reqwest::get(old.clone()).await;
                    let _ = reqwest::get(old).await;
                    let _ = reqwest::get(callback).await;
                });
                return Ok(());
            }
            Behaviour::Deny => {
                callback
                    .query_pairs_mut()
                    .append_pair("error", "access_denied")
                    .append_pair("state", state);
            }
        }
        tokio::spawn(async move {
            let _ = reqwest::get(callback).await;
        });
        Ok(())
    }
}

fn token_response(access: &str, refresh: Option<&str>, expires_in: u64) -> ResponseTemplate {
    let mut body = json!({
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": expires_in,
        "scope": "user-library-read",
    });
    if let (Some(refresh), Some(map)) = (refresh, body.as_object_mut()) {
        map.insert("refresh_token".into(), Value::from(refresh));
    }
    ResponseTemplate::new(200).set_body_json(body)
}

fn config_for(server: &MockServer) -> Result<AuthConfig, url::ParseError> {
    Ok(AuthConfig {
        redirect_port: 0,
        token_url: Url::parse(&format!("{}/api/token", server.uri()))?,
        login_timeout: Duration::from_secs(5),
        ..AuthConfig::default()
    })
}

/// A holder of the made-up Client ID these tests log in with.
fn ids() -> ClientIds {
    ClientIds::new(Some(ClientId::unchecked("client-123")))
}

fn form_of(request: &Request) -> HashMap<String, String> {
    url::form_urlencoded::parse(&request.body)
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect()
}

/// What the check sends in the place of a code.
const CHECK_CODE: &str = "elepe-made-up-code";

fn is_check(form: &HashMap<String, String>) -> bool {
    form.get("code").is_some_and(|code| code == CHECK_CODE)
}

async fn forms(server: &MockServer) -> Vec<HashMap<String, String>> {
    let received = server.received_requests().await.unwrap_or_default();
    received
        .iter()
        .filter(|r| r.url.path() == "/api/token")
        .map(form_of)
        .collect()
}

/// The requests that exchange or refresh a token. The checks are apart.
async fn token_requests(server: &MockServer) -> Vec<HashMap<String, String>> {
    let mut sent = forms(server).await;
    sent.retain(|form| !is_check(form));
    sent
}

/// The checks of a Client ID that were sent.
async fn checks(server: &MockServer) -> Vec<HashMap<String, String>> {
    let mut sent = forms(server).await;
    sent.retain(is_check);
    sent
}

/// Answers the checks with `response`, ahead of what answers the rest.
async fn mock_check(server: &MockServer, response: ResponseTemplate) {
    Mock::given(method("POST"))
        .and(path("/api/token"))
        .and(body_string_contains(CHECK_CODE))
        .respond_with(response)
        .with_priority(1)
        .mount(server)
        .await;
}

fn refused(code: &str) -> ResponseTemplate {
    ResponseTemplate::new(400).set_body_json(json!({ "error": code }))
}

async fn mock_token(server: &MockServer, response: ResponseTemplate) {
    Mock::given(method("POST"))
        .and(path("/api/token"))
        .respond_with(response)
        .mount(server)
        .await;
}

fn auth_with(
    server: &MockServer,
    store: &Arc<MemoryTokenStore>,
    browser: &Arc<FakeBrowser>,
) -> Result<SpotifyAuth, Box<dyn std::error::Error>> {
    let store: Arc<dyn TokenStore> = store.clone();
    let browser: Arc<dyn BrowserOpener> = browser.clone();
    Ok(SpotifyAuth::new(
        config_for(server)?,
        ids(),
        store,
        browser,
    )?)
}

fn stored(store: &MemoryTokenStore) -> Option<String> {
    store
        .load()
        .ok()
        .flatten()
        .map(|token| token.expose().to_owned())
}

// ---------------------------------------------------------------- login

#[tokio::test]
async fn login_exchanges_the_code_with_pkce_and_no_client_secret() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = auth_with(&server, &store, &browser)?;

    auth.login().await?;

    let opened = browser.opened();
    assert_eq!(opened.len(), 1);
    let authorize = query_of(&opened[0]);
    assert_eq!(opened[0].host_str(), Some("accounts.spotify.com"));
    assert_eq!(authorize["response_type"], "code");
    assert_eq!(authorize["client_id"], "client-123");
    assert_eq!(authorize["code_challenge_method"], "S256");
    assert!(authorize["redirect_uri"].starts_with("http://127.0.0.1:"));
    assert!(authorize["redirect_uri"].ends_with("/callback"));
    assert!(!authorize.contains_key("client_secret"));

    let requests = token_requests(&server).await;
    assert_eq!(requests.len(), 1);
    let form = &requests[0];
    assert_eq!(form["grant_type"], "authorization_code");
    assert_eq!(form["code"], "auth-code");
    assert_eq!(form["client_id"], "client-123");
    assert_eq!(form["redirect_uri"], authorize["redirect_uri"]);
    assert!(!form.contains_key("client_secret"));
    assert!((43..=128).contains(&form["code_verifier"].len()));
    let digest = Sha256::digest(form["code_verifier"].as_bytes());
    assert_eq!(URL_SAFE_NO_PAD.encode(digest), authorize["code_challenge"]);

    assert_eq!(auth.status().await?, SessionStatus::LoggedIn);
    assert_eq!(auth.access_token().await?.expose(), "at-1");
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    Ok(())
}

#[tokio::test]
async fn every_login_uses_a_fresh_verifier_and_state() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::Deny);
    let auth = auth_with(&server, &store, &browser)?;

    // Denied, so that the second one has a browser to go to.
    let _ = auth.login().await;
    let _ = auth.login().await;

    let opened = browser.opened();
    assert_eq!(opened.len(), 2);
    let (first, second) = (query_of(&opened[0]), query_of(&opened[1]));
    assert_ne!(first["state"], second["state"]);
    assert_ne!(first["code_challenge"], second["code_challenge"]);
    Ok(())
}

#[tokio::test]
async fn another_state_is_ignored_and_the_right_answer_completes_the_login() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::OldTabsFirst);
    let auth = auth_with(&server, &store, &browser)?;

    auth.login().await?;

    let requests = token_requests(&server).await;
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0]["code"], "auth-code");
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    assert_eq!(
        Log::shipped(),
        [
            CHECK_OTHER,
            NO_LOGIN,
            "WARN elepe_spotify::auth::loopback: login redirect carried an unexpected state",
            "INFO elepe_spotify::auth: login completed",
        ],
        "said once, however many old answers arrive"
    );
    Ok(())
}

// ------------------------------------------------------- the browser page

/// A port that was free a moment ago. Never the registered one.
fn free_port() -> std::io::Result<u16> {
    Ok(std::net::TcpListener::bind("127.0.0.1:0")?
        .local_addr()?
        .port())
}

fn is_free(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

/// A login that waits for the browser, and the answer the test gives it.
async fn waiting_login(
    auth: &Arc<SpotifyAuth>,
    browser: &Arc<FakeBrowser>,
) -> Result<(Login, Url), Box<dyn std::error::Error>> {
    let login = tokio::spawn({
        let auth = Arc::clone(auth);
        async move { auth.login().await }
    });
    browser.has_opened().await?;
    let (mut callback, state) = browser.redirect()?;
    callback
        .query_pairs_mut()
        .append_pair("code", "auth-code")
        .append_pair("state", &state);
    Ok((login, callback))
}

type Login = tokio::task::JoinHandle<Result<(), AuthError>>;

#[tokio::test]
async fn a_reload_does_not_exchange_the_code_twice() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let auth = Arc::new(auth_with(&server, &store, &browser)?);
    let (login, callback) = waiting_login(&auth, &browser).await?;
    let first = reqwest::get(callback.clone()).await?.text().await?;
    timeout(LIMIT, login).await???;

    let again = reqwest::get(callback).await?.text().await?;

    assert_eq!(again, first);
    assert_eq!(token_requests(&server).await.len(), 1);
    Ok(())
}

#[tokio::test]
async fn a_new_login_can_use_the_same_port_while_the_old_page_is_served() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let config = AuthConfig {
        redirect_port: free_port()?,
        ..config_for(&server)?
    };
    let auth = Arc::new(SpotifyAuth::new(config, ids(), store, browser.clone())?);

    // The first one is refused in the browser, and its page stays too.
    let (login, mut refusal) = waiting_login(&auth, &browser).await?;
    let state = query_of(&refusal)["state"].clone();
    refusal
        .query_pairs_mut()
        .clear()
        .append_pair("error", "access_denied")
        .append_pair("state", &state);
    reqwest::get(refusal).await?;
    let _ = timeout(LIMIT, login).await??;
    let (login, callback) = waiting_login(&auth, &browser).await?;
    reqwest::get(callback).await?;
    timeout(LIMIT, login).await???;

    assert_eq!(browser.opened().len(), 2);
    Ok(())
}

#[tokio::test]
async fn log_out_closes_the_page() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let auth = Arc::new(auth_with(&server, &store, &browser)?);
    let (login, callback) = waiting_login(&auth, &browser).await?;
    let port = callback.port().ok_or("no port")?;
    reqwest::get(callback).await?;
    timeout(LIMIT, login).await???;
    assert!(!is_free(port), "the page holds the port");

    auth.logout().await?;

    assert!(is_free(port), "port must be free again");
    Ok(())
}

// ------------------------------------------------------------ ten minutes

/// A login with the shipped limit that waits for a browser which says nothing,
/// with the clock then moved on by `waited`.
async fn after_waiting(
    server: &MockServer,
    store: &Arc<MemoryTokenStore>,
    waited: Duration,
) -> Result<(Login, Url), Box<dyn std::error::Error>> {
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let config = AuthConfig {
        login_timeout: AuthConfig::default().login_timeout,
        ..config_for(server)?
    };
    let store: Arc<dyn TokenStore> = store.clone();
    let auth = Arc::new(SpotifyAuth::new(config, ids(), store, browser.clone())?);
    let waiting = waiting_login(&auth, &browser).await?;
    common::later(waited).await;
    Ok(waiting)
}

#[tokio::test]
async fn an_answer_after_9_minutes_59_completes() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let (login, callback) = after_waiting(&server, &store, Duration::from_secs(599)).await?;

    reqwest::get(callback).await?;

    timeout(LIMIT, login).await???;
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    Ok(())
}

#[tokio::test]
async fn ten_minutes_with_no_answer_end_the_login_with_no_token() -> TestResult {
    let server = MockServer::start().await;
    let store = Arc::new(MemoryTokenStore::new());
    let (login, _callback) = after_waiting(&server, &store, Duration::from_secs(601)).await?;

    let result = timeout(LIMIT, login).await??;

    assert!(matches!(result, Err(AuthError::Timeout)), "{result:?}");
    assert_eq!(stored(&store), None);
    assert_eq!(token_requests(&server).await.len(), 0);
    Ok(())
}

#[tokio::test]
async fn denying_consent_leaves_the_app_logged_out_and_login_can_be_retried() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let denying = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Deny))?;

    let result = denying.login().await;

    assert!(matches!(result, Err(AuthError::Denied)), "{result:?}");
    assert_eq!(token_requests(&server).await.len(), 0);
    assert_eq!(stored(&store), None);
    assert_eq!(denying.status().await?, SessionStatus::LoggedOut);

    // Recoverable: the same store and server accept a later approval.
    let approving = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    approving.login().await?;
    assert_eq!(approving.status().await?, SessionStatus::LoggedIn);
    Ok(())
}

#[tokio::test]
async fn a_missing_client_id_stops_before_anything_starts() -> TestResult {
    let server = MockServer::start().await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::Approve);
    let config = config_for(&server)?;
    let auth = SpotifyAuth::new(config, ClientIds::default(), store, browser.clone())?;

    let result = auth.login().await;

    let Err(error @ AuthError::MissingClientId) = result else {
        return Err(format!("expected MissingClientId, got {result:?}").into());
    };
    assert_eq!(error.to_string(), "no Spotify client ID is set");
    assert_eq!(browser.opened().len(), 0);
    assert_eq!(token_requests(&server).await.len(), 0);
    Ok(())
}

#[tokio::test]
async fn login_gives_up_when_the_browser_never_calls_back() -> TestResult {
    let server = MockServer::start().await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let config = AuthConfig {
        login_timeout: Duration::from_millis(150),
        ..config_for(&server)?
    };
    let auth = SpotifyAuth::new(config, ids(), store, FakeBrowser::new(Behaviour::DoNothing))?;

    let result = auth.login().await;

    assert!(matches!(result, Err(AuthError::Timeout)), "{result:?}");
    Ok(())
}

#[tokio::test]
async fn a_second_login_is_refused_while_one_is_waiting_for_the_browser() -> TestResult {
    let server = MockServer::start().await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let config = AuthConfig {
        login_timeout: Duration::from_millis(400),
        ..config_for(&server)?
    };
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let auth = Arc::new(SpotifyAuth::new(config, ids(), store, browser.clone())?);
    let first = tokio::spawn({
        let auth = Arc::clone(&auth);
        async move { auth.login().await }
    });
    while browser.opened().is_empty() {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    let second = auth.login().await;

    assert!(
        matches!(second, Err(AuthError::LoginInProgress)),
        "{second:?}"
    );
    assert!(matches!(first.await?, Err(AuthError::Timeout)));
    Ok(())
}

#[tokio::test]
async fn a_taken_port_uses_another() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let squatter = std::net::TcpListener::bind("127.0.0.1:0")?;
    let taken = squatter.local_addr()?.port();
    let store = Arc::new(MemoryTokenStore::new());
    let config = AuthConfig {
        redirect_port: taken,
        ..config_for(&server)?
    };
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = SpotifyAuth::new(config, ids(), store.clone(), browser.clone())?;

    auth.login().await?;

    let authorize = query_of(browser.opened().first().ok_or("nothing was opened")?);
    let redirect = Url::parse(&authorize["redirect_uri"])?;
    assert_ne!(redirect.port(), Some(taken));
    assert_eq!(redirect.host_str(), Some("127.0.0.1"));
    assert_eq!(redirect.path(), "/callback");
    // The exchange names the address the browser was sent to.
    let requests = token_requests(&server).await;
    assert_eq!(requests[0]["redirect_uri"], authorize["redirect_uri"]);
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    assert!(
        Log::shipped().contains(&OTHER_PORT.to_owned()),
        "{:?}",
        Log::shipped()
    );
    Ok(())
}

#[tokio::test]
async fn two_instances_waiting_at_once_each_complete_their_own_login() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let port = free_port()?;
    let (first_store, second_store) = (
        Arc::new(MemoryTokenStore::new()),
        Arc::new(MemoryTokenStore::new()),
    );
    let (first, first_browser) = silent_auth(&server, &first_store, port)?;
    let (second, second_browser) = silent_auth(&server, &second_store, port)?;
    let (first_login, first_callback) = waiting_login(&first, &first_browser).await?;
    let (second_login, second_callback) = waiting_login(&second, &second_browser).await?;
    assert_eq!(first_callback.port(), Some(port));
    assert_ne!(second_callback.port(), Some(port));

    reqwest::get(second_callback).await?;
    timeout(LIMIT, second_login).await???;
    assert_eq!(stored(&first_store), None);
    reqwest::get(first_callback).await?;
    timeout(LIMIT, first_login).await???;

    assert_eq!(stored(&first_store).as_deref(), Some("rt-1"));
    assert_eq!(stored(&second_store).as_deref(), Some("rt-1"));
    Ok(())
}

// ----------------------------------------------- the check of the Client ID

/// A login whose check is answered with `response`, with `token` stored.
async fn checked_login(
    response: ResponseTemplate,
    token: Option<&str>,
) -> Result<(Result<(), AuthError>, Checked), Box<dyn std::error::Error>> {
    let server = MockServer::start().await;
    mock_check(&server, response).await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = token.map_or_else(MemoryTokenStore::new, MemoryTokenStore::with_token);
    let store = Arc::new(store);
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = auth_with(&server, &store, &browser)?;
    let result = auth.login().await;
    let seen = Checked {
        checks: checks(&server).await.len(),
        opened: browser.opened().len(),
        stored: stored(&store),
        session: told(&auth).session,
    };
    Ok((result, seen))
}

/// What a login left behind.
struct Checked {
    checks: usize,
    opened: usize,
    stored: Option<String>,
    session: SessionState,
}

#[tokio::test]
async fn an_unknown_client_id_opens_no_browser_and_keeps_the_login() -> TestResult {
    let (result, seen) = checked_login(refused("invalid_client"), Some("rt-kept")).await?;

    assert!(
        matches!(result, Err(AuthError::ClientIdUnknown)),
        "{result:?}"
    );
    assert_eq!((seen.checks, seen.opened), (1, 0));
    assert_eq!(seen.stored.as_deref(), Some("rt-kept"));
    assert_eq!(seen.session, SessionState::ClientIdUnknown);
    Ok(())
}

#[tokio::test]
async fn an_id_found_unknown_stays_so_when_there_is_no_stored_login() -> TestResult {
    let server = MockServer::start().await;
    mock_check(&server, refused("invalid_client")).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    let _ = auth.login().await;

    // The background check asks every few minutes.
    auth.status().await?;

    assert_eq!(told(&auth).session, SessionState::ClientIdUnknown);
    Ok(())
}

#[tokio::test]
async fn no_answer_to_the_check_stops_before_the_browser() -> TestResult {
    let server = MockServer::start().await;
    let gone = config_for(&server)?;
    let port = free_port()?;
    let store = Arc::new(MemoryTokenStore::with_token("rt-kept"));
    let browser = FakeBrowser::new(Behaviour::Approve);
    let config = AuthConfig {
        token_url: Url::parse(&format!("http://127.0.0.1:{port}/api/token"))?,
        ..gone
    };
    let auth = SpotifyAuth::new(config, ids(), store.clone(), browser.clone())?;

    let result = auth.login().await;

    assert!(matches!(result, Err(AuthError::Network(_))), "{result:?}");
    assert_eq!(browser.opened().len(), 0);
    assert_eq!(stored(&store).as_deref(), Some("rt-kept"));
    assert_eq!(told(&auth).session, SessionState::Unchecked);
    Ok(())
}

#[tokio::test]
async fn a_check_answer_nobody_expects_goes_on_to_the_browser() -> TestResult {
    for response in [
        ResponseTemplate::new(500),
        ResponseTemplate::new(429),
        ResponseTemplate::new(400).set_body_string("not read"),
    ] {
        let (result, seen) = checked_login(response, None).await?;

        assert!(result.is_ok(), "{result:?}");
        assert_eq!((seen.checks, seen.opened), (1, 1));
    }
    Ok(())
}

#[tokio::test]
async fn cancel_while_checking_sends_nothing_more_and_opens_no_browser() -> TestResult {
    let server = MockServer::start().await;
    mock_check(&server, refused("invalid_grant").set_delay(LIMIT)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, browser) = silent_auth(&server, &store, free_port()?)?;
    let login = logging_in(&auth);
    timeout(LIMIT, async {
        while checks(&server).await.is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await?;
    assert_eq!(told(&auth).login, Some(LoginStep::Checking));

    cancelled(&auth).await?;

    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::Cancelled(LoginStep::Checking))),
        "{result:?}"
    );
    assert_eq!(browser.opened().len(), 0);
    assert_eq!(told(&auth).session, SessionState::Unchecked);
    Ok(())
}

// ------------------------------------------------------------- refresh

#[tokio::test]
async fn a_restart_gets_a_new_access_token_from_the_stored_refresh_token() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-restart", None, 3600)).await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-prior"));
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = auth_with(&server, &store, &browser)?;

    assert_eq!(auth.status().await?, SessionStatus::LoggedIn);
    assert_eq!(auth.access_token().await?.expose(), "at-restart");

    let requests = token_requests(&server).await;
    assert_eq!(requests.len(), 1, "the second call reuses the access token");
    assert_eq!(requests[0]["grant_type"], "refresh_token");
    assert_eq!(requests[0]["refresh_token"], "rt-prior");
    assert_eq!(requests[0]["client_id"], "client-123");
    assert_eq!(browser.opened().len(), 0, "no user interaction");
    assert_eq!(stored(&store).as_deref(), Some("rt-prior"));
    Ok(())
}

#[tokio::test]
async fn a_rotated_refresh_token_is_persisted() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-2", Some("rt-rotated"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-old"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    auth.access_token().await?;

    assert_eq!(stored(&store).as_deref(), Some("rt-rotated"));
    Ok(())
}

#[tokio::test]
async fn a_token_about_to_expire_is_refreshed_before_it_is_handed_out() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/token"))
        .respond_with(token_response("at-short", None, 30))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    mock_token(&server, token_response("at-fresh", None, 3600)).await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    assert_eq!(auth.access_token().await?.expose(), "at-short");
    // 30 s is inside the 60 s refresh margin.
    assert_eq!(auth.access_token().await?.expose(), "at-fresh");
    // 3600 s is not.
    assert_eq!(auth.access_token().await?.expose(), "at-fresh");
    assert_eq!(token_requests(&server).await.len(), 2);
    Ok(())
}

#[tokio::test]
async fn a_revoked_refresh_token_is_cleared_and_login_is_required() -> TestResult {
    let server = MockServer::start().await;
    mock_token(
        &server,
        ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"})),
    )
    .await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-revoked"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    let result = auth.access_token().await;

    assert_eq!(result.err(), Some(TokenError::LoggedOut));
    assert_eq!(stored(&store), None);
    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    Ok(())
}

#[tokio::test]
async fn a_transient_refresh_failure_keeps_the_stored_token() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, ResponseTemplate::new(503)).await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    let result = auth.access_token().await;

    assert!(
        matches!(result, Err(TokenError::Unavailable(_))),
        "{result:?}"
    );
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    Ok(())
}

#[tokio::test]
async fn provider_error_bodies_never_reach_error_messages() -> TestResult {
    let server = MockServer::start().await;
    mock_token(
        &server,
        ResponseTemplate::new(400).set_body_json(json!({
            "error": "server_error",
            "error_description": "refresh_token=SUPER-SECRET-VALUE",
        })),
    )
    .await;
    let store = Arc::new(MemoryTokenStore::with_token("SUPER-SECRET-VALUE"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    let error = auth.access_token().await.err();

    // `server_error` is not a code the log keeps, and it is not copied.
    assert_eq!(error, Some(TokenError::Unavailable("provider_other")));
    let message = format!("{error:?}");
    assert!(!message.contains("SUPER-SECRET-VALUE"), "{message}");
    Ok(())
}

#[tokio::test]
async fn status_is_logged_out_without_a_stored_session_and_needs_no_client_id() -> TestResult {
    let server = MockServer::start().await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let config = config_for(&server)?;
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = SpotifyAuth::new(config, ClientIds::default(), store, browser)?;

    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    assert_eq!(token_requests(&server).await.len(), 0);
    Ok(())
}

// ----------------------------------------------- refreshes held in flight

/// The longest any wait of these tests may take.
const LIMIT: Duration = Duration::from_secs(5);

/// A request the token endpoint has read and not answered. An answer of `None`
/// closes the connection, which the client sees as a network error.
struct Held {
    form: HashMap<String, String>,
    answer: oneshot::Sender<Option<(u16, Value)>>,
}

impl Held {
    fn reply(self, reply: Option<(u16, Value)>) {
        let _ = self.answer.send(reply);
    }
}

/// A token endpoint that answers only when the test says so, so a request
/// stays in flight for exactly as long as the test needs, with no delays.
struct HeldEndpoint(mpsc::UnboundedReceiver<Held>);

impl HeldEndpoint {
    async fn next(&mut self) -> Result<Held, Box<dyn std::error::Error>> {
        Ok(timeout(LIMIT, self.0.recv()).await?.ok_or("closed")?)
    }

    /// No request arrived that the test did not take.
    fn is_quiet(&mut self) -> bool {
        self.0.try_recv().is_err()
    }
}

async fn hold(mut stream: TcpStream, requests: mpsc::UnboundedSender<Held>) -> Option<()> {
    let mut raw = Vec::new();
    let form = loop {
        let mut chunk = [0; 1024];
        let read = stream.read(&mut chunk).await.ok().filter(|n| *n > 0)?;
        raw.extend_from_slice(&chunk[..read]);
        let text = String::from_utf8_lossy(&raw);
        let Some((head, body)) = text.split_once("\r\n\r\n") else {
            continue;
        };
        let length: usize = head
            .to_ascii_lowercase()
            .lines()
            .find_map(|line| line.strip_prefix("content-length:")?.trim().parse().ok())?;
        if body.len() >= length {
            break url::form_urlencoded::parse(body.as_bytes())
                .map(|(k, v)| (k.into_owned(), v.into_owned()))
                .collect();
        }
    };
    let (status, body) = if is_check(&form) {
        // Spotify knows the ID, so the login goes on.
        rejected()
    } else {
        let (answer, reply) = oneshot::channel();
        requests.send(Held { form, answer }).ok()?;
        reply.await.ok()??
    };
    let body = body.to_string();
    let response = format!(
        "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\nconnection: close\r\n\
         content-length: {}\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await.ok()
}

/// A session over `store` whose token endpoint holds every request.
async fn held_auth(
    store: &Arc<MemoryTokenStore>,
    behaviour: Behaviour,
) -> Result<(Arc<SpotifyAuth>, HeldEndpoint), Box<dyn std::error::Error>> {
    held_auth_on(store.clone(), FakeBrowser::new(behaviour), 0).await
}

/// [`held_auth`] over any store, a browser the test keeps and a redirect port.
async fn held_auth_on(
    store: Arc<dyn TokenStore>,
    browser: Arc<FakeBrowser>,
    redirect_port: u16,
) -> Result<(Arc<SpotifyAuth>, HeldEndpoint), Box<dyn std::error::Error>> {
    let (auth, endpoint) = held_session(store, browser, redirect_port, ids()).await?;
    Ok((Arc::new(auth), endpoint))
}

async fn held_session(
    store: Arc<dyn TokenStore>,
    browser: Arc<FakeBrowser>,
    redirect_port: u16,
    ids: ClientIds,
) -> Result<(SpotifyAuth, HeldEndpoint), Box<dyn std::error::Error>> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let url = Url::parse(&format!("http://{}/api/token", listener.local_addr()?))?;
    let (sender, requests) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(hold(stream, sender.clone()));
        }
    });
    let config = AuthConfig {
        redirect_port,
        token_url: url,
        login_timeout: LIMIT,
        ..AuthConfig::default()
    };
    let auth = SpotifyAuth::new(config, ids, store, browser)?;
    Ok((auth, HeldEndpoint(requests)))
}

fn granted(access: &str, refresh: &str) -> (u16, Value) {
    let body = json!({"access_token": access, "expires_in": 3600, "refresh_token": refresh});
    (200, body)
}

fn rejected() -> (u16, Value) {
    (400, json!({"error": "invalid_grant"}))
}

type Asked = tokio::task::JoinHandle<Result<String, TokenError>>;

/// Asks for an access token on its own task; `force` skips the cache.
fn asking(auth: &Arc<SpotifyAuth>, force: bool) -> Asked {
    let auth = Arc::clone(auth);
    tokio::spawn(async move {
        let token = if force {
            auth.refresh().await
        } else {
            auth.access_token().await
        };
        token.map(|token| token.expose().to_owned())
    })
}

/// A refresh of token `rt-a` is in flight, and `rt-b` is stored before Spotify
/// rejects `rt-a`: the request for `rt-b` is returned unanswered.
async fn newer_token_tried(
    store: &Arc<MemoryTokenStore>,
) -> Result<(Arc<SpotifyAuth>, HeldEndpoint, Asked, Held), Box<dyn std::error::Error>> {
    let (auth, mut endpoint) = held_auth(store, Behaviour::Approve).await?;
    let asked = asking(&auth, false);
    let old = endpoint.next().await?;
    assert_eq!(old.form["refresh_token"], "rt-a");
    store.save(&RefreshToken::new("rt-b"))?;
    old.reply(Some(rejected()));
    let newer = endpoint.next().await?;
    assert_eq!(newer.form["refresh_token"], "rt-b");
    Ok((auth, endpoint, asked, newer))
}

#[tokio::test]
async fn a_newer_stored_token_survives_the_rejection_and_is_tried_once() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (auth, mut endpoint, asked, newer) = newer_token_tried(&store).await?;

    newer.reply(Some(granted("at-b", "rt-b")));

    assert_eq!(timeout(LIMIT, asked).await??, Ok("at-b".to_owned()));
    // A newer login is never marked as ended by the old rejection.
    assert_eq!(told(&auth).session, SessionState::LoggedIn);
    assert_eq!(told(&auth).revision, 1);
    assert_eq!(stored(&store).as_deref(), Some("rt-b"));
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_newer_token_that_is_rejected_too_is_cleared_with_no_third_try() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (_auth, mut endpoint, asked, newer) = newer_token_tried(&store).await?;

    newer.reply(Some(rejected()));

    assert_eq!(timeout(LIMIT, asked).await??, Err(TokenError::LoggedOut));
    assert_eq!(stored(&store), None);
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_token_stored_during_the_second_try_is_kept_and_not_tried() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (_auth, mut endpoint, asked, newer) = newer_token_tried(&store).await?;
    store.save(&RefreshToken::new("rt-c"))?;

    newer.reply(Some(rejected()));

    assert_eq!(timeout(LIMIT, asked).await??, Err(TokenError::LoggedOut));
    assert_eq!(stored(&store).as_deref(), Some("rt-c"));
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_network_error_on_the_newer_token_keeps_it_and_is_reported() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (_auth, _endpoint, asked, newer) = newer_token_tried(&store).await?;

    newer.reply(None);

    let result = timeout(LIMIT, asked).await??;
    assert!(
        matches!(result, Err(TokenError::Unavailable(_))),
        "{result:?}"
    );
    assert_eq!(stored(&store).as_deref(), Some("rt-b"));
    Ok(())
}

#[tokio::test]
async fn a_rejection_that_finds_the_store_empty_tries_nothing_else() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let asked = asking(&auth, false);
    let old = endpoint.next().await?;
    store.clear()?;

    old.reply(Some(rejected()));

    assert_eq!(timeout(LIMIT, asked).await??, Err(TokenError::LoggedOut));
    assert_eq!(stored(&store), None);
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_temporary_failure_keeps_the_login_and_a_later_refresh_works() -> TestResult {
    for failure in [None, Some((429, json!({}))), Some((503, json!({})))] {
        let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
        let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
        let asked = asking(&auth, false);
        endpoint.next().await?.reply(failure.clone());

        let result = timeout(LIMIT, asked).await??;
        assert!(
            matches!(result, Err(TokenError::Unavailable(_))),
            "{failure:?}: {result:?}"
        );
        assert_eq!(stored(&store).as_deref(), Some("rt-1"), "{failure:?}");

        let later = asking(&auth, false);
        endpoint.next().await?.reply(Some(granted("at-2", "rt-2")));
        assert_eq!(timeout(LIMIT, later).await??, Ok("at-2".to_owned()));
    }
    Ok(())
}

/// The clock is paused and moved past the request limit, so nothing waits the
/// real 15 seconds.
#[tokio::test]
async fn a_refresh_that_times_out_keeps_the_login_and_a_later_one_works() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let asked = asking(&auth, false);
    let unanswered = endpoint.next().await?;

    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(16)).await;
    tokio::time::resume();

    let result = timeout(LIMIT, asked).await??;
    drop(unanswered);
    assert!(
        matches!(result, Err(TokenError::Unavailable(_))),
        "{result:?}"
    );
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    let later = asking(&auth, false);
    endpoint.next().await?.reply(Some(granted("at-2", "rt-2")));
    assert_eq!(timeout(LIMIT, later).await??, Ok("at-2".to_owned()));
    Ok(())
}

/// A login completes while a refresh of an old token is in flight, one that
/// appeared in the store after the browser opened, and that refresh then ends
/// with `old_answer`. The login must win.
async fn login_during_a_refresh(old_answer: (u16, Value)) -> TestResult {
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let mut login = logging_in(&auth);
    let exchange = endpoint.next().await?;
    store.save(&RefreshToken::new("rt-old"))?;
    let asked = asking(&auth, true);
    let old = endpoint.next().await?;

    exchange.reply(Some(granted("at-new", "rt-new")));
    // The login has its tokens now. It may not save them while the old refresh
    // runs, so this wait ends either way before that refresh is answered.
    let early = timeout(Duration::from_millis(200), &mut login).await;

    old.reply(Some(old_answer));

    let _ = timeout(LIMIT, asked).await??;
    match early {
        Ok(done) => done??,
        Err(_) => timeout(LIMIT, login).await???,
    }
    assert_eq!(stored(&store).as_deref(), Some("rt-new"));
    assert_eq!(auth.access_token().await?.expose(), "at-new");
    assert_eq!(auth.status().await?, SessionStatus::LoggedIn);
    assert_eq!(told(&auth).session, SessionState::LoggedIn);
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_login_wins_over_an_old_refresh_that_is_then_rejected() -> TestResult {
    login_during_a_refresh(rejected()).await
}

#[tokio::test]
async fn a_login_wins_over_an_old_refresh_that_then_succeeds() -> TestResult {
    login_during_a_refresh(granted("at-old", "rt-rotated")).await
}

#[tokio::test]
async fn a_login_waiting_for_the_browser_does_not_hold_back_a_refresh() -> TestResult {
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let (auth, mut endpoint) = held_auth_on(store.clone(), browser.clone(), 0).await?;
    let login = logging_in(&auth);
    browser.has_opened().await?;
    store.save(&RefreshToken::new("rt-1"))?;

    let asked = asking(&auth, false);
    endpoint.next().await?.reply(Some(granted("at-1", "rt-1")));

    assert_eq!(timeout(LIMIT, asked).await??, Ok("at-1".to_owned()));
    assert!(!login.is_finished());
    login.abort();
    Ok(())
}

// -------------------------------------------------------------- logout

#[tokio::test]
async fn logout_removes_the_stored_and_in_memory_tokens() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    auth.login().await?;
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));

    auth.logout().await?;

    assert_eq!(stored(&store), None);
    assert_eq!(auth.access_token().await.err(), Some(TokenError::LoggedOut));
    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    // Logging out twice is harmless.
    auth.logout().await?;
    Ok(())
}

/// Logs out while a refresh is in flight, then ends that refresh with `reply`.
async fn logout_during_a_refresh(reply: Option<(u16, Value)>) -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let first = asking(&auth, false);
    endpoint.next().await?.reply(Some(granted("at-1", "rt-1")));
    timeout(LIMIT, first).await??.map_err(|e| e.to_string())?;
    let refresh = asking(&auth, true);
    let held = endpoint.next().await?;

    let logout = tokio::spawn({
        let auth = Arc::clone(&auth);
        async move { auth.logout().await }
    });
    // The access token goes at once, while the refresh is still unanswered.
    timeout(LIMIT, async {
        while auth.session_expires_in().is_some() {
            tokio::task::yield_now().await;
        }
    })
    .await?;
    assert!(!logout.is_finished());
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    let queued = asking(&auth, false);

    held.reply(reply);

    timeout(LIMIT, logout).await???;
    let _ = timeout(LIMIT, refresh).await??;
    assert_eq!(stored(&store), None);
    assert_eq!(auth.session_expires_in(), None);
    assert_eq!(timeout(LIMIT, queued).await??, Err(TokenError::LoggedOut));
    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn logout_during_a_refresh_that_succeeds_leaves_no_token() -> TestResult {
    logout_during_a_refresh(Some(granted("at-2", "rt-2"))).await
}

#[tokio::test]
async fn logout_during_a_refresh_that_fails_still_ends_logged_out() -> TestResult {
    logout_during_a_refresh(None).await
}

#[tokio::test]
async fn the_session_expiry_counts_down_from_the_token_lifetime_and_ends_on_logout() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    assert_eq!(auth.session_expires_in(), None);

    auth.login().await?;

    let remaining = auth.session_expires_in().ok_or("a session after login")?;
    assert!(
        remaining > Duration::from_secs(3500) && remaining <= Duration::from_secs(3600),
        "{remaining:?}"
    );
    auth.logout().await?;
    assert_eq!(auth.session_expires_in(), None);
    Ok(())
}

#[tokio::test]
async fn an_expired_access_token_reports_no_remaining_time() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 0)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    auth.login().await?;

    assert_eq!(auth.session_expires_in(), Some(Duration::ZERO));
    Ok(())
}

// -------------------------------------------------------------- cancel

/// A session over `store` on a fixed free port, whose browser says nothing.
fn silent_auth(
    server: &MockServer,
    store: &Arc<MemoryTokenStore>,
    port: u16,
) -> Result<(Arc<SpotifyAuth>, Arc<FakeBrowser>), Box<dyn std::error::Error>> {
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let config = AuthConfig {
        redirect_port: port,
        ..config_for(server)?
    };
    let store: Arc<dyn TokenStore> = store.clone();
    let auth = SpotifyAuth::new(config, ids(), store, browser.clone())?;
    Ok((Arc::new(auth), browser))
}

async fn cancelled(auth: &Arc<SpotifyAuth>) -> Result<(), tokio::time::error::Elapsed> {
    timeout(LIMIT, auth.cancel()).await
}

fn logging_in(auth: &Arc<SpotifyAuth>) -> Login {
    let auth = Arc::clone(auth);
    tokio::spawn(async move { auth.login().await })
}

#[tokio::test]
async fn cancel_while_waiting_stores_nothing_and_frees_the_port() -> TestResult {
    let server = MockServer::start().await;
    let store = Arc::new(MemoryTokenStore::new());
    let port = free_port()?;
    let (auth, browser) = silent_auth(&server, &store, port)?;
    let (login, _callback) = waiting_login(&auth, &browser).await?;

    cancelled(&auth).await?;

    assert!(is_free(port), "the listener is gone when cancel answers");
    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::Cancelled(LoginStep::Waiting))),
        "{result:?}"
    );
    assert_eq!(stored(&store), None);
    assert_eq!(token_requests(&server).await.len(), 0);
    Ok(())
}

#[tokio::test]
async fn cancel_while_finishing_stores_no_token() -> TestResult {
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::Approve);
    let port = free_port()?;
    let (auth, mut endpoint) = held_auth_on(store.clone(), browser, port).await?;
    let login = logging_in(&auth);
    let exchange = endpoint.next().await?;

    cancelled(&auth).await?;
    assert!(is_free(port), "the page is gone when cancel answers");
    exchange.reply(Some(granted("at-new", "rt-new")));

    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::Cancelled(LoginStep::Finishing))),
        "{result:?}"
    );
    assert_eq!(stored(&store), None);
    assert_eq!(auth.session_expires_in(), None);
    Ok(())
}

/// A store whose next save waits for the test, on the thread that saves.
struct SlowStore {
    inner: MemoryTokenStore,
    saving: mpsc::UnboundedSender<()>,
    go_on: Mutex<std::sync::mpsc::Receiver<()>>,
}

impl TokenStore for SlowStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        self.inner.load()
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        let _ = self.saving.send(());
        if let Ok(go_on) = self.go_on.lock() {
            let _ = go_on.recv_timeout(LIMIT);
        }
        self.inner.save(token)
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        self.inner.clear()
    }
}

/// The cancel comes first: the login has its tokens and waits for its turn to
/// save them, behind a refresh in flight.
async fn cancel_before_the_save() -> TestResult {
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let mut login = logging_in(&auth);
    let exchange = endpoint.next().await?;
    store.save(&RefreshToken::new("rt-old"))?;
    let asked = asking(&auth, true);
    let refresh = endpoint.next().await?;
    exchange.reply(Some(granted("at-new", "rt-new")));
    let early = timeout(Duration::from_millis(200), &mut login).await;
    assert!(early.is_err(), "the refresh holds the save back");

    cancelled(&auth).await?;
    refresh.reply(Some(granted("at-old", "rt-rotated")));

    let _ = timeout(LIMIT, asked).await??;
    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::Cancelled(LoginStep::Finishing))),
        "{result:?}"
    );
    assert_eq!(stored(&store).as_deref(), Some("rt-rotated"));
    assert_eq!(auth.access_token().await?.expose(), "at-old");
    Ok(())
}

/// The save comes first: the cancel arrives while the token is being written,
/// and there is nothing left to cancel.
async fn cancel_during_the_save() -> TestResult {
    let (saving, mut saved) = mpsc::unbounded_channel();
    let (go_on, waiting) = std::sync::mpsc::channel();
    let store = Arc::new(SlowStore {
        inner: MemoryTokenStore::new(),
        saving,
        go_on: Mutex::new(waiting),
    });
    let browser = FakeBrowser::new(Behaviour::Approve);
    let (auth, mut endpoint) = held_auth_on(store.clone(), browser, 0).await?;
    let login = logging_in(&auth);
    endpoint
        .next()
        .await?
        .reply(Some(granted("at-new", "rt-new")));
    timeout(LIMIT, saved.recv()).await?.ok_or("no save")?;

    let mut cancel = tokio::spawn({
        let auth = Arc::clone(&auth);
        async move { auth.cancel().await }
    });
    let early = timeout(Duration::from_millis(200), &mut cancel).await;
    assert!(early.is_err(), "cancel waits for the save to end");
    go_on.send(())?;

    timeout(LIMIT, cancel).await??;
    timeout(LIMIT, login).await???;
    assert_eq!(
        store.load()?.map(|token| token.expose().to_owned()),
        Some("rt-new".to_owned())
    );
    assert_eq!(auth.access_token().await?.expose(), "at-new");
    Ok(())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn cancel_against_a_save_in_both_orders() -> TestResult {
    cancel_before_the_save().await?;
    cancel_during_the_save().await
}

#[tokio::test]
async fn a_late_answer_of_a_cancelled_login_does_not_touch_the_next_one() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, browser) = silent_auth(&server, &store, free_port()?)?;
    let (_first, old) = waiting_login(&auth, &browser).await?;
    cancelled(&auth).await?;
    let (next, mut callback) = waiting_login(&auth, &browser).await?;
    let state = query_of(&callback)["state"].clone();
    callback
        .query_pairs_mut()
        .clear()
        .append_pair("code", "second-code")
        .append_pair("state", &state);

    reqwest::get(old).await?;
    reqwest::get(callback).await?;

    timeout(LIMIT, next).await???;
    let requests = token_requests(&server).await;
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0]["code"], "second-code");
    Ok(())
}

#[tokio::test]
async fn a_token_that_arrives_late_does_not_replace_the_next_login() -> TestResult {
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let first = logging_in(&auth);
    let late = endpoint.next().await?;
    cancelled(&auth).await?;
    let next = logging_in(&auth);
    endpoint.next().await?.reply(Some(granted("at-b", "rt-b")));
    timeout(LIMIT, next).await???;

    late.reply(Some(granted("at-a", "rt-a")));

    let result = timeout(LIMIT, first).await??;
    assert!(matches!(result, Err(AuthError::Cancelled(_))), "{result:?}");
    assert_eq!(stored(&store).as_deref(), Some("rt-b"));
    assert_eq!(auth.access_token().await?.expose(), "at-b");
    Ok(())
}

#[tokio::test]
async fn a_new_login_starts_right_after_a_cancel() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let port = free_port()?;
    let (auth, browser) = silent_auth(&server, &store, port)?;
    let (_first, _) = waiting_login(&auth, &browser).await?;

    cancelled(&auth).await?;
    let (next, callback) = waiting_login(&auth, &browser).await?;

    assert_eq!(callback.port(), Some(port), "the same port again");
    reqwest::get(callback).await?;
    timeout(LIMIT, next).await???;
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    Ok(())
}

#[tokio::test]
async fn cancel_with_nothing_under_way_does_nothing() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let port = free_port()?;
    let (auth, browser) = silent_auth(&server, &store, port)?;
    cancelled(&auth).await?;

    let (login, callback) = waiting_login(&auth, &browser).await?;
    reqwest::get(callback.clone()).await?;
    timeout(LIMIT, login).await???;
    cancelled(&auth).await?;

    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    assert_eq!(auth.access_token().await?.expose(), "at-1");
    assert!(!is_free(port), "the page of the login stays for a reload");
    reqwest::get(callback).await?.error_for_status()?;
    Ok(())
}

#[tokio::test]
async fn a_second_login_is_refused_and_starts_no_listener_or_browser() -> TestResult {
    let server = MockServer::start().await;
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, browser) = silent_auth(&server, &store, free_port()?)?;
    let (first, _) = waiting_login(&auth, &browser).await?;

    let second = auth.login().await;

    assert!(
        matches!(second, Err(AuthError::LoginInProgress)),
        "{second:?}"
    );
    assert_eq!(browser.opened().len(), 1);
    first.abort();
    Ok(())
}

// ------------------------------------------------- plugged into the client

#[tokio::test]
async fn the_http_client_refreshes_through_the_auth_provider_after_a_401() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/token"))
        .respond_with(token_response("at-1", None, 3600))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    mock_token(&server, token_response("at-2", None, 3600)).await;
    Mock::given(method("GET"))
        .and(path("/v1/me"))
        .and(header("authorization", "Bearer at-1"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/v1/me"))
        .and(header("authorization", "Bearer at-2"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": "listener"})))
        .mount(&server)
        .await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let auth = Arc::new(auth_with(
        &server,
        &store,
        &FakeBrowser::new(Behaviour::Approve),
    )?);
    let config = ClientConfig {
        base_url: Url::parse(&format!("{}/v1/", server.uri()))?,
        retry: common::fast_retries(),
        ..ClientConfig::default()
    };
    let http = SpotifyHttp::new(auth, config)?;

    let me: Value = http.get_json(ApiRequest::get("me")).await?;

    assert_eq!(me["id"], "listener");
    assert_eq!(token_requests(&server).await.len(), 2);
    Ok(())
}

#[test]
fn refresh_tokens_do_not_show_in_debug_output() {
    let token = RefreshToken::new("rt-top-secret");

    assert!(!format!("{token:?}").contains("rt-top-secret"));
}

// ------------------------------------------------------------------ log

const OTHER_PORT: &str =
    "INFO elepe_spotify::auth::loopback: port 8898 could not be used; using another";
const CHECK_OTHER: &str =
    "INFO elepe_spotify::auth::check: a Client ID was checked with Spotify outcome=\"other\"";
const FORGOTTEN: &str =
    "INFO elepe_spotify::auth: the Client ID changed; the stored login was forgotten";
const NO_LOGIN: &str = "INFO elepe_spotify::auth: no stored Spotify login";
const CLEARING: &str =
    "WARN elepe_spotify::auth: Spotify rejected the stored refresh token; clearing it";
const TRYING_NEWER: &str =
    "WARN elepe_spotify::auth: Spotify rejected an old refresh token; trying the newer one";
const KEEPING_NEWER: &str =
    "WARN elepe_spotify::auth: Spotify rejected an old refresh token; keeping the newer one";
const NONE_STORED: &str =
    "WARN elepe_spotify::auth: Spotify rejected the refresh token; none is stored now";
const NOT_SAVED: &str = "ERROR elepe_spotify::auth: the login could not be saved";
const NOT_CLEARED: &str = "ERROR elepe_spotify::auth: the stored login could not be cleared";

#[tokio::test]
async fn no_stored_login_is_written_once_until_a_login_is_stored_again() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    let (first, second) = tokio::join!(auth.status(), auth.status());
    assert_eq!(
        (first?, second?),
        (SessionStatus::LoggedOut, SessionStatus::LoggedOut)
    );
    assert_eq!(auth.access_token().await.err(), Some(TokenError::LoggedOut));
    assert_eq!(Log::shipped(), [NO_LOGIN]);

    auth.login().await?;
    auth.logout().await?;
    Log::listen();
    auth.status().await?;
    auth.status().await?;

    assert_eq!(Log::shipped(), [NO_LOGIN]);
    Ok(())
}

#[tokio::test]
async fn a_login_stored_by_someone_else_counts_as_stored_once_it_is_read() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    mock_token(&server, ResponseTemplate::new(503)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    auth.status().await?;
    store.save(&RefreshToken::new("rt-elsewhere"))?;
    let _ = auth.status().await;
    store.clear()?;
    Log::listen();

    auth.status().await?;

    assert_eq!(Log::shipped(), [NO_LOGIN]);
    Ok(())
}

#[tokio::test]
async fn login_and_logout_are_written_at_info() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    auth.login().await?;
    auth.logout().await?;

    assert_eq!(
        Log::shipped(),
        [
            CHECK_OTHER,
            NO_LOGIN,
            "INFO elepe_spotify::auth: login completed",
            "INFO elepe_spotify::auth: logged out",
        ]
    );
    Ok(())
}

#[tokio::test]
async fn a_rejected_refresh_that_clears_the_login_writes_a_line() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    mock_token(
        &server,
        ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"})),
    )
    .await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-revoked"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    let _ = auth.access_token().await;

    assert_eq!(Log::shipped(), [CLEARING]);
    Ok(())
}

#[tokio::test]
async fn a_rejected_refresh_that_keeps_a_newer_login_writes_a_line() -> TestResult {
    Log::listen();
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (_auth, _endpoint, asked, newer) = newer_token_tried(&store).await?;
    store.save(&RefreshToken::new("rt-c"))?;

    newer.reply(Some(rejected()));
    let _ = timeout(LIMIT, asked).await??;

    assert_eq!(Log::shipped(), [TRYING_NEWER, KEEPING_NEWER]);
    Ok(())
}

#[tokio::test]
async fn a_rejected_refresh_that_finds_the_store_empty_writes_a_line() -> TestResult {
    Log::listen();
    let store = Arc::new(MemoryTokenStore::with_token("rt-a"));
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let asked = asking(&auth, false);
    let old = endpoint.next().await?;
    store.clear()?;

    old.reply(Some(rejected()));
    let _ = timeout(LIMIT, asked).await??;

    assert_eq!(Log::shipped(), [NONE_STORED]);
    Ok(())
}

#[tokio::test]
async fn a_refresh_that_fails_for_another_reason_writes_its_code() -> TestResult {
    for (reply, code) in [
        (None, "Network"),
        (Some((429, json!({}))), "Network"),
        (Some((503, json!({}))), "Network"),
        (
            Some((400, json!({"error": "invalid_client"}))),
            "invalid_client",
        ),
        (
            Some((400, json!({"error": "rt-1 planted"}))),
            "provider_other",
        ),
        (Some((200, json!({"planted": "rt-1"}))), "Decode"),
    ] {
        Log::listen();
        let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
        let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
        let asked = asking(&auth, false);
        endpoint.next().await?.reply(reply);
        let _ = timeout(LIMIT, asked).await??;

        assert_eq!(
            Log::shipped(),
            [format!(
                "WARN elepe_spotify::auth: the login could not be refreshed code=\"{code}\""
            )]
        );
    }
    Ok(())
}

/// A credential store that can be told to refuse a save or a clear, with an
/// error whose text must not reach the log.
#[derive(Default)]
struct RefusingStore {
    inner: MemoryTokenStore,
    refuses: AtomicBool,
}

impl RefusingStore {
    fn refusal(&self) -> Result<(), TokenStoreError> {
        if self.refuses.load(Ordering::SeqCst) {
            return Err(TokenStoreError("planted refusal of rt-1".into()));
        }
        Ok(())
    }
}

impl TokenStore for RefusingStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        self.inner.load()
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        self.refusal()?;
        self.inner.save(token)
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        self.refusal()?;
        self.inner.clear()
    }
}

/// A session over a store that refuses from now on, holding `stored` if any,
/// with a token endpoint that always gives `answer`.
async fn refusing_auth(
    stored: Option<&str>,
    answer: ResponseTemplate,
) -> Result<(MockServer, SpotifyAuth), Box<dyn std::error::Error>> {
    let server = MockServer::start().await;
    mock_token(&server, answer).await;
    let store = Arc::new(RefusingStore::default());
    if let Some(token) = stored {
        store.save(&RefreshToken::new(token))?;
    }
    store.refuses.store(true, Ordering::SeqCst);
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = SpotifyAuth::new(config_for(&server)?, ids(), store, browser)?;
    Ok((server, auth))
}

fn is_store_error<T>(result: &Result<T, AuthError>) -> bool {
    matches!(result, Err(AuthError::Store(_)))
}

#[tokio::test]
async fn a_login_that_cannot_be_saved_writes_an_error_with_no_token() -> TestResult {
    Log::listen();
    let granted = token_response("at-1", Some("rt-1"), 3600);
    let (_server, auth) = refusing_auth(None, granted).await?;

    assert!(is_store_error(&auth.login().await));

    assert_eq!(Log::shipped(), [CHECK_OTHER, NO_LOGIN, NOT_SAVED]);
    Ok(())
}

#[tokio::test]
async fn a_rotated_token_that_cannot_be_saved_writes_an_error_with_no_token() -> TestResult {
    Log::listen();
    let rotated = token_response("at-2", Some("rt-2"), 3600);
    let (_server, auth) = refusing_auth(Some("rt-1"), rotated).await?;

    assert!(is_store_error(&auth.status().await));

    assert_eq!(Log::shipped(), [NOT_SAVED]);
    Ok(())
}

#[tokio::test]
async fn a_logout_that_cannot_clear_the_login_writes_an_error_with_no_token() -> TestResult {
    Log::listen();
    let unused = ResponseTemplate::new(503);
    let (_server, auth) = refusing_auth(Some("rt-1"), unused).await?;

    assert!(is_store_error(&auth.logout().await));

    assert_eq!(Log::shipped(), [NOT_CLEARED]);
    Ok(())
}

#[tokio::test]
async fn a_rejected_token_that_cannot_be_cleared_writes_an_error_with_no_token() -> TestResult {
    Log::listen();
    let invalid = ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"}));
    let (_server, auth) = refusing_auth(Some("rt-1"), invalid).await?;

    assert!(is_store_error(&auth.status().await));

    assert_eq!(Log::shipped(), [CLEARING, NOT_CLEARED]);
    Ok(())
}

// ------------------------------------------- where the session stands

fn told(auth: &SpotifyAuth) -> SessionReport {
    *auth.changes().borrow()
}

fn report(revision: u64, session: SessionState) -> SessionReport {
    SessionReport {
        revision,
        session,
        login: None,
    }
}

const ENDED: SessionState = SessionState::LoggedOut { ended: true };
const OUT: SessionState = SessionState::LoggedOut { ended: false };

#[tokio::test]
async fn refreshed_tokens_mean_logged_in_and_the_revision_grows_only_on_a_change() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    assert_eq!(told(&auth), report(0, SessionState::Unchecked));

    auth.status().await?;
    auth.status().await?;
    auth.refresh().await?;

    assert_eq!(told(&auth), report(1, SessionState::LoggedIn));
    assert_eq!(token_requests(&server).await.len(), 2);
    Ok(())
}

#[tokio::test]
async fn a_login_tells_its_steps_and_then_logged_in_in_one_change() -> TestResult {
    let server = MockServer::start().await;
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
    let mut changes = auth.changes();
    let login = logging_in(&auth);

    let exchange = endpoint.next().await?;
    let finishing = *changes.borrow_and_update();
    assert_eq!(finishing.login, Some(LoginStep::Finishing));
    let steps = "checking, trying, nothing stored, waiting, then finishing";
    assert_eq!(finishing.revision, 5, "{steps}");
    exchange.reply(Some(granted("at-1", "rt-1")));
    timeout(LIMIT, login).await???;

    assert_eq!(*changes.borrow(), report(6, SessionState::LoggedIn));
    drop(server);
    Ok(())
}

#[tokio::test]
async fn a_cancelled_login_leaves_no_step_behind() -> TestResult {
    let server = MockServer::start().await;
    let store = Arc::new(MemoryTokenStore::new());
    let (auth, browser) = silent_auth(&server, &store, 0)?;
    let (login, _callback) = waiting_login(&auth, &browser).await?;
    assert_eq!(told(&auth).login, Some(LoginStep::Waiting));

    cancelled(&auth).await?;
    let _ = timeout(LIMIT, login).await??;

    assert_eq!(told(&auth), report(5, OUT));
    Ok(())
}

#[tokio::test]
async fn a_rejection_found_twice_publishes_one_change_that_has_ended() -> TestResult {
    let server = MockServer::start().await;
    mock_token(
        &server,
        ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"})),
    )
    .await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-revoked"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    let (first, second) = tokio::join!(auth.access_token(), auth.access_token());
    // Nothing is stored by now, which must not overwrite that the login ended.
    auth.status().await?;

    assert_eq!(first.err(), Some(TokenError::LoggedOut));
    assert_eq!(second.err(), Some(TokenError::LoggedOut));
    assert_eq!(told(&auth), report(1, ENDED));
    Ok(())
}

#[tokio::test]
async fn nothing_stored_is_logged_out_but_not_ended() -> TestResult {
    let server = MockServer::start().await;
    let store = Arc::new(MemoryTokenStore::new());
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    auth.status().await?;
    auth.status().await?;

    assert_eq!(told(&auth), report(1, OUT));
    Ok(())
}

#[tokio::test]
async fn logging_out_by_hand_is_not_an_ended_login() -> TestResult {
    let server = MockServer::start().await;
    mock_token(
        &server,
        ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"})),
    )
    .await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-revoked"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;
    auth.status().await?;

    auth.logout().await?;

    assert_eq!(told(&auth), report(2, OUT));
    Ok(())
}

#[tokio::test]
async fn an_unknown_client_id_on_refresh_keeps_the_stored_token() -> TestResult {
    let server = MockServer::start().await;
    mock_token(
        &server,
        ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_client"})),
    )
    .await;
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let auth = auth_with(&server, &store, &FakeBrowser::new(Behaviour::Approve))?;

    assert!(auth.status().await.is_err());

    assert_eq!(told(&auth), report(1, SessionState::ClientIdUnknown));
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    Ok(())
}

/// A credential store that cannot be read.
struct UnreadableStore;

impl TokenStore for UnreadableStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        Err(TokenStoreError("locked".into()))
    }

    fn save(&self, _token: &RefreshToken) -> Result<(), TokenStoreError> {
        Ok(())
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        Ok(())
    }
}

#[tokio::test]
async fn a_login_that_is_only_unreachable_changes_nothing() -> TestResult {
    for failure in [None, Some((429, json!({}))), Some((503, json!({})))] {
        let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
        let (auth, mut endpoint) = held_auth(&store, Behaviour::Approve).await?;
        let asked = asking(&auth, false);
        endpoint.next().await?.reply(failure.clone());
        let _ = timeout(LIMIT, asked).await??;

        assert_eq!(
            told(&auth),
            report(0, SessionState::Unchecked),
            "{failure:?}"
        );
    }
    let server = MockServer::start().await;
    let auth = SpotifyAuth::new(
        config_for(&server)?,
        ids(),
        Arc::new(UnreadableStore),
        FakeBrowser::new(Behaviour::Approve),
    )?;
    assert!(auth.status().await.is_err());
    assert_eq!(told(&auth), report(0, SessionState::Unchecked));
    Ok(())
}

#[tokio::test]
async fn without_a_client_id_the_session_says_so_and_stays_so() -> TestResult {
    let server = MockServer::start().await;
    let auth = SpotifyAuth::new(
        config_for(&server)?,
        ClientIds::default(),
        Arc::new(MemoryTokenStore::new()),
        FakeBrowser::new(Behaviour::Approve),
    )?;

    auth.status().await?;
    auth.logout().await?;

    assert_eq!(told(&auth), report(0, SessionState::NoClientId));
    Ok(())
}

// ------------------------------------------------------- the client ID

const FIRST_ID: &str = "0123456789abcdef0123456789abcdef";
const SECOND_ID: &str = "fedcba9876543210fedcba9876543210";

#[tokio::test]
async fn a_client_id_set_while_running_is_used_by_the_next_login_and_refresh() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::Approve);
    let holder = ClientIds::default();
    let auth = SpotifyAuth::new(config_for(&server)?, holder.clone(), store, browser.clone())?;
    let refused = auth.login().await;
    assert!(
        matches!(refused, Err(AuthError::MissingClientId)),
        "{refused:?}"
    );

    holder.set(Some(ClientId::parse(FIRST_ID)?));
    auth.login().await?;
    holder.set(Some(ClientId::parse(SECOND_ID)?));
    auth.refresh().await?;

    let authorize = query_of(browser.opened().first().ok_or("nothing was opened")?);
    assert_eq!(authorize["client_id"], FIRST_ID);
    let requests = token_requests(&server).await;
    let sent: Vec<_> = requests
        .iter()
        .map(|form| form["client_id"].as_str())
        .collect();
    assert_eq!(sent, [FIRST_ID, SECOND_ID]);
    Ok(())
}

/// A credential store that counts what is asked of it.
#[derive(Default)]
struct CountingStore {
    inner: MemoryTokenStore,
    asked: AtomicUsize,
}

impl TokenStore for CountingStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        self.inner.load()
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        self.inner.save(token)
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        self.inner.clear()
    }
}

#[tokio::test]
async fn with_no_client_id_the_stored_login_is_not_read_used_or_cleared() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", None, 3600)).await;
    let store = Arc::new(CountingStore::default());
    store.inner.save(&RefreshToken::new("rt-kept"))?;
    let browser = FakeBrowser::new(Behaviour::Approve);
    let config = config_for(&server)?;
    let auth = SpotifyAuth::new(config, ClientIds::default(), store.clone(), browser.clone())?;

    let status = auth.status().await?;
    let token = auth.access_token().await.err();
    let refreshed = auth.refresh().await.err();
    let login = auth.login().await;

    assert_eq!(status, SessionStatus::LoggedOut);
    assert!(
        matches!(token, Some(TokenError::Unavailable(_))),
        "{token:?}"
    );
    assert!(
        matches!(refreshed, Some(TokenError::Unavailable(_))),
        "{refreshed:?}"
    );
    assert!(
        matches!(login, Err(AuthError::MissingClientId)),
        "{login:?}"
    );
    assert_eq!(store.asked.load(Ordering::SeqCst), 0);
    assert_eq!(stored(&store.inner).as_deref(), Some("rt-kept"));
    assert_eq!(token_requests(&server).await.len(), 0);
    assert_eq!(browser.opened().len(), 0);
    assert_eq!(told(&auth), report(0, SessionState::NoClientId));
    Ok(())
}

// ------------------------------------------------------- the order of a change

/// The Client ID file, which notes each save.
#[derive(Default)]
struct FakeFile {
    held: Mutex<Option<ClientId>>,
    saves: AtomicUsize,
    refuses: AtomicBool,
    journal: Journal,
}

impl ClientIdFile for FakeFile {
    fn save(&self, id: &ClientId) -> std::io::Result<Option<ClientId>> {
        if self.refuses.load(Ordering::SeqCst) {
            return Err(std::io::ErrorKind::PermissionDenied.into());
        }
        note(&self.journal, "save");
        self.saves.fetch_add(1, Ordering::SeqCst);
        let mut held = self
            .held
            .lock()
            .map_err(|_| std::io::Error::other("poisoned"))?;
        Ok(held.replace(id.clone()))
    }
}

/// A token store that notes each clear and can refuse it.
struct NotingStore {
    inner: MemoryTokenStore,
    journal: Journal,
    refuses_to_clear: AtomicBool,
}

impl TokenStore for NotingStore {
    fn load(&self) -> Result<Option<RefreshToken>, TokenStoreError> {
        self.inner.load()
    }

    fn save(&self, token: &RefreshToken) -> Result<(), TokenStoreError> {
        self.inner.save(token)
    }

    fn clear(&self) -> Result<(), TokenStoreError> {
        if self.refuses_to_clear.load(Ordering::SeqCst) {
            return Err(TokenStoreError("locked".into()));
        }
        note(&self.journal, "clear");
        self.inner.clear()
    }
}

/// A session with `saved` in its file and `token` in its store.
struct Change {
    server: MockServer,
    journal: Journal,
    file: Arc<FakeFile>,
    store: Arc<NotingStore>,
    browser: Arc<FakeBrowser>,
    ids: ClientIds,
    auth: Arc<SpotifyAuth>,
}

async fn change(
    saved: Option<&str>,
    token: Option<&str>,
    behaviour: Behaviour,
) -> Result<Change, Box<dyn std::error::Error>> {
    let server = MockServer::start().await;
    mock_check(&server, refused("invalid_grant")).await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let journal = Journal::default();
    let saved = saved.map(ClientId::parse).transpose()?;
    let file = Arc::new(FakeFile {
        held: Mutex::new(saved.clone()),
        journal: journal.clone(),
        ..FakeFile::default()
    });
    let store = Arc::new(NotingStore {
        inner: token.map_or_else(MemoryTokenStore::new, MemoryTokenStore::with_token),
        journal: journal.clone(),
        refuses_to_clear: AtomicBool::new(false),
    });
    let browser = Arc::new(FakeBrowser {
        journal: journal.clone(),
        behaviour,
        opened: Mutex::new(Vec::new()),
        opening: Notify::new(),
    });
    let ids = ClientIds::new(saved);
    let auth = SpotifyAuth::new(
        config_for(&server)?,
        ids.clone(),
        store.clone(),
        browser.clone(),
    )?
    .with_client_id_file(file.clone());
    Ok(Change {
        server,
        journal,
        file,
        store,
        browser,
        ids,
        auth: Arc::new(auth),
    })
}

impl Change {
    fn happened(&self) -> Vec<&'static str> {
        self.journal
            .lock()
            .map(|journal| journal.clone())
            .unwrap_or_default()
    }

    fn saved(&self) -> Option<String> {
        let held = self.file.held.lock().ok()?;
        held.as_ref().map(|id| id.as_str().to_owned())
    }

    fn in_force(&self) -> Option<String> {
        self.ids.current().map(|id| id.as_str().to_owned())
    }

    fn login(&self) -> Option<String> {
        stored(&self.store.inner)
    }
}

#[tokio::test]
async fn a_text_without_the_shape_sends_and_saves_nothing() -> TestResult {
    for (text, empty) in [
        ("", true),
        (" \r\n ", true),
        (&FIRST_ID[..31], false),
        // A long paste is refused whole: its first 32 are not checked.
        (&format!("{FIRST_ID}01234567"), false),
    ] {
        let made = change(None, Some("rt-kept"), Behaviour::Approve).await?;

        let result = made.auth.login_with(text).await;

        match result {
            Err(AuthError::ClientIdEmpty) => assert!(empty, "{text:?}"),
            Err(AuthError::ClientIdShape) => assert!(!empty, "{text:?}"),
            other => return Err(format!("{text:?}: {other:?}").into()),
        }
        assert_eq!(forms(&made.server).await.len(), 0, "{text:?}");
        assert_eq!(made.happened(), Vec::<&str>::new(), "{text:?}");
        assert_eq!(made.login().as_deref(), Some("rt-kept"));
    }
    Ok(())
}

#[tokio::test]
async fn an_accepted_text_is_trimmed_checked_saved_and_used() -> TestResult {
    let made = change(None, None, Behaviour::Approve).await?;

    made.auth.login_with(&format!("  {FIRST_ID}\r\n")).await?;

    let sent = checks(&made.server).await;
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0]["client_id"], FIRST_ID);
    assert_eq!(token_requests(&made.server).await[0]["client_id"], FIRST_ID);
    assert_eq!(made.saved().as_deref(), Some(FIRST_ID));
    assert_eq!(made.in_force().as_deref(), Some(FIRST_ID));
    assert_eq!(made.happened(), ["save", "open"]);
    assert_eq!(made.login().as_deref(), Some("rt-1"));
    Ok(())
}

#[tokio::test]
async fn a_refused_check_changes_nothing() -> TestResult {
    for (answer, unknown) in [
        (refused("invalid_client"), true),
        (
            ResponseTemplate::new(200).set_delay(Duration::from_secs(20)),
            false,
        ),
    ] {
        let made = change(Some(FIRST_ID), Some("rt-kept"), Behaviour::Approve).await?;
        made.server.reset().await;
        mock_check(&made.server, answer).await;
        if !unknown {
            // The 15 seconds of the request pass at once.
            tokio::time::pause();
        }

        let result = made.auth.login_with(SECOND_ID).await;

        if !unknown {
            tokio::time::resume();
        }
        match result {
            Err(AuthError::ClientIdUnknown) => assert!(unknown),
            Err(AuthError::Network(_)) => assert!(!unknown),
            other => return Err(format!("{other:?}").into()),
        }
        assert_eq!(made.happened(), Vec::<&str>::new());
        assert_eq!(made.saved().as_deref(), Some(FIRST_ID));
        assert_eq!(made.in_force().as_deref(), Some(FIRST_ID));
        assert_eq!(made.login().as_deref(), Some("rt-kept"));
        // It says nothing about the ID in force.
        assert_eq!(told(&made.auth).session, SessionState::Unchecked);
    }
    Ok(())
}

#[tokio::test]
async fn an_answer_nobody_expects_saves_and_goes_on() -> TestResult {
    let made = change(None, None, Behaviour::Approve).await?;
    made.server.reset().await;
    mock_check(&made.server, ResponseTemplate::new(503)).await;
    mock_token(&made.server, token_response("at-1", Some("rt-1"), 3600)).await;

    made.auth.login_with(FIRST_ID).await?;

    assert_eq!(made.happened(), ["save", "open"]);
    Ok(())
}

#[tokio::test]
async fn one_press_sends_one_check_and_with_no_text_saves_nothing() -> TestResult {
    let made = change(Some(FIRST_ID), None, Behaviour::Deny).await?;

    let _ = made.auth.login().await;

    assert_eq!(checks(&made.server).await.len(), 1);
    assert_eq!(made.happened(), ["open"]);

    let _ = made.auth.login_with(FIRST_ID).await;

    assert_eq!(checks(&made.server).await.len(), 2, "also for the saved ID");
    Ok(())
}

#[tokio::test]
async fn a_different_saved_id_forgets_the_login_before_the_browser_opens() -> TestResult {
    Log::listen();
    let made = change(Some(FIRST_ID), Some("rt-old"), Behaviour::Deny).await?;

    let result = made.auth.login_with(SECOND_ID).await;

    assert!(matches!(result, Err(AuthError::Denied)), "{result:?}");
    assert_eq!(made.happened(), ["save", "clear", "open"]);
    assert_eq!(made.login(), None);
    assert_eq!(made.auth.session_expires_in(), None);
    assert_eq!(made.in_force().as_deref(), Some(SECOND_ID));
    assert!(
        Log::shipped().contains(&FORGOTTEN.to_owned()),
        "{:?}",
        Log::shipped()
    );
    Ok(())
}

#[tokio::test]
async fn the_same_id_and_the_first_save_keep_the_stored_login() -> TestResult {
    for saved in [Some(FIRST_ID), None] {
        let made = change(saved, Some("rt-kept"), Behaviour::Deny).await?;
        made.server.reset().await;
        mock_check(&made.server, refused("invalid_grant")).await;
        mock_token(&made.server, token_response("at-1", None, 3600)).await;

        made.auth.login_with(FIRST_ID).await?;

        assert!(!made.happened().contains(&"open"), "{saved:?}");
        assert_eq!(made.saved().as_deref(), Some(FIRST_ID), "{saved:?}");
        assert_eq!(made.login().as_deref(), Some("rt-kept"), "{saved:?}");
        assert!(!made.happened().contains(&"clear"), "{saved:?}");
    }
    Ok(())
}

/// A copy of 1.0.0 took its Client ID from the variable and has no file. The
/// login it kept is untouched until the same ID is entered, and then works.
#[tokio::test]
async fn an_update_with_no_file_keeps_the_login_until_the_id_is_entered() -> TestResult {
    let made = change(None, Some("rt-kept"), Behaviour::Deny).await?;
    made.server.reset().await;
    mock_check(&made.server, refused("invalid_grant")).await;
    mock_token(&made.server, token_response("at-1", None, 3600)).await;

    let status = made.auth.status().await?;
    let waiting = made.auth.login().await;

    assert_eq!(status, SessionStatus::LoggedOut);
    assert!(
        matches!(waiting, Err(AuthError::MissingClientId)),
        "{waiting:?}"
    );
    assert_eq!(made.happened(), Vec::<&str>::new());
    assert_eq!(made.login().as_deref(), Some("rt-kept"));

    made.auth.login_with(FIRST_ID).await?;

    assert_eq!(made.happened(), ["save"]);
    assert_eq!(made.login().as_deref(), Some("rt-kept"));
    assert_eq!(made.auth.status().await?, SessionStatus::LoggedIn);
    Ok(())
}

#[tokio::test]
async fn a_failed_save_stops_with_the_login_unchanged_and_no_browser() -> TestResult {
    let made = change(Some(FIRST_ID), Some("rt-kept"), Behaviour::Approve).await?;
    made.file.refuses.store(true, Ordering::SeqCst);

    let result = made.auth.login_with(SECOND_ID).await;

    assert!(
        matches!(result, Err(AuthError::ClientIdNotSaved)),
        "{result:?}"
    );
    assert_eq!(made.happened(), Vec::<&str>::new());
    assert_eq!(made.in_force().as_deref(), Some(FIRST_ID));
    assert_eq!(made.login().as_deref(), Some("rt-kept"));
    Ok(())
}

#[tokio::test]
async fn a_failed_clear_leaves_the_new_id_and_the_old_login() -> TestResult {
    let made = change(Some(FIRST_ID), Some("rt-old"), Behaviour::Approve).await?;
    made.store.refuses_to_clear.store(true, Ordering::SeqCst);

    let result = made.auth.login_with(SECOND_ID).await;

    assert!(is_store_error(&result), "{result:?}");
    assert_eq!(made.happened(), ["save"]);
    assert_eq!(made.saved().as_deref(), Some(SECOND_ID));
    assert_eq!(made.in_force().as_deref(), Some(SECOND_ID));
    assert_eq!(made.login().as_deref(), Some("rt-old"));
    Ok(())
}

#[tokio::test]
async fn the_step_that_counts_leaves_a_session_that_can_connect() -> TestResult {
    for unknown in [false, true] {
        let made = change(None, None, Behaviour::DoNothing).await?;
        if unknown {
            made.ids.set(Some(ClientId::parse(FIRST_ID)?));
            made.server.reset().await;
            mock_check(&made.server, refused("invalid_client")).await;
            let _ = made.auth.login().await;
            assert_eq!(told(&made.auth).session, SessionState::ClientIdUnknown);
            made.server.reset().await;
            mock_check(&made.server, refused("invalid_grant")).await;
        }
        let login = tokio::spawn({
            let auth = Arc::clone(&made.auth);
            async move { auth.login_with(FIRST_ID).await }
        });
        made.browser.has_opened().await?;

        assert_eq!(told(&made.auth).session, OUT, "unknown: {unknown}");
        cancelled(&made.auth).await?;
        let _ = timeout(LIMIT, login).await??;
    }
    Ok(())
}

#[tokio::test]
async fn cancel_while_checking_saves_nothing() -> TestResult {
    let made = change(Some(FIRST_ID), Some("rt-kept"), Behaviour::Approve).await?;
    made.server.reset().await;
    mock_check(&made.server, refused("invalid_grant").set_delay(LIMIT)).await;
    let login = tokio::spawn({
        let auth = Arc::clone(&made.auth);
        async move { auth.login_with(SECOND_ID).await }
    });
    timeout(LIMIT, async {
        while checks(&made.server).await.is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await?;

    cancelled(&made.auth).await?;

    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::Cancelled(LoginStep::Checking))),
        "{result:?}"
    );
    assert_eq!(made.happened(), Vec::<&str>::new());
    assert_eq!(made.in_force().as_deref(), Some(FIRST_ID));
    assert_eq!(made.login().as_deref(), Some("rt-kept"));
    Ok(())
}

/// A press that changes the ID while a refresh of the stored login is in
/// flight, which then ends with `answer`.
async fn change_during_a_refresh(
    answer: Option<(u16, Value)>,
) -> Result<(Result<(), AuthError>, Vec<&'static str>, Option<String>), Box<dyn std::error::Error>>
{
    let journal = Journal::default();
    let file = Arc::new(FakeFile {
        held: Mutex::new(Some(ClientId::parse(FIRST_ID)?)),
        journal: journal.clone(),
        ..FakeFile::default()
    });
    let store = Arc::new(MemoryTokenStore::with_token("rt-old"));
    let browser = FakeBrowser::new(Behaviour::Deny);
    let (auth, mut endpoint) = held_session(
        store.clone(),
        browser,
        0,
        ClientIds::new(Some(ClientId::parse(FIRST_ID)?)),
    )
    .await?;
    let auth = Arc::new(auth.with_client_id_file(file));
    let asked = asking(&auth, true);
    let refresh = endpoint.next().await?;
    let mut login = tokio::spawn({
        let auth = Arc::clone(&auth);
        async move { auth.login_with(SECOND_ID).await }
    });
    let early = timeout(Duration::from_millis(200), &mut login).await;
    assert!(early.is_err(), "the change waits for the refresh");
    assert!(journal.lock().is_ok_and(|done| done.is_empty()));

    refresh.reply(answer);

    let _ = timeout(LIMIT, asked).await??;
    let result = timeout(LIMIT, login).await??;
    let happened = journal.lock().map(|done| done.clone()).unwrap_or_default();
    Ok((result, happened, stored(&store)))
}

#[tokio::test]
async fn a_change_waits_for_a_refresh_and_forgets_what_it_stored() -> TestResult {
    let (result, happened, login) = change_during_a_refresh(None).await?;

    assert!(matches!(result, Err(AuthError::Denied)), "{result:?}");
    assert_eq!(happened, ["save"]);
    assert_eq!(login, None);
    Ok(())
}

#[tokio::test]
async fn a_session_that_connected_meanwhile_is_answered_and_nothing_is_saved() -> TestResult {
    let (result, happened, login) =
        change_during_a_refresh(Some(granted("at-old", "rt-rotated"))).await?;

    assert!(result.is_ok(), "{result:?}");
    assert_eq!(happened, Vec::<&str>::new());
    assert_eq!(login.as_deref(), Some("rt-rotated"));
    Ok(())
}

#[tokio::test]
async fn logging_out_keeps_the_client_id() -> TestResult {
    let made = change(None, None, Behaviour::Approve).await?;
    made.auth.login_with(FIRST_ID).await?;

    made.auth.logout().await?;

    assert_eq!(made.saved().as_deref(), Some(FIRST_ID));
    assert_eq!(made.in_force().as_deref(), Some(FIRST_ID));
    assert_eq!(made.file.saves.load(Ordering::SeqCst), 1);
    Ok(())
}

// ------------------------------------------------------- the stored login

/// A login of `token` that reached the try of the stored login, whose request
/// is returned unanswered.
async fn trying(
    store: Arc<dyn TokenStore>,
) -> Result<
    (
        Arc<SpotifyAuth>,
        Arc<FakeBrowser>,
        HeldEndpoint,
        Login,
        Held,
    ),
    Box<dyn std::error::Error>,
> {
    let browser = FakeBrowser::new(Behaviour::DoNothing);
    let (auth, mut endpoint) = held_auth_on(store, browser.clone(), 0).await?;
    let login = logging_in(&auth);
    let tried = endpoint.next().await?;
    Ok((auth, browser, endpoint, login, tried))
}

#[tokio::test]
async fn a_stored_login_that_works_connects_with_no_browser() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let (auth, browser, mut endpoint, login, tried) = trying(store.clone()).await?;
    assert_eq!(tried.form["grant_type"], "refresh_token");
    assert_eq!(tried.form["refresh_token"], "rt-1");
    assert_eq!(told(&auth).login, Some(LoginStep::Trying));

    tried.reply(Some(granted("at-1", "rt-2")));

    timeout(LIMIT, login).await???;
    assert_eq!(browser.opened().len(), 0);
    assert_eq!(stored(&store).as_deref(), Some("rt-2"));
    assert_eq!(told(&auth).session, SessionState::LoggedIn);
    assert_eq!(told(&auth).login, None);
    assert_eq!(auth.access_token().await?.expose(), "at-1");
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_rejected_stored_login_is_cleared_and_the_browser_opens() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-revoked"));
    let (auth, browser, mut endpoint, login, tried) = trying(store.clone()).await?;

    tried.reply(Some(rejected()));
    browser.has_opened().await?;

    assert_eq!(stored(&store), None);
    // It may be the login of another app, not one that lasted six months.
    assert_eq!(told(&auth).session, OUT);
    assert_eq!(told(&auth).login, Some(LoginStep::Waiting));
    assert!(endpoint.is_quiet());
    cancelled(&auth).await?;
    let _ = timeout(LIMIT, login).await??;
    Ok(())
}

#[tokio::test]
async fn a_try_that_cannot_reach_spotify_keeps_the_login_and_opens_nothing() -> TestResult {
    let busy = (429, json!({"error": "invalid_grant"}));
    for failure in [
        None,
        Some(busy),
        Some((429, json!({}))),
        Some((503, json!({}))),
    ] {
        let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
        let (auth, browser, _endpoint, login, tried) = trying(store.clone()).await?;

        tried.reply(failure.clone());

        let result = timeout(LIMIT, login).await??;
        assert!(
            matches!(result, Err(AuthError::Network(_))),
            "{failure:?}: {result:?}"
        );
        assert_eq!(browser.opened().len(), 0, "{failure:?}");
        assert_eq!(stored(&store).as_deref(), Some("rt-1"), "{failure:?}");
        assert_eq!(auth.session_expires_in(), None);
    }
    Ok(())
}

#[tokio::test]
async fn a_try_answered_with_invalid_client_keeps_the_login() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let (auth, browser, _endpoint, login, tried) = trying(store.clone()).await?;

    tried.reply(Some((400, json!({"error": "invalid_client"}))));

    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::ClientIdUnknown)),
        "{result:?}"
    );
    assert_eq!(browser.opened().len(), 0);
    assert_eq!(stored(&store).as_deref(), Some("rt-1"));
    assert_eq!(told(&auth).session, SessionState::ClientIdUnknown);
    Ok(())
}

#[tokio::test]
async fn a_try_that_the_credential_store_fails_is_its_error() -> TestResult {
    let server = MockServer::start().await;
    mock_check(&server, refused("invalid_grant")).await;
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = SpotifyAuth::new(
        config_for(&server)?,
        ids(),
        Arc::new(UnreadableStore),
        browser.clone(),
    )?;

    let result = auth.login().await;

    assert!(is_store_error(&result), "{result:?}");
    assert_eq!(browser.opened().len(), 0);
    Ok(())
}

#[tokio::test]
async fn a_failed_clear_is_healed_by_the_next_press() -> TestResult {
    let made = change(Some(FIRST_ID), Some("rt-old"), Behaviour::Deny).await?;
    made.store.refuses_to_clear.store(true, Ordering::SeqCst);
    let _ = made.auth.login_with(SECOND_ID).await;
    made.store.refuses_to_clear.store(false, Ordering::SeqCst);
    made.server.reset().await;
    mock_check(&made.server, refused("invalid_grant")).await;
    mock_token(&made.server, refused("invalid_grant")).await;

    let result = made.auth.login_with(SECOND_ID).await;

    // Spotify rejected the old login, so the browser opened.
    assert!(matches!(result, Err(AuthError::Denied)), "{result:?}");
    assert_eq!(made.login(), None);
    assert!(made.happened().ends_with(&["clear", "open"]));
    Ok(())
}

#[tokio::test]
async fn cancel_while_trying_still_stores_the_replacement() -> TestResult {
    let store = Arc::new(CountingStore::default());
    store.inner.save(&RefreshToken::new("rt-1"))?;
    let (auth, browser, mut endpoint, login, tried) = trying(store.clone()).await?;

    // It answers while Spotify has not.
    cancelled(&auth).await?;
    let result = timeout(LIMIT, login).await??;
    assert!(
        matches!(result, Err(AuthError::Cancelled(LoginStep::Trying))),
        "{result:?}"
    );
    let cancelled_report = told(&auth);
    assert_eq!(cancelled_report, report(cancelled_report.revision, OUT));
    let asked = store.asked.load(Ordering::SeqCst);
    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    assert_eq!(auth.access_token().await.err(), Some(TokenError::LoggedOut));
    assert_eq!(store.asked.load(Ordering::SeqCst), asked, "not even read");

    // The late answer: the task still holds the gate until it has stored it.
    let next = logging_in(&auth);
    tried.reply(Some(granted("at-late", "rt-2")));
    let second_try = endpoint.next().await?;

    assert_eq!(second_try.form["refresh_token"], "rt-2");
    assert_eq!(told(&auth).session, OUT, "the late task announced nothing");
    assert_eq!(auth.session_expires_in(), None);
    second_try.reply(Some(granted("at-3", "rt-3")));
    timeout(LIMIT, next).await???;
    assert_eq!(auth.status().await?, SessionStatus::LoggedIn);
    assert_eq!(browser.opened().len(), 0);
    Ok(())
}

#[tokio::test]
async fn a_cancelled_try_stays_not_connected_and_announces_nothing() -> TestResult {
    for answer in [granted("at-late", "rt-2"), rejected()] {
        let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
        let (auth, browser, _endpoint, _login, tried) = trying(store.clone()).await?;
        cancelled(&auth).await?;
        let revision = told(&auth).revision;
        let kept = answer.0 == 200;

        tried.reply(Some(answer));

        let expected = kept.then(|| "rt-2".to_owned());
        timeout(LIMIT, async {
            while stored(&store) != expected {
                tokio::task::yield_now().await;
            }
        })
        .await?;
        assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
        assert_eq!(auth.session_expires_in(), None);
        assert_eq!(told(&auth).revision, revision, "kept: {kept}");
        assert_eq!(browser.opened().len(), 0);
    }
    Ok(())
}

#[tokio::test]
async fn a_second_login_is_refused_while_the_stored_login_is_tried() -> TestResult {
    let store = Arc::new(MemoryTokenStore::with_token("rt-1"));
    let (auth, _browser, mut endpoint, login, tried) = trying(store).await?;

    let second = auth.login().await;

    assert!(
        matches!(second, Err(AuthError::LoginInProgress)),
        "{second:?}"
    );
    tried.reply(Some(granted("at-1", "rt-1")));
    timeout(LIMIT, login).await???;
    assert!(endpoint.is_quiet());
    Ok(())
}

#[tokio::test]
async fn a_second_login_is_refused_while_the_client_id_is_checked() -> TestResult {
    let made = change(Some(FIRST_ID), None, Behaviour::Approve).await?;
    made.server.reset().await;
    mock_check(&made.server, refused("invalid_grant").set_delay(LIMIT)).await;
    let first = tokio::spawn({
        let auth = Arc::clone(&made.auth);
        async move { auth.login().await }
    });
    timeout(LIMIT, async {
        while checks(&made.server).await.is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await?;

    let second = made.auth.login().await;

    assert!(
        matches!(second, Err(AuthError::LoginInProgress)),
        "{second:?}"
    );
    assert_eq!(checks(&made.server).await.len(), 1);
    first.abort();
    Ok(())
}
