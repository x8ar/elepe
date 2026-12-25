//! The display preferences: always on top, accessible font, the CRT effect and
//! the window size.
//!
//! They live in `preferences.json` in the listener's folder, next to the
//! database (see [`crate::identity::data_dir`]), owned by Rust so
//! the always-on-top choice can apply before the window is shown and the webview
//! needs no window permission for it. The file holds no secrets. A missing or
//! broken file never stops the app: it gives the defaults (and a warning when
//! it was broken). Each choice is read on its own, so a value from another
//! version costs that choice only.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use ts_rs::TS;

use crate::storage::io_code;
use crate::window::{MAX_SCALE, MIN_CHOICE};

/// The file name inside the listener's folder.
pub const FILE_NAME: &str = "preferences.json";

/// What the listener chose. Each key is read on its own: one that the file
/// lacks, or whose value is not understood, gives its default. Keys the app
/// does not know are not used.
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

/// The choices as the file holds them, one key each. This is the only list of
/// them that reading needs.
fn keyed(preferences: &Preferences) -> Map<String, Value> {
    match serde_json::to_value(preferences) {
        Ok(Value::Object(choices)) => choices,
        // A struct of switches and numbers is always an object.
        _ => Map::new(),
    }
}

/// A whole number too small or too large for a window size becomes the nearest
/// one the field holds, so that [`Preferences::normalised`] reads it as no
/// choice and not as a value from another version.
// The cast saturates, which is what is wanted here.
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn whole(value: &Value) -> Value {
    match value.as_f64() {
        Some(number) if number.fract() == 0.0 => Value::from(number as u32),
        _ => value.clone(),
    }
}

/// Reads each choice of `held` on its own. Gives the choices in force and the
/// keys of those whose value was not understood.
fn understood(held: &Map<String, Value>) -> (Preferences, Vec<String>) {
    let mut read = keyed(&Preferences::default());
    let mut not_understood = Vec::new();
    for (key, choice) in &mut read {
        let Some(value) = held.get(key) else { continue };
        let value = if key == "windowScale" {
            whole(value)
        } else {
            value.clone()
        };
        let alone = Map::from_iter([(key.clone(), value.clone())]);
        if serde_json::from_value::<Preferences>(Value::Object(alone)).is_ok() {
            *choice = value;
        } else {
            not_understood.push(key.clone());
        }
    }
    // Every value of `read` was understood alone, so they are together.
    let preferences: Preferences = serde_json::from_value(Value::Object(read)).unwrap_or_default();
    (preferences.normalised(), not_understood)
}

/// What reading the file gave.
#[derive(Debug, PartialEq, Eq)]
pub struct Loaded {
    /// The preferences, or the defaults when the file was unusable.
    pub preferences: Preferences,
    /// The keys of the choices whose value was not understood. The words are
    /// ours, never the file's.
    pub not_understood: Vec<String>,
    /// The kind of failure, when the file existed but could not be used. The
    /// caller logs it, so it is a word such as `InvalidData` and holds neither
    /// the file's name nor its text. A missing file is not a problem.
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
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return Loaded {
                    preferences: Preferences::default(),
                    not_understood: Vec::new(),
                    problem: None,
                };
            }
            Err(error) => return Self::unusable(&error),
        };
        match serde_json::from_slice(&bytes) {
            Ok(held) => {
                let (preferences, not_understood) = understood(&held);
                Loaded {
                    preferences,
                    not_understood,
                    problem: None,
                }
            }
            Err(error) => Self::unusable(&error.into()),
        }
    }

    fn unusable(error: &io::Error) -> Loaded {
        Loaded {
            preferences: Preferences::default(),
            not_understood: Vec::new(),
            problem: Some(io_code(error)),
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
