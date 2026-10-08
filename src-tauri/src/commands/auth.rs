//! `auth_status`, `auth_login` and `auth_logout`.

use std::sync::Arc;

use elepe_core::ports::SessionStatus;
use elepe_spotify::auth::AuthError;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};
use ts_rs::TS;

use super::error::IpcError;
use crate::auth_backend::AuthBackend;

/// Where the session stands, as the webview sees it. Carries no credential.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum AuthSnapshot {
    /// No session.
    LoggedOut,
    /// A session is active.
    LoggedIn,
    /// No client ID is configured, so login cannot start.
    MissingClientId,
}

/// Current session state. Without a client ID there is nothing to ask
/// Spotify, so the session is not consulted.
pub async fn current(backend: &dyn AuthBackend) -> Result<AuthSnapshot, IpcError> {
    if !backend.client_id_configured() {
        return Ok(AuthSnapshot::MissingClientId);
    }
    match backend.status().await {
        Ok(SessionStatus::LoggedIn) => Ok(AuthSnapshot::LoggedIn),
        Ok(SessionStatus::LoggedOut) => Ok(AuthSnapshot::LoggedOut),
        Err(error) => Err(IpcError::from(&error)),
    }
}

/// Runs the login and reports the resulting state. Without a client ID the
/// login does not begin.
pub async fn login(backend: &dyn AuthBackend) -> Result<AuthSnapshot, IpcError> {
    if !backend.client_id_configured() {
        return Err(IpcError::from(&AuthError::MissingClientId));
    }
    backend
        .login()
        .await
        .map(|()| AuthSnapshot::LoggedIn)
        .map_err(|error| IpcError::from(&error))
}

/// Logs out and reports the resulting state.
pub fn logout(backend: &dyn AuthBackend) -> Result<AuthSnapshot, IpcError> {
    backend
        .logout()
        .map(|()| AuthSnapshot::LoggedOut)
        .map_err(|error| IpcError::from(&error))
}

/// The session service shared by the auth commands.
pub struct AuthService(pub Arc<dyn AuthBackend>);

/// Event telling every window that the session changed.
pub const AUTH_CHANGED_EVENT: &str = "auth://changed";

/// Tells the windows about a new snapshot. A failed emit only means a window
/// misses a notification; the command result still carries the truth.
fn announce<R: Runtime>(app: &AppHandle<R>, snapshot: AuthSnapshot) {
    if let Err(error) = app.emit(AUTH_CHANGED_EVENT, snapshot) {
        tracing::warn!(%error, "could not emit the auth change event");
    }
}

/// Command: the current session state.
#[tauri::command]
pub async fn auth_status(service: State<'_, AuthService>) -> Result<AuthSnapshot, IpcError> {
    current(service.0.as_ref()).await
}

/// Command: runs the interactive login in the system browser.
#[tauri::command]
pub async fn auth_login<R: Runtime>(
    app: AppHandle<R>,
    service: State<'_, AuthService>,
) -> Result<AuthSnapshot, IpcError> {
    let snapshot = login(service.0.as_ref()).await?;
    announce(&app, snapshot);
    Ok(snapshot)
}

/// Command: deletes the stored session.
#[tauri::command]
#[allow(
    clippy::unused_async,
    reason = "async keeps the command off the main thread"
)]
pub async fn auth_logout<R: Runtime>(
    app: AppHandle<R>,
    service: State<'_, AuthService>,
) -> Result<AuthSnapshot, IpcError> {
    let snapshot = logout(service.0.as_ref())?;
    announce(&app, snapshot);
    Ok(snapshot)
}

#[cfg(test)]
mod tests;
