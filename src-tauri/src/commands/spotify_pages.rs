//! `spotify_dashboard_open`: shows Spotify's page for developers in the system
//! browser, where the listener creates the app whose Client ID Elepé uses.
//!
//! The command takes no argument: the address is [`DASHBOARD_URL`] and the
//! webview can neither choose it nor pass one.

use std::sync::Arc;

use elepe_spotify::auth::{AuthError, BrowserOpener};
use tauri::State;
use url::Url;

use super::error::IpcError;

/// Spotify's page for developers. The listener lands on it after logging in,
/// and "Create app" is on it.
const DASHBOARD_URL: &str = "https://developer.spotify.com/dashboard";

/// What opens Spotify's pages.
pub struct SpotifyPages {
    browser: Arc<dyn BrowserOpener>,
}

impl SpotifyPages {
    /// Opens the pages with `browser`, the one the login uses.
    pub fn new(browser: Arc<dyn BrowserOpener>) -> Self {
        Self { browser }
    }

    /// Shows the page for developers.
    pub fn open_dashboard(&self) -> Result<(), IpcError> {
        let refused = |reason: String| IpcError::from(&AuthError::Browser(reason));
        let url = Url::parse(DASHBOARD_URL).map_err(|error| refused(error.to_string()))?;
        self.browser
            .open(&url)
            .map_err(|error| refused(error.to_string()))
    }
}

/// Command: shows Spotify's page for developers.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub async fn spotify_dashboard_open(pages: State<'_, SpotifyPages>) -> Result<(), IpcError> {
    pages.open_dashboard()
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex, PoisonError};

    use elepe_spotify::auth::{BrowserError, BrowserOpener};
    use url::Url;

    use super::*;
    use crate::commands::error::ErrorCode;

    /// Remembers each address it is asked to open. It can also refuse, as the
    /// system does.
    #[derive(Default)]
    struct Asked {
        addresses: Mutex<Vec<String>>,
        refuses: bool,
    }

    impl Asked {
        fn addresses(&self) -> Vec<String> {
            self.addresses
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone()
        }
    }

    impl BrowserOpener for Asked {
        fn open(&self, url: &Url) -> Result<(), BrowserError> {
            self.addresses
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .push(url.as_str().to_owned());
            if self.refuses {
                return Err(BrowserError::new("cannot open C:\\secret"));
            }
            Ok(())
        }
    }

    #[test]
    fn opens_exactly_spotify_s_page_for_developers() {
        let browser = Arc::new(Asked::default());

        let answer = SpotifyPages::new(browser.clone()).open_dashboard();

        assert_eq!(answer, Ok(()));
        assert_eq!(
            browser.addresses(),
            ["https://developer.spotify.com/dashboard"]
        );
    }

    #[test]
    fn a_browser_that_does_not_open_is_browser_unavailable_with_no_detail() {
        let browser = Arc::new(Asked {
            refuses: true,
            ..Asked::default()
        });

        let error = SpotifyPages::new(browser).open_dashboard().unwrap_err();

        assert_eq!(error.code, ErrorCode::BrowserUnavailable);
        assert!(!error.message.contains("secret"), "{}", error.message);
        assert!(error.retryable);
    }
}
