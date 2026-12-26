//! What the auth commands need from the Spotify session, as a trait so the
//! commands are testable without a network, a browser or a credential store.

use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::{Track, UtcMillis};
use elepe_core::ports::{
    Clock, LibraryPort, Page, PlayRecord, PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind,
    PortResult, QuotaPauseRepo, RecentPlaysPort, SavedAlbum, SessionStatus,
};
use elepe_spotify::auth::{
    AuthConfig, AuthError, BrowserOpener, ClientIdFile, ClientIds, SessionReport, SpotifyAuth,
    TokenStore,
};
use elepe_spotify::history::SpotifyRecentPlays;
use elepe_spotify::http::{ClientConfig, HttpError, SpotifyHttp};
use elepe_spotify::library::SpotifyLibrary;
use elepe_spotify::playback::SpotifyPlayback;
use elepe_spotify::profile::SpotifyProfile;
use tokio::sync::watch;

/// The session operations behind the auth commands.
#[async_trait]
pub trait AuthBackend: Send + Sync {
    /// Whether a Spotify client ID is configured.
    fn client_id_configured(&self) -> bool;

    /// Whether a session exists.
    async fn status(&self) -> Result<SessionStatus, AuthError>;

    /// Runs the interactive login, with the Client ID the listener entered or,
    /// without one, with the one in force.
    async fn login(&self, client_id: Option<&str>) -> Result<(), AuthError>;

    /// Ends the login under way, and returns once another one can start.
    async fn cancel(&self);

    /// Forgets the session. Ends only once no token is left, which may mean
    /// waiting for a refresh in flight.
    async fn logout(&self) -> Result<(), AuthError>;

    /// The session as it is and every change of it, whoever finds it out.
    fn changes(&self) -> watch::Receiver<SessionReport>;
}

/// Where the signed-in account's name comes from. Kept apart from
/// [`AuthBackend`] because it needs the shared HTTP client, which only
/// [`SpotifyBackend::ports`] builds.
#[async_trait]
pub trait AccountReader: Send + Sync {
    /// The display name (or the id), or `None` when there is none to show.
    async fn account(&self) -> PortResult<Option<String>>;
}

#[async_trait]
impl AccountReader for SpotifyProfile {
    async fn account(&self) -> PortResult<Option<String>> {
        SpotifyProfile::account(self).await
    }
}

/// The production backend: [`SpotifyAuth`] plus the configuration facts the
/// UI needs.
pub struct SpotifyBackend {
    auth: Arc<SpotifyAuth>,
    /// The Client ID in force, shared with the session.
    ids: ClientIds,
}

impl SpotifyBackend {
    /// Wraps a session service built from `config` and the IDs of `ids`, which
    /// keeps an entered ID in `file`.
    pub fn new(
        config: AuthConfig,
        ids: ClientIds,
        store: Arc<dyn TokenStore>,
        opener: Arc<dyn BrowserOpener>,
        file: Arc<dyn ClientIdFile>,
    ) -> Result<Self, AuthError> {
        let auth = SpotifyAuth::new(config, ids.clone(), store, opener)?;
        Ok(Self {
            auth: Arc::new(auth.with_client_id_file(file)),
            ids,
        })
    }

    /// The saved-albums reader, the player and the recently-played reader,
    /// signed in by this session.
    /// They share one client, so one rate limiter sees every request, and it
    /// keeps its quota pauses in `pauses`.
    pub fn ports(
        &self,
        pauses: Arc<dyn QuotaPauseRepo>,
        clock: Arc<dyn Clock>,
    ) -> Result<SpotifyPorts, HttpError> {
        let http = Arc::new(
            SpotifyHttp::new(self.auth.clone(), ClientConfig::default())?.with_saved_pauses(
                pauses,
                clock,
                self.ids.clone(),
            ),
        );
        Ok(SpotifyPorts {
            library: SpotifyLibrary::new(http.clone()),
            playback: SpotifyPlayback::new(http.clone()),
            history: SpotifyRecentPlays::new(http.clone()),
            profile: SpotifyProfile::new(http),
        })
    }
}

/// What the app reads from and plays on Spotify.
pub struct SpotifyPorts {
    /// The saved albums.
    pub library: SpotifyLibrary,
    /// The Spotify Connect player.
    pub playback: SpotifyPlayback,
    /// The recently-played reader.
    pub history: SpotifyRecentPlays,
    /// The account-name reader.
    pub profile: SpotifyProfile,
}

#[async_trait]
impl AuthBackend for SpotifyBackend {
    fn client_id_configured(&self) -> bool {
        self.ids.current().is_some()
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        self.auth.status().await
    }

    async fn login(&self, client_id: Option<&str>) -> Result<(), AuthError> {
        match client_id {
            Some(text) => self.auth.login_with(text).await,
            None => self.auth.login().await,
        }
    }

    async fn cancel(&self) {
        self.auth.cancel().await;
    }

    async fn logout(&self) -> Result<(), AuthError> {
        self.auth.logout().await
    }

    fn changes(&self) -> watch::Receiver<SessionReport> {
        self.auth.changes()
    }
}

/// Stands in when the auth settings are unusable at start-up, so every
/// command reports the same typed failure instead of the app refusing to
/// open.
pub struct UnavailableBackend {
    error: AuthError,
    /// Never written: nothing can be found out about this session.
    unknown: watch::Sender<SessionReport>,
}

impl UnavailableBackend {
    /// A backend that fails with `error` on every call.
    pub fn new(error: AuthError) -> Self {
        Self {
            error,
            unknown: watch::Sender::default(),
        }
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

    async fn login(&self, _client_id: Option<&str>) -> Result<(), AuthError> {
        Err(self.error.clone())
    }

    /// No login can be under way.
    async fn cancel(&self) {}

    async fn logout(&self) -> Result<(), AuthError> {
        Err(self.error.clone())
    }

    fn changes(&self) -> watch::Receiver<SessionReport> {
        self.unknown.subscribe()
    }
}

/// Stands in for the account reader when Spotify cannot be set up: there is
/// no name to show, which the UI words as "Spotify account".
pub struct UnavailableAccount;

#[async_trait]
impl AccountReader for UnavailableAccount {
    async fn account(&self) -> PortResult<Option<String>> {
        Err(PortError::new(
            PortErrorKind::Unexpected,
            "Spotify is not available",
        ))
    }
}

/// Stands in for the library when Spotify cannot be set up. Every command
/// that would reach it fails earlier with the typed auth error; this only
/// keeps the shelf service constructible.
pub struct UnavailableLibrary;

#[async_trait]
impl LibraryPort for UnavailableLibrary {
    async fn saved_albums(&self, _cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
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

/// Stands in for the recently-played reader when Spotify cannot be set up.
/// The poller never reaches it (it asks the session first); this only keeps
/// it constructible.
pub struct UnavailableRecentPlays;

#[async_trait]
impl RecentPlaysPort for UnavailableRecentPlays {
    async fn recently_played(&self, _after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
        Err(PortError::new(
            PortErrorKind::Unexpected,
            "Spotify is not available",
        ))
    }
}

/// Stands in for the player when Spotify cannot be set up: a record can be
/// loaded, but dropping the needle reports an unexpected failure.
pub struct UnavailablePlayback;

impl UnavailablePlayback {
    fn error() -> PortError {
        PortError::new(PortErrorKind::Unexpected, "Spotify is not available")
    }
}

#[async_trait]
impl PlaybackPort for UnavailablePlayback {
    async fn play_side(
        &self,
        _uris: &[String],
        _offset: usize,
        _position_ms: u32,
    ) -> PortResult<()> {
        Err(Self::error())
    }

    async fn prime(
        &self,
        _context_uri: &str,
        _track_uri: &str,
        _position_ms: u32,
    ) -> PortResult<()> {
        Err(Self::error())
    }

    async fn pause(&self) -> PortResult<()> {
        Err(Self::error())
    }

    async fn set_volume(&self, _percent: u8) -> PortResult<()> {
        Err(Self::error())
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        Err(Self::error())
    }
}

#[cfg(test)]
mod tests {
    use elepe_core::testing::{FakeClock, InMemoryQuotaPauses};
    use elepe_spotify::auth::{BrowserError, ClientId, MemoryTokenStore};
    use url::Url;

    use std::path::Path;

    use super::*;
    use crate::client_id::ClientIdStore;

    struct NoBrowser;

    impl BrowserOpener for NoBrowser {
        fn open(&self, _url: &Url) -> Result<(), BrowserError> {
            Err(BrowserError::new("no browser in tests"))
        }
    }

    fn backend(client_id: Option<&str>) -> SpotifyBackend {
        SpotifyBackend::new(
            AuthConfig::default(),
            ClientIds::new(client_id.map(ClientId::unchecked)),
            Arc::new(MemoryTokenStore::new()),
            Arc::new(NoBrowser),
            // Never written: nothing here enters an ID.
            Arc::new(ClientIdStore::in_dir(Path::new("unused"))),
        )
        .unwrap()
    }

    #[test]
    fn the_client_id_flag_follows_the_holder() {
        assert!(backend(Some("abc")).client_id_configured());

        let without = backend(None);
        assert!(!without.client_id_configured());
        without.ids.set(Some(ClientId::unchecked("abc")));
        assert!(without.client_id_configured());
    }

    #[tokio::test]
    async fn an_empty_credential_store_reads_as_logged_out_without_a_network_call() {
        assert_eq!(
            backend(Some("abc")).status().await,
            Ok(SessionStatus::LoggedOut)
        );
    }

    #[test]
    fn the_library_the_player_the_history_and_the_profile_are_built_from_one_session() {
        assert!(ports(&Arc::new(InMemoryQuotaPauses::default())).is_ok());
    }

    fn ports(pauses: &Arc<InMemoryQuotaPauses>) -> Result<SpotifyPorts, HttpError> {
        let clock = Arc::new(FakeClock::new(UtcMillis(0)));
        backend(Some("abc")).ports(pauses.clone(), clock)
    }

    /// Logged out, so nothing reaches the network; the pauses are still read
    /// before the session is asked for a token.
    #[tokio::test]
    async fn the_client_reads_the_saved_pauses_before_it_asks_spotify_anything() {
        let pauses = Arc::new(InMemoryQuotaPauses::default());

        let error = ports(&pauses)
            .unwrap()
            .library
            .saved_albums(None)
            .await
            .unwrap_err();

        assert_eq!(error.kind, PortErrorKind::Unauthorized);
        assert_eq!(pauses.loads(), 1);
    }

    #[tokio::test]
    async fn the_unavailable_account_reader_reports_an_unexpected_failure() {
        let error = UnavailableAccount.account().await.unwrap_err();

        assert_eq!(error.kind, PortErrorKind::Unexpected);
    }

    #[tokio::test]
    async fn the_unavailable_history_reader_reports_an_unexpected_failure() {
        let error = UnavailableRecentPlays
            .recently_played(None)
            .await
            .unwrap_err();

        assert_eq!(error.kind, PortErrorKind::Unexpected);
    }

    #[tokio::test]
    async fn the_unavailable_player_refuses_to_play_and_has_nothing_to_hand_back() {
        let player = UnavailablePlayback;

        let started = player
            .play_side(&["spotify:track:a".to_owned()], 0, 0)
            .await;
        let paused = player.pause().await;
        let state = player.state().await;

        for result in [started, paused, state.map(|_| ())] {
            assert_eq!(result.unwrap_err().kind, PortErrorKind::Unexpected);
        }
        assert_eq!(player.release().await, Ok(()));
    }

    #[tokio::test]
    async fn the_unavailable_player_refuses_to_prime_like_it_refuses_to_pause() {
        let player = UnavailablePlayback;

        let primed = player
            .prime("spotify:album:x", "spotify:track:a", 0)
            .await
            .unwrap_err();
        let paused = player.pause().await.unwrap_err();

        assert_eq!(primed.kind, PortErrorKind::Unexpected);
        assert_eq!(primed, paused);
    }

    #[tokio::test]
    async fn the_unavailable_backend_reports_the_original_failure_everywhere() {
        let failed = UnavailableBackend::new(AuthError::InvalidConfig("port".into()));
        let expected = AuthError::InvalidConfig("port".into());

        assert!(failed.client_id_configured());
        assert_eq!(failed.status().await, Err(expected.clone()));
        assert_eq!(failed.login(None).await, Err(expected.clone()));
        assert_eq!(failed.logout().await, Err(expected));
    }
}
