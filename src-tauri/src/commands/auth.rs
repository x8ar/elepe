//! `auth_status`, `auth_login`, `auth_login_cancel` and `auth_logout`.

use std::sync::Arc;

use elepe_core::ports::SessionStatus;
use elepe_spotify::auth::{AuthError, LoginStep};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};
use tokio::sync::Mutex;
use ts_rs::TS;

use super::error::IpcError;
use crate::auth_backend::{AccountReader, AuthBackend};

/// Where the session stands, as the webview sees it. Carries no credential.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum AuthSnapshot {
    /// No session.
    LoggedOut,
    /// A session is active.
    LoggedIn {
        /// The signed-in account's name, or nothing when it could not be
        /// read; the UI then says "Spotify account".
        account: Option<String>,
    },
    /// No client ID is configured, so login cannot start.
    MissingClientId,
}

/// The moment of a connection the listener cancelled.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum CancelledAt {
    /// Waiting for the browser.
    Waiting,
    /// Completing the login after the browser answered.
    Finishing,
}

impl From<LoginStep> for CancelledAt {
    fn from(step: LoginStep) -> Self {
        match step {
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
        at: CancelledAt,
    },
}

/// Current session state, without the account name (see [`AuthService`]).
/// Without a client ID there is nothing to ask Spotify, so the session is not
/// consulted.
pub async fn current(backend: &dyn AuthBackend) -> Result<AuthSnapshot, IpcError> {
    if !backend.client_id_configured() {
        return Ok(AuthSnapshot::MissingClientId);
    }
    match backend.status().await {
        Ok(SessionStatus::LoggedIn) => Ok(AuthSnapshot::LoggedIn { account: None }),
        Ok(SessionStatus::LoggedOut) => Ok(AuthSnapshot::LoggedOut),
        Err(error) => Err(IpcError::from(&error)),
    }
}

/// Runs the login and reports how it ended, without the account name.
/// Without a client ID the login does not begin. A cancel is not a failure,
/// so no [`IpcError`] is built for it: that would write a warning.
pub async fn login(backend: &dyn AuthBackend) -> Result<LoginAnswer, IpcError> {
    if !backend.client_id_configured() {
        return Err(IpcError::from(&AuthError::MissingClientId));
    }
    match backend.login().await {
        Ok(()) => Ok(LoginAnswer::Connected {
            auth: AuthSnapshot::LoggedIn { account: None },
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
        .map(|()| AuthSnapshot::LoggedOut)
        .map_err(|error| IpcError::from(&error))
}

/// The session service shared by the auth commands. It adds the account name
/// to a signed-in snapshot: read once from Spotify, kept in memory, and
/// forgotten as soon as the session ends.
pub struct AuthService {
    backend: Arc<dyn AuthBackend>,
    accounts: Arc<dyn AccountReader>,
    account: Mutex<Option<String>>,
}

impl AuthService {
    /// A service over the session and the account reader.
    pub fn new(backend: Arc<dyn AuthBackend>, accounts: Arc<dyn AccountReader>) -> Self {
        Self {
            backend,
            accounts,
            account: Mutex::new(None),
        }
    }

    /// The current state, with the account name when signed in.
    pub async fn status(&self) -> Result<AuthSnapshot, IpcError> {
        let snapshot = current(self.backend.as_ref()).await?;
        Ok(self.named(snapshot).await)
    }

    /// Runs the login and reports how it ended, with the account name when
    /// it connected. A new session starts from an empty cache, so a different
    /// account is read.
    pub async fn login(&self) -> Result<LoginAnswer, IpcError> {
        match login(self.backend.as_ref()).await? {
            LoginAnswer::Connected { auth } => {
                *self.account.lock().await = None;
                Ok(LoginAnswer::Connected {
                    auth: self.named(auth).await,
                })
            }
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
        *self.account.lock().await = None;
        Ok(snapshot)
    }

    /// Fills the account of a signed-in snapshot from the cache, reading it
    /// from Spotify when the cache is empty. A failed read leaves the
    /// snapshot signed in without a name and caches nothing, so the next
    /// status asks again. Any other state empties the cache.
    async fn named(&self, snapshot: AuthSnapshot) -> AuthSnapshot {
        let mut cache = self.account.lock().await;
        if !matches!(snapshot, AuthSnapshot::LoggedIn { .. }) {
            *cache = None;
            return snapshot;
        }
        if cache.is_none() {
            match self.accounts.account().await {
                Ok(name) => *cache = name,
                Err(error) => {
                    tracing::debug!(
                        kind = error.kind.code(),
                        "the account name could not be read"
                    );
                }
            }
        }
        AuthSnapshot::LoggedIn {
            account: cache.clone(),
        }
    }
}

/// Event telling every window that the session changed.
pub const AUTH_CHANGED_EVENT: &str = "auth://changed";

/// Tells the windows about a new snapshot. A failed emit only means a window
/// misses a notification; the command result still carries the truth.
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
pub async fn auth_login<R: Runtime>(
    app: AppHandle<R>,
    service: State<'_, AuthService>,
) -> Result<LoginAnswer, IpcError> {
    let answer = service.login().await?;
    if let LoginAnswer::Connected { auth } = &answer {
        announce(&app, auth);
    }
    Ok(answer)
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
pub async fn auth_logout<R: Runtime>(
    app: AppHandle<R>,
    service: State<'_, AuthService>,
) -> Result<AuthSnapshot, IpcError> {
    let snapshot = service.logout().await?;
    announce(&app, &snapshot);
    Ok(snapshot)
}

#[cfg(test)]
mod tests;
