//! What the windows are told about the session. It is here, and not beside the
//! commands, because only integration tests can start a mock app on Windows
//! (see `build.rs`).

use std::sync::Arc;
use std::time::Duration;

use elepe_core::testing::InMemoryPlayLog;
use elepe_lib::auth_backend::{SpotifyBackend, UnavailableAccount, UnavailableRecentPlays};
use elepe_lib::client_id::ClientIdStore;
use elepe_lib::commands::auth::{AUTH_CHANGED_EVENT, AuthService, tell_windows};
use elepe_lib::runtime::Poller;
use elepe_spotify::auth::{
    AuthConfig, BrowserError, BrowserOpener, ClientId, ClientIds, MemoryTokenStore, TokenStore,
};
use serde_json::{Value, json};
use tauri::{Listener, Manager};
use tokio::sync::mpsc;
use tokio::time::timeout;
use url::Url;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

/// The longest any wait of this test may take.
const LIMIT: Duration = Duration::from_secs(5);

struct NoBrowser;

impl BrowserOpener for NoBrowser {
    fn open(&self, _url: &Url) -> Result<(), BrowserError> {
        Err(BrowserError::new("no browser in tests"))
    }
}

#[tokio::test]
async fn a_rejection_found_by_the_poller_reaches_every_window() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/api/token"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({"error": "invalid_grant"})))
        .mount(&server)
        .await;
    let config = AuthConfig {
        token_url: Url::parse(&format!("{}/api/token", server.uri())).unwrap(),
        ..AuthConfig::default()
    };
    let store: Arc<dyn TokenStore> = Arc::new(MemoryTokenStore::with_token("rt-revoked"));
    let backend = Arc::new(
        SpotifyBackend::new(
            config,
            ClientIds::new(Some(ClientId::unchecked("client-123"))),
            store,
            Arc::new(NoBrowser),
            // Never written: nothing here enters an ID.
            Arc::new(ClientIdStore::in_dir(std::path::Path::new("unused"))),
        )
        .unwrap(),
    );
    let app = tauri::test::mock_app();
    app.manage(AuthService::new(
        backend.clone(),
        Arc::new(UnavailableAccount),
    ));
    let (told, mut heard) = mpsc::unbounded_channel();
    app.listen_any(AUTH_CHANGED_EVENT, move |event| {
        let _ = told.send(serde_json::from_str::<Value>(event.payload()).unwrap());
    });
    tell_windows(app.handle());

    Poller::new(
        backend,
        Arc::new(UnavailableRecentPlays),
        Arc::new(InMemoryPlayLog::default()),
    )
    .poll_once()
    .await;

    let snapshot = timeout(LIMIT, heard.recv())
        .await
        .expect("no window was told")
        .unwrap();
    assert_eq!(snapshot["state"], "logged_out");
    assert_eq!(snapshot["ended"], true);
}
