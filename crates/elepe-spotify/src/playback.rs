//! Spotify Connect playback, as the [`PlaybackPort`].
//!
//! Elepé remote-controls the user's Spotify desktop app; it never plays
//! audio itself. Three endpoints are involved:
//!
//! - `PUT /me/player/play` with the side's **exact `uris`** and an offset
//!   (the side's request never carries an album `context_uri`, so Spotify has
//!   nothing to continue with beyond the side; the one exception is the
//!   priming request, see "Priming");
//! - `PUT /me/player/pause`;
//! - `GET /me/player`, mapped to a [`PlaybackSnapshot`]. Spotify's own
//!   `timestamp` is ignored on purpose: the side clock is anchored on the
//!   moment the response arrives, corrected by half the round trip.
//!
//! - `PUT /me/player/volume?volume_percent=N`, a plain value from 0 to 100.
//!   A `403` with the reason `VOLUME_CONTROL_DISALLOW` (a device with a fixed
//!   volume; the shape is not yet recorded from a live device) is
//!   [`PortErrorKind::Unsupported`]; any other answer keeps its usual meaning.
//!   With no active device the request is sent once more to the device a side
//!   would wake (see "Devices"), by `device_id`.
//!
//! [`PlaybackPort::volume`] reads the active device's volume from
//! `GET /me/player`; with no active device (`204`) it reads that same idle
//! device's volume from the list, so the fader has a level before anything
//! plays. The list's level lags behind the player's, so the adapter keeps the
//! last level it saw for each device (read while the device was active, or
//! set from the fader) and prefers it to the list's for that same device.
//!
//! For the rate limiter, the reads of the player ([`PlaybackPort::state`],
//! [`PlaybackPort::volume`] and its device list) are
//! [`Priority::PlayerRead`] and every other request is part of one of the
//! listener's presses, [`Priority::Interactive`]. Neither leaves a reserve in
//! the bucket, so a shelf sync can never starve playback, and a refused read
//! never holds back a press.
//!
//! A press is all of its requests. The first one Spotify refuses with a
//! request to slow down is the last one sent: a drop, a prime, a volume change
//! or a [`PlaybackPort::release`] fails there, and no later request of it goes
//! out, even with no wait asked for. The one exception to failing is shuffle
//! and repeat once the side has started: the rest is still not sent, and the
//! drop or prime counts as done, because the side is sounding.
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
//!
//! The listener's own settings are not lost. Before switching the modes off
//! for the first time the adapter reads them (`shuffle_state` and
//! `repeat_state` of `GET /me/player`) and keeps them until the record goes
//! back in its sleeve, when [`PlaybackPort::release`] puts back whatever was
//! changed. The read happens on the first side played, never on load, so
//! opening the app or loading a record still sends nothing. It is the first
//! side that counts: later sides find the modes already off. If the player
//! cannot be read (no active device, a failure), nothing is remembered and
//! nothing is restored; with no active device the modes are read once the
//! side has started, before they are switched off. A read refused with a
//! request to slow down leaves nothing decided, and the next drop reads again.
//!
//! # Priming
//!
//! Now and then Spotify answers a side's request with `2xx` and starts another
//! track of the side. [`PlaybackPort::prime`] is the one place an album
//! context is used: a single `PUT /me/player/play` with the album's
//! `context_uri`, the requested track as `offset.uri`, a `position_ms`, and no
//! `uris`. It wakes a device the same way a side does. The context can bring
//! shuffle back, so shuffle and repeat are switched off again right after it
//! (best effort, like for a side). It never reads the player or touches the
//! modes remembered for [`PlaybackPort::release`]: the first side played
//! already did. A prime is never the request that plays a side; the side is
//! sent again from its own `uris` afterwards, so the player still stops by
//! itself after the last track.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use async_trait::async_trait;
use elepe_core::ports::{
    DeviceVolume, PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind, PortResult,
};
use serde::Deserialize;
use serde_json::{Value, json};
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
    supports_volume: Option<bool>,
    volume_percent: Option<u8>,
}

impl ApiDevice {
    fn volume(&self) -> DeviceVolume {
        volume_of(self.supports_volume, self.volume_percent)
    }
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
    device: Option<ApiPlayerDevice>,
}

/// The volume fields of the `device` in `GET /me/player`. Both are optional:
/// a device without them has a volume that cannot be read or set from here.
#[derive(Deserialize)]
struct ApiPlayerDevice {
    id: Option<String>,
    supports_volume: Option<bool>,
    volume_percent: Option<u8>,
}

impl ApiPlayerDevice {
    fn volume(&self) -> DeviceVolume {
        volume_of(self.supports_volume, self.volume_percent)
    }
}

/// The volume fields of a device, as `GET /me/player` and `GET
/// /me/player/devices` both give them. A missing `supports_volume` is taken
/// as true when a percent is given; a missing percent is never guessed.
fn volume_of(supports_volume: Option<bool>, volume_percent: Option<u8>) -> DeviceVolume {
    match (supports_volume, volume_percent) {
        (Some(false), _) | (_, None) => DeviceVolume::Unsupported,
        (_, Some(percent)) => DeviceVolume::Percent(percent.min(100)),
    }
}

#[derive(Deserialize)]
struct ApiItem {
    uri: Option<String>,
}

/// The modes of `GET /me/player` that a side overrides.
#[derive(Deserialize)]
struct ApiModes {
    shuffle_state: Option<bool>,
    repeat_state: Option<String>,
}

/// Spotify's repeat modes (`repeat_state`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Repeat {
    Off,
    Track,
    Context,
}

impl Repeat {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "off" => Some(Self::Off),
            "track" => Some(Self::Track),
            "context" => Some(Self::Context),
            _ => None,
        }
    }

    const fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Track => "track",
            Self::Context => "context",
        }
    }
}

/// The listener's shuffle and repeat settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Modes {
    shuffle: bool,
    repeat: Repeat,
}

/// The last volume level the adapter saw for each device, for the session.
#[derive(Debug, Default)]
struct Levels {
    /// The level, keyed by device id.
    by_device: HashMap<String, u8>,
    /// The id of the device the last `GET /me/player` saw active; `None` after
    /// a read that found no active device.
    active: Option<String>,
}

/// What the adapter knows about the listener's settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Remembered {
    /// No side has been played since the record went on, or since it went back.
    Nothing,
    /// The first side was played but the player could not be read.
    Unreadable,
    /// The settings from before the first side.
    Saved(Modes),
}

/// [`PlaybackPort`] over the Spotify Web API.
#[derive(Debug, Clone)]
pub struct SpotifyPlayback {
    http: Arc<SpotifyHttp>,
    remembered: Arc<Mutex<Remembered>>,
    levels: Arc<Mutex<Levels>>,
}

impl SpotifyPlayback {
    /// Controls playback through the shared, rate-limited client.
    pub fn new(http: Arc<SpotifyHttp>) -> Self {
        Self {
            http,
            remembered: Arc::new(Mutex::new(Remembered::Nothing)),
            levels: Arc::new(Mutex::new(Levels::default())),
        }
    }

    fn levels(&self) -> MutexGuard<'_, Levels> {
        self.levels.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads `GET /me/player`, noting the level of the active device. `None`
    /// is "no active device" (`204`), which also forgets which device was
    /// active.
    async fn read_player(&self) -> PortResult<Option<PlaybackSnapshot>> {
        let request = ApiRequest::get("me/player").priority(Priority::PlayerRead);
        let response = self.http.send(request).await?;
        let player = player_from(&response.body)?;
        let mut levels = self.levels();
        let Some(player) = player else {
            levels.active = None;
            return Ok(None);
        };
        if let (Some(id), DeviceVolume::Percent(percent)) =
            (player.device_id, player.snapshot.volume)
        {
            levels.by_device.insert(id.clone(), percent);
            levels.active = Some(id);
        }
        Ok(Some(player.snapshot))
    }

    /// The level to report for a device the list picked: the last one seen
    /// for it, else its own list entry's.
    fn level_of(&self, device: &ApiDevice) -> DeviceVolume {
        let remembered = device
            .id
            .as_ref()
            .and_then(|id| self.levels().by_device.get(id).copied());
        remembered.map_or_else(|| device.volume(), DeviceVolume::Percent)
    }

    fn remembered(&self) -> MutexGuard<'_, Remembered> {
        self.remembered
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn is_remembered(&self, wanted: Remembered) -> bool {
        *self.remembered() == wanted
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

    /// Sends `body` as a `play` request to the active device. With none, it is
    /// sent once more to the device a side would wake, by `device_id`.
    async fn start_anywhere(&self, body: &Value) -> PortResult<()> {
        let Err(error) = self.start(body, None).await else {
            return Ok(());
        };
        if error.kind != PortErrorKind::NoActiveDevice {
            return Err(error);
        }
        let Some(device) = self.usable_device().await? else {
            return Err(error);
        };
        self.start(body, Some(&device)).await
    }

    /// One volume request, optionally on a specific device.
    async fn put_volume(&self, percent: &str, device: Option<&str>) -> PortResult<()> {
        let mut request = ApiRequest::put("me/player/volume").query("volume_percent", percent);
        if let Some(device) = device {
            request = request.query("device_id", device);
        }
        self.send(request).await?;
        Ok(())
    }

    /// The devices Spotify lists, or `None` when the list cannot be read. A
    /// request to slow down is an error. `priority` says whether a press or a
    /// player read asks.
    async fn listed_devices(&self, priority: Priority) -> PortResult<Option<Vec<ApiDevice>>> {
        let request = ApiRequest::get("me/player/devices").priority(priority);
        match self.http.get_json::<DeviceList>(request).await {
            Ok(list) => Ok(Some(list.devices)),
            Err(error) if asks_to_slow_down(&error) => Err(error.into()),
            Err(error) => {
                debug!(code = error.code(), "could not list the Spotify devices");
                Ok(None)
            }
        }
    }

    /// The device to wake, or `None` when there is none or the list cannot be
    /// read (the caller then reports the original "no device").
    async fn usable_device(&self) -> PortResult<Option<String>> {
        let devices = self.listed_devices(Priority::Interactive).await?;
        Ok(devices.and_then(|devices| pick_device(&devices).and_then(|device| device.id.clone())))
    }

    /// Best effort: a side is meant to play in order and stop. Returns whether
    /// both modes were set. A request to slow down is an error, and nothing
    /// is sent after it.
    async fn reset_modes(&self) -> PortResult<bool> {
        let mut all_set = true;
        for (mode, state) in [("shuffle", "false"), ("repeat", Repeat::Off.as_str())] {
            if let Err(error) = self.set_mode(mode, state).await {
                debug!(code = error.code(), "could not reset a player mode");
                if asks_to_slow_down(&error) {
                    return Err(error.into());
                }
                all_set = false;
            }
        }
        Ok(all_set)
    }

    async fn set_mode(&self, mode: &str, state: &str) -> Result<(), HttpError> {
        let route = format!("me/player/{mode}");
        self.send(ApiRequest::put(&route).query("state", state))
            .await?;
        Ok(())
    }

    /// Reads the listener's modes from the player. `None` when there is no
    /// active device or the player cannot be read. A request to slow down is
    /// an error.
    async fn read_modes(&self) -> PortResult<Option<Modes>> {
        match self.send(ApiRequest::get("me/player")).await {
            Ok(response) => Ok(modes_from(&response.body)),
            Err(error) if asks_to_slow_down(&error) => Err(error.into()),
            Err(error) => {
                debug!(code = error.code(), "could not read the player modes");
                Ok(None)
            }
        }
    }

    /// Notes the listener's settings, once they can be read. After a request
    /// to slow down nothing is noted, so the next drop reads them again.
    async fn remember(&self) -> PortResult<()> {
        let (noted, result) = match self.read_modes().await {
            Ok(Some(modes)) => (Remembered::Saved(modes), Ok(())),
            Ok(None) => (Remembered::Unreadable, Ok(())),
            Err(refused) => (Remembered::Nothing, Err(refused)),
        };
        *self.remembered() = noted;
        result
    }

    /// Puts back the modes a side switched off. Both are tried, unless the
    /// first is refused with a request to slow down; the first failure is
    /// reported.
    async fn restore(&self, modes: Modes) -> PortResult<()> {
        let mut result = Ok(());
        let mut attempts = Vec::new();
        if modes.shuffle {
            attempts.push(("shuffle", "true"));
        }
        if modes.repeat != Repeat::Off {
            attempts.push(("repeat", modes.repeat.as_str()));
        }
        for (mode, state) in attempts {
            if let Err(error) = self.set_mode(mode, state).await {
                debug!(code = error.code(), "could not restore a player mode");
                let stop = asks_to_slow_down(&error);
                if result.is_ok() {
                    result = Err(error.into());
                }
                if stop {
                    break;
                }
            }
        }
        result
    }
}

/// The modes in the body of `GET /me/player`, when it has them.
fn modes_from(body: &[u8]) -> Option<Modes> {
    let player: ApiModes = serde_json::from_slice(body).ok()?;
    Some(Modes {
        shuffle: player.shuffle_state?,
        repeat: Repeat::parse(player.repeat_state.as_deref()?)?,
    })
}

/// The body of a side's `play` request: exact URIs, never a context.
fn play_body(uris: &[String], offset: usize, position_ms: u32) -> Value {
    json!({
        "uris": uris,
        "offset": { "position": offset },
        "position_ms": position_ms,
    })
}

/// The body of a priming `play` request: the album as a context, started at
/// one track. Never the side's `uris`.
fn prime_body(context_uri: &str, track_uri: &str, position_ms: u32) -> Value {
    json!({
        "context_uri": context_uri,
        "offset": { "uri": track_uri },
        "position_ms": position_ms,
    })
}

/// The first usable device (not restricted, with an id), preferring the
/// desktop app.
fn pick_device(devices: &[ApiDevice]) -> Option<&ApiDevice> {
    devices
        .iter()
        .filter(|device| !device.is_restricted && device.id.is_some())
        .min_by_key(|device| device.kind != COMPUTER)
}

/// What `GET /me/player` says: the snapshot and the id of the active device.
struct PlayerRead {
    snapshot: PlaybackSnapshot,
    device_id: Option<String>,
}

/// Maps the body of `GET /me/player`. An empty body (`204`) means no device.
fn player_from(body: &[u8]) -> PortResult<Option<PlayerRead>> {
    if body.iter().all(u8::is_ascii_whitespace) {
        return Ok(None);
    }
    let player: ApiPlayer = serde_json::from_slice(body)
        .map_err(|_| PortError::new(PortErrorKind::Unexpected, "unexpected player state"))?;
    let volume = player
        .device
        .as_ref()
        .map_or(DeviceVolume::Unsupported, ApiPlayerDevice::volume);
    Ok(Some(PlayerRead {
        snapshot: PlaybackSnapshot {
            is_playing: player.is_playing,
            track_uri: player
                .item
                .and_then(|item| item.uri)
                .filter(|uri| !uri.is_empty()),
            progress_ms: u32::try_from(player.progress_ms.unwrap_or(0)).unwrap_or(u32::MAX),
            volume,
        },
        device_id: player.device.and_then(|device| device.id),
    }))
}

/// Whether Spotify, or the limiter for a wait it asked for, refused the
/// request with a request to slow down. A used up quota is not one.
fn asks_to_slow_down(error: &HttpError) -> bool {
    matches!(error, HttpError::RateLimited { .. })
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
        if self.is_remembered(Remembered::Nothing) {
            self.remember().await?;
        }
        let modes_set = self.reset_modes().await?;
        self.start_anywhere(&body).await?;
        if !modes_set {
            // With no active device the modes were neither readable nor
            // settable: now that the side runs they are still the listener's.
            // It is sounding, so a refusal from here on only ends the press.
            let read = if self.is_remembered(Remembered::Unreadable) {
                self.remember().await
            } else {
                Ok(())
            };
            if read.is_ok() {
                let _ = self.reset_modes().await;
            }
        }
        Ok(())
    }

    /// One `play` request of the album as a context at the track, then the
    /// modes off again: the context can bring shuffle back. Only a
    /// correction uses it, never the request that plays a side. The modes are
    /// not read or remembered here: the first side played already did.
    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        self.start_anywhere(&prime_body(context_uri, track_uri, position_ms))
            .await?;
        // The track is sounding: a refusal here only ends the press.
        let _ = self.reset_modes().await;
        Ok(())
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        let percent = percent.min(100);
        let text = percent.to_string();
        let Err(error) = self.put_volume(&text, None).await else {
            let mut levels = self.levels();
            if let Some(id) = levels.active.clone() {
                levels.by_device.insert(id, percent);
            }
            return Ok(());
        };
        if error.kind != PortErrorKind::NoActiveDevice {
            return Err(error);
        }
        // The device `volume()` reports: the one a drop would wake.
        let Some(device) = self.usable_device().await? else {
            return Err(error);
        };
        self.put_volume(&text, Some(&device)).await?;
        self.levels().by_device.insert(device, percent);
        Ok(())
    }

    async fn release(&self) -> PortResult<()> {
        let previous = std::mem::replace(&mut *self.remembered(), Remembered::Nothing);
        let Remembered::Saved(modes) = previous else {
            return Ok(());
        };
        let result = self.restore(modes).await;
        if result.is_err() {
            // Keep the listener's settings for another try.
            *self.remembered() = previous;
        }
        result
    }

    async fn pause(&self) -> PortResult<()> {
        match self.send(ApiRequest::put("me/player/pause")).await {
            Ok(_) => Ok(()),
            Err(error) if is_already_paused(&error) => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        self.read_player().await
    }

    /// The active device answers with its volume. With none (`204`) the
    /// device a drop would wake does: with the last level seen for it when
    /// there is one, else with its own entry in the list. An unreadable list
    /// or no device to pick is `None`; an error from the first read, or a
    /// request to slow down from either, is returned.
    async fn volume(&self) -> PortResult<Option<DeviceVolume>> {
        if let Some(snapshot) = self.read_player().await? {
            return Ok(Some(snapshot.volume));
        }
        let Some(devices) = self.listed_devices(Priority::PlayerRead).await? else {
            return Ok(None);
        };
        Ok(pick_device(&devices).map(|device| self.level_of(device)))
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
            supports_volume: None,
            volume_percent: None,
        }
    }

    fn picked(devices: &[ApiDevice]) -> Option<&str> {
        pick_device(devices)?.id.as_deref()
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
    fn the_prime_body_names_a_context_a_track_and_a_position_never_uris() {
        let body = prime_body("spotify:album:x", "spotify:track:b", 5_000);

        assert_eq!(
            body,
            json!({
                "context_uri": "spotify:album:x",
                "offset": { "uri": "spotify:track:b" },
                "position_ms": 5_000
            })
        );
        assert!(body.get("uris").is_none());
        assert_eq!(
            prime_body("spotify:album:y", "spotify:track:a", 0),
            json!({
                "context_uri": "spotify:album:y",
                "offset": { "uri": "spotify:track:a" },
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

        assert_eq!(picked(&devices), Some("pc"));
    }

    #[test]
    fn any_usable_device_is_better_than_none() {
        let devices = [
            device(None, false, "Computer"),
            device(Some("phone"), true, "Smartphone"),
            device(Some("speaker"), false, "Speaker"),
        ];

        assert_eq!(picked(&devices), Some("speaker"));
        assert_eq!(picked(&devices[..2]), None);
        assert_eq!(picked(&[]), None);
    }

    #[test]
    fn a_progress_beyond_u32_saturates_instead_of_wrapping() {
        let body = br#"{"is_playing":true,"progress_ms":99999999999,"item":{"uri":"u"}}"#;

        let snapshot = player_from(body).unwrap().unwrap().snapshot;

        assert_eq!(snapshot.progress_ms, u32::MAX);
        assert_eq!(snapshot.track_uri.as_deref(), Some("u"));
    }

    #[test]
    fn the_modes_are_read_from_a_full_player_body() {
        let body = br#"{"shuffle_state":true,"repeat_state":"context","is_playing":true}"#;

        assert_eq!(
            modes_from(body),
            Some(Modes {
                shuffle: true,
                repeat: Repeat::Context
            })
        );
    }

    #[test]
    fn modes_that_are_missing_or_unknown_are_not_guessed() {
        for body in [
            br#"{"shuffle_state":true}"#.as_slice(),
            br#"{"repeat_state":"off"}"#,
            br#"{"shuffle_state":false,"repeat_state":"sideways"}"#,
            b"",
        ] {
            assert_eq!(modes_from(body), None, "{}", String::from_utf8_lossy(body));
        }
    }
}
