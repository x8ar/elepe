//! Contract tests for the rate-limited Spotify HTTP client, against a
//! `wiremock` server standing in for `api.spotify.com`.

use std::error::Error;
use std::io;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde_json::{Value, json};
use surco_spotify::http::{
    AccessToken, AccessTokenProvider, ApiRequest, ClientConfig, HttpError, Priority, RetryPolicy,
    SpotifyHttp, TokenError,
};
use tracing_subscriber::fmt::MakeWriter;
use url::Url;
use wiremock::matchers::{body_json, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

type TestResult = Result<(), Box<dyn Error>>;

const QUOTA_FIXTURE: &str = include_str!("fixtures/quota_exceeded.provisional.json");
const NO_DEVICE_FIXTURE: &str = include_str!("fixtures/no_active_device.json");
const PREMIUM_FIXTURE: &str = include_str!("fixtures/premium_required.json");

/// Hands out `old-token` until refreshed, then `new-token`.
struct FakeTokens {
    refreshes: AtomicUsize,
    refresh_result: Result<&'static str, TokenError>,
}

impl FakeTokens {
    fn rotating() -> Arc<Self> {
        Arc::new(Self {
            refreshes: AtomicUsize::new(0),
            refresh_result: Ok("new-token"),
        })
    }

    fn revoked() -> Arc<Self> {
        Arc::new(Self {
            refreshes: AtomicUsize::new(0),
            refresh_result: Err(TokenError::LoggedOut),
        })
    }

    fn refreshes(&self) -> usize {
        self.refreshes.load(Ordering::SeqCst)
    }
}

#[async_trait]
impl AccessTokenProvider for FakeTokens {
    async fn access_token(&self) -> Result<AccessToken, TokenError> {
        let name = if self.refreshes() == 0 {
            "old-token"
        } else {
            "new-token"
        };
        Ok(AccessToken::new(name))
    }

    async fn refresh(&self) -> Result<AccessToken, TokenError> {
        self.refreshes.fetch_add(1, Ordering::SeqCst);
        self.refresh_result.clone().map(AccessToken::new)
    }
}

fn fast_retries() -> RetryPolicy {
    RetryPolicy {
        max_retries: 3,
        backoff_base: Duration::from_millis(1),
        max_wait: Duration::from_secs(5),
    }
}

fn client_for(server: &MockServer, tokens: Arc<FakeTokens>) -> Result<SpotifyHttp, Box<dyn Error>> {
    let config = ClientConfig {
        base_url: Url::parse(&format!("{}/v1/", server.uri()))?,
        retry: fast_retries(),
        ..ClientConfig::default()
    };
    Ok(SpotifyHttp::new(tokens, config)?)
}

async fn request_count(server: &MockServer) -> usize {
    server.received_requests().await.map_or(0, |r| r.len())
}

fn fixture(raw: &str) -> Result<Value, serde_json::Error> {
    serde_json::from_str(raw)
}

#[tokio::test]
async fn sends_bearer_token_and_decodes_json() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/albums"))
        .and(query_param("limit", "20"))
        .and(header("authorization", "Bearer old-token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "total": 3 })))
        .expect(1)
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let body: Value = client
        .get_json(ApiRequest::get("me/albums").query("limit", "20"))
        .await?;

    assert_eq!(body["total"], 3);
    Ok(())
}

#[tokio::test]
async fn sends_json_body_and_accepts_empty_success() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/play"))
        .and(body_json(json!({ "uris": ["spotify:track:1"] })))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let response = client
        .send(ApiRequest::put("me/player/play").json(json!({ "uris": ["spotify:track:1"] })))
        .await?;

    assert_eq!(response.status, 204);
    assert_eq!(response.body, Vec::<u8>::new());
    Ok(())
}

#[tokio::test]
async fn refreshes_once_on_401_and_retries_with_the_new_token() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(header("authorization", "Bearer old-token"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    Mock::given(header("authorization", "Bearer new-token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "ok": true })))
        .mount(&server)
        .await;
    let tokens = FakeTokens::rotating();
    let client = client_for(&server, tokens.clone())?;

    let body: Value = client.get_json(ApiRequest::get("me")).await?;

    assert_eq!(body["ok"], true);
    assert_eq!(tokens.refreshes(), 1);
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn a_second_401_is_unauthorized_without_a_second_refresh() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    let tokens = FakeTokens::rotating();
    let client = client_for(&server, tokens.clone())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(matches!(error, Some(HttpError::Unauthorized)), "{error:?}");
    assert_eq!(tokens.refreshes(), 1);
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn a_rejected_refresh_surfaces_as_unauthorized() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::revoked())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(matches!(error, Some(HttpError::Unauthorized)), "{error:?}");
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn honours_retry_after_on_429_then_succeeds() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "1"))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "ok": true })))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;
    let started = Instant::now();

    let body: Value = client.get_json(ApiRequest::get("me")).await?;

    assert_eq!(body["ok"], true);
    assert!(started.elapsed() >= Duration::from_secs(1));
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn gives_up_without_waiting_when_retry_after_exceeds_the_cap() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "3600"))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(
        matches!(
            error,
            Some(HttpError::RateLimited { retry_after: Some(d) }) if d == Duration::from_secs(3600)
        ),
        "{error:?}"
    );
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn a_429_blocks_later_calls_globally() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "3600"))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;
    let _ = client.send(ApiRequest::get("me")).await;

    // The limiter is blocked for an hour, far beyond `max_wait`: the second
    // call must fail fast instead of sleeping, and must not reach the server.
    let started = Instant::now();
    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(
        matches!(error, Some(HttpError::RateLimited { .. })),
        "{error:?}"
    );
    assert!(started.elapsed() < Duration::from_secs(1));
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn retries_429_a_bounded_number_of_times() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "0"))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(
        matches!(error, Some(HttpError::RateLimited { .. })),
        "{error:?}"
    );
    assert_eq!(request_count(&server).await, 4, "1 call + 3 retries");
    Ok(())
}

#[tokio::test]
async fn retries_server_errors_then_succeeds() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(503))
        .up_to_n_times(2)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "ok": true })))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let body: Value = client.get_json(ApiRequest::get("me")).await?;

    assert_eq!(body["ok"], true);
    assert_eq!(request_count(&server).await, 3);
    Ok(())
}

#[tokio::test]
async fn persistent_server_errors_are_reported_after_the_retry_budget() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(502))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(
        matches!(error, Some(HttpError::Server { status: 502 })),
        "{error:?}"
    );
    assert_eq!(request_count(&server).await, 4);
    Ok(())
}

#[tokio::test]
async fn unreachable_servers_are_a_network_error() -> TestResult {
    let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    drop(listener);
    let config = ClientConfig {
        base_url: Url::parse(&format!("http://127.0.0.1:{port}/v1/"))?,
        retry: fast_retries(),
        ..ClientConfig::default()
    };
    let client = SpotifyHttp::new(FakeTokens::rotating(), config)?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(matches!(error, Some(HttpError::Network(_))), "{error:?}");
    Ok(())
}

#[tokio::test]
async fn quota_exceeded_is_typed_and_not_retried() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(429).set_body_json(fixture(QUOTA_FIXTURE)?))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(matches!(error, Some(HttpError::QuotaExceeded)), "{error:?}");
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn quota_exceeded_suspends_background_calls_but_not_interactive_ones() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/quota"))
        .respond_with(ResponseTemplate::new(429).set_body_json(fixture(QUOTA_FIXTURE)?))
        .mount(&server)
        .await;
    Mock::given(path("/v1/me/player"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "is_playing": false })))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;
    let _ = client.send(ApiRequest::get("quota")).await;

    let background = client.send(ApiRequest::get("me/player")).await.err();
    let interactive = client
        .send(ApiRequest::get("me/player").priority(Priority::Interactive))
        .await;

    assert!(
        matches!(background, Some(HttpError::QuotaExceeded)),
        "{background:?}"
    );
    assert!(interactive.is_ok(), "{interactive:?}");
    assert_eq!(request_count(&server).await, 2, "background never sent");
    Ok(())
}

#[tokio::test]
async fn maps_player_errors_from_the_documented_reasons() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/me/player/play"))
        .respond_with(ResponseTemplate::new(404).set_body_json(fixture(NO_DEVICE_FIXTURE)?))
        .mount(&server)
        .await;
    Mock::given(path("/v1/me/player/pause"))
        .respond_with(ResponseTemplate::new(403).set_body_json(fixture(PREMIUM_FIXTURE)?))
        .mount(&server)
        .await;
    Mock::given(path("/v1/albums/missing"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let no_device = client.send(ApiRequest::put("me/player/play")).await.err();
    let premium = client.send(ApiRequest::put("me/player/pause")).await.err();
    let missing = client.send(ApiRequest::get("albums/missing")).await.err();

    assert!(matches!(no_device, Some(HttpError::NoActiveDevice)));
    assert!(matches!(premium, Some(HttpError::PremiumRequired)));
    assert!(matches!(missing, Some(HttpError::NotFound)));
    Ok(())
}

#[tokio::test]
async fn other_client_errors_keep_status_and_a_redacted_message() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({
            "error": { "status": 400, "message": "Bad token Bearer abc.def-123" }
        })))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client.send(ApiRequest::get("me")).await.err();

    assert!(
        matches!(
            &error,
            Some(HttpError::Api { status: 400, message })
                if message.contains("Bad token") && !message.contains("abc.def-123")
        ),
        "{error:?}"
    );
    Ok(())
}

#[tokio::test]
async fn a_malformed_success_body_is_a_decode_error() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_string("not json"))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client.get_json::<Value>(ApiRequest::get("me")).await.err();

    assert!(matches!(error, Some(HttpError::Decode(_))), "{error:?}");
    Ok(())
}

#[tokio::test]
async fn refuses_paths_that_would_leave_the_api_host() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let error = client
        .send(ApiRequest::get("http://evil.example/steal"))
        .await
        .err();

    assert!(
        matches!(error, Some(HttpError::InvalidRequest(_))),
        "{error:?}"
    );
    assert_eq!(request_count(&server).await, 0);
    Ok(())
}

/// Collects `tracing` output so tests can assert on what would be logged.
#[derive(Clone, Default)]
struct LogBuffer(Arc<Mutex<Vec<u8>>>);

impl io::Write for LogBuffer {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if let Ok(mut inner) = self.0.lock() {
            inner.extend_from_slice(buf);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl<'a> MakeWriter<'a> for LogBuffer {
    type Writer = Self;

    fn make_writer(&'a self) -> Self::Writer {
        self.clone()
    }
}

impl LogBuffer {
    fn contents(&self) -> String {
        self.0
            .lock()
            .map(|inner| String::from_utf8_lossy(&inner).into_owned())
            .unwrap_or_default()
    }
}

#[tokio::test]
async fn tokens_never_reach_the_logs() -> TestResult {
    let logs = LogBuffer::default();
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_writer(logs.clone())
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);
    let server = MockServer::start().await;
    Mock::given(header("authorization", "Bearer old-token"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    Mock::given(header("authorization", "Bearer new-token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    client.send(ApiRequest::get("me")).await?;

    let output = logs.contents();
    assert!(
        output.contains("authorization: [REDACTED]"),
        "headers are traced, redacted: {output}"
    );
    assert!(!output.contains("old-token"), "{output}");
    assert!(!output.contains("new-token"), "{output}");
    Ok(())
}

#[test]
fn access_tokens_do_not_print_their_value() {
    let token = AccessToken::new("super-secret");

    assert!(!format!("{token:?}").contains("super-secret"));
    assert_eq!(token.expose(), "super-secret");
}
