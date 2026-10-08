//! Opens the Spotify authorize page in the system browser.

use surco_spotify::auth::{BrowserError, BrowserOpener};
use tauri::{AppHandle, Runtime};
use tauri_plugin_opener::OpenerExt;
use url::Url;

/// Whether `url` may be handed to the operating system. Only web pages: a
/// `file:` or custom-scheme URL would run something instead of showing a page.
pub fn is_browsable(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

/// [`BrowserOpener`] backed by `tauri-plugin-opener`.
pub struct SystemBrowser<R: Runtime> {
    app: AppHandle<R>,
}

impl<R: Runtime> SystemBrowser<R> {
    /// Opens URLs through the app's opener plugin.
    pub fn new(app: AppHandle<R>) -> Self {
        Self { app }
    }
}

impl<R: Runtime> BrowserOpener for SystemBrowser<R> {
    fn open(&self, url: &Url) -> Result<(), BrowserError> {
        if !is_browsable(url) {
            return Err(BrowserError::new("only web addresses can be opened"));
        }
        self.app
            .opener()
            .open_url(url.as_str(), None::<&str>)
            .map_err(|e| BrowserError::new(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn web_addresses_may_be_opened() {
        assert!(is_browsable(&url(
            "https://accounts.spotify.com/authorize?x=1"
        )));
        assert!(is_browsable(&url("http://127.0.0.1:8898/")));
    }

    #[test]
    fn local_files_and_custom_schemes_are_refused() {
        assert!(!is_browsable(&url("file:///C:/Windows/System32/calc.exe")));
        assert!(!is_browsable(&url("javascript:alert(1)")));
        assert!(!is_browsable(&url("ms-settings:privacy")));
    }
}
