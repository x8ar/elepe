//! Contract tests for the recently-played adapter, against a `wiremock`
//! server that serves recorded-shape JSON fixtures.

mod common;

use std::sync::Arc;
use std::time::Duration;

use common::{
    CLIENT_ID, FakeTokens, NOON, OWNER, TestResult, client_for, client_with_pauses, later,
    pause_from_noon, quota_refusal, request_count,
};
use elepe_core::model::UtcMillis;
use elepe_core::ports::{
    LibraryPort, PlaySource, PortErrorKind, QuotaPauseRepo, RecentPlaysPort, RequestKind,
};
use elepe_core::shelf::sync_shelf;
use elepe_core::testing::{FakeClock, InMemoryQuotaPauses, InMemoryShelf};
use elepe_spotify::history::SpotifyRecentPlays;
use elepe_spotify::http::{ApiRequest, HttpError};
use elepe_spotify::library::SpotifyLibrary;
use serde_json::json;
use wiremock::matchers::{method, path, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

const PLAYED: &str = include_str!("fixtures/recently_played.json");
const SPARSE: &str = include_str!("fixtures/recently_played_sparse.json");

fn json_body(raw: &str) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_raw(raw, "application/json")
}

fn history(server: &MockServer) -> Result<SpotifyRecentPlays, Box<dyn std::error::Error>> {
    Ok(SpotifyRecentPlays::new(Arc::new(client_for(
        server,
        FakeTokens::rotating(),
    )?)))
}

#[tokio::test]
async fn maps_each_play_with_its_title_artists_time_and_context() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player/recently-played"))
        .and(query_param("limit", "50"))
        .and(query_param_is_missing("after"))
        .respond_with(json_body(PLAYED))
        .mount(&server)
        .await;

    let plays = history(&server)?.recently_played(None).await?;

    assert_eq!(plays.len(), 3);
    assert_eq!(plays[0].track_uri, "spotify:track:t3");
    assert_eq!(plays[0].title, "Fixture Track Three");
    assert_eq!(plays[0].artists, ["Fixture Artist, the Band", "Guest"]);
    assert_eq!(plays[0].played_at, UtcMillis(1_760_000_300_123));
    assert_eq!(plays[0].context_uri.as_deref(), Some("spotify:album:alb1"));
    assert_eq!(plays[0].source, PlaySource::RecentlyPlayed);
    // A play without a context, and a time written without a fraction.
    assert_eq!(plays[1].context_uri, None);
    assert_eq!(plays[2].played_at, UtcMillis(1_759_999_900_000));
    Ok(())
}

#[tokio::test]
async fn asks_only_for_plays_after_the_cursor() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player/recently-played"))
        .and(query_param("after", "1760000100000"))
        .respond_with(json_body(PLAYED))
        .expect(1)
        .mount(&server)
        .await;

    history(&server)?
        .recently_played(Some(UtcMillis(1_760_000_100_000)))
        .await?;
    Ok(())
}

#[tokio::test]
async fn never_returns_a_play_at_or_before_the_cursor() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player/recently-played"))
        .respond_with(json_body(PLAYED))
        .mount(&server)
        .await;

    // The newest fixture play is exactly at the cursor: it was seen already.
    let plays = history(&server)?
        .recently_played(Some(UtcMillis(1_760_000_300_123)))
        .await?;

    assert_eq!(plays.len(), 0);
    Ok(())
}

#[tokio::test]
async fn skips_entries_it_cannot_use_instead_of_failing_the_poll() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player/recently-played"))
        .respond_with(json_body(SPARSE))
        .mount(&server)
        .await;

    let plays = history(&server)?.recently_played(None).await?;

    assert_eq!(plays.len(), 1);
    assert_eq!(plays[0].track_uri, "spotify:track:ok");
    assert_eq!(plays[0].title, "Bare track");
    assert_eq!(plays[0].artists, Vec::<String>::new());
    assert_eq!(plays[0].context_uri, None);
    Ok(())
}

#[tokio::test]
async fn a_refused_request_is_an_error_not_an_empty_history() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player/recently-played"))
        .respond_with(ResponseTemplate::new(403).set_body_json(json!({
            "error": { "status": 403, "message": "Insufficient client scope" }
        })))
        .mount(&server)
        .await;

    let error = history(&server)?.recently_played(None).await.unwrap_err();

    assert_eq!(error.kind, PortErrorKind::Unexpected);
    Ok(())
}

#[tokio::test]
async fn a_refused_poll_pauses_the_recent_plays_alone_and_resumes_at_the_cursor() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/me/player/recently-played"))
        .respond_with(quota_refusal(None))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(path("/v1/me/player/recently-played"))
        .and(query_param("after", "1760000100000"))
        .respond_with(json_body(PLAYED))
        .mount(&server)
        .await;
    let client = Arc::new(client_for(&server, FakeTokens::rotating())?);
    let history = SpotifyRecentPlays::new(client.clone());
    let cursor = Some(UtcMillis(1_760_000_100_000));

    let refused = history.recently_played(cursor).await.unwrap_err();
    let again = history.recently_played(cursor).await.unwrap_err();

    assert_eq!(
        refused.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(
        again.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(request_count(&server).await, 1);
    let probe = |kind| client.send(ApiRequest::get("probe").kind(kind));
    let recent = probe(RequestKind::RecentPlays).await;
    assert!(
        matches!(recent, Err(HttpError::QuotaExceeded { .. })),
        "{recent:?}"
    );
    let account = probe(RequestKind::Account).await;
    assert!(
        matches!(account, Err(HttpError::NotFound)),
        "sent: {account:?}"
    );

    later(Duration::from_secs(3601)).await;
    history.recently_played(cursor).await?;
    Ok(())
}

#[tokio::test]
async fn a_pause_of_the_saved_albums_does_not_stop_the_poll() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/me/albums"))
        .respond_with(quota_refusal(None))
        .mount(&server)
        .await;
    Mock::given(path("/v1/me/player/recently-played"))
        .respond_with(json_body(PLAYED))
        .expect(1)
        .mount(&server)
        .await;
    let client = Arc::new(client_for(&server, FakeTokens::rotating())?);
    let _ = SpotifyLibrary::new(client.clone()).saved_albums(None).await;

    let plays = SpotifyRecentPlays::new(client)
        .recently_played(None)
        .await?;

    assert_eq!(plays.len(), 3);
    Ok(())
}

#[tokio::test]
async fn a_saved_pause_of_the_recent_plays_stops_the_poll_at_startup() -> TestResult {
    let server = MockServer::start().await;
    let pauses = Arc::new(InMemoryQuotaPauses::default());
    pauses
        .save(OWNER, &pause_from_noon(RequestKind::RecentPlays, -1, 2))
        .await?;
    let clock = Arc::new(FakeClock::new(UtcMillis(NOON)));
    let client = Arc::new(client_with_pauses(&server, pauses, clock, CLIENT_ID)?);

    let error = SpotifyRecentPlays::new(client.clone())
        .recently_played(None)
        .await
        .unwrap_err();

    assert_eq!(
        error.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(request_count(&server).await, 0);

    // The same pause leaves a refresh of the shelf alone.
    Mock::given(path("/v1/me/albums"))
        .respond_with(json_body(r#"{ "items": [], "next": null }"#))
        .expect(1)
        .mount(&server)
        .await;
    sync_shelf(&SpotifyLibrary::new(client), &InMemoryShelf::default()).await?;
    Ok(())
}
