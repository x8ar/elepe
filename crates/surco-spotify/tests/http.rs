//! Contract tests for the rate-limited Spotify HTTP client, against a
//! `wiremock` server standing in for `api.spotify.com`.

mod common;

use std::time::{Duration, Instant};

use common::{FakeTokens, TestResult, client_for, fast_retries, fixture, request_count};
use serde_json::{Value, json};
use surco_spotify::http::{ApiRequest, ClientConfig, HttpError, Priority, SpotifyHttp};
use url::Url;
use wiremock::matchers::{body_json, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

const QUOTA_FIXTURE: &str = include_str!("fixtures/quota_exceeded.provisional.json");
const NO_DEVICE_FIXTURE: &str = include_str!("fixtures/no_active_device.json");
const PREMIUM_FIXTURE: &str = include_str!("fixtures/premium_required.json");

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

/// Spotify rejects a body-less `PUT`/`POST` without `Content-Length` with
/// `411 Length Required` (seen live on `pause`, `shuffle` and `repeat`).
#[tokio::test]
async fn bodiless_writes_declare_an_empty_content_length() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/pause"))
        .and(header("content-length", "0"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let response = client.send(ApiRequest::put("me/player/pause")).await?;

    assert_eq!(response.status, 204);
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
