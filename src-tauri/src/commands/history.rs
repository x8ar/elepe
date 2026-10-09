//! `history_recent` and `history_albums`.

use std::collections::HashMap;
use std::sync::Arc;

use elepe_core::ports::{ListenLog, PlayLog, ShelfRepo};
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::error::IpcError;

/// The most plays one call returns, whatever the caller asks for.
pub const MAX_RECENT: usize = 200;

/// The most albums heard in full one call returns.
pub const MAX_ALBUMS: usize = 200;

/// A track that was played. Carries no URI: the view only names it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct PlayedTrack {
    /// Track title.
    pub title: String,
    /// Credited artists.
    pub artists: Vec<String>,
    /// When it finished playing, as RFC 3339 text in UTC.
    pub played_at: String,
}

/// An album that was heard in full.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct HeardAlbumView {
    /// Provider identifier, enough to tell two albums apart.
    pub album_id: String,
    /// Title from the shelf; `None` when the album has left the shelf.
    pub title: Option<String>,
    /// Artists from the shelf; empty when the album has left the shelf.
    pub artists: Vec<String>,
    /// When the last side ran out, as RFC 3339 text in UTC.
    pub completed_at: String,
}

/// The history use cases behind the commands.
///
/// The history is the listener's own data, so it shows whether or not a
/// Spotify session exists.
pub struct HistoryService {
    plays: Arc<dyn PlayLog>,
    listens: Arc<dyn ListenLog>,
    shelf: Arc<dyn ShelfRepo>,
}

impl HistoryService {
    /// Wires the use cases to their ports.
    pub fn new(
        plays: Arc<dyn PlayLog>,
        listens: Arc<dyn ListenLog>,
        shelf: Arc<dyn ShelfRepo>,
    ) -> Self {
        Self {
            plays,
            listens,
            shelf,
        }
    }

    /// The latest plays, newest first.
    pub async fn recent(&self, limit: u32) -> Result<Vec<PlayedTrack>, IpcError> {
        let limit = usize::try_from(limit).map_or(MAX_RECENT, |n| n.min(MAX_RECENT));
        let plays = self
            .plays
            .recent(limit)
            .await
            .map_err(|error| IpcError::from(&error))?;
        Ok(plays
            .into_iter()
            .map(|play| PlayedTrack {
                title: play.title,
                artists: play.artists,
                played_at: play.played_at.to_rfc3339(),
            })
            .collect())
    }

    /// The albums heard in full, newest first.
    pub async fn albums(&self) -> Result<Vec<HeardAlbumView>, IpcError> {
        let heard = self
            .listens
            .heard_in_full(MAX_ALBUMS)
            .await
            .map_err(|error| IpcError::from(&error))?;
        let on_shelf: HashMap<_, _> = self
            .shelf
            .list()
            .await
            .map_err(|error| IpcError::from(&error))?
            .into_iter()
            .map(|album| (album.id, (album.title, album.artists)))
            .collect();
        Ok(heard
            .into_iter()
            .map(|album| {
                // An album that left the shelf stays in the history, unnamed.
                let (title, artists) = match on_shelf.get(&album.album_id) {
                    Some((title, artists)) => (Some(title.clone()), artists.clone()),
                    None => (None, Vec::new()),
                };
                HeardAlbumView {
                    album_id: album.album_id,
                    title,
                    artists,
                    completed_at: album.completed_at.to_rfc3339(),
                }
            })
            .collect())
    }
}

/// Command: the latest plays, newest first.
#[tauri::command]
pub async fn history_recent(
    service: State<'_, HistoryService>,
    limit: u32,
) -> Result<Vec<PlayedTrack>, IpcError> {
    service.recent(limit).await
}

/// Command: the albums heard in full, newest first.
#[tauri::command]
pub async fn history_albums(
    service: State<'_, HistoryService>,
) -> Result<Vec<HeardAlbumView>, IpcError> {
    service.albums().await
}

#[cfg(test)]
mod tests;
