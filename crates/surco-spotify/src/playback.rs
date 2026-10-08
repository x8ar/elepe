//! Spotify Connect playback, as the [`PlaybackPort`].
//!
//! Surco remote-controls the user's Spotify desktop app; it never plays
//! audio itself. Three endpoints are involved:
//!
//! - `PUT /me/player/play` with the side's **exact `uris`** and an offset
//!   (never an album `context_uri`, so Spotify has nothing to continue with
//!   beyond the side);
//! - `PUT /me/player/pause`;
//! - `GET /me/player`, mapped to a [`PlaybackSnapshot`]. Spotify's own
//!   `timestamp` is ignored on purpose: the side clock is anchored on the
//!   moment the response arrives, corrected by half the round trip.
//!
//! Every call is interactive for the rate limiter, so a shelf sync can never
//! starve playback.
//!
//! # Devices
//!
//! Spotify refuses to play when no device is *active*, even if the desktop
//! app is open but idle. On such a refusal the adapter lists the devices and,
//! if one is usable (not restricted, with an id; a computer is preferred),
//! plays on it, which also makes it active. With no usable device the error
//! is [`PortErrorKind::NoActiveDevice`].
//!
//! # Shuffle and repeat
//!
//! A side must play in order and stop after its last track, so the adapter
//! switches shuffle and repeat off **before** starting it: Spotify builds the
//! play order when playback starts, so switching shuffle off afterwards is too
//! late. With no active device the modes cannot be set yet, so they are set
//! again once the side has started. This changes the user's player settings
//! and is best-effort: a failure there never fails a side.

use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;
use serde_json::{Value, json};
use surco_core::ports::{PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind, PortResult};
use tracing::debug;

use crate::http::{ApiRequest, ApiResponse, HttpError, Priority, SpotifyHttp};

/// The device type that identifies the Spotify desktop app.
const COMPUTER: &str = "Computer";

/// A Spotify Connect device, as listed by `GET /me/player/devices`.
#[derive(Deserialize)]
struct ApiDevice {
    id: Option<String>,
    #[serde(default)]
    is_restricted: bool,
    #[serde(default, rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct DeviceList {
    #[serde(default)]
    devices: Vec<ApiDevice>,
}

/// The parts of `GET /me/player` the turntable reads. Everything is optional:
/// Spotify omits fields freely (an ad has no `item`, a fresh player no
/// progress).
#[derive(Deserialize)]
struct ApiPlayer {
    #[serde(default)]
    is_playing: bool,
    progress_ms: Option<u64>,
    item: Option<ApiItem>,
}

#[derive(Deserialize)]
struct ApiItem {
    uri: Option<String>,
}

/// [`PlaybackPort`] over the Spotify Web API.
#[derive(Debug, Clone)]
pub struct SpotifyPlayback {
    http: Arc<SpotifyHttp>,
}

impl SpotifyPlayback {
    /// Controls playback through the shared, rate-limited client.
    pub fn new(http: Arc<SpotifyHttp>) -> Self {
        Self { http }
    }

    async fn send(&self, request: ApiRequest) -> Result<ApiResponse, HttpError> {
        self.http
            .send(request.priority(Priority::Interactive))
            .await
    }

    /// One `play` request, optionally on a specific device.
    async fn start(&self, body: &Value, device: Option<&str>) -> PortResult<()> {
        let mut request = ApiRequest::put("me/player/play").json(body.clone());
        if let Some(device) = device {
            request = request.query("device_id", device);
        }
        self.send(request).await?;
        Ok(())
    }

    /// The device to wake, or `None` when there is none or the list cannot be
    /// read (the caller then reports the original "no device").
    async fn usable_device(&self) -> Option<String> {
        let request = ApiRequest::get("me/player/devices").priority(Priority::Interactive);
        match self.http.get_json::<DeviceList>(request).await {
            Ok(list) => pick_device(&list.devices).map(str::to_owned),
            Err(error) => {
                debug!(%error, "could not list the Spotify devices");
                None
            }
        }
    }

    /// Best effort: a side is meant to play in order and stop. Returns whether
    /// both modes were set.
    async fn reset_modes(&self) -> bool {
        let mut all_set = true;
        for (route, state) in [("me/player/shuffle", "false"), ("me/player/repeat", "off")] {
            let request = ApiRequest::put(route).query("state", state);
            if let Err(error) = self.send(request).await {
                debug!(%error, route, "could not reset a player mode");
                all_set = false;
            }
        }
        all_set
    }
}

/// The body of a side's `play` request: exact URIs, never a context.
fn play_body(uris: &[String], offset: usize, position_ms: u32) -> Value {
    json!({
        "uris": uris,
        "offset": { "position": offset },
        "position_ms": position_ms,
    })
}

/// The first usable device, preferring the desktop app.
fn pick_device(devices: &[ApiDevice]) -> Option<&str> {
    devices
        .iter()
        .filter(|device| !device.is_restricted)
        .filter_map(|device| Some((device.id.as_deref()?, device)))
        .min_by_key(|(_, device)| device.kind != COMPUTER)
        .map(|(id, _)| id)
}

/// Maps the body of `GET /me/player`. An empty body (`204`) means no device.
fn snapshot_from(body: &[u8]) -> PortResult<Option<PlaybackSnapshot>> {
    if body.iter().all(u8::is_ascii_whitespace) {
        return Ok(None);
    }
    let player: ApiPlayer = serde_json::from_slice(body)
        .map_err(|_| PortError::new(PortErrorKind::Unexpected, "unexpected player state"))?;
    Ok(Some(PlaybackSnapshot {
        is_playing: player.is_playing,
        track_uri: player
            .item
            .and_then(|item| item.uri)
            .filter(|uri| !uri.is_empty()),
        progress_ms: u32::try_from(player.progress_ms.unwrap_or(0)).unwrap_or(u32::MAX),
    }))
}

/// Spotify answers a `pause` on a paused player with `403 Restriction
/// violated`. The goal (paused) is met, so it is not a failure.
fn is_already_paused(error: &HttpError) -> bool {
    matches!(
        error,
        HttpError::Api { status: 403, message } if message.contains("Restriction violated")
    )
}

#[async_trait]
impl PlaybackPort for SpotifyPlayback {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        let body = play_body(uris, offset, position_ms);
        let modes_set = self.reset_modes().await;
        if let Err(error) = self.start(&body, None).await {
            if error.kind != PortErrorKind::NoActiveDevice {
                return Err(error);
            }
            let Some(device) = self.usable_device().await else {
                return Err(error);
            };
            self.start(&body, Some(&device)).await?;
        }
        if !modes_set {
            self.reset_modes().await;
        }
        Ok(())
    }

    async fn pause(&self) -> PortResult<()> {
        match self.send(ApiRequest::put("me/player/pause")).await {
            Ok(_) => Ok(()),
            Err(error) if is_already_paused(&error) => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        let response = self.send(ApiRequest::get("me/player")).await?;
        snapshot_from(&response.body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(id: Option<&str>, restricted: bool, kind: &str) -> ApiDevice {
        ApiDevice {
            id: id.map(str::to_owned),
            is_restricted: restricted,
            kind: kind.to_owned(),
        }
    }

    #[test]
    fn the_play_body_names_uris_and_a_position_never_a_context() {
        let uris = vec!["spotify:track:a".to_owned(), "spotify:track:b".to_owned()];

        let body = play_body(&uris, 1, 5_000);

        assert_eq!(
            body,
            json!({
                "uris": ["spotify:track:a", "spotify:track:b"],
                "offset": { "position": 1 },
                "position_ms": 5_000
            })
        );
        assert!(body.get("context_uri").is_none());
        assert_eq!(
            play_body(&uris[..1], 0, 0),
            json!({
                "uris": ["spotify:track:a"],
                "offset": { "position": 0 },
                "position_ms": 0
            })
        );
    }

    #[test]
    fn a_computer_wins_over_other_usable_devices() {
        let devices = [
            device(Some("phone"), true, "Smartphone"),
            device(Some("speaker"), false, "Speaker"),
            device(Some("pc"), false, "Computer"),
        ];

        assert_eq!(pick_device(&devices), Some("pc"));
    }

    #[test]
    fn any_usable_device_is_better_than_none() {
        let devices = [
            device(None, false, "Computer"),
            device(Some("phone"), true, "Smartphone"),
            device(Some("speaker"), false, "Speaker"),
        ];

        assert_eq!(pick_device(&devices), Some("speaker"));
        assert_eq!(pick_device(&devices[..2]), None);
        assert_eq!(pick_device(&[]), None);
    }

    #[test]
    fn a_progress_beyond_u32_saturates_instead_of_wrapping() {
        let body = br#"{"is_playing":true,"progress_ms":99999999999,"item":{"uri":"u"}}"#;

        let snapshot = snapshot_from(body).unwrap().unwrap();

        assert_eq!(snapshot.progress_ms, u32::MAX);
        assert_eq!(snapshot.track_uri.as_deref(), Some("u"));
    }
}
