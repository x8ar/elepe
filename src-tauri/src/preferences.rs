//! The display preferences: always on top, accessible font, the CRT effect and
//! the window size.
//!
//! They live in `preferences.json` in the listener's folder, next to the
//! database (see [`crate::identity::data_dir`]), owned by Rust so
//! the always-on-top choice can apply before the window is shown and the webview
//! needs no window permission for it. The file holds no secrets. A missing or
//! broken file never stops the app: it gives the defaults (and a warning when
//! it was broken).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::window::{MAX_SCALE, MIN_CHOICE};

/// The file name inside the listener's folder.
pub const FILE_NAME: &str = "preferences.json";

/// What the listener chose. Every key falls back to its default when the file
/// lacks it, and keys the app does not know are ignored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(
    export,
    export_to = "../../ui/src/ipc/bindings/",
    rename_all = "camelCase"
)]
pub struct Preferences {
    /// Keep the window above other windows.
    pub always_on_top: bool,
    /// Use Atkinson Hyperlegible for all text.
    pub accessible_font: bool,
    /// Show the static scanlines on the display panel.
    pub crt: bool,
    /// The multiple the listener chose; none means the largest that fits.
    pub window_scale: Option<u32>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            always_on_top: false,
            accessible_font: false,
            crt: true,
            window_scale: None,
        }
    }
}

impl Preferences {
    /// The same choices with the window size made safe to use: a multiple
    /// outside [`MIN_CHOICE`] to [`MAX_SCALE`] (1x is never offered, and 0 or a
    /// size that can never fit means nothing) becomes none, which is the
    /// largest that fits. A hand-edited file cannot ask for more than the app
    /// offers.
    #[must_use]
    pub fn normalised(self) -> Self {
        Self {
            window_scale: self
                .window_scale
                .filter(|scale| (MIN_CHOICE..=MAX_SCALE).contains(scale)),
            ..self
        }
    }
}

/// What reading the file gave.
#[derive(Debug, PartialEq, Eq)]
pub struct Loaded {
    /// The preferences, or the defaults when the file was unusable.
    pub preferences: Preferences,
    /// Why the file was not used, when it existed but could not be read. The
    /// caller logs it; a missing file is not a problem.
    pub problem: Option<String>,
}

/// The preferences file.
#[derive(Debug, Clone)]
pub struct PreferencesFile {
    path: PathBuf,
}

impl PreferencesFile {
    /// A handle on the file at `path`.
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// A handle on the preferences file of `dir`.
    pub fn in_dir(dir: &Path) -> Self {
        Self::new(dir.join(FILE_NAME))
    }

    /// Reads the file. Never fails: see [`Loaded`].
    pub fn load(&self) -> Loaded {
        let text = match fs::read_to_string(&self.path) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Loaded {
                    preferences: Preferences::default(),
                    problem: None,
                };
            }
            Err(error) => return self.unusable(&error),
        };
        match serde_json::from_str::<Preferences>(&text) {
            Ok(preferences) => Loaded {
                preferences: preferences.normalised(),
                problem: None,
            },
            Err(error) => self.unusable(&error),
        }
    }

    fn unusable(&self, error: &dyn std::fmt::Display) -> Loaded {
        let name = self
            .path
            .file_name()
            .map_or_else(|| FILE_NAME.into(), |n| n.to_string_lossy().into_owned());
        Loaded {
            preferences: Preferences::default(),
            problem: Some(format!(
                "{name} could not be read, using the defaults: {error}"
            )),
        }
    }

    /// Writes the preferences atomically: to a temporary file next to the
    /// real one, then renamed over it, so a crash never leaves half a file.
    pub fn save(&self, preferences: &Preferences) -> io::Result<()> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir)?;
        }
        let mut temporary = self.path.clone().into_os_string();
        temporary.push(".tmp");
        let temporary = PathBuf::from(temporary);
        let text = serde_json::to_string_pretty(preferences).map_err(io::Error::other)?;
        fs::write(&temporary, text)?;
        fs::rename(&temporary, &self.path)
    }
}

#[cfg(test)]
mod tests;
