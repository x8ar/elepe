//! The auth commands against a scripted backend: no network, browser or
//! credential store involved.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::ports::{PortError, PortErrorKind, PortResult, SessionStatus};
use elepe_spotify::auth::{AuthError, LoginStep, SessionReport, SessionState, TokenStoreError};
use serde_json::{Value, json};
use tokio::sync::{Semaphore, mpsc, watch};
use tokio::time::timeout;

use super::{
    AuthService, AuthSnapshot, AuthState, EnteredClientId, LoginAnswer, LoginMoment, current,
    login, logout,
};
use crate::auth_backend::{AccountReader, AuthBackend};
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
    cancel_calls: AtomicUsize,
    /// What the last login was given.
    entered: Mutex<Option<String>>,
    told: watch::Sender<SessionReport>,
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
            cancel_calls: AtomicUsize::new(0),
            entered: Mutex::new(None),
            told: watch::Sender::default(),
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

    /// Publishes `session` as the real one does, only when it differs.
    fn say(&self, session: SessionState) {
        self.told.send_if_modified(|report| {
            let differs = report.session != session;
            report.session = session;
            report.revision += u64::from(differs);
            differs
        });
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
        let answer = self.status.lock().unwrap().clone();
        match &answer {
            Ok(SessionStatus::LoggedIn) => self.say(SessionState::LoggedIn),
            Ok(SessionStatus::LoggedOut) => self.say(SessionState::LoggedOut { ended: false }),
            Err(AuthError::Provider(code)) if code == "invalid_client" => {
                self.say(SessionState::ClientIdUnknown);
            }
            Err(_) => {}
        }
        answer
    }

    async fn login(&self, client_id: Option<&str>) -> Result<(), AuthError> {
        *self.entered.lock().unwrap() = client_id.map(str::to_owned);
        self.login_calls.fetch_add(1, Ordering::SeqCst);
        let answer = self.login.lock().unwrap().clone();
        if answer.is_ok() {
            self.say(SessionState::LoggedIn);
        }
        answer
    }

    async fn logout(&self) -> Result<(), AuthError> {
        self.logout_calls.fetch_add(1, Ordering::SeqCst);
        let answer = self.logout.lock().unwrap().clone();
        if answer.is_ok() {
            self.say(if self.configured {
                SessionState::LoggedOut { ended: false }
            } else {
                SessionState::NoClientId
            });
        }
        answer
    }

    async fn cancel(&self) {
        self.cancel_calls.fetch_add(1, Ordering::SeqCst);
    }

    fn changes(&self) -> watch::Receiver<SessionReport> {
        self.told.subscribe()
    }
}

/// The account reader behind the service: its answer is set by the test and
/// its requests are counted.
struct ScriptedAccount {
    answer: Mutex<PortResult<Option<String>>>,
    calls: AtomicUsize,
    /// When set, a read waits for a permit.
    held: Option<Semaphore>,
}

impl ScriptedAccount {
    fn named(name: &str) -> Arc<Self> {
        Arc::new(Self {
            answer: Mutex::new(Ok(Some(name.to_owned()))),
            calls: AtomicUsize::new(0),
            held: None,
        })
    }

    fn held(name: &str) -> Arc<Self> {
        Arc::new(Self {
            answer: Mutex::new(Ok(Some(name.to_owned()))),
            calls: AtomicUsize::new(0),
            held: Some(Semaphore::new(0)),
        })
    }

    fn answering(&self, answer: PortResult<Option<String>>) {
        *self.answer.lock().unwrap() = answer;
    }

    fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }
}

#[async_trait]
impl AccountReader for ScriptedAccount {
    async fn account(&self) -> PortResult<Option<String>> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if let Some(held) = &self.held {
            held.acquire().await.unwrap().forget();
        }
        self.answer.lock().unwrap().clone()
    }
}

fn signed_in(account: Option<&str>) -> AuthState {
    AuthState::LoggedIn {
        account: account.map(str::to_owned),
    }
}

const OUT: AuthState = AuthState::LoggedOut { ended: false };

fn snapshot(session: AuthState) -> AuthSnapshot {
    AuthSnapshot {
        revision: 3,
        login: None,
        session,
    }
}

/// The session of a snapshot; the revision is tested apart.
fn state(result: Result<AuthSnapshot, IpcError>) -> Result<AuthState, IpcError> {
    result.map(|snapshot| snapshot.session)
}

/// The session of a login that connected.
fn entered(result: Result<LoginAnswer, IpcError>) -> Result<AuthState, IpcError> {
    result.map(|answer| match answer {
        LoginAnswer::Connected { auth } => auth.session,
        LoginAnswer::Cancelled { at } => panic!("cancelled at {at:?}"),
    })
}

fn service(backend: Scripted, account: &Arc<ScriptedAccount>) -> AuthService {
    AuthService::new(Arc::new(backend), account.clone())
}

fn code_of<T>(result: Result<T, IpcError>) -> Option<(ErrorCode, bool)> {
    result.err().map(|e| (e.code, e.retryable))
}

// --------------------------------------------------------------- status

#[tokio::test]
async fn status_reports_logged_in_and_logged_out_from_the_session() {
    let out = Scripted::new().answering_status(Ok(SessionStatus::LoggedOut));
    let inn = Scripted::new().answering_status(Ok(SessionStatus::LoggedIn));

    assert_eq!(state(current(&out).await), Ok(OUT));
    assert_eq!(state(current(&inn).await), Ok(signed_in(None)));
}

#[tokio::test]
async fn status_without_a_client_id_is_its_own_state_and_skips_the_session() {
    let backend = Scripted::without_client_id().answering_status(Ok(SessionStatus::LoggedIn));

    assert_eq!(
        state(current(&backend).await),
        Ok(AuthState::MissingClientId)
    );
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
async fn login_success_reports_connected_after_one_login() {
    let backend = Scripted::new();

    assert_eq!(entered(login(&backend, None).await), Ok(signed_in(None)));
    assert_eq!(backend.calls(), (0, 1, 0));
}

#[tokio::test]
async fn login_without_a_client_id_never_starts_and_names_the_setting() {
    let backend = Scripted::without_client_id();

    let error = login(&backend, None).await.err().unwrap();

    assert_eq!(error.code, ErrorCode::MissingClientId);
    assert!(
        error.message.contains("ELEPE_SPOTIFY_CLIENT_ID"),
        "{error:?}"
    );
    assert_eq!(backend.calls(), (0, 0, 0));
}

#[tokio::test]
async fn an_entered_client_id_is_handed_on_and_needs_none_in_force() {
    let backend = Scripted::without_client_id();

    assert_eq!(
        entered(login(&backend, Some("  as typed ")).await),
        Ok(signed_in(None))
    );

    assert_eq!(
        backend.entered.lock().unwrap().as_deref(),
        Some("  as typed ")
    );
    assert_eq!(backend.calls(), (0, 1, 0));
}

/// Compiles only while the argument type of `auth_login` cannot be printed:
/// with `Debug` the two implementations would both apply.
#[test]
fn the_entered_client_id_cannot_be_printed() {
    trait NotPrintable<A> {
        fn holds() {}
    }
    impl<T> NotPrintable<()> for T {}
    impl<T: std::fmt::Debug> NotPrintable<u8> for T {}

    <EnteredClientId as NotPrintable<_>>::holds();
    let read: EnteredClientId = serde_json::from_value(json!("as typed")).unwrap();
    assert_eq!(read.as_str(), "as typed");
}

#[tokio::test]
async fn a_denied_login_is_recoverable() {
    let backend = Scripted::new().answering_login(Err(AuthError::Denied));

    assert_eq!(
        code_of(login(&backend, None).await),
        Some((ErrorCode::LoginDenied, true))
    );
}

#[tokio::test]
async fn a_login_that_is_already_running_is_not_retryable() {
    let backend = Scripted::new().answering_login(Err(AuthError::LoginInProgress));

    assert_eq!(
        code_of(login(&backend, None).await),
        Some((ErrorCode::LoginInProgress, false))
    );
}

#[tokio::test]
async fn a_cancelled_login_answers_the_step_and_is_not_an_error() {
    for (step, at) in [
        (LoginStep::Checking, LoginMoment::Checking),
        (LoginStep::Trying, LoginMoment::Trying),
        (LoginStep::Waiting, LoginMoment::Waiting),
        (LoginStep::Finishing, LoginMoment::Finishing),
    ] {
        let backend = Scripted::new().answering_login(Err(AuthError::Cancelled(step)));
        let account = ScriptedAccount::named("Fixture Listener");
        let service = service(backend, &account);

        assert_eq!(service.login(None).await, Ok(LoginAnswer::Cancelled { at }));
        assert_eq!(account.calls(), 0);
    }
}

#[tokio::test]
async fn cancel_reaches_the_session_and_cannot_fail() {
    let backend = Arc::new(Scripted::new());
    let service = AuthService::new(backend.clone(), ScriptedAccount::named("Unused"));

    service.cancel_login().await;

    assert_eq!(backend.cancel_calls.load(Ordering::SeqCst), 1);
    assert_eq!(backend.calls(), (0, 0, 0));
}

#[test]
fn the_wire_shape_of_a_login_answer_is_pinned() {
    let connected = serde_json::to_value(LoginAnswer::Connected {
        auth: snapshot(signed_in(None)),
    })
    .unwrap();
    let cancelled = serde_json::to_value(LoginAnswer::Cancelled {
        at: LoginMoment::Finishing,
    })
    .unwrap();

    assert_eq!(
        connected,
        json!({ "outcome": "connected", "auth": {
            "revision": 3, "login": null, "state": "logged_in", "account": null
        } })
    );
    assert_eq!(
        cancelled,
        json!({ "outcome": "cancelled", "at": "finishing" })
    );
}

// --------------------------------------------------------------- logout

#[tokio::test]
async fn logout_reports_logged_out() {
    let backend = Scripted::new();

    assert_eq!(state(logout(&backend).await), Ok(OUT));
    assert_eq!(backend.calls(), (0, 0, 1));
}

#[tokio::test]
async fn logout_works_without_a_client_id() {
    let backend = Scripted::without_client_id();

    assert_eq!(
        state(logout(&backend).await),
        Ok(AuthState::MissingClientId)
    );
    assert_eq!(backend.calls(), (0, 0, 1));
}

#[tokio::test]
async fn a_credential_store_failure_on_logout_is_reported_not_swallowed() {
    let backend =
        Scripted::new().answering_logout(Err(AuthError::Store(TokenStoreError("locked".into()))));

    assert_eq!(
        code_of(logout(&backend).await),
        Some((ErrorCode::CredentialStore, false))
    );
}

// ------------------------------------------- nothing secret crosses IPC

#[test]
fn a_snapshot_is_flat_with_its_revision_and_the_login_under_way() {
    let cases = [
        (OUT, json!({ "state": "logged_out", "ended": false })),
        (
            AuthState::LoggedOut { ended: true },
            json!({ "state": "logged_out", "ended": true }),
        ),
        (
            AuthState::ClientIdUnknown,
            json!({ "state": "client_id_unknown" }),
        ),
        (
            AuthState::MissingClientId,
            json!({ "state": "missing_client_id" }),
        ),
        (
            signed_in(Some("Fixture Listener")),
            json!({ "state": "logged_in", "account": "Fixture Listener" }),
        ),
        (
            signed_in(None),
            json!({ "state": "logged_in", "account": null }),
        ),
    ];

    for (session, mut expected) in cases {
        expected["revision"] = json!(3);
        expected["login"] = json!("waiting");
        let sent = AuthSnapshot {
            login: Some(LoginMoment::Waiting),
            ..snapshot(session)
        };
        assert_eq!(serde_json::to_value(sent).unwrap(), expected);
    }
}

// -------------------------------------------------------------- account

#[tokio::test]
async fn the_first_status_fetches_the_account_once_and_a_second_makes_no_request() {
    let account = ScriptedAccount::named("Fixture Listener");
    let service = service(
        Scripted::new().answering_status(Ok(SessionStatus::LoggedIn)),
        &account,
    );

    let first = service.status().await;
    let second = service.status().await;

    assert_eq!(state(first), Ok(signed_in(Some("Fixture Listener"))));
    assert_eq!(state(second), Ok(signed_in(Some("Fixture Listener"))));
    assert_eq!(account.calls(), 1);
}

#[tokio::test]
async fn login_fills_the_account() {
    let account = ScriptedAccount::named("Fixture Listener");
    let service = service(
        Scripted::new().answering_status(Ok(SessionStatus::LoggedIn)),
        &account,
    );

    assert_eq!(
        entered(service.login(None).await),
        Ok(signed_in(Some("Fixture Listener")))
    );
    // The status that follows reads the cache: still one request.
    assert_eq!(
        state(service.status().await),
        Ok(signed_in(Some("Fixture Listener")))
    );
    assert_eq!(account.calls(), 1);
}

#[tokio::test]
async fn logout_clears_the_cache_and_the_next_login_fetches_again() {
    let account = ScriptedAccount::named("First Listener");
    let service = service(Scripted::new(), &account);
    service.login(None).await.unwrap();

    assert_eq!(state(service.logout().await), Ok(OUT));
    account.answering(Ok(Some("Second Listener".to_owned())));

    assert_eq!(
        entered(service.login(None).await),
        Ok(signed_in(Some("Second Listener")))
    );
    assert_eq!(account.calls(), 2);
}

#[tokio::test]
async fn a_status_that_finds_no_session_forgets_the_account() {
    let account = ScriptedAccount::named("First Listener");
    let backend = Arc::new(Scripted::new().answering_status(Ok(SessionStatus::LoggedIn)));
    let service = AuthService::new(backend.clone(), account.clone());
    service.status().await.unwrap();
    *backend.status.lock().unwrap() = Ok(SessionStatus::LoggedOut);

    assert_eq!(state(service.status().await), Ok(OUT));
    *backend.status.lock().unwrap() = Ok(SessionStatus::LoggedIn);
    account.answering(Ok(Some("Second Listener".to_owned())));

    assert_eq!(
        state(service.status().await),
        Ok(signed_in(Some("Second Listener")))
    );
}

#[tokio::test]
async fn a_failed_account_request_leaves_none_and_the_status_logged_in() {
    let account = ScriptedAccount::named("Fixture Listener");
    account.answering(Err(PortError::new(PortErrorKind::Network, "down")));
    let service = service(
        Scripted::new().answering_status(Ok(SessionStatus::LoggedIn)),
        &account,
    );

    assert_eq!(state(service.status().await), Ok(signed_in(None)));
    assert_eq!(entered(service.login(None).await), Ok(signed_in(None)));

    // Nothing was cached, so the next status asks again and can recover.
    account.answering(Ok(Some("Fixture Listener".to_owned())));
    assert_eq!(
        state(service.status().await),
        Ok(signed_in(Some("Fixture Listener")))
    );
}

#[tokio::test]
async fn the_states_without_a_session_never_ask_for_an_account() {
    let account = ScriptedAccount::named("Fixture Listener");
    let logged_out = service(Scripted::new(), &account);
    let unconfigured = service(Scripted::without_client_id(), &account);

    assert_eq!(state(logged_out.status().await), Ok(OUT));
    assert_eq!(
        state(unconfigured.status().await),
        Ok(AuthState::MissingClientId)
    );
    assert_eq!(account.calls(), 0);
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
        let error = login(&backend, None).await.err().unwrap();
        let sent = serde_json::to_string(&error).unwrap();
        assert!(!sent.contains(SECRET), "{failure:?} leaked into {sent}");

        let value: Value = serde_json::from_str(&sent).unwrap();
        let mut keys: Vec<_> = value.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["code", "message", "retryable"], "{failure:?}");
    }
}

// ------------------------------------------- what the windows are told

#[tokio::test]
async fn auth_status_asks_first_and_answers_what_was_found() {
    let backend = Scripted::new().answering_status(Ok(SessionStatus::LoggedIn));

    let answer = current(&backend).await.unwrap();

    assert_eq!(answer.revision, 1);
    assert_eq!(answer.session, signed_in(None));
    assert_eq!(backend.calls(), (1, 0, 0));
}

#[tokio::test]
async fn an_unknown_client_id_is_a_state_and_not_a_failed_command() {
    let backend =
        Scripted::new().answering_status(Err(AuthError::Provider("invalid_client".into())));

    assert_eq!(
        state(current(&backend).await),
        Ok(AuthState::ClientIdUnknown)
    );
}

/// A service whose one sender is running, and what it sends.
struct Told {
    backend: Arc<Scripted>,
    service: Arc<AuthService>,
    heard: mpsc::UnboundedReceiver<AuthSnapshot>,
}

impl Told {
    fn new(backend: Scripted, account: &Arc<ScriptedAccount>) -> Self {
        let backend = Arc::new(backend);
        let service = Arc::new(AuthService::new(backend.clone(), account.clone()));
        let (send, heard) = mpsc::unbounded_channel();
        let changes = service.changes();
        let sender = service.clone();
        tokio::spawn(async move {
            sender
                .tell(changes, |snapshot| {
                    let _ = send.send(snapshot.clone());
                })
                .await;
        });
        Self {
            backend,
            service,
            heard,
        }
    }

    /// Everything sent until the sender has nothing left to do.
    async fn sent(&mut self) -> Vec<(u64, AuthState)> {
        let mut all = Vec::new();
        while let Ok(Some(snapshot)) = timeout(Duration::from_secs(1), self.heard.recv()).await {
            all.push((snapshot.revision, snapshot.session));
        }
        all
    }
}

#[tokio::test(start_paused = true)]
async fn a_login_found_by_anyone_is_sent_at_once_and_again_with_the_name() {
    let account = ScriptedAccount::held("Fixture Listener");
    let mut told = Told::new(Scripted::new(), &account);

    told.backend.say(SessionState::LoggedIn);
    assert_eq!(told.sent().await, [(1, signed_in(None))]);
    account.held.as_ref().unwrap().add_permits(1);

    assert_eq!(
        told.sent().await,
        [(1, signed_in(Some("Fixture Listener")))]
    );
    assert_eq!(account.calls(), 1);
}

#[tokio::test(start_paused = true)]
async fn a_change_is_not_held_back_by_a_name_that_is_being_read() {
    let account = ScriptedAccount::held("Fixture Listener");
    let mut told = Told::new(Scripted::new(), &account);
    told.backend.say(SessionState::LoggedIn);
    told.sent().await;

    told.backend.say(SessionState::LoggedOut { ended: true });

    assert_eq!(
        told.sent().await,
        [(2, AuthState::LoggedOut { ended: true })]
    );
}

#[tokio::test(start_paused = true)]
async fn login_and_logout_are_sent_once_each_and_the_name_is_read_once() {
    let account = ScriptedAccount::named("Fixture Listener");
    let mut told = Told::new(Scripted::new(), &account);
    let service = told.service.clone();

    service.login(None).await.unwrap();
    assert_eq!(
        told.sent().await,
        [(1, signed_in(Some("Fixture Listener")))]
    );
    service.logout().await.unwrap();

    assert_eq!(told.sent().await, [(2, OUT)]);
    assert_eq!(account.calls(), 1);
}

/// The sender and the command that made the change share one read, also when
/// it fails: no request is made that was not made before.
#[tokio::test(start_paused = true)]
async fn a_name_that_cannot_be_read_is_asked_once_for_a_change() {
    let account = ScriptedAccount::named("Fixture Listener");
    account.answering(Err(PortError::new(PortErrorKind::Network, "down")));
    let mut told = Told::new(
        Scripted::new().answering_status(Ok(SessionStatus::LoggedIn)),
        &account,
    );
    let service = told.service.clone();

    service.login(None).await.unwrap();
    told.sent().await;
    assert_eq!(account.calls(), 1, "a login");

    // Found in the background, then asked by the window.
    service.logout().await.unwrap();
    told.sent().await;
    told.backend.say(SessionState::LoggedIn);
    told.sent().await;
    service.status().await.unwrap();
    assert_eq!(account.calls(), 2, "one more for the next session");

    // As before, a later status asks again.
    service.status().await.unwrap();
    assert_eq!(account.calls(), 3);
}

#[tokio::test(start_paused = true)]
async fn nothing_is_sent_while_nothing_has_been_found_out() {
    let account = ScriptedAccount::named("Fixture Listener");
    let mut told = Told::new(Scripted::new(), &account);

    told.backend.told.send_modify(|report| {
        report.revision += 1;
        report.login = Some(LoginStep::Waiting);
    });

    assert_eq!(told.sent().await, []);
    assert_eq!(account.calls(), 0);
}
