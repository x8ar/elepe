//! What is remembered of updates: the time of the last look, the skipped
//! version and the version whose news were seen.
//!
//! They live in `update.json` in the listener's folder, next to the database
//! (see [`crate::identity::data_dir`]), and not in it: a schema that cannot be
//! updated must not take the updater with it. The file follows the rules of
//! every small file of that folder (see `json_file.rs`). Each value is read on
//! its own: one that is not understood counts as absent and the others still
//! hold. Nothing here stops the app, and no line holds anything of the file.

use std::io;
use std::path::Path;

use elepe_core::model::UtcMillis;
use elepe_core::update::{Version, parse_version};
use serde_json::{Map, Value};

use crate::json_file::JsonFile;
use crate::storage::io_code;

/// The file name inside the listener's folder.
pub const FILE_NAME: &str = "update.json";

/// Where a save keeps a file that is not understood at all, in the same folder.
const KEPT_ASIDE_NAME: &str = "update.unreadable.json";

/// The key of the time of the last look, in milliseconds of UTC.
const LAST_CHECK: &str = "lastCheck";

/// The key of the skipped version.
const SKIPPED_VERSION: &str = "skippedVersion";

/// The key of the version whose news were seen.
const NEWS_SEEN: &str = "newsSeen";

/// What the file says.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Remembered {
    /// When the last look started.
    pub last_check: Option<UtcMillis>,
    /// The version the listener never wants to be told about.
    pub skipped: Option<Version>,
    /// The version whose news were seen, or the first one of this folder.
    pub news_seen: Option<Version>,
}

/// The update file.
#[derive(Debug, Clone)]
pub struct UpdateFile {
    file: JsonFile,
}

impl UpdateFile {
    /// A handle on the update file of `dir`.
    pub fn in_dir(dir: &Path) -> Self {
        Self {
            file: JsonFile::new(dir.join(FILE_NAME)),
        }
    }

    /// Reads the file. A missing one remembers nothing; anything else that
    /// keeps a value from being read is logged.
    pub fn load(&self) -> Remembered {
        let held = match self.file.load() {
            Ok(Ok(held)) => held,
            Ok(Err(error)) => {
                not_understood(&error.into());
                return Remembered::default();
            }
            Err(error) => {
                let kind = io_code(&error);
                tracing::warn!(kind = kind.as_str(), "the update file was not read");
                return Remembered::default();
            }
        };
        Remembered {
            last_check: value(&held, LAST_CHECK, |value| value.as_i64().map(UtcMillis)),
            skipped: value(&held, SKIPPED_VERSION, version),
            news_seen: value(&held, NEWS_SEEN, version),
        }
    }

    /// Saves when the last look started.
    pub fn save_last_check(&self, at: UtcMillis) {
        self.save(LAST_CHECK, Value::from(at.0));
    }

    /// Saves the skipped version.
    pub fn save_skipped(&self, version: &Version) {
        self.save(SKIPPED_VERSION, Value::from(version.to_string()));
    }

    /// Saves the version whose news were seen.
    pub fn save_news_seen(&self, version: &Version) {
        self.save(NEWS_SEEN, Value::from(version.to_string()));
    }

    /// Writes one value over what the file holds now. A failure is logged and
    /// no more: the caller holds the value for the run.
    fn save(&self, key: &str, value: Value) {
        let saved = self.file.save(
            KEPT_ASIDE_NAME,
            |held| {
                held.insert(key.to_owned(), value);
            },
            |error| {
                let kind = io_code(&error.into());
                tracing::warn!(
                    kind = kind.as_str(),
                    "the update file was not understood and was kept aside"
                );
            },
        );
        if let Err(error) = saved {
            let kind = io_code(&error);
            tracing::warn!(kind = kind.as_str(), "the update file was not saved");
        }
    }
}

fn version(value: &Value) -> Option<Version> {
    parse_version(value.as_str()?).ok()
}

/// The value of `key`, as `read` understands it. A missing key is normal; a
/// value that is not understood is logged and counts as missing.
fn value<T>(
    held: &Map<String, Value>,
    key: &str,
    read: impl FnOnce(&Value) -> Option<T>,
) -> Option<T> {
    let value = held.get(key)?;
    let read = read(value);
    if read.is_none() {
        not_understood(&io::ErrorKind::InvalidData.into());
    }
    read
}

fn not_understood(error: &io::Error) {
    let kind = io_code(error);
    tracing::warn!(kind = kind.as_str(), "the update file was not understood");
}

#[cfg(test)]
mod tests;
