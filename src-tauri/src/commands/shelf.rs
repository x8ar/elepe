//! `shelf_list`, `shelf_sync` and `album_sides`.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use elepe_core::model::{Album, SidePlan};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{LibraryPort, PortError, PortErrorKind, SessionStatus, ShelfRepo};
use elepe_core::shelf::sync_shelf;
use elepe_spotify::auth::AuthError;
use serde::Serialize;
use tauri::State;
use tauri::async_runtime::Mutex;
use ts_rs::TS;

use super::error::{ErrorCode, IpcError};
use super::turntable::TurntableService;
use crate::album_check::AlbumCheck;
use crate::auth_backend::AuthBackend;
use crate::store_gate::StoreGate;

/// A sleeve on the shelf. Carries no URI or provider detail beyond what the
/// view shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct ShelfAlbum {
    /// Provider identifier, used to ask for the sides.
    pub id: String,
    /// Album title.
    pub title: String,
    /// Credited artists.
    pub artists: Vec<String>,
    /// Number of tracks.
    pub total_tracks: u32,
    /// Cover image, when there is one.
    pub image_url: Option<String>,
}

/// What the shelf shows. "Logged out" and "empty" are different states.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum ShelfSnapshot {
    /// No Spotify session: the shelf is not shown, login is requested.
    LoggedOut,
    /// The cached shelf, possibly empty.
    Ready {
        /// Sleeves in shelf order.
        albums: Vec<ShelfAlbum>,
        /// The cache has not been confirmed against Spotify in this session.
        stale: bool,
        /// Why the refresh stopped part-way. The albums are still the shelf,
        /// with the pages stored before it.
        problem: Option<IpcError>,
    },
}

/// One track on a side.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct SideTrack {
    /// Track title.
    pub title: String,
    /// Length in milliseconds.
    pub duration_ms: u32,
}

/// One pressed side.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct SideView {
    /// `"A"` to `"D"`: a record has at most four sides.
    pub label: String,
    /// The disc this side is on, counting from 1: two sides to a disc.
    /// A physical disc of the record, not the disc of the release.
    pub disc: u32,
    /// A blank side has no tracks and cannot be played.
    pub blank: bool,
    /// Total length in milliseconds.
    pub duration_ms: u32,
    /// Tracks in play order.
    pub tracks: Vec<SideTrack>,
}

/// An album pressed onto sides.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct AlbumSidesView {
    /// Provider identifier.
    pub album_id: String,
    /// Album title.
    pub title: String,
    /// Credited artists.
    pub artists: Vec<String>,
    /// Cover image, when there is one: the record's centre label is derived from it.
    pub image_url: Option<String>,
    /// Sides in play order; empty for an album without tracks.
    pub sides: Vec<SideView>,
}

impl AlbumSidesView {
    /// An album as the sides of `plan` hold it. The plan is what the sides
    /// are: a record on the platter shows the plan it was pressed with, not
    /// the one the stored album would give now.
    pub fn pressed(album: &Album, plan: &SidePlan) -> Self {
        let sides = plan
            .sides
            .iter()
            .enumerate()
            .map(|(position, side)| SideView {
                label: side.label.to_string(),
                disc: u32::try_from(position / 2 + 1).unwrap_or(u32::MAX),
                blank: side.blank,
                duration_ms: u32::try_from(side.duration_ms).unwrap_or(u32::MAX),
                tracks: album
                    .tracks
                    .get(side.tracks.clone())
                    .unwrap_or_default()
                    .iter()
                    .map(|t| SideTrack {
                        title: t.title.clone(),
                        duration_ms: t.duration_ms,
                    })
                    .collect(),
            })
            .collect();
        Self {
            album_id: album.id.clone(),
            title: album.title.clone(),
            artists: album.artists.clone(),
            image_url: album.image_url.clone(),
            sides,
        }
    }
}

/// Whether Spotify is known to accept this app's session right now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Session {
    /// A session exists.
    Active,
    /// No session, or nothing configured to start one.
    Absent,
    /// The session could not be checked because Spotify is unreachable.
    Unknown,
}

/// The shelf use cases behind the commands.
///
/// Rust owns the truth: the UI asks for the cached shelf first and for a
/// refresh second, and the "stale" flag says whether this session has
/// confirmed the cache against Spotify.
pub struct ShelfService {
    auth: Arc<dyn AuthBackend>,
    library: Arc<dyn LibraryPort>,
    repo: Arc<dyn ShelfRepo>,
    /// The last sync of this run succeeded and nothing has invalidated it.
    synced: AtomicBool,
    /// One sync at a time; a second caller waits instead of duplicating work.
    syncing: Mutex<()>,
    /// Kept for a whole sync.
    gate: StoreGate,
}

impl ShelfService {
    /// Wires the use cases to their ports.
    pub fn new(
        auth: Arc<dyn AuthBackend>,
        library: Arc<dyn LibraryPort>,
        repo: Arc<dyn ShelfRepo>,
    ) -> Self {
        Self {
            auth,
            library,
            repo,
            synced: AtomicBool::new(false),
            syncing: Mutex::new(()),
            gate: StoreGate::default(),
        }
    }

    /// Stores inside `gate`, which a deletion closes.
    #[must_use]
    pub fn behind(mut self, gate: StoreGate) -> Self {
        self.gate = gate;
        self
    }

    /// The stored shelf is gone, so nothing confirms it any more.
    pub(crate) fn forget(&self) {
        self.synced.store(false, Ordering::SeqCst);
    }

    /// Checks the session without failing an offline start: when only the
    /// network is missing, the cached shelf must still show. It asks the
    /// backend itself, so that no [`IpcError`] is made, and recorded as a
    /// failed command, for an answer that is not one.
    async fn session(&self) -> Result<Session, IpcError> {
        let status = if self.auth.client_id_configured() {
            self.auth.status().await
        } else {
            Ok(SessionStatus::LoggedOut)
        };
        match status {
            Ok(SessionStatus::LoggedIn) => Ok(Session::Active),
            Ok(SessionStatus::LoggedOut) => {
                self.synced.store(false, Ordering::SeqCst);
                Ok(Session::Absent)
            }
            Err(AuthError::Network(_)) => Ok(Session::Unknown),
            Err(error) => Err(IpcError::from(&error)),
        }
    }

    async fn snapshot(
        &self,
        stale: bool,
        problem: Option<IpcError>,
    ) -> Result<ShelfSnapshot, IpcError> {
        let albums = self
            .repo
            .list()
            .await
            .map_err(|error| IpcError::from(&error))?
            .into_iter()
            .map(|a| ShelfAlbum {
                id: a.id,
                title: a.title,
                artists: a.artists,
                total_tracks: a.total_tracks,
                image_url: a.image_url,
            })
            .collect();
        Ok(ShelfSnapshot::Ready {
            albums,
            stale,
            problem,
        })
    }

    /// The cached shelf, immediately and without touching Spotify.
    pub async fn list(&self) -> Result<ShelfSnapshot, IpcError> {
        match self.session().await? {
            Session::Absent => Ok(ShelfSnapshot::LoggedOut),
            session => {
                let confirmed = self.synced.load(Ordering::SeqCst) && session == Session::Active;
                self.snapshot(!confirmed, None).await
            }
        }
    }

    /// Refreshes the shelf from Spotify. A refresh that fails keeps what it
    /// had already stored, so it answers with the shelf, stale, and the
    /// problem. A lost session, a storage failure and a start without network
    /// are errors: there is no shelf to show for them.
    pub async fn sync(&self) -> Result<ShelfSnapshot, IpcError> {
        let _storing = self.gate.storing().await;
        match self.session().await? {
            Session::Absent => return Ok(ShelfSnapshot::LoggedOut),
            Session::Unknown => {
                return Err(IpcError::from(&PortError::new(
                    PortErrorKind::Network,
                    "offline",
                )));
            }
            Session::Active => {}
        }
        let _turn = self.syncing.lock().await;
        match sync_shelf(self.library.as_ref(), self.repo.as_ref()).await {
            Ok(report) => {
                tracing::debug!(
                    total = report.total,
                    added = report.added,
                    removed = report.removed,
                    "shelf synced"
                );
                self.synced.store(true, Ordering::SeqCst);
                self.snapshot(false, None).await
            }
            Err(error) => {
                tracing::warn!(kind = error.kind.code(), "shelf sync failed");
                self.synced.store(false, Ordering::SeqCst);
                let problem = IpcError::from(&error);
                if matches!(problem.code, ErrorCode::LoggedOut | ErrorCode::Storage) {
                    return Err(problem);
                }
                self.snapshot(true, Some(problem)).await
            }
        }
    }

    /// An album pressed onto sides by the core packing rules.
    pub async fn album_sides(&self, album_id: &str) -> Result<AlbumSidesView, IpcError> {
        let album = self
            .repo
            .get(album_id)
            .await
            .map_err(|error| IpcError::from(&error))?
            .ok_or_else(|| {
                IpcError::from(&PortError::new(PortErrorKind::NotFound, "unknown album"))
            })?;
        let plan = pack(&album.tracks, PackingPolicy::default());
        Ok(AlbumSidesView::pressed(&album, &plan))
    }
}

/// Command: the cached shelf, without touching the network.
#[tauri::command]
pub async fn shelf_list(service: State<'_, ShelfService>) -> Result<ShelfSnapshot, IpcError> {
    service.list().await
}

/// Command: refreshes the shelf from Spotify and returns the result.
#[tauri::command]
pub async fn shelf_sync(service: State<'_, ShelfService>) -> Result<ShelfSnapshot, IpcError> {
    service.sync().await
}

/// The sides of an album: those it was pressed with while it is on the
/// platter, and those the shelf would pack now otherwise, after the album was
/// checked at use.
pub async fn sides_of(
    shelf: &ShelfService,
    turntable: &TurntableService,
    check: &AlbumCheck,
    album_id: &str,
) -> Result<AlbumSidesView, IpcError> {
    if let Some(pressed) = turntable.pressed_sides(album_id).await? {
        return Ok(pressed);
    }
    check.before_use(album_id).await;
    shelf.album_sides(album_id).await
}

/// Command: an album pressed onto sides.
#[tauri::command]
pub async fn album_sides(
    shelf: State<'_, ShelfService>,
    turntable: State<'_, TurntableService>,
    check: State<'_, AlbumCheck>,
    album_id: String,
) -> Result<AlbumSidesView, IpcError> {
    sides_of(&shelf, &turntable, &check, &album_id).await
}

#[cfg(test)]
mod tests;
