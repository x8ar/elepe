//! `release_notes_open`: shows the page of the running version on GitHub in the
//! system browser, with everything that changed.
//!
//! The command takes no argument: the address is made of [`RELEASE_URL`] and
//! the version of this copy, and the webview can neither choose it nor pass one.

use std::sync::Arc;

use elepe_core::update::Version;
use elepe_spotify::auth::{AuthError, BrowserOpener};
use tauri::State;
use url::Url;

use super::error::IpcError;

/// The page of a version, which follows it. Every release is tagged `vX.Y.Z`.
const RELEASE_URL: &str = "https://github.com/x8ar/elepe/releases/tag/v";

/// The page of the running version and what opens it.
pub struct ReleasePage {
    version: Version,
    browser: Arc<dyn BrowserOpener>,
}

impl ReleasePage {
    /// The page of `version`, opened with `browser`.
    pub fn new(version: Version, browser: Arc<dyn BrowserOpener>) -> Self {
        Self { version, browser }
    }

    /// Shows the page.
    pub fn open(&self) -> Result<(), IpcError> {
        let refused = |reason: String| IpcError::from(&AuthError::Browser(reason));
        let address = format!("{RELEASE_URL}{}", self.version);
        let url = Url::parse(&address).map_err(|error| refused(error.to_string()))?;
        self.browser
            .open(&url)
            .map_err(|error| refused(error.to_string()))
    }
}

/// Command: shows the page of the running version on GitHub.
#[allow(clippy::needless_pass_by_value)]
#[tauri::command]
pub async fn release_notes_open(page: State<'_, ReleasePage>) -> Result<(), IpcError> {
    page.open()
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

    fn page(browser: Arc<Asked>) -> ReleasePage {
        ReleasePage::new(Version::new(1, 2, 3), browser)
    }

    #[test]
    fn opens_exactly_the_page_of_the_running_version() {
        let browser = Arc::new(Asked::default());

        let answer = page(browser.clone()).open();

        assert_eq!(answer, Ok(()));
        assert_eq!(
            browser.addresses(),
            ["https://github.com/x8ar/elepe/releases/tag/v1.2.3"]
        );
    }

    #[test]
    fn a_browser_that_does_not_open_is_browser_unavailable_with_no_detail() {
        let browser = Arc::new(Asked {
            refuses: true,
            ..Asked::default()
        });

        let error = page(browser).open().unwrap_err();

        assert_eq!(error.code, ErrorCode::BrowserUnavailable);
        assert!(!error.message.contains("secret"), "{}", error.message);
        assert!(error.retryable);
    }
}
