//! The auth commands against a scripted backend: no network, browser or
//! credential store involved.

use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use async_trait::async_trait;
use elepe_core::ports::SessionStatus;
use elepe_spotify::auth::{AuthError, TokenStoreError};
use serde_json::{Value, json};

use super::{AuthSnapshot, current, login, logout};
use crate::auth_backend::AuthBackend;
use crate::commands::error::{ErrorCode, IpcError};

/// A backend whose answers are set by the test and whose calls are counted.
struct Scripted {
    configured: bool,
    status: Mutex<Result<SessionStatus, AuthError>>,
    login: Mutex<Result<(), AuthError>>,
    logout: Mutex<Result<(), AuthError>>,
    status_calls: AtomicUsize,
    login_calls: AtomicUsize,
    logout_calls: AtomicUsize,
}

impl Scripted {
    fn new() -> Self {
        Self {
            configured: true,
            status: Mutex::new(Ok(SessionStatus::LoggedOut)),
            login: Mutex::new(Ok(())),
            logout: Mutex::new(Ok(())),
            status_calls: AtomicUsize::new(0),
            login_calls: AtomicUsize::new(0),
            logout_calls: AtomicUsize::new(0),
        }
    }

    fn without_client_id() -> Self {
        Self {
            configured: false,
            ..Self::new()
        }
    }

    fn answering_status(self, answer: Result<SessionStatus, AuthError>) -> Self {
        *self.status.lock().unwrap() = answer;
        self
    }

    fn answering_login(self, answer: Result<(), AuthError>) -> Self {
        *self.login.lock().unwrap() = answer;
        self
    }

    fn answering_logout(self, answer: Result<(), AuthError>) -> Self {
        *self.logout.lock().unwrap() = answer;
        self
    }

    /// Calls received so far: `(status, login, logout)`.
    fn calls(&self) -> (usize, usize, usize) {
        (
            self.status_calls.load(Ordering::SeqCst),
            self.login_calls.load(Ordering::SeqCst),
            self.logout_calls.load(Ordering::SeqCst),
        )
    }
}

#[async_trait]
impl AuthBackend for Scripted {
    fn client_id_configured(&self) -> bool {
        self.configured
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        self.status_calls.fetch_add(1, Ordering::SeqCst);
        self.status.lock().unwrap().clone()
    }

    async fn login(&self) -> Result<(), AuthError> {
        self.login_calls.fetch_add(1, Ordering::SeqCst);
        self.login.lock().unwrap().clone()
    }

    fn logout(&self) -> Result<(), AuthError> {
        self.logout_calls.fetch_add(1, Ordering::SeqCst);
        self.logout.lock().unwrap().clone()
    }
}

fn code_of(result: Result<AuthSnapshot, IpcError>) -> Option<(ErrorCode, bool)> {
    result.err().map(|e| (e.code, e.retryable))
}

// --------------------------------------------------------------- status

#[tokio::test]
async fn status_reports_logged_in_and_logged_out_from_the_session() {
    let out = Scripted::new().answering_status(Ok(SessionStatus::LoggedOut));
    let inn = Scripted::new().answering_status(Ok(SessionStatus::LoggedIn));

    assert_eq!(current(&out).await, Ok(AuthSnapshot::LoggedOut));
    assert_eq!(current(&inn).await, Ok(AuthSnapshot::LoggedIn));
}

#[tokio::test]
async fn status_without_a_client_id_is_its_own_state_and_skips_the_session() {
    let backend = Scripted::without_client_id().answering_status(Ok(SessionStatus::LoggedIn));

    assert_eq!(current(&backend).await, Ok(AuthSnapshot::MissingClientId));
    assert_eq!(backend.calls(), (0, 0, 0));
}

#[tokio::test]
async fn status_failures_become_typed_errors() {
    let backend = Scripted::new().answering_status(Err(AuthError::Network("down".into())));

    assert_eq!(
        code_of(current(&backend).await),
        Some((ErrorCode::Network, true))
    );
}

// ---------------------------------------------------------------- login

#[tokio::test]
async fn login_success_reports_logged_in_after_one_login() {
    let backend = Scripted::new();

    assert_eq!(login(&backend).await, Ok(AuthSnapshot::LoggedIn));
    assert_eq!(backend.calls(), (0, 1, 0));
}

#[tokio::test]
async fn login_without_a_client_id_never_starts_and_names_the_setting() {
    let backend = Scripted::without_client_id();

    let error = login(&backend).await.err().unwrap();

    assert_eq!(error.code, ErrorCode::MissingClientId);
    assert!(
        error.message.contains("ELEPE_SPOTIFY_CLIENT_ID"),
        "{error:?}"
    );
    assert_eq!(backend.calls(), (0, 0, 0));
}

#[tokio::test]
async fn a_denied_login_is_recoverable() {
    let backend = Scripted::new().answering_login(Err(AuthError::Denied));

    assert_eq!(
        code_of(login(&backend).await),
        Some((ErrorCode::LoginDenied, true))
    );
}

#[tokio::test]
async fn a_login_that_is_already_running_is_not_retryable() {
    let backend = Scripted::new().answering_login(Err(AuthError::LoginInProgress));

    assert_eq!(
        code_of(login(&backend).await),
        Some((ErrorCode::LoginInProgress, false))
    );
}

// --------------------------------------------------------------- logout

#[test]
fn logout_reports_logged_out() {
    let backend = Scripted::new();

    assert_eq!(logout(&backend), Ok(AuthSnapshot::LoggedOut));
    assert_eq!(backend.calls(), (0, 0, 1));
}

#[test]
fn logout_works_without_a_client_id() {
    let backend = Scripted::without_client_id();

    assert_eq!(logout(&backend), Ok(AuthSnapshot::LoggedOut));
    assert_eq!(backend.calls(), (0, 0, 1));
}

#[test]
fn a_credential_store_failure_on_logout_is_reported_not_swallowed() {
    let backend =
        Scripted::new().answering_logout(Err(AuthError::Store(TokenStoreError("locked".into()))));

    assert_eq!(
        code_of(logout(&backend)),
        Some((ErrorCode::CredentialStore, false))
    );
}

// ------------------------------------------- nothing secret crosses IPC

#[test]
fn snapshots_serialize_to_a_single_state_tag() {
    let cases = [
        (AuthSnapshot::LoggedOut, "logged_out"),
        (AuthSnapshot::LoggedIn, "logged_in"),
        (AuthSnapshot::MissingClientId, "missing_client_id"),
    ];

    for (snapshot, tag) in cases {
        let value = serde_json::to_value(snapshot).unwrap();
        assert_eq!(value, json!({ "state": tag }));
    }
}

#[tokio::test]
async fn no_secret_reaches_the_webview_in_any_result() {
    // Every string an AuthError can carry holds a marker standing for a
    // token, a code or a verifier. None of it may appear in what is sent.
    const SECRET: &str = "SECRET-rt-9f2c";
    let failures = [
        AuthError::MissingClientId,
        AuthError::InvalidConfig(SECRET.into()),
        AuthError::LoginInProgress,
        AuthError::Bind(SECRET.into()),
        AuthError::Browser(SECRET.into()),
        AuthError::Timeout,
        AuthError::StateMismatch,
        AuthError::Denied,
        AuthError::InvalidCallback,
        AuthError::Provider(SECRET.into()),
        AuthError::LoggedOut,
        AuthError::Entropy(SECRET.into()),
        AuthError::Network(SECRET.into()),
        AuthError::Decode(SECRET.into()),
        AuthError::Store(TokenStoreError(SECRET.into())),
    ];

    for failure in failures {
        let backend = Scripted::new().answering_login(Err(failure.clone()));
        let error = login(&backend).await.err().unwrap();
        let sent = serde_json::to_string(&error).unwrap();
        assert!(!sent.contains(SECRET), "{failure:?} leaked into {sent}");

        let value: Value = serde_json::from_str(&sent).unwrap();
        let mut keys: Vec<_> = value.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["code", "message", "retryable"], "{failure:?}");
    }
}
