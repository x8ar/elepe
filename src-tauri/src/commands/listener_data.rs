//! `auth_delete_everything`: deletes the shelf, the history and their copies,
//! and logs out.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::ports::ListenerData;
use elepe_core::turntable::Command;
use tauri::{Runtime, State, WebviewWindow};
use tokio::time::timeout;

use super::auth::{AuthService, AuthSnapshot};
use super::error::IpcError;
use super::shelf::ShelfService;
use crate::album_check::AlbumCheck;
use crate::runtime::Hold;
use crate::store_gate::StoreGate;
use crate::update::install::Listening;

/// The longest the record may take to go back, with the player's answers.
const SETTLE_LIMIT: Duration = Duration::from_secs(10);

/// The longest the history may take to be written, so that none of it is left
/// to be written later.
const FLUSH_LIMIT: Duration = Duration::from_secs(5);

/// The longest the reads of Spotify under way may take to end.
const STORE_LIMIT: Duration = Duration::from_secs(10);

/// The covers that the web view keeps on disk.
pub trait CoverCache: Send + Sync {
    /// Forgets them. Returns whether it could be asked for.
    fn clear(&self) -> bool;
}

impl<R: Runtime> CoverCache for WebviewWindow<R> {
    fn clear(&self) -> bool {
        self.clear_all_browsing_data().is_ok()
    }
}

/// Deletes what Elepé keeps about the listener.
pub struct ListenerDataService {
    data: Arc<dyn ListenerData>,
    listening: Listening,
    gate: StoreGate,
    covers: Arc<dyn CoverCache>,
}

impl ListenerDataService {
    /// Wires the deletion to what it deletes and to those who write it: the
    /// turntable with its recorder, and whoever stores inside `gate`.
    pub fn new(
        data: Arc<dyn ListenerData>,
        listening: Listening,
        gate: StoreGate,
        covers: Arc<dyn CoverCache>,
    ) -> Self {
        Self {
            data,
            listening,
            gate,
            covers,
        }
    }

    /// Puts the record back, deletes everything and logs out. The log out is
    /// the last step, so after a failure, or a close half way, the listener is
    /// still connected and can ask again. Until it ends no record goes on and
    /// nothing that Spotify says is stored.
    pub async fn delete_everything(
        &self,
        auth: &AuthService,
        cache: &ShelfService,
        check: &AlbumCheck,
    ) -> Result<AuthSnapshot, IpcError> {
        let hold = Arc::new(Hold);
        let _erasing = match self.erase(&hold).await {
            Ok(erasing) => erasing,
            Err(step) => {
                tracing::warn!(code = step, "the listener's data was not deleted");
                return Err(IpcError::not_deleted());
            }
        };
        cache.forget();
        check.forget();
        tracing::info!("the listener's data was deleted");
        auth.logout().await
    }

    /// Everything but the log out. An error is the name of the step.
    async fn erase(&self, hold: &Arc<Hold>) -> Result<impl Drop + use<>, &'static str> {
        timeout(SETTLE_LIMIT, self.put_back(hold))
            .await
            .unwrap_or(Err("PlayerSilent"))?;
        if !self.listening.history.flush_within(FLUSH_LIMIT).await {
            return Err("HistoryNotWritten");
        }
        let erasing = timeout(STORE_LIMIT, self.gate.erasing())
            .await
            .map_err(|_| "StillStoring")?;
        self.data.erase().await.map_err(|error| error.kind.code())?;
        if !self.covers.clear() {
            return Err("Covers");
        }
        Ok(erasing)
    }

    /// Ejects the record, also while a side plays: the listener has said yes to
    /// losing more than their place.
    async fn put_back(&self, hold: &Arc<Hold>) -> Result<(), &'static str> {
        let driver = &self.listening.driver;
        driver
            .command(Command::Eject)
            .await
            .map_err(|_| "Turntable")?;
        driver.put_away(hold).await.map_err(|_| "Turntable")?;
        driver.settled().await.map_err(|_| "Turntable")
    }
}

/// Command: deletes the shelf, the history and their copies, and logs out.
#[tauri::command]
pub async fn auth_delete_everything(
    data: State<'_, ListenerDataService>,
    auth: State<'_, AuthService>,
    shelf: State<'_, ShelfService>,
    check: State<'_, AlbumCheck>,
) -> Result<AuthSnapshot, IpcError> {
    data.delete_everything(&auth, &shelf, &check).await
}

#[cfg(test)]
mod tests;
