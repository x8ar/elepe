//! Contract tests for the Spotify Connect playback adapter, against a
//! `wiremock` server that serves synthetic fixtures.

mod common;

use std::sync::Arc;
use std::time::Duration;

use common::{FakeTokens, TestResult, client_for};
use serde_json::{Value, json};
use surco_core::ports::{PlaybackPort, PlaybackSnapshot, PortErrorKind};
use surco_spotify::playback::SpotifyPlayback;
use wiremock::matchers::{body_json, method, path, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

const PLAYING: &str = include_str!("fixtures/player_state_playing.json");
const NO_ITEM: &str = include_str!("fixtures/player_state_no_item.json");
const SPARSE: &str = include_str!("fixtures/player_state_sparse.json");
const DEVICES: &str = include_str!("fixtures/devices.json");
const DEVICES_UNUSABLE: &str = include_str!("fixtures/devices_unusable.json");
const NO_DEVICE: &str = include_str!("fixtures/no_active_device.json");
const PREMIUM: &str = include_str!("fixtures/premium_required.json");
const QUOTA: &str = include_str!("fixtures/quota_exceeded.provisional.json");
const RESTRICTION: &str = include_str!("fixtures/pause_restriction_violated.json");

fn json_body(status: u16, raw: &str) -> ResponseTemplate {
    ResponseTemplate::new(status).set_body_raw(raw, "application/json")
}

fn playback(server: &MockServer) -> Result<SpotifyPlayback, Box<dyn std::error::Error>> {
    Ok(SpotifyPlayback::new(Arc::new(client_for(
        server,
        FakeTokens::rotating(),
    )?)))
}

fn uris(names: &[&str]) -> Vec<String> {
    names.iter().map(|n| format!("spotify:track:{n}")).collect()
}

async fn answer(server: &MockServer, verb: &str, route: &str, response: ResponseTemplate) {
    Mock::given(method(verb))
        .and(path(format!("/v1/me/player{route}")))
        .respond_with(response)
        .mount(server)
        .await;
}

/// The paths of every request the server saw, in order.
async fn seen(server: &MockServer) -> Vec<String> {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .iter()
        .map(|r| format!("{} {}", r.method, r.url.path()))
        .collect()
}

#[tokio::test]
async fn plays_exactly_the_side_uris_from_the_requested_track_and_position() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/play"))
        .and(body_json(json!({
            "uris": ["spotify:track:a", "spotify:track:b", "spotify:track:c"],
            "offset": { "position": 1 },
            "position_ms": 5_000
        })))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?
        .play_side(&uris(&["a", "b", "c"]), 1, 5_000)
        .await?;

    let requests = server.received_requests().await.unwrap_or_default();
    let play = requests
        .iter()
        .find(|r| r.url.path() == "/v1/me/player/play")
        .ok_or("no play request")?;
    let body: Value = serde_json::from_slice(&play.body)?;
    assert!(body.get("context_uri").is_none(), "an album context leaked");
    Ok(())
}

#[tokio::test]
async fn plays_the_first_track_from_the_start() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/play"))
        .and(body_json(json!({
            "uris": ["spotify:track:a"],
            "offset": { "position": 0 },
            "position_ms": 0
        })))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?.play_side(&uris(&["a"]), 0, 0).await?;
    Ok(())
}

#[tokio::test]
async fn turns_shuffle_and_repeat_off_before_the_side_starts() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/play", ResponseTemplate::new(204)).await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/shuffle"))
        .and(query_param("state", "false"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/repeat"))
        .and(query_param("state", "off"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?.play_side(&uris(&["a"]), 0, 0).await?;

    assert_eq!(
        seen(&server).await,
        [
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat",
            "PUT /v1/me/player/play"
        ]
    );
    Ok(())
}

/// With no active device the modes cannot be set before playing, so they are
/// set once the side has started (Spotify would otherwise keep shuffling).
#[tokio::test]
async fn retries_the_modes_after_starting_when_they_could_not_be_set_before() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/play", ResponseTemplate::new(204)).await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/shuffle"))
        .respond_with(json_body(404, NO_DEVICE))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    answer(&server, "PUT", "/shuffle", ResponseTemplate::new(204)).await;
    answer(&server, "PUT", "/repeat", ResponseTemplate::new(204)).await;

    playback(&server)?.play_side(&uris(&["a"]), 0, 0).await?;

    assert_eq!(
        seen(&server).await,
        [
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat",
            "PUT /v1/me/player/play",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat"
        ]
    );
    Ok(())
}

#[tokio::test]
async fn a_failure_to_reset_the_modes_does_not_fail_a_side_that_started() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/play", ResponseTemplate::new(204)).await;
    answer(&server, "PUT", "/shuffle", json_body(403, PREMIUM)).await;
    answer(&server, "PUT", "/repeat", json_body(429, QUOTA)).await;

    let result = playback(&server)?.play_side(&uris(&["a"]), 0, 0).await;

    assert_eq!(result, Ok(()));
    Ok(())
}

#[tokio::test]
async fn wakes_an_idle_desktop_app_by_playing_on_its_device() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/play"))
        .and(query_param_is_missing("device_id"))
        .respond_with(json_body(404, NO_DEVICE))
        .expect(1)
        .mount(&server)
        .await;
    answer(&server, "GET", "/devices", json_body(200, DEVICES)).await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/play"))
        .and(query_param("device_id", "dev-computer"))
        .and(body_json(json!({
            "uris": ["spotify:track:a", "spotify:track:b"],
            "offset": { "position": 1 },
            "position_ms": 2_000
        })))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?
        .play_side(&uris(&["a", "b"]), 1, 2_000)
        .await?;
    Ok(())
}

#[tokio::test]
async fn reports_no_device_when_nothing_usable_is_listed() -> TestResult {
    for devices in [r#"{"devices":[]}"#, DEVICES_UNUSABLE] {
        let server = MockServer::start().await;
        answer(&server, "PUT", "/play", json_body(404, NO_DEVICE)).await;
        answer(&server, "GET", "/devices", json_body(200, devices)).await;

        let error = playback(&server)?
            .play_side(&uris(&["a"]), 0, 0)
            .await
            .err()
            .ok_or("expected an error")?;

        assert_eq!(error.kind, PortErrorKind::NoActiveDevice);
        let plays = seen(&server)
            .await
            .iter()
            .filter(|r| r.ends_with("/play"))
            .count();
        assert_eq!(plays, 1, "a restricted device must not be tried");
    }
    Ok(())
}

#[tokio::test]
async fn pauses_the_player() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/pause"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?.pause().await?;
    Ok(())
}

#[tokio::test]
async fn pausing_a_player_that_is_already_paused_is_not_an_error() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/pause", json_body(403, RESTRICTION)).await;

    assert_eq!(playback(&server)?.pause().await, Ok(()));
    Ok(())
}

#[tokio::test]
async fn reads_the_state_of_a_playing_device() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(200, PLAYING)).await;

    let snapshot = playback(&server)?.state().await?;

    assert_eq!(
        snapshot,
        Some(PlaybackSnapshot {
            is_playing: true,
            track_uri: Some("spotify:track:fx2".to_owned()),
            progress_ms: 61_250,
        })
    );
    Ok(())
}

#[tokio::test]
async fn no_content_means_no_active_device() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;

    assert_eq!(playback(&server)?.state().await?, None);
    Ok(())
}

#[tokio::test]
async fn an_ad_or_empty_player_has_no_track() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(200, NO_ITEM)).await;

    let snapshot = playback(&server)?.state().await?;

    assert_eq!(
        snapshot,
        Some(PlaybackSnapshot {
            is_playing: false,
            track_uri: None,
            progress_ms: 1_500,
        })
    );
    Ok(())
}

#[tokio::test]
async fn missing_fields_read_as_a_stopped_player_at_zero() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(200, SPARSE)).await;

    let snapshot = playback(&server)?.state().await?;

    assert_eq!(
        snapshot,
        Some(PlaybackSnapshot {
            is_playing: false,
            track_uri: None,
            progress_ms: 0,
        })
    );
    Ok(())
}

#[tokio::test]
async fn a_body_that_is_not_json_is_an_unexpected_answer() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(200, "<html>")).await;

    let error = playback(&server)?
        .state()
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::Unexpected);
    Ok(())
}

#[tokio::test]
async fn typed_failures_reach_the_port_with_their_kind() -> TestResult {
    let cases: [(ResponseTemplate, PortErrorKind); 5] = [
        (json_body(404, NO_DEVICE), PortErrorKind::NoActiveDevice),
        (json_body(403, PREMIUM), PortErrorKind::PremiumRequired),
        (
            ResponseTemplate::new(429).insert_header("Retry-After", "120"),
            PortErrorKind::RateLimited {
                retry_after: Some(Duration::from_mins(2)),
            },
        ),
        (json_body(429, QUOTA), PortErrorKind::QuotaExceeded),
        (ResponseTemplate::new(401), PortErrorKind::Unauthorized),
    ];
    for (response, expected) in cases {
        let server = MockServer::start().await;
        // `/devices` is not served (404): the original failure must win.
        answer(&server, "PUT", "/play", response.clone()).await;
        answer(&server, "PUT", "/pause", response.clone()).await;
        answer(&server, "GET", "", response).await;
        // One client per call: a 429 blocks the limiter of the client that saw it.
        let play = playback(&server)?.play_side(&uris(&["a"]), 0, 0).await;
        let pause = playback(&server)?.pause().await;
        let state = playback(&server)?.state().await;

        for result in [play, pause, state.map(|_| ())] {
            let error = result.err().ok_or("expected an error")?;
            assert_eq!(error.kind, expected);
        }
    }
    Ok(())
}
