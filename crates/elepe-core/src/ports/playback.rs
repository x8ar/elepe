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

    /// Sets the volume of that same device (see [`PlaybackPort::volume`]),
    /// from 0 to 100. Not part of any side: it neither starts, pauses nor
    /// moves anything.
    async fn set_volume(&self, percent: u8) -> PortResult<()>;

    /// Current device state, or `None` when no device is active.
    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>>;

    /// The volume of the device a side plays on: the active device, else the
    /// one `play_side` would wake. `None` when there is no such device.
    async fn volume(&self) -> PortResult<Option<DeviceVolume>> {
        Ok(self.state().await?.map(|snapshot| snapshot.volume))
    }

    /// Starts the album `context_uri` at `track_uri`, `position_ms` into it,
    /// and then puts the side's player settings back (shuffle and repeat
    /// off). Only for priming a track that the player did not start from a
    /// side's URIs; it is never the request that plays a side. The default
    /// does nothing: a device without that quirk needs no priming.
    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        let _ = (context_uri, track_uri, position_ms);
        Ok(())
    }

    /// Hands the player back to the listener: puts back whatever playing a
    /// side changed in the player's own settings (for example shuffle and
    /// repeat). Called when the record goes back in its sleeve. Does nothing
    /// when nothing was changed, and may be called again after a failure.
    async fn release(&self) -> PortResult<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use futures::executor::block_on;

    use super::*;
    use crate::ports::PortResult;

    /// A device that only answers `state()`, so `volume()` is the default.
    struct OnlyState(Option<PlaybackSnapshot>);

    #[async_trait]
    impl PlaybackPort for OnlyState {
        async fn play_side(&self, _: &[String], _: usize, _: u32) -> PortResult<()> {
            Ok(())
        }

        async fn pause(&self) -> PortResult<()> {
            Ok(())
        }

        async fn set_volume(&self, _: u8) -> PortResult<()> {
            Ok(())
        }

        async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
            Ok(self.0.clone())
        }
    }

    #[test]
    fn a_device_that_does_not_prime_succeeds_without_doing_anything() {
        let device = OnlyState(None);

        assert_eq!(
            block_on(device.prime("spotify:album:x", "spotify:track:b", 1_500)),
            Ok(())
        );
    }

    #[test]
    fn the_default_volume_is_the_volume_of_state_and_none_when_there_is_no_state() {
        let playing = OnlyState(Some(PlaybackSnapshot {
            is_playing: true,
            track_uri: None,
            progress_ms: 0,
            volume: DeviceVolume::Percent(40),
        }));
        assert_eq!(
            block_on(playing.volume()),
            Ok(Some(DeviceVolume::Percent(40)))
        );
        assert_eq!(block_on(OnlyState(None).volume()), Ok(None));
    }
}
