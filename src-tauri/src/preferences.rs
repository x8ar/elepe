//! The display preferences: always on top, accessible font, the CRT effect and
//! the window size.
//!
//! They live in `preferences.json` in the listener's folder, next to the
//! database (see [`crate::identity::data_dir`]), owned by Rust so
//! the always-on-top choice can apply before the window is shown and the webview
//! needs no window permission for it. The file holds no secrets. A missing or
//! broken file never stops the app: it gives the defaults (and a warning when
//! it was broken). Each choice is read on its own, so a value from another
//! version costs that choice only. A save writes what the listener changed over
//! what the file holds at that moment, so the rest is kept. A file that is not
//! understood at all is kept aside before a new one takes its place. A file
//! that another program holds is waited for, a moment only.

use std::fs;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use ts_rs::TS;

use crate::storage::{in_use, io_code};
use crate::window::{MAX_SCALE, MIN_CHOICE};

/// The file name inside the listener's folder.
pub const FILE_NAME: &str = "preferences.json";

/// Where a save keeps a file that is not understood at all, in the same folder.
/// There is one only: a later one replaces it.
const KEPT_ASIDE_NAME: &str = "preferences.unreadable.json";

/// How long one load or one save may wait, in all, for a file that another
/// program holds. Short, because the main thread waits.
const WAIT: Duration = Duration::from_millis(250);

/// The time between two tries.
const STEP: Duration = Duration::from_millis(25);

/// What the listener chose. Each key is read on its own: one that the file
/// lacks, or whose value is not understood, gives its default. Keys the app
/// does not know are not used. A save keeps both as the file has them, unless
/// the listener changes that choice.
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
/// them that reading and saving need.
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

/// Whether a refused rename may work a moment later. Windows may also answer
/// error 5 when another program holds the file that the rename would replace.
fn refused_for_now(error: &io::Error) -> bool {
    in_use(error) || (cfg!(windows) && error.raw_os_error() == Some(5))
}

/// Tries `attempt` again, every [`STEP`], for as long as it fails in a way that
/// `passing` says can pass and there is time before `deadline`.
fn retried<T>(
    deadline: Instant,
    passing: fn(&io::Error) -> bool,
    mut attempt: impl FnMut() -> io::Result<T>,
) -> io::Result<T> {
    loop {
        match attempt() {
            Err(error) if passing(&error) && Instant::now() + STEP < deadline => {
                thread::sleep(STEP);
            }
            done => return done,
        }
    }
}

/// Renames `from` over `to`, waiting until `deadline` for a program that holds
/// either.
fn rename(from: &Path, to: &Path, deadline: Instant) -> io::Result<()> {
    retried(deadline, refused_for_now, || fs::rename(from, to))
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
        match self.read(Instant::now() + WAIT) {
            Ok(Ok(held)) => {
                let (preferences, not_understood) = understood(&held);
                Loaded {
                    preferences,
                    not_understood,
                    problem: None,
                }
            }
            Ok(Err(error)) => Self::unusable(&error.into()),
            Err(error) => Self::unusable(&error),
        }
    }

    /// What the file holds now. The outer failure is a file that could not be
    /// read, the inner one a file that is not understood. A missing file holds
    /// nothing. A held file is tried again until `deadline`; one that may not
    /// be read is not.
    fn read(&self, deadline: Instant) -> io::Result<serde_json::Result<Map<String, Value>>> {
        match retried(deadline, in_use, || fs::read(&self.path)) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Ok(Map::new())),
            Err(error) => Err(error),
        }
    }

    fn unusable(error: &io::Error) -> Loaded {
        Loaded {
            preferences: Preferences::default(),
            not_understood: Vec::new(),
            problem: Some(io_code(error)),
        }
    }

    /// Writes over what the file holds now the choices that differ between
    /// `chosen` and `saved`, and those the file lacks. A file that cannot be
    /// read is not written. One that is not understood at all is renamed aside
    /// first, and when that fails it stays as it was. The write is atomic: to a
    /// temporary file next to the real one, sent to the disk, then renamed over
    /// it, so a crash never leaves half a file.
    pub fn save(&self, chosen: &Preferences, saved: &Preferences) -> io::Result<()> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir)?;
        }
        // One wait for the whole save, however many steps find a file held.
        let deadline = Instant::now() + WAIT;
        // Read again: the file may have changed since the start. A file that
        // is not understood counts as holding nothing.
        let read = self.read(deadline)?;
        let broken = read.is_err();
        let mut held = read.unwrap_or_default();
        let before = keyed(saved);
        for (key, value) in keyed(chosen) {
            if !held.contains_key(&key) || before.get(&key) != Some(&value) {
                held.insert(key, value);
            }
        }
        let mut temporary = self.path.clone().into_os_string();
        temporary.push(".tmp");
        let temporary = PathBuf::from(temporary);
        let text = serde_json::to_string_pretty(&held).map_err(io::Error::other)?;
        retried(deadline, in_use, || {
            let mut file = fs::File::create(&temporary)?;
            file.write_all(text.as_bytes())?;
            // On the disk before it takes the place of the old file.
            file.sync_all()
        })?;
        // Only now, with the new content ready: the file is renamed, not
        // copied, so what is kept is never half of it.
        if broken {
            let kept = self.path.with_file_name(KEPT_ASIDE_NAME);
            rename(&self.path, &kept, deadline)?;
            // Here and not at the end: the rename below can still fail.
            tracing::warn!("the display preferences were not understood and were kept aside");
        }
        rename(&temporary, &self.path, deadline)
    }
}

#[cfg(test)]
mod tests;
