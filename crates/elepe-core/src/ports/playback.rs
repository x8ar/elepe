//! Remote control of the playback device.

use async_trait::async_trait;

use super::PortResult;

/// What the device reports right now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlaybackSnapshot {
    /// Whether audio is currently playing.
    pub is_playing: bool,
    /// URI of the item loaded in the device, if any.
    pub track_uri: Option<String>,
    /// Position within that item, in milliseconds.
    pub progress_ms: u32,
}

/// Plays one side at a time on the user's device.
#[async_trait]
pub trait PlaybackPort: Send + Sync {
    /// Starts playing exactly `uris` (no surrounding context), beginning at
    /// track index `offset` and `position_ms` into it.
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()>;

    /// Pauses playback.
    async fn pause(&self) -> PortResult<()>;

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
