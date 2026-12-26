//! Contract tests for the rate-limited Spotify HTTP client, against a
//! `wiremock` server standing in for `api.spotify.com`.

mod common;

use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use common::{
    CLIENT_ID, FakeTokens, HOUR_MS, Log, NOON, OWNER, TestResult, client_following, client_for,
    client_with_pauses, fast_retries, fixture, later, pause_from_noon, quota_refusal,
    request_count,
};
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PortResult, QuotaPause, QuotaPauseRepo, RequestKind};
use elepe_core::testing::{FakeClock, InMemoryQuotaPauses};
use elepe_spotify::auth::{ClientId, ClientIds};
use elepe_spotify::http::{
    ApiRequest, ClientConfig, HttpError, LimiterConfig, Priority, RetryPolicy, SpotifyHttp,
};
use serde_json::{Value, json};
use url::Url;
use wiremock::matchers::{any, body_json, header, method, path, query_param};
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
async fn a_429_of_a_background_call_holds_background_calls_but_no_press() -> TestResult {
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
    Mock::given(method("PUT"))
        .respond_with(ResponseTemplate::new(204))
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
    let press = client.send(press()).await;
    assert!(press.is_ok(), "{press:?}");
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

fn press() -> ApiRequest {
    ApiRequest::put("me/player/play").priority(Priority::Interactive)
}

fn player_read() -> ApiRequest {
    ApiRequest::get("me/player").priority(Priority::PlayerRead)
}

/// Refuses the first request with a request to wait and answers the rest.
async fn refusing_once(seconds: &str) -> MockServer {
    let server = MockServer::start().await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", seconds))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    server
}

/// Whether `request` was refused with a request to slow down.
async fn slowed(client: &SpotifyHttp, request: ApiRequest) -> bool {
    matches!(
        client.send(request).await,
        Err(HttpError::RateLimited { .. })
    )
}

#[tokio::test]
async fn a_refused_read_of_the_player_the_shelf_or_the_history_leaves_presses_going_out()
-> TestResult {
    for refused in [
        player_read(),
        ApiRequest::get("me/albums").kind(RequestKind::SavedAlbums),
        ApiRequest::get("me/player/recently-played").kind(RequestKind::RecentPlays),
    ] {
        let server = refusing_once("60").await;
        let client = client_for(&server, FakeTokens::rotating())?;
        assert!(slowed(&client, refused.clone()).await);

        let pressed = client.send(press()).await;

        assert!(pressed.is_ok(), "{refused:?}: {pressed:?}");
        assert!(slowed(&client, player_read()).await, "{refused:?}");
        assert!(slowed(&client, saved_albums()).await, "{refused:?}");
        assert_eq!(request_count(&server).await, 2, "{refused:?}");
    }
    Ok(())
}

#[tokio::test]
async fn a_refused_press_is_sent_once_and_the_next_one_is_refused_at_once() -> TestResult {
    let server = refusing_once("2").await;
    let client = client_for(&server, FakeTokens::rotating())?;

    assert!(slowed(&client, press()).await);
    assert_eq!(request_count(&server).await, 1, "not repeated");

    let started = Instant::now();
    for next in [press(), player_read()] {
        assert!(slowed(&client, next.clone()).await, "{next:?}");
    }
    assert!(started.elapsed() < Duration::from_secs(1));
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn a_refused_player_read_is_sent_once() -> TestResult {
    let server = refusing_once("2").await;
    let client = client_for(&server, FakeTokens::rotating())?;

    assert!(slowed(&client, player_read()).await);

    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn a_refused_press_holds_the_background_calls_too() -> TestResult {
    let server = refusing_once("60").await;
    let client = client_for(&server, FakeTokens::rotating())?;

    assert!(slowed(&client, press()).await);

    assert!(slowed(&client, saved_albums()).await);
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn nothing_is_sent_later_for_a_read_refused_during_a_wait() -> TestResult {
    let server = refusing_once("60").await;
    let client = client_for(&server, FakeTokens::rotating())?;
    assert!(slowed(&client, player_read()).await);
    assert!(slowed(&client, player_read()).await);

    later(MINUTE + MINUTE).await;

    assert_eq!(request_count(&server).await, 1);
    assert!(client.send(player_read()).await.is_ok());
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn a_player_read_that_says_the_quota_is_used_up_pauses_nothing() -> TestResult {
    let server = server_with_a_refused_path().await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let refused = client
        .send(ApiRequest::get("refused").priority(Priority::PlayerRead))
        .await
        .err();

    assert!(
        matches!(refused, Some(HttpError::QuotaExceeded { .. })),
        "{refused:?}"
    );
    let unnamed = client.send(ApiRequest::get("other")).await;
    assert!(unnamed.is_ok(), "{unnamed:?}");
    Ok(())
}

#[tokio::test]
async fn a_press_and_a_player_read_are_still_repeated_after_a_server_error() -> TestResult {
    for request in [press(), player_read()] {
        let server = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(503))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;
        let client = client_for(&server, FakeTokens::rotating())?;

        let answer = client.send(request).await;

        assert!(answer.is_ok(), "{answer:?}");
        assert_eq!(request_count(&server).await, 2);
    }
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

    assert!(
        matches!(error, Some(HttpError::QuotaExceeded { .. })),
        "{error:?}"
    );
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

const MINUTE: Duration = Duration::from_secs(60);
const HOUR: Duration = Duration::from_hours(1);
const WEEK: Duration = Duration::from_hours(7 * 24);

const KINDS: [RequestKind; 4] = [
    RequestKind::SavedAlbums,
    RequestKind::AlbumTracks,
    RequestKind::RecentPlays,
    RequestKind::Account,
];

/// Refuses the first request for `me/albums` for quota and answers the rest.
async fn refused_once(retry_after: Option<&str>) -> MockServer {
    let server = MockServer::start().await;
    Mock::given(path("/v1/me/albums"))
        .respond_with(quota_refusal(retry_after))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(path("/v1/me/albums"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    server
}

fn saved_albums() -> ApiRequest {
    ApiRequest::get("me/albums").kind(RequestKind::SavedAlbums)
}

/// Refuses once, then checks that nothing of that kind goes out for `pause`
/// and that it goes out again after it.
async fn assert_pause(retry_after: Option<&str>, pause: Duration) -> TestResult {
    let server = refused_once(retry_after).await;
    let client = client_for(&server, FakeTokens::rotating())?;
    let refused = client.send(saved_albums()).await.err();
    assert!(
        matches!(refused, Some(HttpError::QuotaExceeded { .. })),
        "{refused:?}"
    );

    later(pause.saturating_sub(MINUTE)).await;
    let early = client.send(saved_albums()).await.err();
    assert!(
        matches!(early, Some(HttpError::QuotaExceeded { .. })),
        "{early:?}"
    );
    assert_eq!(request_count(&server).await, 1, "still paused");

    later(MINUTE * 2).await;
    let after = client.send(saved_albums()).await;
    assert!(after.is_ok(), "{after:?}");
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn a_quota_pause_lasts_as_long_as_the_provider_says() -> TestResult {
    assert_pause(Some("21600"), HOUR * 6).await
}

#[tokio::test]
async fn a_quota_without_a_wait_pauses_for_one_hour() -> TestResult {
    assert_pause(None, HOUR).await
}

#[tokio::test]
async fn an_unreasonable_quota_wait_is_limited_to_7_days() -> TestResult {
    // Ten years, and more seconds than any clock arithmetic can hold.
    for seconds in ["315360000", "18446744073709551615"] {
        assert_pause(Some(seconds), WEEK).await?;
    }
    Ok(())
}

#[tokio::test]
async fn an_unreasonable_wait_of_a_plain_429_is_limited_to_7_days() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(
            ResponseTemplate::new(429).insert_header("Retry-After", "18446744073709551615"),
        )
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let refused = client.send(ApiRequest::get("me")).await.err();

    assert!(
        matches!(
            refused,
            Some(HttpError::RateLimited { retry_after: Some(wait) }) if wait == WEEK
        ),
        "{refused:?}"
    );
    // The wait of a background call does not hold the listener's own.
    let pressed = client
        .send(ApiRequest::get("me").priority(Priority::Interactive))
        .await;
    assert!(pressed.is_ok(), "{pressed:?}");
    later(WEEK + MINUTE).await;
    let after = client.send(ApiRequest::get("me")).await;
    assert!(after.is_ok(), "{after:?}");
    assert_eq!(request_count(&server).await, 3);
    Ok(())
}

/// Refuses every request under `/v1/refused` for quota and answers the rest.
async fn server_with_a_refused_path() -> MockServer {
    let server = MockServer::start().await;
    Mock::given(path("/v1/refused"))
        .respond_with(quota_refusal(None))
        .mount(&server)
        .await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    server
}

#[tokio::test]
async fn a_pause_of_one_kind_leaves_the_others() -> TestResult {
    let server = server_with_a_refused_path().await;
    let client = client_for(&server, FakeTokens::rotating())?;
    let _ = client
        .send(ApiRequest::get("refused").kind(RequestKind::AlbumTracks))
        .await;

    for kind in [
        RequestKind::SavedAlbums,
        RequestKind::RecentPlays,
        RequestKind::Account,
    ] {
        let answer = client.send(ApiRequest::get("other").kind(kind)).await;
        assert!(answer.is_ok(), "{kind:?}: {answer:?}");
    }
    let unnamed = client.send(ApiRequest::get("other")).await;
    assert!(unnamed.is_ok(), "{unnamed:?}");
    let paused = client
        .send(ApiRequest::get("other").kind(RequestKind::AlbumTracks))
        .await
        .err();
    assert!(
        matches!(paused, Some(HttpError::QuotaExceeded { .. })),
        "{paused:?}"
    );
    assert_eq!(request_count(&server).await, 5, "the paused one never sent");
    Ok(())
}

#[tokio::test]
async fn a_refused_interactive_request_pauses_no_background_kind() -> TestResult {
    let server = server_with_a_refused_path().await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let refused = client
        .send(ApiRequest::get("refused").priority(Priority::Interactive))
        .await
        .err();

    assert!(
        matches!(refused, Some(HttpError::QuotaExceeded { .. })),
        "{refused:?}"
    );
    for kind in KINDS {
        let answer = client.send(ApiRequest::get("other").kind(kind)).await;
        assert!(answer.is_ok(), "{kind:?}: {answer:?}");
    }
    let unnamed = client.send(ApiRequest::get("other")).await;
    assert!(unnamed.is_ok(), "{unnamed:?}");
    assert_eq!(request_count(&server).await, 6);
    Ok(())
}

#[tokio::test]
async fn interactive_requests_are_sent_while_every_kind_is_paused() -> TestResult {
    let server = server_with_a_refused_path().await;
    let client = client_for(&server, FakeTokens::rotating())?;
    for kind in KINDS {
        let _ = client.send(ApiRequest::get("refused").kind(kind)).await;
    }
    let _ = client.send(ApiRequest::get("refused")).await;
    assert_eq!(request_count(&server).await, 5, "one refusal each");

    for request in [
        ApiRequest::put("me/player/play"),
        ApiRequest::put("me/player/pause"),
        ApiRequest::put("me/player/volume").query("volume_percent", "40"),
    ] {
        let answer = client.send(request.priority(Priority::Interactive)).await;
        assert!(answer.is_ok(), "{answer:?}");
    }
    for kind in KINDS {
        let paused = client.send(ApiRequest::get("other").kind(kind)).await.err();
        assert!(
            matches!(paused, Some(HttpError::QuotaExceeded { .. })),
            "{kind:?}: {paused:?}"
        );
    }
    assert_eq!(request_count(&server).await, 8);
    Ok(())
}

/// A client with a small bucket or a slow backoff, to hold one request back
/// while another is refused.
fn client_with(
    server: &MockServer,
    limiter: LimiterConfig,
    retry: RetryPolicy,
) -> Result<SpotifyHttp, Box<dyn std::error::Error>> {
    let config = ClientConfig {
        base_url: Url::parse(&format!("{}/v1/", server.uri()))?,
        limiter,
        retry,
        ..ClientConfig::default()
    };
    Ok(SpotifyHttp::new(FakeTokens::rotating(), config)?)
}

#[tokio::test]
async fn a_request_queued_for_a_token_does_not_go_out_once_its_kind_pauses() -> TestResult {
    let server = server_with_a_refused_path().await;
    let limiter = LimiterConfig {
        capacity: 2,
        refill_per_second: 2.0,
        interactive_reserve: 1,
    };
    let client = client_with(&server, limiter, fast_retries())?;
    let request = || ApiRequest::get("refused").kind(RequestKind::AlbumTracks);

    let (first, queued) = tokio::join!(client.send(request()), client.send(request()));

    assert!(
        matches!(first, Err(HttpError::QuotaExceeded { .. })),
        "{first:?}"
    );
    assert!(
        matches!(queued, Err(HttpError::QuotaExceeded { .. })),
        "{queued:?}"
    );
    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn a_retry_does_not_go_out_once_its_kind_pauses() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/busy"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    Mock::given(path("/v1/refused"))
        .respond_with(quota_refusal(None))
        .mount(&server)
        .await;
    let retry = RetryPolicy {
        backoff_base: Duration::from_secs(1),
        ..fast_retries()
    };
    let client = client_with(&server, LimiterConfig::default(), retry)?;
    let request = |path| ApiRequest::get(path).kind(RequestKind::AlbumTracks);

    let (retried, _) = tokio::join!(client.send(request("busy")), async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        client.send(request("refused")).await
    });

    assert!(
        matches!(retried, Err(HttpError::QuotaExceeded { .. })),
        "{retried:?}"
    );
    assert_eq!(
        request_count(&server).await,
        2,
        "no retry after the refusal"
    );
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

/// A repository that takes its time, as a disk can.
struct SlowPauses {
    inner: Arc<InMemoryQuotaPauses>,
    delay: Duration,
}

#[async_trait]
impl QuotaPauseRepo for SlowPauses {
    async fn load(&self, owner: &str) -> PortResult<Vec<QuotaPause>> {
        tokio::time::sleep(self.delay).await;
        self.inner.load(owner).await
    }

    async fn save(&self, owner: &str, pause: &QuotaPause) -> PortResult<()> {
        tokio::time::sleep(self.delay).await;
        self.inner.save(owner, pause).await
    }
}

fn slowly(inner: &Arc<InMemoryQuotaPauses>, delay: Duration) -> Arc<SlowPauses> {
    Arc::new(SlowPauses {
        inner: inner.clone(),
        delay,
    })
}

fn noon() -> Arc<FakeClock> {
    Arc::new(FakeClock::new(UtcMillis(NOON)))
}

async fn kept(owner: &str, pause: QuotaPause) -> PortResult<Arc<InMemoryQuotaPauses>> {
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    pauses.save(owner, &pause).await?;
    Ok(pauses)
}

/// Whether the request was refused without going out.
async fn refused(client: &SpotifyHttp, request: ApiRequest) -> bool {
    matches!(
        client.send(request).await,
        Err(HttpError::QuotaExceeded { .. })
    )
}

#[tokio::test]
async fn a_saved_pause_stops_its_kind_in_a_new_client_until_it_ends() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = kept(OWNER, pause_from_noon(RequestKind::SavedAlbums, -1, 2)).await?;
    let client = client_with_pauses(&server, pauses, noon(), CLIENT_ID)?;

    assert!(refused(&client, saved_albums()).await);
    assert_eq!(request_count(&server).await, 0);
    client
        .send(ApiRequest::get("other").kind(RequestKind::AlbumTracks))
        .await?;

    later((HOUR * 2).saturating_sub(MINUTE)).await;
    assert!(refused(&client, saved_albums()).await);
    later(MINUTE * 2).await;
    client.send(saved_albums()).await?;
    assert_eq!(request_count(&server).await, 2);
    Ok(())
}

#[tokio::test]
async fn a_saved_pause_that_cannot_be_trusted_is_ignored() -> TestResult {
    let kind = RequestKind::SavedAlbums;
    let cases = [
        (
            "it begins in the future",
            OWNER,
            pause_from_noon(kind, 1, 2),
        ),
        ("it has ended", OWNER, pause_from_noon(kind, -2, -1)),
        ("it ends now", OWNER, pause_from_noon(kind, -2, 0)),
        (
            "it counts for another Client ID",
            "fedcba9876543210",
            pause_from_noon(kind, -1, 2),
        ),
    ];
    for (why, owner, pause) in cases {
        let server = server_with_a_refused_path().await;
        let client = client_with_pauses(&server, kept(owner, pause).await?, noon(), CLIENT_ID)?;

        let answer = client.send(saved_albums()).await;

        assert!(answer.is_ok(), "{why}: {answer:?}");
    }
    Ok(())
}

#[tokio::test]
async fn a_saved_pause_with_more_than_7_days_left_counts_as_7() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = kept(OWNER, pause_from_noon(RequestKind::SavedAlbums, 0, 30 * 24)).await?;
    let client = client_with_pauses(&server, pauses, noon(), CLIENT_ID)?;
    assert!(refused(&client, saved_albums()).await);

    later(WEEK.saturating_sub(MINUTE)).await;
    assert!(refused(&client, saved_albums()).await);
    later(MINUTE * 2).await;
    client.send(saved_albums()).await?;
    Ok(())
}

/// The saved pause lasts `hours` from noon, give or take the moment it took to
/// save it.
fn assert_saved(pauses: &InMemoryQuotaPauses, kind: RequestKind, hours: i64) {
    let saved = pauses.saved();
    assert_eq!(saved.len(), 1, "{saved:?}");
    let (owner, pause) = &saved[0];
    assert_eq!(owner, OWNER);
    assert_eq!(pause.kind, kind);
    assert_eq!(pause.from, UtcMillis(NOON));
    let length = pause.until.0 - pause.from.0;
    assert!(
        (hours * HOUR_MS - 1_000..=hours * HOUR_MS).contains(&length),
        "{length} ms"
    );
}

#[tokio::test]
async fn a_quota_refusal_is_saved_before_the_error_returns() -> TestResult {
    let server = refused_once(Some("21600")).await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    let slow = slowly(&pauses, Duration::from_millis(100));
    let client = client_with_pauses(&server, slow, noon(), CLIENT_ID)?;

    assert!(refused(&client, saved_albums()).await);

    assert_saved(&pauses, RequestKind::SavedAlbums, 6);
    // After a restart, under the same Client ID and under another one.
    let same = client_with_pauses(&server, pauses.clone(), noon(), CLIENT_ID)?;
    assert!(refused(&same, saved_albums()).await);
    assert_eq!(request_count(&server).await, 1);
    let other = client_with_pauses(&server, pauses, noon(), "def")?;
    other.send(saved_albums()).await?;
    Ok(())
}

#[tokio::test]
async fn a_later_shorter_refusal_does_not_shorten_the_saved_pause() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/long"))
        .respond_with(quota_refusal(Some("21600")))
        .mount(&server)
        .await;
    Mock::given(path("/v1/short"))
        .respond_with(quota_refusal(None).set_delay(Duration::from_millis(300)))
        .mount(&server)
        .await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    let client = client_with_pauses(&server, pauses.clone(), noon(), CLIENT_ID)?;
    let request = |path| ApiRequest::get(path).kind(RequestKind::AlbumTracks);

    let (long, short) = tokio::join!(
        refused(&client, request("long")),
        refused(&client, request("short"))
    );

    assert!(long && short);
    assert_eq!(request_count(&server).await, 2, "both were under way");
    assert_saved(&pauses, RequestKind::AlbumTracks, 6);
    Ok(())
}

#[tokio::test]
async fn only_a_background_quota_refusal_of_a_named_kind_is_saved() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/plain"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "0"))
        .mount(&server)
        .await;
    Mock::given(path("/v1/refused"))
        .respond_with(quota_refusal(Some("21600")))
        .mount(&server)
        .await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    let client = client_with_pauses(&server, pauses.clone(), noon(), CLIENT_ID)?;

    let plain = client
        .send(ApiRequest::get("plain").kind(RequestKind::SavedAlbums))
        .await;
    let listener = ApiRequest::get("refused")
        .kind(RequestKind::SavedAlbums)
        .priority(Priority::Interactive);
    assert!(refused(&client, listener).await);
    assert!(refused(&client, ApiRequest::get("refused")).await);

    assert!(
        matches!(plain, Err(HttpError::RateLimited { .. })),
        "{plain:?}"
    );
    assert_eq!(pauses.saved(), []);
    Ok(())
}

#[tokio::test]
async fn a_storage_failure_still_pauses_in_memory() -> TestResult {
    let server = refused_once(None).await;
    let pauses = Arc::new(InMemoryQuotaPauses::failing());
    let client = client_with_pauses(&server, pauses.clone(), noon(), CLIENT_ID)?;

    assert!(refused(&client, saved_albums()).await);
    assert!(refused(&client, saved_albums()).await);

    assert_eq!(request_count(&server).await, 1);
    assert_eq!(pauses.loads(), 1, "a failed load is not tried again");
    Ok(())
}

#[tokio::test]
async fn the_listeners_requests_do_not_wait_for_the_saved_pauses() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    let never = slowly(&pauses, HOUR);
    let client = client_with_pauses(&server, never, noon(), CLIENT_ID)?;
    let pressed = async {
        tokio::time::sleep(Duration::from_millis(50)).await;
        let play = ApiRequest::put("me/player/play").priority(Priority::Interactive);
        tokio::time::timeout(Duration::from_secs(5), client.send(play)).await
    };

    tokio::select! {
        early = client.send(saved_albums()) => panic!("sent before the load: {early:?}"),
        answer = pressed => assert!(matches!(answer, Ok(Ok(_))), "{answer:?}"),
    }

    assert_eq!(request_count(&server).await, 1);
    Ok(())
}

#[tokio::test]
async fn the_saved_pauses_are_loaded_once_before_any_background_request() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = kept(OWNER, pause_from_noon(RequestKind::SavedAlbums, -1, 2)).await?;
    let slow = slowly(&pauses, Duration::from_millis(100));
    let client = client_with_pauses(&server, slow, noon(), CLIENT_ID)?;

    let (first, second, third) = tokio::join!(
        refused(&client, saved_albums()),
        refused(&client, saved_albums()),
        refused(&client, saved_albums())
    );
    client.send(ApiRequest::get("other")).await?;

    assert!(first && second && third);
    assert_eq!(request_count(&server).await, 1, "only the other request");
    assert_eq!(pauses.loads(), 1);
    Ok(())
}

// ------------------------------------------------- the pauses follow the ID

/// The Client ID the tests change to.
const OTHER_ID: &str = "def";

fn holding(id: &str) -> ClientIds {
    ClientIds::new(Some(ClientId::unchecked(id)))
}

fn change_to(ids: &ClientIds, id: &str) {
    ids.set(Some(ClientId::unchecked(id)));
}

const EVERY_KIND: [RequestKind; 4] = [
    RequestKind::SavedAlbums,
    RequestKind::AlbumTracks,
    RequestKind::RecentPlays,
    RequestKind::Account,
];

/// One request of each priority and each kind, all to a path that answers.
fn one_of_each() -> Vec<ApiRequest> {
    [press(), player_read()]
        .into_iter()
        .chain(EVERY_KIND.map(|kind| ApiRequest::get("fine").kind(kind)))
        .collect()
}

#[tokio::test]
async fn after_a_change_of_id_a_request_of_each_priority_and_kind_is_sent() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/quota"))
        .respond_with(quota_refusal(Some("21600")))
        .mount(&server)
        .await;
    Mock::given(path("/v1/slow"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "3600"))
        .mount(&server)
        .await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    let ids = holding(CLIENT_ID);
    let client = client_following(&server, pauses, noon(), ids.clone())?;
    for kind in EVERY_KIND {
        assert!(refused(&client, ApiRequest::get("quota").kind(kind)).await);
    }
    // A refused press holds everything.
    let held = client
        .send(ApiRequest::put("slow").priority(Priority::Interactive))
        .await;
    assert!(
        matches!(held, Err(HttpError::RateLimited { .. })),
        "{held:?}"
    );
    let sent = request_count(&server).await;

    // The same ID again changes nothing.
    change_to(&ids, CLIENT_ID);
    for request in one_of_each() {
        let answer = client.send(request).await;
        assert!(answer.is_err(), "{answer:?}");
    }
    assert_eq!(request_count(&server).await, sent);

    change_to(&ids, OTHER_ID);
    for request in one_of_each() {
        let answer = client.send(request).await;
        assert!(answer.is_ok(), "{answer:?}");
    }
    assert_eq!(request_count(&server).await, sent + one_of_each().len());
    Ok(())
}

#[tokio::test]
async fn a_late_refusal_of_the_old_id_pauses_nothing() -> TestResult {
    let late = Duration::from_millis(200);
    for refusal in [
        quota_refusal(Some("21600")),
        ResponseTemplate::new(429).insert_header("Retry-After", "3600"),
    ] {
        let server = MockServer::start().await;
        Mock::given(path("/v1/late"))
            .respond_with(refusal.set_delay(late))
            .mount(&server)
            .await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;
        let pauses = Arc::new(InMemoryQuotaPauses::default());
        let ids = holding(CLIENT_ID);
        let client = client_following(&server, pauses.clone(), noon(), ids.clone())?;
        let request = ApiRequest::get("late").kind(RequestKind::SavedAlbums);

        let (answer, ()) = tokio::join!(client.send(request), async {
            tokio::time::sleep(late / 2).await;
            change_to(&ids, OTHER_ID);
        });

        assert!(answer.is_err(), "{answer:?}");
        assert_eq!(request_count(&server).await, 1, "and it is not repeated");
        for request in one_of_each() {
            let next = client.send(request).await;
            assert!(next.is_ok(), "{next:?}");
        }
        for owner in [OWNER, "cb8379ac2098aa16"] {
            assert_eq!(pauses.load(owner).await?, [], "nothing is saved");
        }
    }
    Ok(())
}

#[tokio::test]
async fn a_load_that_began_before_a_change_of_id_writes_nothing() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = kept(OWNER, pause_from_noon(RequestKind::SavedAlbums, -1, 2)).await?;
    let slow = slowly(&pauses, Duration::from_millis(200));
    let ids = holding(CLIENT_ID);
    let client = client_following(&server, slow, noon(), ids.clone())?;

    // The second request starts, under the new ID, while the first still
    // loads; its own load ends after that one.
    let (_, after) = tokio::join!(client.send(saved_albums()), async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        change_to(&ids, OTHER_ID);
        client.send(saved_albums()).await
    });

    assert!(after.is_ok(), "{after:?}");
    Ok(())
}

#[tokio::test]
async fn each_owner_loads_its_pauses_once() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = kept(OWNER, pause_from_noon(RequestKind::SavedAlbums, -1, 2)).await?;
    let ids = holding(CLIENT_ID);
    let client = client_following(&server, pauses.clone(), noon(), ids.clone())?;
    for _ in 0..2 {
        assert!(refused(&client, saved_albums()).await);
    }
    assert_eq!(pauses.loads(), 1);

    change_to(&ids, OTHER_ID);
    for _ in 0..2 {
        client.send(saved_albums()).await?;
    }
    assert_eq!(pauses.loads(), 2);

    // Back again: its pause is in the saved ones.
    change_to(&ids, CLIENT_ID);
    assert!(refused(&client, saved_albums()).await);
    assert_eq!(pauses.loads(), 3);
    Ok(())
}

/// A copy that was updated has a saved pause and no Client ID until it is
/// entered again. The pause belongs to that ID, so it still holds.
#[tokio::test]
async fn a_saved_pause_holds_once_its_client_id_is_entered() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = kept(OWNER, pause_from_noon(RequestKind::SavedAlbums, -1, 2)).await?;
    let ids = ClientIds::default();
    let client = client_following(&server, pauses.clone(), noon(), ids.clone())?;
    client.send(ApiRequest::get("other")).await?;
    let sent = request_count(&server).await;

    change_to(&ids, CLIENT_ID);

    assert!(refused(&client, saved_albums()).await);
    assert_eq!(request_count(&server).await, sent);
    Ok(())
}

#[tokio::test]
async fn with_no_client_id_no_pause_is_loaded_or_saved() -> TestResult {
    let server = server_with_a_refused_path().await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    let client = client_following(&server, pauses.clone(), noon(), ClientIds::default())?;

    client.send(ApiRequest::get("other")).await?;
    assert!(
        refused(
            &client,
            ApiRequest::get("refused").kind(RequestKind::SavedAlbums)
        )
        .await
    );

    assert_eq!(pauses.loads(), 0);
    // What a pause with no ID would be saved under.
    assert_eq!(pauses.load("e3b0c44298fc1c14").await?, []);
    Ok(())
}

// ------------------------------------------------------------------ log

const REFRESHING: &str =
    "INFO elepe_spotify::http::client: Spotify did not accept the login; refreshing it";
const REFUSED_AGAIN: &str =
    "WARN elepe_spotify::http::client: Spotify did not accept the refreshed login";

/// An album ID that no log line may hold.
const ALBUM: &str = "plantedAlbumId";

fn album() -> ApiRequest {
    ApiRequest::get(&format!("albums/{ALBUM}"))
}

/// No line, at any level, holds the path or what it names.
fn assert_no_path() {
    for line in Log::lines() {
        assert!(!line.contains(ALBUM), "{line}");
        assert!(!line.contains("albums/"), "{line}");
        assert!(!line.contains("me/player"), "{line}");
    }
}

/// A server that gives every request `answer`.
async fn always(answer: ResponseTemplate) -> MockServer {
    let server = MockServer::start().await;
    Mock::given(any()).respond_with(answer).mount(&server).await;
    server
}

#[tokio::test]
async fn a_401_writes_one_line_before_the_login_is_refreshed() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    Mock::given(header("authorization", "Bearer old-token"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    Mock::given(header("authorization", "Bearer new-token"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    client.send(album()).await?;

    assert_eq!(Log::shipped(), [REFRESHING]);
    assert_no_path();
    Ok(())
}

#[tokio::test]
async fn a_second_401_writes_a_warning() -> TestResult {
    Log::listen();
    let server = always(ResponseTemplate::new(401)).await;
    let client = client_for(&server, FakeTokens::rotating())?;

    let _ = client.send(album()).await;

    assert_eq!(Log::shipped(), [REFRESHING, REFUSED_AGAIN]);
    assert_no_path();
    Ok(())
}

#[tokio::test]
async fn a_429_that_is_not_repeated_says_how_long_and_who_waits() -> TestResult {
    let presses = "Spotify rate limit; presses and reads wait";
    let reads = "Spotify rate limit; reads wait";
    for (request, retry_after, said, wait_ms) in [
        (press(), Some("2"), presses, 2000),
        (press(), None, presses, 1000),
        (player_read(), Some("2"), reads, 2000),
        (album(), Some("3600"), reads, 3_600_000),
    ] {
        Log::listen();
        let mut refusal = ResponseTemplate::new(429);
        if let Some(seconds) = retry_after {
            refusal = refusal.insert_header("Retry-After", seconds);
        }
        let server = always(refusal).await;
        let client = client_for(&server, FakeTokens::rotating())?;

        assert!(slowed(&client, request.clone()).await, "{request:?}");

        assert_eq!(
            Log::shipped(),
            [format!(
                "WARN elepe_spotify::http::client: {said} wait_ms={wait_ms}"
            )],
            "{request:?}"
        );
        assert_no_path();
    }
    Ok(())
}

#[tokio::test]
async fn a_request_refused_during_the_wait_writes_nothing() -> TestResult {
    let server = refusing_once("60").await;
    let client = client_for(&server, FakeTokens::rotating())?;
    assert!(slowed(&client, press()).await);
    Log::listen();

    for next in [press(), player_read(), saved_albums()] {
        assert!(slowed(&client, next.clone()).await, "{next:?}");
    }

    assert_eq!(Log::shipped(), [""; 0]);
    Ok(())
}

#[tokio::test]
async fn a_background_429_that_is_repeated_keeps_its_own_line() -> TestResult {
    Log::listen();
    let server = refusing_once("1").await;
    let client = client_for(&server, FakeTokens::rotating())?;

    client.send(album()).await?;

    assert_eq!(
        Log::shipped(),
        ["WARN elepe_spotify::http::client: Spotify rate limit; waiting wait_ms=1000 retries=1"]
    );
    assert_no_path();
    Ok(())
}

#[tokio::test]
async fn repeats_that_run_out_write_one_warning_and_each_repeat_is_at_debug() -> TestResult {
    let unreachable = ClientConfig {
        base_url: Url::parse("http://127.0.0.1:9/v1/")?,
        retry: fast_retries(),
        ..ClientConfig::default()
    };
    let server = always(ResponseTemplate::new(503)).await;
    for (client, fields) in [
        (
            client_for(&server, FakeTokens::rotating())?,
            "code=\"Server\" status=503 retries=3",
        ),
        (
            SpotifyHttp::new(FakeTokens::rotating(), unreachable)?,
            "code=\"Network\" retries=3",
        ),
    ] {
        Log::listen();

        assert!(client.send(album()).await.is_err());

        assert_eq!(
            Log::shipped(),
            [format!(
                "WARN elepe_spotify::http::client: Spotify call failed after every retry {fields}"
            )]
        );
        let repeats: Vec<_> = Log::lines()
            .into_iter()
            .filter(|line| line.contains("retrying Spotify call"))
            .collect();
        assert_eq!(repeats.len(), 3, "{repeats:?}");
        assert!(
            repeats.iter().all(|line| line.starts_with("DEBUG")),
            "{repeats:?}"
        );
        assert_no_path();
    }
    Ok(())
}

#[tokio::test]
async fn a_repeat_that_works_writes_nothing_that_is_kept() -> TestResult {
    Log::listen();
    let server = MockServer::start().await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(503))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    client.send(album()).await?;

    assert_eq!(Log::shipped(), [""; 0]);
    assert_eq!(request_count(&server).await, 2);
    assert_no_path();
    Ok(())
}
