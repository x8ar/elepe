//! `volume_get` and `volume_set`.
//!
//! Volume is not a turntable matter: these commands talk to the player port
//! the driver also uses, and never to the driver. They cannot cause a
//! transition, a clock change or a skip, and the turntable's `Command` type
//! has no volume variant to reach for.

use std::sync::Arc;

use elepe_core::ports::{DeviceVolume, PlaybackPort};
use serde::Serialize;
use tauri::State as TauriState;
use ts_rs::TS;

use super::error::IpcError;

/// What the volume fader shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum VolumeView {
    /// There is no device to ask, so there is no volume to show.
    NoDevice,
    /// The device has a volume that cannot be read or changed from here.
    Unsupported,
    /// The device's volume.
    Level {
        /// From 0 to 100.
        percent: u8,
    },
}

/// The view for what the driver last saw: `None` is no device.
pub const fn view_of(volume: Option<DeviceVolume>) -> VolumeView {
    match volume {
        None => VolumeView::NoDevice,
        Some(DeviceVolume::Unsupported) => VolumeView::Unsupported,
        Some(DeviceVolume::Percent(percent)) => VolumeView::Level { percent },
    }
}

/// The volume use cases behind the commands.
pub struct VolumeService {
    playback: Arc<dyn PlaybackPort>,
}

impl VolumeService {
    /// Wires the use cases to the player the driver uses.
    pub fn new(playback: Arc<dyn PlaybackPort>) -> Self {
        Self { playback }
    }

    /// The device's volume as the player reports it now. With no record on
    /// the platter the driver does not poll, so the UI asks here.
    pub async fn get(&self) -> Result<VolumeView, IpcError> {
        let snapshot = self
            .playback
            .state()
            .await
            .map_err(|error| IpcError::for_volume(&error))?;
        Ok(view_of(snapshot.map(|snapshot| snapshot.volume)))
    }

    /// Sets the volume and answers the level now in force. A percent above
    /// 100 is 100.
    pub async fn set(&self, percent: u32) -> Result<VolumeView, IpcError> {
        let percent = u8::try_from(percent.min(100)).unwrap_or(100);
        self.playback
            .set_volume(percent)
            .await
            .map_err(|error| IpcError::for_volume(&error))?;
        Ok(VolumeView::Level { percent })
    }
}

/// Command: the device's volume.
#[tauri::command]
pub async fn volume_get(service: TauriState<'_, VolumeService>) -> Result<VolumeView, IpcError> {
    service.get().await
}

/// Command: sets the device's volume (0 to 100; more is 100).
#[tauri::command]
pub async fn volume_set(
    service: TauriState<'_, VolumeService>,
    percent: u32,
) -> Result<VolumeView, IpcError> {
    service.set(percent).await
}

#[cfg(test)]
mod tests;
