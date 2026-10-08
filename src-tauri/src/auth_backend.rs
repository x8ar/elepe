//! What the auth commands need from the Spotify session, as a trait so the
//! commands are testable without a network, a browser or a credential store.

use std::sync::Arc;

use async_trait::async_trait;
use surco_core::model::Track;
use surco_core::ports::{LibraryPort, Page, PortError, PortErrorKind, PortResult, SessionStatus};
use surco_spotify::auth::{AuthConfig, AuthError, BrowserOpener, SpotifyAuth, TokenStore};
use surco_spotify::http::{ClientConfig, HttpError, SpotifyHttp};
use surco_spotify::library::SpotifyLibrary;

/// The session operations behind the auth commands.
#[async_trait]
pub trait AuthBackend: Send + Sync {
    /// Whether a Spotify client ID is configured.
    fn client_id_configured(&self) -> bool;

    /// Whether a session exists.
    async fn status(&self) -> Result<SessionStatus, AuthError>;

    /// Runs the interactive login.
    async fn login(&self) -> Result<(), AuthError>;

    /// Forgets the session.
    fn logout(&self) -> Result<(), AuthError>;
}

/// The production backend: [`SpotifyAuth`] plus the configuration facts the
/// UI needs.
pub struct SpotifyBackend {
    auth: Arc<SpotifyAuth>,
    client_id_configured: bool,
}

impl SpotifyBackend {
    /// Wraps a session service built from `config`.
    pub fn new(
        config: AuthConfig,
        store: Arc<dyn TokenStore>,
        opener: Arc<dyn BrowserOpener>,
    ) -> Result<Self, AuthError> {
        let client_id_configured = config
            .client_id
            .as_deref()
            .is_some_and(|id| !id.trim().is_empty());
        Ok(Self {
            auth: Arc::new(SpotifyAuth::new(config, store, opener)?),
            client_id_configured,
        })
    }

    /// The saved-albums reader, signed in by this session.
    pub fn library(&self) -> Result<SpotifyLibrary, HttpError> {
        let http = SpotifyHttp::new(self.auth.clone(), ClientConfig::default())?;
        Ok(SpotifyLibrary::new(Arc::new(http)))
    }
}

#[async_trait]
impl AuthBackend for SpotifyBackend {
    fn client_id_configured(&self) -> bool {
        self.client_id_configured
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        self.auth.status().await
    }

    async fn login(&self) -> Result<(), AuthError> {
        self.auth.login().await
    }

    fn logout(&self) -> Result<(), AuthError> {
        self.auth.logout()
    }
}

/// Stands in when the auth settings are unusable at start-up, so every
/// command reports the same typed failure instead of the app refusing to
/// open.
pub struct UnavailableBackend {
    error: AuthError,
}

impl UnavailableBackend {
    /// A backend that fails with `error` on every call.
    pub fn new(error: AuthError) -> Self {
        Self { error }
    }
}

#[async_trait]
impl AuthBackend for UnavailableBackend {
    fn client_id_configured(&self) -> bool {
        // Report "configured" so the commands reach the backend and surface
        // the real failure instead of a misleading missing-client-ID state.
        true
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        Err(self.error.clone())
    }

    async fn login(&self) -> Result<(), AuthError> {
        Err(self.error.clone())
    }

    fn logout(&self) -> Result<(), AuthError> {
        Err(self.error.clone())
    }
}

/// Stands in for the library when Spotify cannot be set up. Every command
/// that would reach it fails earlier with the typed auth error; this only
/// keeps the shelf service constructible.
pub struct UnavailableLibrary;

#[async_trait]
impl LibraryPort for UnavailableLibrary {
    async fn saved_albums(
        &self,
        _cursor: Option<String>,
    ) -> PortResult<Page<surco_core::model::Album>> {
        Err(PortError::new(
            PortErrorKind::Unexpected,
            "Spotify is not available",
        ))
    }

    async fn album_tracks(&self, _album_id: &str) -> PortResult<Vec<Track>> {
        Err(PortError::new(
            PortErrorKind::Unexpected,
            "Spotify is not available",
        ))
    }
}

#[cfg(test)]
mod tests {
    use surco_spotify::auth::{BrowserError, MemoryTokenStore};
    use url::Url;

    use super::*;

    struct NoBrowser;

    impl BrowserOpener for NoBrowser {
        fn open(&self, _url: &Url) -> Result<(), BrowserError> {
            Err(BrowserError::new("no browser in tests"))
        }
    }

    fn backend(client_id: Option<&str>) -> SpotifyBackend {
        let config = AuthConfig {
            client_id: client_id.map(str::to_owned),
            ..AuthConfig::default()
        };
        SpotifyBackend::new(
            config,
            Arc::new(MemoryTokenStore::new()),
            Arc::new(NoBrowser),
        )
        .unwrap()
    }

    #[test]
    fn the_client_id_flag_follows_the_configuration() {
        assert!(backend(Some("abc")).client_id_configured());
        assert!(!backend(None).client_id_configured());
        assert!(!backend(Some("   ")).client_id_configured());
    }

    #[tokio::test]
    async fn an_empty_credential_store_reads_as_logged_out_without_a_network_call() {
        assert_eq!(
            backend(Some("abc")).status().await,
            Ok(SessionStatus::LoggedOut)
        );
    }

    #[tokio::test]
    async fn the_unavailable_backend_reports_the_original_failure_everywhere() {
        let failed = UnavailableBackend::new(AuthError::InvalidConfig("port".into()));
        let expected = AuthError::InvalidConfig("port".into());

        assert!(failed.client_id_configured());
        assert_eq!(failed.status().await, Err(expected.clone()));
        assert_eq!(failed.login().await, Err(expected.clone()));
        assert_eq!(failed.logout(), Err(expected));
    }
}
