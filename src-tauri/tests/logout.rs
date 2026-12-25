//! The logout command while the session is still busy. It is here, and not
//! beside the command, because only integration tests can start a mock app on
//! Windows (see `build.rs`).

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::ports::SessionStatus;
use elepe_lib::auth_backend::{AuthBackend, UnavailableAccount};
use elepe_lib::commands::auth::{AUTH_CHANGED_EVENT, AuthService, AuthState, auth_logout};
use elepe_spotify::auth::{AuthError, SessionReport, SessionState};
use tauri::{Listener, Manager};
use tokio::sync::{Semaphore, watch};
use tokio::time::timeout;

/// The longest any wait of this test may take.
const LIMIT: Duration = Duration::from_secs(5);

/// A backend whose logout ends only once the test adds a permit.
struct SlowLogout {
    asked: Semaphore,
    held: Semaphore,
    told: watch::Sender<SessionReport>,
}

#[async_trait]
impl AuthBackend for SlowLogout {
    fn client_id_configured(&self) -> bool {
        true
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        Ok(SessionStatus::LoggedIn)
    }

    async fn login(&self) -> Result<(), AuthError> {
        Ok(())
    }

    async fn cancel(&self) {}

    async fn logout(&self) -> Result<(), AuthError> {
        self.asked.add_permits(1);
        let _ = self.held.acquire().await;
        self.told.send_modify(|report| {
            report.revision += 1;
            report.session = SessionState::LoggedOut { ended: false };
        });
        Ok(())
    }

    fn changes(&self) -> watch::Receiver<SessionReport> {
        self.told.subscribe()
    }
}

#[tokio::test]
async fn nothing_says_logged_out_before_a_slow_logout_has_ended() {
    let backend = Arc::new(SlowLogout {
        asked: Semaphore::new(0),
        held: Semaphore::new(0),
        told: watch::Sender::default(),
    });
    let app = tauri::test::mock_app();
    app.manage(AuthService::new(
        backend.clone(),
        Arc::new(UnavailableAccount),
    ));
    let told = Arc::new(AtomicUsize::new(0));
    let heard = told.clone();
    app.listen_any(AUTH_CHANGED_EVENT, move |_| {
        heard.fetch_add(1, Ordering::SeqCst);
    });
    let handle = app.handle().clone();
    let command = tokio::spawn(async move { auth_logout(handle.clone(), handle.state()).await });
    let _asked = timeout(LIMIT, backend.asked.acquire()).await.unwrap();

    assert!(!command.is_finished());
    assert_eq!(told.load(Ordering::SeqCst), 0);
    backend.held.add_permits(1);
    let snapshot = timeout(LIMIT, command).await.unwrap().unwrap();

    assert_eq!(
        snapshot.map(|snapshot| snapshot.session),
        Ok(AuthState::LoggedOut { ended: false })
    );
    assert_eq!(told.load(Ordering::SeqCst), 1);
}
