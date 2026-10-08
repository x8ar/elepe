//! Contract tests for the PKCE login, refresh and logout flows.
//!
//! The Spotify accounts service is a `wiremock` server and the loopback
//! listener is real: a fake browser reads the authorize URL it is asked to
//! open and calls the redirect URI the way a browser would.

mod common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use common::TestResult;
use elepe_core::ports::SessionStatus;
use elepe_spotify::auth::{
    AuthConfig, AuthError, BrowserError, BrowserOpener, MemoryTokenStore, RefreshToken,
    SpotifyAuth, TokenStore,
};
use elepe_spotify::http::{AccessTokenProvider, ApiRequest, ClientConfig, SpotifyHttp, TokenError};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use url::Url;
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

/// What the fake browser does when asked to open the authorize URL.
#[derive(Clone, Copy)]
enum Behaviour {
    Approve,
    ReturnWrongState,
    Deny,
    DoNothing,
}

struct FakeBrowser {
    behaviour: Behaviour,
    opened: Mutex<Vec<Url>>,
}

impl FakeBrowser {
    fn new(behaviour: Behaviour) -> Arc<Self> {
        Arc::new(Self {
            behaviour,
            opened: Mutex::new(Vec::new()),
        })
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
        if let Ok(mut opened) = self.opened.lock() {
            opened.push(url.clone());
        }
        let query = query_of(url);
        let (Some(redirect), Some(state)) = (query.get("redirect_uri"), query.get("state")) else {
            return Err(BrowserError::new("authorize URL lacks redirect or state"));
        };
        let mut callback = Url::parse(redirect).map_err(|e| BrowserError::new(e.to_string()))?;
        match self.behaviour {
            Behaviour::DoNothing => return Ok(()),
            Behaviour::Approve => {
                callback
                    .query_pairs_mut()
                    .append_pair("code", "auth-code")
                    .append_pair("state", state);
            }
            Behaviour::ReturnWrongState => {
                callback
                    .query_pairs_mut()
                    .append_pair("code", "auth-code")
                    .append_pair("state", "forged-state");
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
        client_id: Some("client-123".into()),
        redirect_port: 0,
        token_url: Url::parse(&format!("{}/api/token", server.uri()))?,
        login_timeout: Duration::from_secs(5),
        ..AuthConfig::default()
    })
}

fn form_of(request: &Request) -> HashMap<String, String> {
    url::form_urlencoded::parse(&request.body)
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect()
}

async fn token_requests(server: &MockServer) -> Vec<HashMap<String, String>> {
    let received = server.received_requests().await.unwrap_or_default();
    received
        .iter()
        .filter(|r| r.url.path() == "/api/token")
        .map(form_of)
        .collect()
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
    Ok(SpotifyAuth::new(config_for(server)?, store, browser)?)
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
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = auth_with(&server, &store, &browser)?;

    auth.login().await?;
    auth.login().await?;

    let opened = browser.opened();
    assert_eq!(opened.len(), 2);
    let (first, second) = (query_of(&opened[0]), query_of(&opened[1]));
    assert_ne!(first["state"], second["state"]);
    assert_ne!(first["code_challenge"], second["code_challenge"]);
    Ok(())
}

#[tokio::test]
async fn a_state_mismatch_rejects_the_login_and_stores_nothing() -> TestResult {
    let server = MockServer::start().await;
    mock_token(&server, token_response("at-1", Some("rt-1"), 3600)).await;
    let store = Arc::new(MemoryTokenStore::new());
    let browser = FakeBrowser::new(Behaviour::ReturnWrongState);
    let auth = auth_with(&server, &store, &browser)?;

    let result = auth.login().await;

    assert!(
        matches!(result, Err(AuthError::StateMismatch)),
        "{result:?}"
    );
    assert_eq!(token_requests(&server).await.len(), 0);
    assert_eq!(stored(&store), None);
    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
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
    let config = AuthConfig {
        client_id: None,
        ..config_for(&server)?
    };
    let auth = SpotifyAuth::new(config, store, browser.clone())?;

    let result = auth.login().await;

    let Err(error @ AuthError::MissingClientId) = result else {
        return Err(format!("expected MissingClientId, got {result:?}").into());
    };
    assert!(error.to_string().contains("ELEPE_SPOTIFY_CLIENT_ID"));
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
    let auth = SpotifyAuth::new(config, store, FakeBrowser::new(Behaviour::DoNothing))?;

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
    let auth = Arc::new(SpotifyAuth::new(config, store, browser.clone())?);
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
async fn a_taken_port_is_reported_instead_of_hanging() -> TestResult {
    let server = MockServer::start().await;
    let squatter = std::net::TcpListener::bind("127.0.0.1:0")?;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let config = AuthConfig {
        redirect_port: squatter.local_addr()?.port(),
        ..config_for(&server)?
    };
    let browser = FakeBrowser::new(Behaviour::Approve);
    let auth = SpotifyAuth::new(config, store, browser.clone())?;

    let result = auth.login().await;

    assert!(matches!(result, Err(AuthError::Bind(_))), "{result:?}");
    assert_eq!(browser.opened().len(), 0);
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

    let message = format!("{:?}", auth.access_token().await.err());

    assert!(message.contains("server_error"), "{message}");
    assert!(!message.contains("SUPER-SECRET-VALUE"), "{message}");
    Ok(())
}

#[tokio::test]
async fn status_is_logged_out_without_a_stored_session_and_needs_no_client_id() -> TestResult {
    let server = MockServer::start().await;
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::new());
    let config = AuthConfig {
        client_id: None,
        ..config_for(&server)?
    };
    let auth = SpotifyAuth::new(config, store, FakeBrowser::new(Behaviour::Approve))?;

    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    assert_eq!(token_requests(&server).await.len(), 0);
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

    auth.logout()?;

    assert_eq!(stored(&store), None);
    assert_eq!(auth.access_token().await.err(), Some(TokenError::LoggedOut));
    assert_eq!(auth.status().await?, SessionStatus::LoggedOut);
    // Logging out twice is harmless.
    auth.logout()?;
    Ok(())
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
    auth.logout()?;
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
