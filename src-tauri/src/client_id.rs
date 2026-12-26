//! The Client ID file of the listener's folder, and the rule for the Spotify
//! variables.
//!
//! `spotify.json` lives beside the database (see
//! [`crate::identity::data_dir`]) and holds the Client ID under `clientId`. It
//! holds no secret. It follows the rules of every small file of that folder
//! (see `json_file.rs`): a key the app does not know is kept, and a file that
//! is not understood at all is kept aside before a new one takes its place. A
//! `clientId` that is missing or does not have the shape counts as none. No
//! state of the file stops the start. Nothing here prints the ID.
//!
//! A release copy reads neither variable: its Client ID is the one entered in
//! the app. A development copy uses the variables, the file first.

use std::io;
use std::path::{Path, PathBuf};

use elepe_spotify::auth::{AuthConfig, ClientId, ClientIdFile, ClientIds, REDIRECT_PORT_VAR};
use serde_json::{Map, Value};

use crate::identity::Identity;
use crate::json_file::JsonFile;
use crate::storage::io_code;

/// The file name inside the listener's folder.
pub const FILE_NAME: &str = "spotify.json";

/// Where a save keeps a file that is not understood at all, in the same folder.
const KEPT_ASIDE_NAME: &str = "spotify.unreadable.json";

/// The key of the Client ID in the file.
const KEY: &str = "clientId";

/// What reading the file gave.
#[derive(Debug, PartialEq, Eq)]
pub struct Loaded {
    /// The Client ID the file holds, if it has the shape.
    pub client_id: Option<ClientId>,
    /// The kind of failure, when the file existed but could not be used. It is
    /// a word such as `InvalidData` and holds neither the file's name nor its
    /// text. A missing file is not a problem.
    pub problem: Option<String>,
}

/// The ID that `held` gives.
fn held_id(held: &Map<String, Value>) -> Option<ClientId> {
    held.get(KEY)
        .and_then(Value::as_str)
        .and_then(|text| ClientId::parse(text).ok())
}

/// The Client ID file.
#[derive(Debug, Clone)]
pub struct ClientIdStore {
    path: PathBuf,
    file: JsonFile,
}

impl ClientIdStore {
    /// A handle on the Client ID file of `dir`.
    pub fn in_dir(dir: &Path) -> Self {
        let path = dir.join(FILE_NAME);
        Self {
            file: JsonFile::new(path.clone()),
            path,
        }
    }

    /// Where the file is.
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Reads the file. Never fails: see [`Loaded`].
    pub fn load(&self) -> Loaded {
        let (client_id, problem) = match self.file.load() {
            Ok(Ok(held)) => (held_id(&held), None),
            Ok(Err(error)) => (None, Some(io_code(&error.into()))),
            Err(error) => (None, Some(io_code(&error))),
        };
        Loaded { client_id, problem }
    }
}

impl ClientIdFile for ClientIdStore {
    fn save(&self, id: &ClientId) -> io::Result<Option<ClientId>> {
        // A file that holds it already is not rewritten.
        if self.load().client_id.as_ref() == Some(id) {
            return Ok(Some(id.clone()));
        }
        let mut before = None;
        let saved = self.file.save(
            KEPT_ASIDE_NAME,
            |held| {
                before = held_id(held);
                held.insert(KEY.to_owned(), Value::from(id.as_str()));
            },
            |error| {
                let kind = io_code(&error.into());
                tracing::warn!(
                    kind = kind.as_str(),
                    "the Client ID file was not understood and was kept aside"
                );
            },
        );
        match saved {
            Ok(()) => Ok(before),
            Err(error) => {
                let kind = io_code(&error);
                tracing::warn!(kind = kind.as_str(), "the Client ID could not be saved");
                Err(error)
            }
        }
    }
}

/// What a start uses: the settings, and the Client ID in force.
///
/// A release copy takes the Client ID from the file and every setting as built
/// in, and never calls `lookup`. A development copy takes the file first: the
/// variable is used only when the file gives no ID and only when it has the
/// shape, it is never written to the file, and the port variable is tried first
/// when it holds a port. Never fails.
pub fn read_settings(
    dir: &Path,
    identity: Identity,
    lookup: impl Fn(&str) -> Option<String>,
) -> (AuthConfig, ClientIds) {
    let loaded = ClientIdStore::in_dir(dir).load();
    if let Some(problem) = &loaded.problem {
        tracing::warn!(kind = problem.as_str(), "the Client ID file was not read");
    }
    let (config, variable) = match identity {
        Identity::Release => (AuthConfig::default(), None),
        Identity::Development => development_variables(lookup),
    };
    let client_id = loaded
        .client_id
        .or_else(|| variable.and_then(|id| ClientId::parse(id.as_str()).ok()));
    (config, ClientIds::new(client_id))
}

/// The settings and the Client ID that the variables give a development copy.
fn development_variables(
    lookup: impl Fn(&str) -> Option<String>,
) -> (AuthConfig, Option<ClientId>) {
    let port_is_wrong = lookup(REDIRECT_PORT_VAR)
        .map(|value| value.trim().to_owned())
        .is_some_and(|value| {
            !value.is_empty() && !value.parse::<u16>().is_ok_and(|port| port != 0)
        });
    if port_is_wrong {
        tracing::warn!("the port variable is not a port and is not used");
    }
    AuthConfig::from_lookup(lookup)
}

#[cfg(test)]
mod tests;
