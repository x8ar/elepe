//! `preferences_get` and `preferences_set`.
//!
//! The display preferences are the listener's own choices (see
//! [`crate::preferences`]). Setting them also applies the always-on-top choice
//! and the window size to the window from here, so the webview needs no window
//! permission for either. `window_sizes` lists the sizes the display offers.

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::error::IpcError;
use crate::preferences::{Preferences, PreferencesFile};
use crate::storage::io_code;
use crate::window::{AlwaysOnTop, WindowSizing};

/// The window sizes the listener can choose between on the display the window
/// is on, largest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(
    export,
    export_to = "../../ui/src/ipc/bindings/",
    rename_all = "camelCase"
)]
pub struct WindowSizes {
    /// Whole multiples of the art grid, from the largest that fits down to 2.
    /// Empty when only 1x fits, which is never offered.
    pub multiples: Vec<u32>,
}

/// What the service remembers. Nothing a save reads from the file goes here.
struct Choices {
    /// The choices in force.
    current: Preferences,
    /// The choices in force at the start, or at the last save that worked. A
    /// choice that differs from this one is a change still to be written.
    saved: Preferences,
}

/// The preferences use cases behind the commands.
pub struct PreferencesService {
    file: PreferencesFile,
    choices: Mutex<Choices>,
    window: Arc<dyn AlwaysOnTop + Send + Sync>,
    sizing: Arc<dyn WindowSizing + Send + Sync>,
}

impl PreferencesService {
    /// Starts from `current`, which the caller read from `file` and already
    /// applied to the window.
    pub fn new(
        file: PreferencesFile,
        current: Preferences,
        window: Arc<dyn AlwaysOnTop + Send + Sync>,
        sizing: Arc<dyn WindowSizing + Send + Sync>,
    ) -> Self {
        Self {
            file,
            choices: Mutex::new(Choices {
                current,
                saved: current,
            }),
            window,
            sizing,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Choices> {
        // The guarded value is plain data, so a poisoned lock is still usable.
        self.choices
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The preferences in force.
    pub fn get(&self) -> Preferences {
        self.lock().current
    }

    /// The window sizes on offer on the display the window is on.
    pub fn sizes(&self) -> WindowSizes {
        WindowSizes {
            multiples: self.sizing.multiples(),
        }
    }

    /// Applies the always-on-top choice and the window size to the window,
    /// remembers the preferences and writes them to disk. A window size the app
    /// does not offer is stored, and applied, as automatic. When the window
    /// refuses the pin, nothing changes (the size is not applied either). When
    /// only the write fails, the choices still hold for this session (the
    /// window is already pinned and sized) and the failure is reported.
    pub fn set(&self, preferences: Preferences) -> Result<Preferences, IpcError> {
        let preferences = preferences.normalised();
        let mut choices = self.lock();
        self.window
            .set_always_on_top(preferences.always_on_top)
            .map_err(|_| {
                tracing::warn!("the window refused the always-on-top change");
                IpcError::window_refused()
            })?;
        self.sizing.apply(preferences.window_scale);
        choices.current = preferences;
        self.file
            .save(&preferences, &choices.saved)
            .map_err(|error| {
                tracing::warn!(
                    kind = io_code(&error).as_str(),
                    "the preferences could not be saved"
                );
                IpcError::preferences_not_saved()
            })?;
        choices.saved = preferences;
        Ok(preferences)
    }
}

/// Command: the preferences in force.
// Tauri hands `State` over by value; a command cannot take it by reference.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn preferences_get(service: State<'_, PreferencesService>) -> Preferences {
    service.get()
}

/// Command: the window sizes on offer, largest first.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn window_sizes(service: State<'_, PreferencesService>) -> WindowSizes {
    service.sizes()
}

/// Command: changes the preferences and answers what was stored.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub fn preferences_set(
    service: State<'_, PreferencesService>,
    preferences: Preferences,
) -> Result<Preferences, IpcError> {
    service.set(preferences)
}

#[cfg(test)]
mod tests;
