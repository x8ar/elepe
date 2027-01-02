//! Which copy of Elepé this is: the released app, or a development copy that
//! never touches the listener's files or login.
//!
//! `tauri.conf.json` holds the released identifier. A development copy adds a
//! suffix to it before Tauri starts, so every path built from the identifier,
//! the `WebView2` folder included, follows.

use std::path::PathBuf;

use elepe_spotify::auth::Login;
use tauri::{AppHandle, Context, Manager, Runtime};

use crate::database_key::KeyringKeyStore;

/// Who this copy of Elepé is on the machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Identity {
    /// Built by `tauri build`: the listener's own copy.
    Release,
    /// Built any other way, with its own folder and login.
    Development,
}

/// What a development copy adds to the identifier in `tauri.conf.json`.
const DEVELOPMENT_SUFFIX: &str = ".dev";

impl Identity {
    /// The identity of this build. Only `tauri build` makes a release copy.
    pub const fn current() -> Self {
        Self::of_build(tauri::is_dev())
    }

    /// The identity of a build, by whether it is a development one.
    pub const fn of_build(development: bool) -> Self {
        if development {
            Self::Development
        } else {
            Self::Release
        }
    }

    /// The login this copy uses.
    pub const fn login(self) -> Login {
        match self {
            Self::Release => Login::Listener,
            Self::Development => Login::Development,
        }
    }

    /// Where this copy keeps the key of its database.
    pub const fn keys(self) -> KeyringKeyStore {
        KeyringKeyStore::beside(self.login())
    }

    /// Puts this identity in force. Call it before the app is built.
    pub fn apply<R: Runtime>(self, context: &mut Context<R>) {
        if self == Self::Development {
            context.config_mut().identifier.push_str(DEVELOPMENT_SUFFIX);
        }
    }
}

/// The one folder for the listener's files: the local one of the identifier in
/// force, never the roaming one. Only the path; nothing is created.
pub fn data_dir<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<PathBuf> {
    app.path().app_local_data_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_production_build_is_the_release_copy_with_the_listeners_login() {
        let identity = Identity::of_build(false);

        assert_eq!(identity, Identity::Release);
        assert_eq!(identity.login(), Login::Listener);
    }

    #[test]
    fn any_other_build_is_a_development_copy_with_its_own_login() {
        let identity = Identity::of_build(true);

        assert_eq!(identity, Identity::Development);
        assert_eq!(identity.login(), Login::Development);
    }

    /// No flag to remember: only `tauri build` turns the development one off.
    #[test]
    fn a_test_build_is_a_development_copy() {
        assert_eq!(Identity::current(), Identity::Development);
    }
}
