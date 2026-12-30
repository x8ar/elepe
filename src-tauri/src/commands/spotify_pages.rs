//! Spotify's pages, shown in the system browser. `spotify_dashboard_open`: the
//! page for developers, where the listener creates the app whose Client ID
//! Elepé uses. `spotify_album_open`: the page of an album.
//!
//! The webview can neither choose an address nor pass one: the first command
//! takes no argument, and the second takes an album ID, which is refused unless
//! it has the shape of a Spotify ID, and the address is built here.

use std::sync::Arc;

use elepe_core::ports::{PortError, PortErrorKind};
use elepe_spotify::auth::{AuthError, BrowserOpener};
use tauri::State;
use url::Url;

use super::error::IpcError;

/// Spotify's page for developers. The listener lands on it after logging in,
/// and "Create app" is on it.
const DASHBOARD_URL: &str = "https://developer.spotify.com/dashboard";

/// Where the pages of the albums are; the ID follows.
const ALBUM_URL: &str = "https://open.spotify.com/album/";

/// How long a Spotify ID is, in base 62 digits.
const ID_LENGTH: usize = 22;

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
        self.open(DASHBOARD_URL)
    }

    /// Shows the page of an album. What is not a Spotify ID opens nothing.
    pub fn open_album(&self, album_id: &str) -> Result<(), IpcError> {
        let is_id =
            album_id.len() == ID_LENGTH && album_id.bytes().all(|b| b.is_ascii_alphanumeric());
        if !is_id {
            return Err(IpcError::from(&PortError::new(
                PortErrorKind::NotFound,
                "unknown album",
            )));
        }
        self.open(&format!("{ALBUM_URL}{album_id}"))
    }

    fn open(&self, address: &str) -> Result<(), IpcError> {
        let refused = |reason: String| IpcError::from(&AuthError::Browser(reason));
        let url = Url::parse(address).map_err(|error| refused(error.to_string()))?;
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

/// Command: shows the page of an album on Spotify.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub async fn spotify_album_open(
    pages: State<'_, SpotifyPages>,
    album_id: String,
) -> Result<(), IpcError> {
    pages.open_album(&album_id)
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
    fn opens_exactly_the_page_of_the_album() {
        let browser = Arc::new(Asked::default());

        let answer = SpotifyPages::new(browser.clone()).open_album("4aawyAB9vmqN3uQ7FjRGTy");

        assert_eq!(answer, Ok(()));
        assert_eq!(
            browser.addresses(),
            ["https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy"]
        );
    }

    #[test]
    fn what_is_not_a_spotify_id_opens_nothing() {
        let browser = Arc::new(Asked::default());
        let pages = SpotifyPages::new(browser.clone());

        for id in [
            "",
            "4aawyAB9vmqN3uQ7FjRGT",
            "4aawyAB9vmqN3uQ7FjRGTyy",
            "../../user/somebody/abc",
            "4aawyAB9vmqN3uQ7FjRG?x",
            "4aawyAB9vmqN3uQ7FjRG#x",
            "4aawyAB9vmqN3uQ7FjRG%2",
            "4aawyAB9vmqN3uQ7FjRG\n\n",
            "4aawyAB9vmqN3uQ7FjRG\u{e9}",
            "https://evil.example/a",
        ] {
            let error = pages.open_album(id).unwrap_err();
            assert_eq!(error.code, ErrorCode::NotFound, "{id:?}");
            assert!(id.is_empty() || !error.message.contains(id), "{id:?}");
        }
        assert_eq!(browser.addresses(), Vec::<String>::new());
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
