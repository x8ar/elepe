//! Contract tests for the recently-played adapter, against a `wiremock`
//! server that serves recorded-shape JSON fixtures.

mod common;

use std::sync::Arc;

use common::{FakeTokens, TestResult, client_for};
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PlaySource, PortErrorKind, RecentPlaysPort};
use elepe_spotify::history::SpotifyRecentPlays;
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
