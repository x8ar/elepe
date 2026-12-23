//! Contract tests for the Spotify Connect playback adapter, against a
//! `wiremock` server that serves synthetic fixtures.

mod common;

use std::sync::Arc;
use std::time::Duration;

use common::{FakeTokens, TestResult, client_for, fast_retries, later};
use elepe_core::ports::{
    DeviceVolume, PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind, PortResult,
};
use elepe_spotify::http::{ClientConfig, RetryPolicy, SpotifyHttp};
use elepe_spotify::playback::SpotifyPlayback;
use serde_json::{Value, json};
use url::Url;
use wiremock::matchers::{body_json, method, path, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

const PLAYING: &str = include_str!("fixtures/player_state_playing.json");
const NO_ITEM: &str = include_str!("fixtures/player_state_no_item.json");
const SPARSE: &str = include_str!("fixtures/player_state_sparse.json");
const DEVICES: &str = include_str!("fixtures/devices.json");
const DEVICES_UNUSABLE: &str = include_str!("fixtures/devices_unusable.json");
const DEVICES_WITH_VOLUME: &str = include_str!("fixtures/devices_with_volume.json");
const NO_DEVICE: &str = include_str!("fixtures/no_active_device.json");
const PREMIUM: &str = include_str!("fixtures/premium_required.json");
const QUOTA: &str = include_str!("fixtures/quota_exceeded.provisional.json");
const FIXED_VOLUME: &str = include_str!("fixtures/player_state_fixed_volume.json");
const NO_PERCENT: &str = include_str!("fixtures/player_state_no_volume_percent.json");
const VOLUME_DISALLOWED: &str = include_str!("fixtures/volume_control_disallow.json");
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
            "GET /v1/me/player",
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
            "GET /v1/me/player",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat",
            "PUT /v1/me/player/play",
            "GET /v1/me/player",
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

// --- priming ---

const ALBUM: &str = "spotify:album:x";
const TRACK: &str = "spotify:track:b";

/// Answers the two mode writes with `204`, so a test that expects none can
/// tell they were not sent.
async fn mount_mode_writes(server: &MockServer) {
    for route in ["/shuffle", "/repeat"] {
        answer(server, "PUT", route, ResponseTemplate::new(204)).await;
    }
}

#[tokio::test]
async fn a_prime_sends_the_album_as_context_at_the_track_and_never_the_side_uris() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/play"))
        .and(body_json(json!({
            "context_uri": ALBUM,
            "offset": { "uri": TRACK },
            "position_ms": 50_000
        })))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    mount_mode_writes(&server).await;

    playback(&server)?.prime(ALBUM, TRACK, 50_000).await?;

    let requests = server.received_requests().await.unwrap_or_default();
    let play = requests
        .iter()
        .find(|r| r.url.path() == "/v1/me/player/play")
        .ok_or("no play request")?;
    let body: Value = serde_json::from_slice(&play.body)?;
    assert!(body.get("uris").is_none(), "the side's queue leaked");
    Ok(())
}

/// The context can bring shuffle back, so both modes are switched off after
/// it, and nothing reads the player: the listener's remembered modes are
/// untouched.
#[tokio::test]
async fn a_prime_switches_shuffle_then_repeat_off_after_the_play_and_reads_nothing() -> TestResult {
    let server = MockServer::start().await;
    mount_player_writes(&server).await;

    playback(&server)?.prime(ALBUM, TRACK, 0).await?;

    assert_eq!(
        seen(&server).await,
        [
            "PUT /v1/me/player/play",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat"
        ]
    );
    assert_eq!(mode_changes(&server).await, ["shuffle=false", "repeat=off"]);
    Ok(())
}

/// A prime leaves what the adapter remembered for `release` alone: the modes
/// it restores are the listener's, read before the side first played.
#[tokio::test]
async fn a_prime_does_not_change_what_release_puts_back() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "context")).await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    adapter.prime(ALBUM, TRACK, 0).await?;
    adapter.release().await?;

    assert_eq!(
        mode_changes(&server).await,
        [
            "shuffle=false",
            "repeat=off",
            "shuffle=false",
            "repeat=off",
            "shuffle=true",
            "repeat=context"
        ]
    );
    Ok(())
}

#[tokio::test]
async fn a_prime_with_no_active_device_plays_once_more_on_the_device_by_id_then_resets_the_modes()
-> TestResult {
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
            "context_uri": ALBUM,
            "offset": { "uri": TRACK },
            "position_ms": 2_000
        })))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    mount_mode_writes(&server).await;

    playback(&server)?.prime(ALBUM, TRACK, 2_000).await?;

    assert_eq!(
        seen(&server).await,
        [
            "PUT /v1/me/player/play",
            "GET /v1/me/player/devices",
            "PUT /v1/me/player/play",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat"
        ]
    );
    Ok(())
}

#[tokio::test]
async fn a_prime_that_fails_is_returned_and_resets_no_mode() -> TestResult {
    let cases: [(ResponseTemplate, PortErrorKind); 2] = [
        (json_body(403, PREMIUM), PortErrorKind::PremiumRequired),
        (ResponseTemplate::new(401), PortErrorKind::Unauthorized),
    ];
    for (response, expected) in cases {
        let server = MockServer::start().await;
        answer(&server, "PUT", "/play", response).await;
        mount_mode_writes(&server).await;

        let error = playback(&server)?
            .prime(ALBUM, TRACK, 0)
            .await
            .err()
            .ok_or("expected an error")?;

        assert_eq!(error.kind, expected);
        // The client may send the play again after a token refresh (a 401);
        // what matters is that nothing else was: no device list, no mode.
        let requests = seen(&server).await;
        assert!(!requests.is_empty(), "the play was never sent");
        assert!(
            requests.iter().all(|r| r == "PUT /v1/me/player/play"),
            "{requests:?}"
        );
    }
    Ok(())
}

#[tokio::test]
async fn a_prime_with_no_device_to_wake_fails_with_no_active_device_and_resets_no_mode()
-> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/play", json_body(404, NO_DEVICE)).await;
    answer(&server, "GET", "/devices", json_body(200, DEVICES_UNUSABLE)).await;
    mount_mode_writes(&server).await;

    let error = playback(&server)?
        .prime(ALBUM, TRACK, 0)
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::NoActiveDevice);
    assert_eq!(
        seen(&server).await,
        ["PUT /v1/me/player/play", "GET /v1/me/player/devices"]
    );
    Ok(())
}

#[tokio::test]
async fn a_failure_to_reset_the_modes_does_not_fail_a_prime_that_started() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/play", ResponseTemplate::new(204)).await;
    answer(&server, "PUT", "/shuffle", json_body(403, PREMIUM)).await;
    answer(&server, "PUT", "/repeat", json_body(429, QUOTA)).await;

    let result = playback(&server)?.prime(ALBUM, TRACK, 0).await;

    assert_eq!(result, Ok(()));
    assert_eq!(
        seen(&server).await,
        [
            "PUT /v1/me/player/play",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat"
        ],
        "both modes were still tried"
    );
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
            volume: DeviceVolume::Percent(40),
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
            volume: DeviceVolume::Unsupported,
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
            volume: DeviceVolume::Unsupported,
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

/// A rate limit seen by an earlier request of the same call reports what is
/// left of the delay, a hair under or over the header: compare rounded seconds.
fn rounded_seconds(kind: PortErrorKind) -> PortErrorKind {
    match kind {
        PortErrorKind::RateLimited {
            retry_after: Some(delay),
        } => PortErrorKind::RateLimited {
            retry_after: Some(Duration::from_secs(
                (delay + Duration::from_millis(500)).as_secs(),
            )),
        },
        other => other,
    }
}

#[tokio::test]
async fn the_quota_wait_reaches_the_port() -> TestResult {
    let cases = [
        (
            json_body(429, QUOTA).insert_header("Retry-After", "120"),
            Some(Duration::from_mins(2)),
        ),
        (json_body(429, QUOTA), None),
    ];
    for (response, retry_after) in cases {
        let server = MockServer::start().await;
        answer(&server, "PUT", "/pause", response).await;

        let error = playback(&server)?
            .pause()
            .await
            .err()
            .ok_or("expected an error")?;

        assert_eq!(error.kind, PortErrorKind::QuotaExceeded { retry_after });
    }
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
        (
            json_body(429, QUOTA),
            PortErrorKind::QuotaExceeded { retry_after: None },
        ),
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
            assert_eq!(rounded_seconds(error.kind), expected);
        }
    }
    Ok(())
}

// --- the listener's shuffle and repeat settings ---

/// `GET /me/player` for a player in the given modes.
fn player_in(shuffle: bool, repeat: &str) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(json!({
        "device": { "id": "dev-computer", "is_active": true },
        "shuffle_state": shuffle,
        "repeat_state": repeat,
        "is_playing": false
    }))
}

/// The shuffle and repeat changes the server received, as `mode=state`.
async fn mode_changes(server: &MockServer) -> Vec<String> {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .iter()
        .filter(|r| r.method.as_str() == "PUT")
        .filter_map(|r| {
            let mode = r.url.path().strip_prefix("/v1/me/player/")?;
            let state = r.url.query_pairs().find(|(key, _)| key == "state")?;
            matches!(mode, "shuffle" | "repeat").then(|| format!("{mode}={}", state.1))
        })
        .collect()
}

async fn mount_player_writes(server: &MockServer) {
    for route in ["/play", "/shuffle", "/repeat"] {
        answer(server, "PUT", route, ResponseTemplate::new(204)).await;
    }
}

#[tokio::test]
async fn puts_the_listeners_modes_back_when_the_record_goes_back_in_its_sleeve() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "context")).await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    adapter.release().await?;

    assert_eq!(
        mode_changes(&server).await,
        [
            "shuffle=false",
            "repeat=off",
            "shuffle=true",
            "repeat=context"
        ]
    );
    Ok(())
}

#[tokio::test]
async fn puts_back_only_the_modes_it_changed() -> TestResult {
    let cases: [(bool, &str, &[&str]); 4] = [
        (false, "off", &[]),
        (true, "off", &["shuffle=true"]),
        (false, "track", &["repeat=track"]),
        (true, "track", &["shuffle=true", "repeat=track"]),
    ];
    for (shuffle, repeat, restored) in cases {
        let server = MockServer::start().await;
        answer(&server, "GET", "", player_in(shuffle, repeat)).await;
        mount_player_writes(&server).await;
        let adapter = playback(&server)?;

        adapter.play_side(&uris(&["a"]), 0, 0).await?;
        adapter.release().await?;

        let changes = mode_changes(&server).await;
        assert_eq!(&changes[..2], ["shuffle=false", "repeat=off"]);
        assert_eq!(
            &changes[2..],
            restored,
            "shuffle {shuffle}, repeat {repeat}"
        );
    }
    Ok(())
}

/// A second side is played after the first one already switched the modes
/// off: only what the listener had before the first side counts.
#[tokio::test]
async fn remembers_the_modes_of_the_first_play_only() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player"))
        .respond_with(player_in(true, "context"))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    answer(&server, "GET", "", player_in(false, "off")).await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    adapter.play_side(&uris(&["b"]), 0, 0).await?;
    adapter.release().await?;

    let reads = seen(&server)
        .await
        .iter()
        .filter(|r| *r == "GET /v1/me/player")
        .count();
    assert_eq!(reads, 1);
    let changes = mode_changes(&server).await;
    assert_eq!(
        &changes[changes.len() - 2..],
        ["shuffle=true", "repeat=context"]
    );
    Ok(())
}

#[tokio::test]
async fn a_record_that_never_played_leaves_the_player_untouched() -> TestResult {
    let server = MockServer::start().await;

    playback(&server)?.release().await?;

    assert_eq!(seen(&server).await, Vec::<String>::new());
    Ok(())
}

#[tokio::test]
async fn releasing_twice_restores_only_once() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "off")).await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;
    adapter.play_side(&uris(&["a"]), 0, 0).await?;

    adapter.release().await?;
    adapter.release().await?;

    let restores = mode_changes(&server)
        .await
        .iter()
        .filter(|c| *c == "shuffle=true")
        .count();
    assert_eq!(restores, 1);
    Ok(())
}

/// With no active device the modes can be neither read nor set before the
/// side starts; once it has, they are read (still the listener's) and then
/// switched off.
#[tokio::test]
async fn reads_the_modes_after_the_wake_up_when_there_was_no_active_device() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player"))
        .respond_with(ResponseTemplate::new(204))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    answer(&server, "GET", "", player_in(true, "track")).await;
    for route in ["/shuffle", "/repeat"] {
        Mock::given(method("PUT"))
            .and(path(format!("/v1/me/player{route}")))
            .respond_with(json_body(404, NO_DEVICE))
            .up_to_n_times(1)
            .mount(&server)
            .await;
    }
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    adapter.release().await?;

    assert_eq!(
        seen(&server).await[..7],
        [
            "GET /v1/me/player",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat",
            "PUT /v1/me/player/play",
            "GET /v1/me/player",
            "PUT /v1/me/player/shuffle",
            "PUT /v1/me/player/repeat"
        ]
    );
    let changes = mode_changes(&server).await;
    assert_eq!(
        &changes[changes.len() - 2..],
        ["shuffle=true", "repeat=track"]
    );
    Ok(())
}

#[tokio::test]
async fn an_unreadable_player_does_not_fail_the_side_and_leaves_nothing_to_restore() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(403, PREMIUM)).await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    adapter.release().await?;

    assert_eq!(mode_changes(&server).await, ["shuffle=false", "repeat=off"]);
    Ok(())
}

#[tokio::test]
async fn a_failed_restore_is_reported_and_can_be_tried_again() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "off")).await;
    answer(&server, "PUT", "/play", ResponseTemplate::new(204)).await;
    answer(&server, "PUT", "/repeat", ResponseTemplate::new(204)).await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/shuffle"))
        .respond_with(ResponseTemplate::new(204))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/shuffle"))
        .respond_with(json_body(403, PREMIUM))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    answer(&server, "PUT", "/shuffle", ResponseTemplate::new(204)).await;
    let adapter = playback(&server)?;
    adapter.play_side(&uris(&["a"]), 0, 0).await?;

    let first = adapter.release().await;
    let second = adapter.release().await;

    assert_eq!(
        first.err().map(|e| e.kind),
        Some(PortErrorKind::PremiumRequired)
    );
    assert_eq!(second, Ok(()));
    let changes = mode_changes(&server).await;
    assert_eq!(&changes[2..], ["shuffle=true", "shuffle=true"]);
    Ok(())
}

// --- volume ---

#[tokio::test]
async fn sets_the_volume_with_a_put_and_the_percent_in_the_query() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/volume"))
        .and(query_param("volume_percent", "35"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?.set_volume(35).await?;

    assert_eq!(seen(&server).await, ["PUT /v1/me/player/volume"]);
    Ok(())
}

#[tokio::test]
async fn a_percent_above_100_is_sent_as_100() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/volume"))
        .and(query_param("volume_percent", "100"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?.set_volume(250).await?;
    Ok(())
}

#[tokio::test]
async fn a_volume_change_with_no_device_says_so() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/volume", json_body(404, NO_DEVICE)).await;

    let error = playback(&server)?
        .set_volume(20)
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::NoActiveDevice);
    Ok(())
}

/// The shape of this answer (403, `reason: VOLUME_CONTROL_DISALLOW`) is not
/// recorded from a live device yet; the fixture is an assumption (G3).
#[tokio::test]
async fn a_device_with_a_fixed_volume_is_unsupported_not_a_failure_to_retry() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/volume", json_body(403, VOLUME_DISALLOWED)).await;

    let error = playback(&server)?
        .set_volume(20)
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::Unsupported);
    assert!(!error.is_retryable());
    Ok(())
}

#[tokio::test]
async fn any_other_403_on_the_volume_keeps_its_old_meaning() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/volume", json_body(403, RESTRICTION)).await;

    let error = playback(&server)?
        .set_volume(20)
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::Unexpected);
    Ok(())
}

#[tokio::test]
async fn the_snapshot_reads_the_volume_of_the_device() -> TestResult {
    let cases = [
        (PLAYING, DeviceVolume::Percent(40), "reports a percent"),
        (
            FIXED_VOLUME,
            DeviceVolume::Unsupported,
            "does not support it",
        ),
        (NO_PERCENT, DeviceVolume::Unsupported, "reports no percent"),
        (SPARSE, DeviceVolume::Unsupported, "reports nothing"),
        (NO_ITEM, DeviceVolume::Unsupported, "has no volume fields"),
    ];
    for (fixture, expected, why) in cases {
        let server = MockServer::start().await;
        answer(&server, "GET", "", json_body(200, fixture)).await;

        let snapshot = playback(&server)?.state().await?.ok_or("a snapshot")?;

        assert_eq!(snapshot.volume, expected, "a device that {why}");
    }
    Ok(())
}

// --- the volume of an idle device ---

#[tokio::test]
async fn with_an_active_device_the_volume_comes_from_the_player_and_no_device_list_is_asked()
-> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(200, PLAYING)).await;
    Mock::given(method("GET"))
        .and(path("/v1/me/player/devices"))
        .respond_with(json_body(200, DEVICES_WITH_VOLUME))
        .expect(0)
        .mount(&server)
        .await;

    let volume = playback(&server)?.volume().await?;

    assert_eq!(volume, Some(DeviceVolume::Percent(40)));
    assert_eq!(seen(&server).await, ["GET /v1/me/player"]);
    Ok(())
}

#[tokio::test]
async fn with_no_active_device_the_volume_is_that_of_the_device_a_drop_would_wake() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    answer(
        &server,
        "GET",
        "/devices",
        json_body(200, DEVICES_WITH_VOLUME),
    )
    .await;

    let volume = playback(&server)?.volume().await?;

    // The Computer, not the phone listed before it, and not the restricted tablet.
    assert_eq!(volume, Some(DeviceVolume::Percent(40)));
    assert_eq!(
        seen(&server).await,
        ["GET /v1/me/player", "GET /v1/me/player/devices"]
    );
    Ok(())
}

#[tokio::test]
async fn an_idle_device_without_volume_support_is_unsupported() -> TestResult {
    let cases = [
        r#"{"devices":[{"id":"d","type":"Computer","supports_volume":false,"volume_percent":55}]}"#,
        r#"{"devices":[{"id":"d","type":"Computer","supports_volume":true}]}"#,
        r#"{"devices":[{"id":"d","type":"Computer"}]}"#,
    ];
    for devices in cases {
        let server = MockServer::start().await;
        answer(&server, "GET", "", ResponseTemplate::new(204)).await;
        answer(&server, "GET", "/devices", json_body(200, devices)).await;

        let volume = playback(&server)?.volume().await?;

        assert_eq!(volume, Some(DeviceVolume::Unsupported), "{devices}");
    }
    Ok(())
}

#[tokio::test]
async fn no_device_listed_or_a_list_that_cannot_be_read_is_no_device() -> TestResult {
    let lists = [
        Some(json_body(200, r#"{"devices":[]}"#)),
        Some(json_body(200, DEVICES_UNUSABLE)),
        Some(ResponseTemplate::new(401)),
        None,
    ];
    for list in lists {
        let server = MockServer::start().await;
        answer(&server, "GET", "", ResponseTemplate::new(204)).await;
        if let Some(list) = list {
            answer(&server, "GET", "/devices", list).await;
        }

        let volume = playback(&server)?.volume().await?;

        assert_eq!(volume, None);
    }
    Ok(())
}

#[tokio::test]
async fn an_error_from_the_first_read_is_returned_and_no_list_is_asked() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", json_body(403, PREMIUM)).await;

    let error = playback(&server)?
        .volume()
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::PremiumRequired);
    assert_eq!(seen(&server).await, ["GET /v1/me/player"]);
    Ok(())
}

#[tokio::test]
async fn with_no_active_device_a_volume_change_is_sent_once_more_to_that_device_by_id() -> TestResult
{
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/volume"))
        .and(query_param_is_missing("device_id"))
        .respond_with(json_body(404, NO_DEVICE))
        .expect(1)
        .mount(&server)
        .await;
    answer(
        &server,
        "GET",
        "/devices",
        json_body(200, DEVICES_WITH_VOLUME),
    )
    .await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/volume"))
        .and(query_param("device_id", "dev-computer"))
        .and(query_param("volume_percent", "20"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;

    playback(&server)?.set_volume(20).await?;

    assert_eq!(
        seen(&server).await,
        [
            "PUT /v1/me/player/volume",
            "GET /v1/me/player/devices",
            "PUT /v1/me/player/volume"
        ]
    );
    Ok(())
}

#[tokio::test]
async fn with_no_device_to_wake_a_volume_change_fails_with_no_active_device() -> TestResult {
    let lists = [r#"{"devices":[]}"#, DEVICES_UNUSABLE];
    for devices in lists {
        let server = MockServer::start().await;
        answer(&server, "PUT", "/volume", json_body(404, NO_DEVICE)).await;
        answer(&server, "GET", "/devices", json_body(200, devices)).await;

        let error = playback(&server)?
            .set_volume(20)
            .await
            .err()
            .ok_or("expected an error")?;

        assert_eq!(error.kind, PortErrorKind::NoActiveDevice);
        let puts = seen(&server)
            .await
            .iter()
            .filter(|request| request.starts_with("PUT"))
            .count();
        assert_eq!(puts, 1, "no device to retry on");
    }
    Ok(())
}

#[tokio::test]
async fn a_volume_change_that_fails_for_another_reason_is_not_retried_on_a_device() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "PUT", "/volume", json_body(403, VOLUME_DISALLOWED)).await;
    answer(
        &server,
        "GET",
        "/devices",
        json_body(200, DEVICES_WITH_VOLUME),
    )
    .await;

    let error = playback(&server)?
        .set_volume(20)
        .await
        .err()
        .ok_or("expected an error")?;

    assert_eq!(error.kind, PortErrorKind::Unsupported);
    assert_eq!(seen(&server).await, ["PUT /v1/me/player/volume"]);
    Ok(())
}

// --- a request to slow down ---

#[tokio::test]
async fn a_refused_read_of_the_player_leaves_the_listeners_presses_going_out() -> TestResult {
    let slow_down = || ResponseTemplate::new(429).insert_header("Retry-After", "60");

    // The state, the volume, and the device list the volume falls back to.
    for read in ["state", "volume", "device list"] {
        let server = MockServer::start().await;
        if read == "device list" {
            answer(&server, "GET", "", ResponseTemplate::new(204)).await;
            answer(&server, "GET", "/devices", slow_down()).await;
        } else {
            answer(&server, "GET", "", slow_down()).await;
        }
        answer(&server, "PUT", "/pause", ResponseTemplate::new(204)).await;
        let adapter = playback(&server)?;
        match read {
            "state" => assert!(adapter.state().await.is_err()),
            _ => {
                let _ = adapter.volume().await;
            }
        }

        assert_eq!(adapter.pause().await, Ok(()), "{read}");
    }
    Ok(())
}

// --- a press is all of its requests ---

/// An adapter whose client adds no jitter to a wait, so that after a
/// `Retry-After: 0` the limiter holds nothing: only the adapter's own stop can
/// keep the next request back.
fn eager(server: &MockServer) -> Result<SpotifyPlayback, Box<dyn std::error::Error>> {
    let config = ClientConfig {
        base_url: Url::parse(&format!("{}/v1/", server.uri()))?,
        retry: RetryPolicy {
            backoff_base: Duration::ZERO,
            ..fast_retries()
        },
        ..ClientConfig::default()
    };
    let client = SpotifyHttp::new(FakeTokens::rotating(), config)?;
    Ok(SpotifyPlayback::new(Arc::new(client)))
}

/// A request to slow down that asks for no wait at all.
fn slow_down() -> ResponseTemplate {
    ResponseTemplate::new(429).insert_header("Retry-After", "0")
}

/// Answers one request of the route with `response`, so that the next mounted
/// mock answers the following ones.
async fn once(server: &MockServer, verb: &str, route: &str, response: ResponseTemplate) {
    Mock::given(method(verb))
        .and(path(format!("/v1/me/player{route}")))
        .respond_with(response)
        .up_to_n_times(1)
        .mount(server)
        .await;
}

fn assert_slowed<T: std::fmt::Debug>(result: &PortResult<T>) {
    assert!(
        matches!(
            result,
            Err(PortError {
                kind: PortErrorKind::RateLimited { .. },
                ..
            })
        ),
        "{result:?}"
    );
}

const READ: &str = "GET /v1/me/player";
const LIST: &str = "GET /v1/me/player/devices";
const PLAY: &str = "PUT /v1/me/player/play";
const SHUFFLE: &str = "PUT /v1/me/player/shuffle";
const REPEAT: &str = "PUT /v1/me/player/repeat";

#[tokio::test]
async fn a_refused_mode_read_fails_the_drop_and_the_next_drop_reads_the_modes_again() -> TestResult
{
    let server = MockServer::start().await;
    once(&server, "GET", "", slow_down()).await;
    answer(&server, "GET", "", player_in(true, "off")).await;
    mount_player_writes(&server).await;
    let adapter = eager(&server)?;

    assert_slowed(&adapter.play_side(&uris(&["a"]), 0, 0).await);
    assert_eq!(seen(&server).await, [READ]);

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    assert_eq!(seen(&server).await, [READ, READ, SHUFFLE, REPEAT, PLAY]);
    Ok(())
}

#[tokio::test]
async fn a_refused_mode_write_before_the_side_starts_sends_no_more_of_the_drop() -> TestResult {
    let cases: [(&str, &[&str]); 2] = [
        ("/shuffle", &[READ, SHUFFLE]),
        ("/repeat", &[READ, SHUFFLE, REPEAT]),
    ];
    for (route, sent) in cases {
        let server = MockServer::start().await;
        answer(&server, "GET", "", player_in(true, "off")).await;
        once(&server, "PUT", route, slow_down()).await;
        mount_player_writes(&server).await;

        assert_slowed(&eager(&server)?.play_side(&uris(&["a"]), 0, 0).await);

        assert_eq!(seen(&server).await, sent, "{route}");
    }
    Ok(())
}

#[tokio::test]
async fn a_refused_play_fails_the_drop_and_nothing_follows() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "off")).await;
    once(&server, "PUT", "/play", slow_down()).await;
    mount_player_writes(&server).await;

    assert_slowed(&eager(&server)?.play_side(&uris(&["a"]), 0, 0).await);

    assert_eq!(seen(&server).await, [READ, SHUFFLE, REPEAT, PLAY]);
    Ok(())
}

#[tokio::test]
async fn a_refused_device_list_or_play_on_the_device_fails_the_drop_and_the_prime() -> TestResult {
    for refused in ["/devices", "/play"] {
        for prime in [false, true] {
            let server = MockServer::start().await;
            answer(&server, "GET", "", player_in(true, "off")).await;
            once(&server, "PUT", "/play", json_body(404, NO_DEVICE)).await;
            if refused == "/devices" {
                once(&server, "GET", "/devices", slow_down()).await;
            } else {
                answer(&server, "GET", "/devices", json_body(200, DEVICES)).await;
                once(&server, "PUT", "/play", slow_down()).await;
            }
            mount_player_writes(&server).await;
            let adapter = eager(&server)?;

            let result = if prime {
                adapter.prime(ALBUM, TRACK, 0).await
            } else {
                adapter.play_side(&uris(&["a"]), 0, 0).await
            };

            assert_slowed(&result);
            let mut sent = if prime {
                vec![PLAY, LIST]
            } else {
                vec![READ, SHUFFLE, REPEAT, PLAY, LIST]
            };
            if refused == "/play" {
                sent.push(PLAY);
            }
            assert_eq!(seen(&server).await, sent, "{refused}, prime: {prime}");
        }
    }
    Ok(())
}

/// The modes could not be set before the side started, so they are set after
/// it: a refusal there stops the rest, and the side still counts as started.
#[tokio::test]
async fn a_refused_mode_write_after_the_side_starts_stops_the_rest_and_keeps_the_side() -> TestResult
{
    let cases: [(&str, &[&str]); 2] = [
        ("/shuffle", &[READ, SHUFFLE, REPEAT, PLAY, SHUFFLE]),
        ("/repeat", &[READ, SHUFFLE, REPEAT, PLAY, SHUFFLE, REPEAT]),
    ];
    for (route, sent) in cases {
        let server = MockServer::start().await;
        answer(&server, "GET", "", player_in(true, "off")).await;
        once(&server, "PUT", route, json_body(404, NO_DEVICE)).await;
        once(&server, "PUT", route, slow_down()).await;
        mount_player_writes(&server).await;

        let result = eager(&server)?.play_side(&uris(&["a"]), 0, 0).await;

        assert_eq!(result, Ok(()), "{route}");
        assert_eq!(seen(&server).await, sent, "{route}");
    }
    Ok(())
}

/// With no active device the modes are read once the side has started. A
/// refusal there sends no mode write, and the next drop reads them again.
#[tokio::test]
async fn a_refused_mode_read_after_the_side_starts_stops_the_rest_and_keeps_the_side() -> TestResult
{
    let server = MockServer::start().await;
    once(&server, "GET", "", ResponseTemplate::new(204)).await;
    once(&server, "GET", "", slow_down()).await;
    answer(&server, "GET", "", player_in(true, "context")).await;
    once(&server, "PUT", "/shuffle", json_body(404, NO_DEVICE)).await;
    once(&server, "PUT", "/repeat", json_body(404, NO_DEVICE)).await;
    mount_player_writes(&server).await;
    let adapter = eager(&server)?;

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    assert_eq!(seen(&server).await, [READ, SHUFFLE, REPEAT, PLAY, READ]);

    adapter.play_side(&uris(&["b"]), 0, 0).await?;
    adapter.release().await?;
    let changes = mode_changes(&server).await;
    assert_eq!(
        &changes[changes.len() - 2..],
        ["shuffle=true", "repeat=context"]
    );
    Ok(())
}

#[tokio::test]
async fn a_refused_mode_write_of_a_prime_stops_the_rest_and_keeps_the_prime() -> TestResult {
    let server = MockServer::start().await;
    once(&server, "PUT", "/shuffle", slow_down()).await;
    mount_player_writes(&server).await;

    let result = eager(&server)?.prime(ALBUM, TRACK, 0).await;

    assert_eq!(result, Ok(()));
    assert_eq!(seen(&server).await, [PLAY, SHUFFLE]);
    Ok(())
}

#[tokio::test]
async fn a_refused_prime_pause_or_volume_change_is_the_only_request() -> TestResult {
    for (press, sent) in [
        ("prime", PLAY),
        ("pause", "PUT /v1/me/player/pause"),
        ("volume", "PUT /v1/me/player/volume"),
    ] {
        let server = MockServer::start().await;
        Mock::given(wiremock::matchers::any())
            .respond_with(slow_down())
            .mount(&server)
            .await;
        let adapter = eager(&server)?;

        assert_slowed(&match press {
            "prime" => adapter.prime(ALBUM, TRACK, 0).await,
            "pause" => adapter.pause().await,
            _ => adapter.set_volume(20).await,
        });

        assert_eq!(seen(&server).await, [sent], "{press}");
    }
    Ok(())
}

#[tokio::test]
async fn a_refused_device_list_or_second_send_fails_a_volume_change() -> TestResult {
    const VOLUME: &str = "PUT /v1/me/player/volume";
    let cases: [(&str, &[&str]); 2] = [
        ("/devices", &[VOLUME, LIST]),
        ("/volume", &[VOLUME, LIST, VOLUME]),
    ];
    for (refused, sent) in cases {
        let server = MockServer::start().await;
        once(&server, "PUT", "/volume", json_body(404, NO_DEVICE)).await;
        if refused == "/devices" {
            once(&server, "GET", "/devices", slow_down()).await;
        } else {
            answer(&server, "GET", "/devices", json_body(200, DEVICES)).await;
            once(&server, "PUT", "/volume", slow_down()).await;
        }

        assert_slowed(&eager(&server)?.set_volume(20).await);

        assert_eq!(seen(&server).await, sent, "{refused}");
    }
    Ok(())
}

#[tokio::test]
async fn a_release_stops_at_the_first_refusal_and_keeps_the_settings_for_the_next() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "context")).await;
    once(&server, "PUT", "/shuffle", ResponseTemplate::new(204)).await;
    once(&server, "PUT", "/shuffle", slow_down()).await;
    mount_player_writes(&server).await;
    let adapter = eager(&server)?;
    adapter.play_side(&uris(&["a"]), 0, 0).await?;

    assert_slowed(&adapter.release().await);
    assert_eq!(
        mode_changes(&server).await,
        ["shuffle=false", "repeat=off", "shuffle=true"]
    );

    adapter.release().await?;
    assert_eq!(
        mode_changes(&server).await[3..],
        ["shuffle=true", "repeat=context"]
    );
    Ok(())
}

#[tokio::test]
async fn a_refused_read_of_the_state_or_the_volume_fails_the_read() -> TestResult {
    for read in ["state", "volume", "device list"] {
        let server = MockServer::start().await;
        if read == "device list" {
            once(&server, "GET", "", ResponseTemplate::new(204)).await;
            once(&server, "GET", "/devices", slow_down()).await;
        } else {
            once(&server, "GET", "", slow_down()).await;
        }
        let adapter = eager(&server)?;

        if read == "state" {
            assert_slowed(&adapter.state().await);
        } else {
            assert_slowed(&adapter.volume().await);
        }

        let sent: &[&str] = if read == "device list" {
            &[READ, LIST]
        } else {
            &[READ]
        };
        assert_eq!(seen(&server).await, sent, "{read}");
    }
    Ok(())
}

#[tokio::test]
async fn a_drop_during_the_wait_is_refused_at_once_and_nothing_is_sent_later() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", player_in(true, "off")).await;
    // Shorter than the longest sleep of the client: a press that slept it
    // out would be sent.
    once(
        &server,
        "PUT",
        "/play",
        ResponseTemplate::new(429).insert_header("Retry-After", "3"),
    )
    .await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;
    assert_slowed(&adapter.play_side(&uris(&["a"]), 0, 0).await);

    assert_slowed(&adapter.play_side(&uris(&["a"]), 0, 0).await);
    later(Duration::from_secs(60)).await;

    assert_eq!(seen(&server).await, [READ, SHUFFLE, REPEAT, PLAY]);
    Ok(())
}

#[tokio::test]
async fn the_mode_read_before_the_first_side_goes_out_during_a_read_wait_and_the_settings_are_handed_back()
-> TestResult {
    let server = MockServer::start().await;
    once(
        &server,
        "GET",
        "",
        ResponseTemplate::new(429).insert_header("Retry-After", "60"),
    )
    .await;
    answer(&server, "GET", "", player_in(true, "context")).await;
    mount_player_writes(&server).await;
    let adapter = playback(&server)?;
    assert_slowed(&adapter.state().await);

    adapter.play_side(&uris(&["a"]), 0, 0).await?;
    adapter.release().await?;

    assert_eq!(
        seen(&server).await[..5],
        [READ, READ, SHUFFLE, REPEAT, PLAY]
    );
    assert_eq!(
        mode_changes(&server).await[2..],
        ["shuffle=true", "repeat=context"]
    );
    Ok(())
}

// --- the last level seen for a device (R2-8c) ---

/// `GET /me/player` with an active device at a level.
fn player_at(id: &str, kind: &str, percent: u8) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(json!({
        "device": {
            "id": id,
            "is_active": true,
            "type": kind,
            "supports_volume": true,
            "volume_percent": percent
        },
        "is_playing": true
    }))
}

/// `GET /me/player/devices` listing the given `(id, type, restricted, percent)`.
fn list_of(devices: &[(&str, &str, bool, u8)]) -> ResponseTemplate {
    let devices: Vec<Value> = devices
        .iter()
        .map(|(id, kind, restricted, percent)| {
            json!({
                "id": id,
                "is_active": false,
                "is_restricted": restricted,
                "type": kind,
                "supports_volume": true,
                "volume_percent": percent
            })
        })
        .collect();
    ResponseTemplate::new(200).set_body_json(json!({ "devices": devices }))
}

/// A mock that answers a `GET` of the given route once, so the next mounted
/// one answers the following read.
async fn answer_once(server: &MockServer, route: &str, response: ResponseTemplate) {
    Mock::given(method("GET"))
        .and(path(format!("/v1/me/player{route}")))
        .respond_with(response)
        .up_to_n_times(1)
        .mount(server)
        .await;
}

#[tokio::test]
async fn with_no_active_device_a_device_seen_active_earlier_reports_its_last_seen_level_not_the_device_lists()
-> TestResult {
    let server = MockServer::start().await;
    answer_once(&server, "", player_at("dev-computer", "Computer", 61)).await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    answer(
        &server,
        "GET",
        "/devices",
        list_of(&[("dev-computer", "Computer", false, 34)]),
    )
    .await;
    let playback = playback(&server)?;

    let while_playing = playback.volume().await?;
    let needle_up = playback.volume().await?;

    assert_eq!(while_playing, Some(DeviceVolume::Percent(61)));
    assert_eq!(
        needle_up,
        Some(DeviceVolume::Percent(61)),
        "not the list's 34"
    );
    Ok(())
}

#[tokio::test]
async fn a_level_seen_by_a_state_read_is_remembered_too() -> TestResult {
    let server = MockServer::start().await;
    answer_once(&server, "", player_at("dev-computer", "Computer", 61)).await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    answer(
        &server,
        "GET",
        "/devices",
        list_of(&[("dev-computer", "Computer", false, 34)]),
    )
    .await;
    let playback = playback(&server)?;

    playback.state().await?;
    let needle_up = playback.volume().await?;

    assert_eq!(needle_up, Some(DeviceVolume::Percent(61)));
    Ok(())
}

#[tokio::test]
async fn a_device_never_seen_active_reports_the_device_lists_level() -> TestResult {
    let server = MockServer::start().await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    answer(
        &server,
        "GET",
        "/devices",
        list_of(&[("dev-computer", "Computer", false, 40)]),
    )
    .await;

    let volume = playback(&server)?.volume().await?;

    assert_eq!(volume, Some(DeviceVolume::Percent(40)));
    Ok(())
}

#[tokio::test]
async fn a_level_set_from_the_fader_while_idle_is_the_one_reported_next_not_the_lists() -> TestResult
{
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/volume"))
        .and(query_param_is_missing("device_id"))
        .respond_with(json_body(404, NO_DEVICE))
        .mount(&server)
        .await;
    Mock::given(method("PUT"))
        .and(path("/v1/me/player/volume"))
        .and(query_param("device_id", "dev-computer"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    answer(
        &server,
        "GET",
        "/devices",
        list_of(&[("dev-computer", "Computer", false, 40)]),
    )
    .await;
    let playback = playback(&server)?;

    playback.set_volume(20).await?;
    let volume = playback.volume().await?;

    assert_eq!(volume, Some(DeviceVolume::Percent(20)), "not the list's 40");
    Ok(())
}

#[tokio::test]
async fn a_level_set_while_a_device_is_active_survives_a_lift_before_the_next_poll() -> TestResult {
    let server = MockServer::start().await;
    answer_once(&server, "", player_at("dev-computer", "Computer", 61)).await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    answer(
        &server,
        "GET",
        "/devices",
        list_of(&[("dev-computer", "Computer", false, 34)]),
    )
    .await;
    answer(&server, "PUT", "/volume", ResponseTemplate::new(204)).await;
    let playback = playback(&server)?;

    playback.state().await?;
    playback.set_volume(250).await?;
    let needle_up = playback.volume().await?;

    assert_eq!(
        needle_up,
        Some(DeviceVolume::Percent(100)),
        "the clamped level"
    );
    Ok(())
}

#[tokio::test]
async fn a_level_that_failed_to_set_is_not_remembered() -> TestResult {
    // While active: the first request fails; while idle: the retry fails.
    for idle in [false, true] {
        let server = MockServer::start().await;
        if idle {
            Mock::given(method("PUT"))
                .and(path("/v1/me/player/volume"))
                .and(query_param_is_missing("device_id"))
                .respond_with(json_body(404, NO_DEVICE))
                .mount(&server)
                .await;
            Mock::given(method("PUT"))
                .and(path("/v1/me/player/volume"))
                .and(query_param("device_id", "dev-computer"))
                .respond_with(json_body(403, VOLUME_DISALLOWED))
                .mount(&server)
                .await;
        } else {
            answer_once(&server, "", player_at("dev-computer", "Computer", 61)).await;
            answer(&server, "PUT", "/volume", json_body(403, VOLUME_DISALLOWED)).await;
        }
        answer(&server, "GET", "", ResponseTemplate::new(204)).await;
        answer(
            &server,
            "GET",
            "/devices",
            list_of(&[("dev-computer", "Computer", false, 34)]),
        )
        .await;
        let playback = playback(&server)?;

        playback.state().await?;
        assert!(playback.set_volume(20).await.is_err());
        let volume = playback.volume().await?;

        let expected = if idle { 34 } else { 61 };
        assert_eq!(
            volume,
            Some(DeviceVolume::Percent(expected)),
            "idle: {idle}"
        );
    }
    Ok(())
}

#[tokio::test]
async fn the_memory_is_per_device_id() -> TestResult {
    let server = MockServer::start().await;
    answer_once(&server, "", player_at("dev-computer", "Computer", 61)).await;
    answer_once(&server, "", player_at("dev-phone", "Smartphone", 70)).await;
    answer(&server, "GET", "", ResponseTemplate::new(204)).await;
    // Idle lists, one per read: one that picks the phone (the Computer is
    // restricted), one that picks the Computer, one with a device never seen.
    answer_once(
        &server,
        "/devices",
        list_of(&[
            ("dev-computer", "Computer", true, 5),
            ("dev-phone", "Smartphone", false, 5),
        ]),
    )
    .await;
    answer_once(
        &server,
        "/devices",
        list_of(&[
            ("dev-phone", "Smartphone", false, 5),
            ("dev-computer", "Computer", false, 5),
        ]),
    )
    .await;
    answer(
        &server,
        "GET",
        "/devices",
        list_of(&[("dev-speaker", "Speaker", false, 25)]),
    )
    .await;
    let playback = playback(&server)?;

    playback.state().await?;
    playback.state().await?;
    let phone = playback.volume().await?;
    let computer = playback.volume().await?;
    let never_seen = playback.volume().await?;

    assert_eq!(phone, Some(DeviceVolume::Percent(70)));
    assert_eq!(computer, Some(DeviceVolume::Percent(61)));
    assert_eq!(never_seen, Some(DeviceVolume::Percent(25)));
    Ok(())
}
