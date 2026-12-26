//! `auth_status`, `auth_login`, `auth_login_cancel` and `auth_logout`, and the
//! one sender of [`AUTH_CHANGED_EVENT`]. The commands send nothing themselves:
//! whoever finds out that the session changed, the sender tells every window.

use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use elepe_spotify::auth::{AuthError, LoginStep, SessionReport, SessionState};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tokio::sync::watch;
use ts_rs::TS;

use super::error::IpcError;
use crate::auth_backend::{AccountReader, AuthBackend};

/// Where the session stands, as the webview sees it. Carries no credential.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct AuthSnapshot {
    /// Grows with each change, so an older snapshot can be told apart.
    #[ts(type = "number")]
    pub revision: u64,
    /// The step of the login under way, if any.
    pub login: Option<LoginMoment>,
    /// The session itself.
    #[serde(flatten)]
    pub session: AuthState,
}

impl From<SessionReport> for AuthSnapshot {
    fn from(report: SessionReport) -> Self {
        Self {
            revision: report.revision,
            login: report.login.map(LoginMoment::from),
            session: report.session.into(),
        }
    }
}

/// The session part of a snapshot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum AuthState {
    /// No session.
    LoggedOut {
        /// Spotify rejected the login that was in use.
        ended: bool,
    },
    /// A session is active.
    LoggedIn {
        /// The signed-in account's name, or nothing when it could not be
        /// read; the UI then says "Spotify account".
        account: Option<String>,
    },
    /// No client ID is configured, so login cannot start.
    MissingClientId,
    /// Spotify does not know the client ID. The stored login is kept.
    ClientIdUnknown,
}

impl From<SessionState> for AuthState {
    fn from(session: SessionState) -> Self {
        match session {
            // Not found out yet. The sender sends nothing for it, and a
            // command asks before it answers.
            SessionState::Unchecked => Self::LoggedOut { ended: false },
            SessionState::NoClientId => Self::MissingClientId,
            SessionState::LoggedOut { ended } => Self::LoggedOut { ended },
            SessionState::LoggedIn => Self::LoggedIn { account: None },
            SessionState::ClientIdUnknown => Self::ClientIdUnknown,
        }
    }
}

/// A moment of a connection: the one under way, or the one the listener
/// cancelled it in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum LoginMoment {
    /// Asking Spotify about the client ID.
    Checking,
    /// Trying the stored login.
    Trying,
    /// Waiting for the browser.
    Waiting,
    /// Completing the login after the browser answered.
    Finishing,
}

impl From<LoginStep> for LoginMoment {
    fn from(step: LoginStep) -> Self {
        match step {
            LoginStep::Checking => Self::Checking,
            LoginStep::Trying => Self::Trying,
            LoginStep::Waiting => Self::Waiting,
            LoginStep::Finishing => Self::Finishing,
        }
    }
}

/// How a login ended when nothing failed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "outcome", rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum LoginAnswer {
    /// The session is active.
    Connected {
        /// Where the session stands now.
        auth: AuthSnapshot,
    },
    /// The listener cancelled it, so nothing changed.
    Cancelled {
        /// The moment it was cancelled.
        at: LoginMoment,
    },
}

/// The snapshot of the session as it was last found.
fn found(backend: &dyn AuthBackend) -> AuthSnapshot {
    AuthSnapshot::from(*backend.changes().borrow())
}

/// Asks where the session stands, without the account name (see
/// [`AuthService`]). Without a client ID there is nothing to ask Spotify, so
/// the session is not consulted. A client ID Spotify does not know is a state
/// of the session, not a failed command.
pub async fn current(backend: &dyn AuthBackend) -> Result<AuthSnapshot, IpcError> {
    if !backend.client_id_configured() {
        return Ok(AuthSnapshot {
            session: AuthState::MissingClientId,
            ..found(backend)
        });
    }
    let asked = backend.status().await;
    let snapshot = found(backend);
    match asked {
        Err(error) if snapshot.session != AuthState::ClientIdUnknown => Err(IpcError::from(&error)),
        _ => Ok(snapshot),
    }
}

/// The Client ID as the listener entered it, which may be a secret pasted by
/// mistake. It has no `Debug`, so it cannot be written anywhere by accident.
#[derive(Deserialize)]
#[serde(transparent)]
pub struct EnteredClientId(String);

impl EnteredClientId {
    fn as_str(&self) -> &str {
        &self.0
    }
}

/// Runs the login, with the ID the listener entered if there is one, and
/// reports how it ended, without the account name. With no ID entered and none
/// in force the login does not begin. A cancel is not a failure,
/// so no [`IpcError`] is built for it: that would write a warning.
pub async fn login(
    backend: &dyn AuthBackend,
    entered: Option<&str>,
) -> Result<LoginAnswer, IpcError> {
    if entered.is_none() && !backend.client_id_configured() {
        return Err(IpcError::from(&AuthError::MissingClientId));
    }
    match backend.login(entered).await {
        Ok(()) => Ok(LoginAnswer::Connected {
            auth: found(backend),
        }),
        Err(AuthError::Cancelled(step)) => {
            tracing::info!("the listener cancelled a connection");
            Ok(LoginAnswer::Cancelled { at: step.into() })
        }
        Err(error) => Err(IpcError::from(&error)),
    }
}

/// Logs out and reports the resulting state.
pub async fn logout(backend: &dyn AuthBackend) -> Result<AuthSnapshot, IpcError> {
    backend
        .logout()
        .await
        .map(|()| found(backend))
        .map_err(|error| IpcError::from(&error))
}

/// Who reads the account name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Asker {
    Command,
    Sender,
}

/// The account name, kept in memory.
#[derive(Default)]
struct Name {
    account: Option<String>,
    /// Grows when the name is forgotten, so that a read that began before
    /// does not bring it back.
    epoch: u64,
    /// A read that found no name: for which revision and by whom. The other
    /// one takes it instead of asking Spotify for the same change.
    spare: Option<(u64, Asker)>,
}

/// The session service shared by the auth commands and the sender. It adds the
/// account name to a signed-in snapshot: read once from Spotify, kept in
/// memory, and forgotten as soon as the session ends.
pub struct AuthService {
    backend: Arc<dyn AuthBackend>,
    accounts: Arc<dyn AccountReader>,
    name: Mutex<Name>,
    /// Held while the name is read, so that two askers share one request.
    reading: tokio::sync::Mutex<()>,
}

impl AuthService {
    /// A service over the session and the account reader.
    pub fn new(backend: Arc<dyn AuthBackend>, accounts: Arc<dyn AccountReader>) -> Self {
        Self {
            backend,
            accounts,
            name: Mutex::default(),
            reading: tokio::sync::Mutex::new(()),
        }
    }

    /// The current state, with the account name when signed in.
    pub async fn status(&self) -> Result<AuthSnapshot, IpcError> {
        let snapshot = current(self.backend.as_ref()).await?;
        Ok(self.named(snapshot, Asker::Command).await)
    }

    /// Runs the login and reports how it ended, with the account name when
    /// it connected. A new session starts from an empty cache, so a different
    /// account is read.
    pub async fn login(&self, client_id: Option<EnteredClientId>) -> Result<LoginAnswer, IpcError> {
        // Before the login, so that the sender cannot read the new name first
        // and have it thrown away.
        self.forget();
        let entered = client_id.as_ref().map(EnteredClientId::as_str);
        match login(self.backend.as_ref(), entered).await? {
            LoginAnswer::Connected { auth } => Ok(LoginAnswer::Connected {
                auth: self.named(auth, Asker::Command).await,
            }),
            cancelled @ LoginAnswer::Cancelled { .. } => Ok(cancelled),
        }
    }

    /// Ends the login under way, if any.
    pub async fn cancel_login(&self) {
        self.backend.cancel().await;
    }

    /// Logs out and forgets the account name.
    pub async fn logout(&self) -> Result<AuthSnapshot, IpcError> {
        let snapshot = logout(self.backend.as_ref()).await?;
        self.forget();
        Ok(snapshot)
    }

    /// The session as it is found out, for [`tell`](Self::tell).
    pub fn changes(&self) -> watch::Receiver<SessionReport> {
        self.backend.changes()
    }

    /// Sends every change of the session, until there can be no more. A new
    /// session is sent at once, and again with the same revision when the
    /// account name has been read, which holds nothing else back.
    pub async fn tell(
        &self,
        mut changes: watch::Receiver<SessionReport>,
        send: impl Fn(&AuthSnapshot),
    ) {
        type Reading<'a> = Pin<Box<dyn Future<Output = AuthSnapshot> + Send + 'a>>;
        let mut reading: Option<Reading<'_>> = None;
        let mut connected = false;
        loop {
            tokio::select! {
                heard = changes.changed() => {
                    if heard.is_err() {
                        return;
                    }
                    let report = *changes.borrow_and_update();
                    if report.session == SessionState::Unchecked {
                        continue;
                    }
                    let mut snapshot = AuthSnapshot::from(report);
                    let was_connected = connected;
                    connected = report.session == SessionState::LoggedIn;
                    if connected {
                        let account = self.name().account.clone();
                        if !was_connected && account.is_none() {
                            reading = Some(Box::pin(self.named(snapshot.clone(), Asker::Sender)));
                        }
                        snapshot.session = AuthState::LoggedIn { account };
                    } else {
                        reading = None;
                        self.forget_unless_kept(&snapshot.session);
                    }
                    send(&snapshot);
                }
                named = async {
                    match reading.as_mut() {
                        Some(read) => read.await,
                        None => std::future::pending().await,
                    }
                } => {
                    reading = None;
                    let latest = *changes.borrow();
                    if latest.session == SessionState::LoggedIn
                        && matches!(named.session, AuthState::LoggedIn { account: Some(_) })
                    {
                        send(&AuthSnapshot {
                            session: named.session,
                            ..AuthSnapshot::from(latest)
                        });
                    }
                }
            }
        }
    }

    fn name(&self) -> MutexGuard<'_, Name> {
        // Only plain values are inside, so a poisoned lock is still usable.
        self.name.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn forget(&self) {
        let mut name = self.name();
        name.account = None;
        name.spare = None;
        name.epoch += 1;
    }

    /// An unknown client ID keeps the stored login, so it is still the same
    /// account. Any other state without a session forgets the name.
    fn forget_unless_kept(&self, session: &AuthState) {
        if !matches!(session, AuthState::ClientIdUnknown) {
            self.forget();
        }
    }

    /// Fills the account of a signed-in snapshot from the cache, reading it
    /// from Spotify when the cache is empty. A failed read leaves the
    /// snapshot signed in without a name and caches nothing, so a later
    /// status asks again.
    async fn named(&self, snapshot: AuthSnapshot, asker: Asker) -> AuthSnapshot {
        if !matches!(snapshot.session, AuthState::LoggedIn { .. }) {
            self.forget_unless_kept(&snapshot.session);
            return snapshot;
        }
        let _turn = self.reading.lock().await;
        let other = match asker {
            Asker::Command => Asker::Sender,
            Asker::Sender => Asker::Command,
        };
        let (mut account, epoch, shared) = {
            let mut name = self.name();
            let shared = name
                .spare
                .take_if(|spare| *spare == (snapshot.revision, other))
                .is_some();
            (name.account.clone(), name.epoch, shared)
        };
        if account.is_none() && !shared {
            account = self.accounts.account().await.unwrap_or_else(|error| {
                tracing::debug!(
                    kind = error.kind.code(),
                    "the account name could not be read"
                );
                None
            });
            let mut name = self.name();
            if name.epoch == epoch {
                name.account.clone_from(&account);
                name.spare = account.is_none().then_some((snapshot.revision, asker));
            }
        }
        AuthSnapshot {
            session: AuthState::LoggedIn { account },
            ..snapshot
        }
    }
}

/// Event telling every window that the session changed.
pub const AUTH_CHANGED_EVENT: &str = "auth://changed";

/// Starts the one sender of [`AUTH_CHANGED_EVENT`] over the [`AuthService`]
/// that `app` holds. Call it once, before anything that can change the session.
pub fn tell_windows<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    // Now, so that no change falls between this call and the task's start.
    let changes = app.state::<AuthService>().changes();
    tauri::async_runtime::spawn(async move {
        app.state::<AuthService>()
            .tell(changes, |snapshot| announce(&app, snapshot))
            .await;
    });
}

/// Tells the windows about a new snapshot. A failed emit only means a window
/// misses a notification; the command answers still carry the truth.
fn announce<R: Runtime>(app: &AppHandle<R>, snapshot: &AuthSnapshot) {
    if app.emit(AUTH_CHANGED_EVENT, snapshot).is_err() {
        tracing::warn!("could not emit the auth change event");
    }
}

/// Command: the current session state.
#[tauri::command]
pub async fn auth_status(service: State<'_, AuthService>) -> Result<AuthSnapshot, IpcError> {
    service.status().await
}

/// Command: runs the interactive login in the system browser.
#[tauri::command]
pub async fn auth_login(
    client_id: Option<EnteredClientId>,
    service: State<'_, AuthService>,
) -> Result<LoginAnswer, IpcError> {
    service.login(client_id).await
}

/// Command: ends the login under way and answers once its port is free. It
/// never fails; the `Result` is what an async command with state must return.
#[tauri::command]
pub async fn auth_login_cancel(service: State<'_, AuthService>) -> Result<(), IpcError> {
    service.cancel_login().await;
    Ok(())
}

/// Command: deletes the stored session.
#[tauri::command]
pub async fn auth_logout(service: State<'_, AuthService>) -> Result<AuthSnapshot, IpcError> {
    service.logout().await
}

#[cfg(test)]
mod tests;
