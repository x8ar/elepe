//! Elepé's own pages on GitHub, shown in the system browser.
//! `terms_of_use_open`: what the listener agrees to before the guide.
//! `privacy_page_open`: what Elepé keeps and who sees it.
//!
//! No command takes an argument: the addresses are here, and the webview can
//! neither choose one nor pass one.

use std::sync::Arc;

use elepe_spotify::auth::{AuthError, BrowserOpener};
use tauri::State;
use url::Url;

use super::error::IpcError;

/// The terms of use. Installed copies hold this address, so the file can never
/// be moved.
const TERMS_URL: &str = "https://github.com/x8ar/elepe/blob/main/docs/terms-of-use.md";

/// The privacy page. Installed copies hold this address too.
const PRIVACY_URL: &str = "https://github.com/x8ar/elepe/blob/main/docs/privacy.md";

/// What opens Elepé's pages.
pub struct ElepePages {
    browser: Arc<dyn BrowserOpener>,
}

impl ElepePages {
    /// Opens the pages with `browser`, the one the login uses.
    pub fn new(browser: Arc<dyn BrowserOpener>) -> Self {
        Self { browser }
    }

    /// Shows the terms of use.
    pub fn open_terms(&self) -> Result<(), IpcError> {
        self.open(TERMS_URL)
    }

    /// Shows the privacy page.
    pub fn open_privacy(&self) -> Result<(), IpcError> {
        self.open(PRIVACY_URL)
    }

    fn open(&self, address: &str) -> Result<(), IpcError> {
        let refused = |reason: String| IpcError::from(&AuthError::Browser(reason));
        let url = Url::parse(address).map_err(|error| refused(error.to_string()))?;
        self.browser
            .open(&url)
            .map_err(|error| refused(error.to_string()))
    }
}

/// Command: shows the terms of use.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub async fn terms_of_use_open(pages: State<'_, ElepePages>) -> Result<(), IpcError> {
    pages.open_terms()
}

/// Command: shows the privacy page.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub async fn privacy_page_open(pages: State<'_, ElepePages>) -> Result<(), IpcError> {
    pages.open_privacy()
}

#[cfg(test)]
mod tests {
    use std::path::Path;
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
    fn opens_exactly_the_two_pages() {
        let browser = Arc::new(Asked::default());
        let pages = ElepePages::new(browser.clone());

        assert_eq!(pages.open_terms(), Ok(()));
        assert_eq!(pages.open_privacy(), Ok(()));

        assert_eq!(
            *browser.addresses.lock().unwrap(),
            [
                "https://github.com/x8ar/elepe/blob/main/docs/terms-of-use.md",
                "https://github.com/x8ar/elepe/blob/main/docs/privacy.md",
            ]
        );
    }

    /// Installed copies can never be told another address.
    #[test]
    fn both_pages_are_in_the_repository_where_the_addresses_say() {
        for address in [TERMS_URL, PRIVACY_URL] {
            let (_, file) = address.split_once("/blob/main/").unwrap();
            let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(file);
            assert!(path.is_file(), "{file}");
        }
    }

    #[test]
    fn a_browser_that_does_not_open_is_browser_unavailable_with_no_detail() {
        let pages = ElepePages::new(Arc::new(Asked {
            refuses: true,
            ..Asked::default()
        }));

        for error in [
            pages.open_terms().unwrap_err(),
            pages.open_privacy().unwrap_err(),
        ] {
            assert_eq!(error.code, ErrorCode::BrowserUnavailable);
            assert!(!error.message.contains("secret"), "{}", error.message);
            assert!(error.retryable);
        }
    }
}
