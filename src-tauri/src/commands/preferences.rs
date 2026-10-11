//! `preferences_get` and `preferences_set`.
//!
//! The display preferences are the listener's own choices (see
//! [`crate::preferences`]). Setting them also applies the always-on-top choice
//! to the window from here, so the webview needs no window permission for it.

use std::sync::{Arc, Mutex};

use tauri::State;

use super::error::IpcError;
use crate::preferences::{Preferences, PreferencesFile};
use crate::window::AlwaysOnTop;

/// The preferences use cases behind the commands.
pub struct PreferencesService {
    file: PreferencesFile,
    current: Mutex<Preferences>,
    window: Arc<dyn AlwaysOnTop + Send + Sync>,
}

impl PreferencesService {
    /// Starts from `current`, which the caller read from `file` and already
    /// applied to the window.
    pub fn new(
        file: PreferencesFile,
        current: Preferences,
        window: Arc<dyn AlwaysOnTop + Send + Sync>,
    ) -> Self {
        Self {
            file,
            current: Mutex::new(current),
            window,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Preferences> {
        // The guarded value is plain data, so a poisoned lock is still usable.
        self.current
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The preferences in force.
    pub fn get(&self) -> Preferences {
        *self.lock()
    }

    /// Applies the always-on-top choice to the window, remembers the
    /// preferences and writes them to disk. When the window refuses, nothing
    /// changes. When only the write fails, the choice still holds for this
    /// session (the window is already pinned) and the failure is reported.
    pub fn set(&self, preferences: Preferences) -> Result<Preferences, IpcError> {
        let mut current = self.lock();
        self.window
            .set_always_on_top(preferences.always_on_top)
            .map_err(|reason| {
                tracing::warn!(%reason, "the window refused the always-on-top change");
                IpcError::window_refused()
            })?;
        *current = preferences;
        self.file.save(&preferences).map_err(|error| {
            tracing::warn!(%error, "the preferences could not be saved");
            IpcError::preferences_not_saved()
        })?;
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
