//! Remote control of the playback device.

use async_trait::async_trait;

use super::PortResult;

/// The device's volume, as far as it can be read and changed from here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeviceVolume {
    /// The device does not report a volume or does not let it be set.
    Unsupported,
    /// The volume, from 0 to 100.
    Percent(u8),
}

/// What the device reports right now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlaybackSnapshot {
    /// Whether audio is currently playing.
    pub is_playing: bool,
    /// URI of the item loaded in the device, if any.
    pub track_uri: Option<String>,
    /// Position within that item, in milliseconds.
    pub progress_ms: u32,
    /// The device's volume.
    pub volume: DeviceVolume,
}

/// Plays one side at a time on the user's device.
#[async_trait]
pub trait PlaybackPort: Send + Sync {
    /// Starts playing exactly `uris` (no surrounding context), beginning at
    /// track index `offset` and `position_ms` into it.
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()>;

    /// Pauses playback.
    async fn pause(&self) -> PortResult<()>;

    /// Sets the device's volume, from 0 to 100. Not part of any side: it
    /// neither starts, pauses nor moves anything.
    async fn set_volume(&self, percent: u8) -> PortResult<()>;

    /// Current device state, or `None` when no device is active.
    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>>;

    /// Hands the player back to the listener: puts back whatever playing a
    /// side changed in the player's own settings (for example shuffle and
    /// repeat). Called when the record goes back in its sleeve. Does nothing
    /// when nothing was changed, and may be called again after a failure.
    async fn release(&self) -> PortResult<()> {
        Ok(())
    }
}
