//! The user's saved albums, read from `GET /me/albums`.
//!
//! Spotify answers with whole album objects whose first 50 tracks come
//! inline. Those inline lists are ignored: they never show a track the
//! listener has hidden. Every album gets its tracks from its own
//! `GET /albums/{id}/tracks`, so a [`LibraryPort`] page never carries a partial
//! album. A failed track read fails the whole page, never one album: the sync
//! stays all-or-nothing and the cached shelf is left as it was.
//!
//! The track read names the listener's market (`market=from_token`), which
//! the albums request does not: a market on `GET /me/albums` has no reader now
//! that its inline lists are ignored, and could in principle hide a saved album
//! from the shelf.
//!
//! Parsing is deliberately forgiving: Spotify has been removing fields from
//! responses (`popularity`, `available_markets`, ...), so everything but what
//! the shelf truly needs is optional. An entry that cannot be used (no id, no
//! track URI) is skipped rather than failing the whole page.

use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::{Album, Track};
use elepe_core::ports::{LibraryPort, Page, PortError, PortErrorKind, PortResult};
use serde::Deserialize;

use crate::http::{ApiRequest, SpotifyHttp};

/// Page size for both endpoints: the maximum Spotify allows.
const PAGE_SIZE: u32 = 50;

/// The market of the listener's own account, named on every track read.
const MARKET: &str = "from_token";

/// The cover width the shelf aims for, in pixels.
const PREFERRED_COVER_WIDTH: u32 = 300;

/// [`LibraryPort`] over the Spotify Web API.
#[derive(Debug, Clone)]
pub struct SpotifyLibrary {
    http: Arc<SpotifyHttp>,
}

impl SpotifyLibrary {
    /// Reads the library through the shared, rate-limited client.
    pub fn new(http: Arc<SpotifyHttp>) -> Self {
        Self { http }
    }
}

#[derive(Deserialize)]
struct SavedPage {
    #[serde(default)]
    items: Vec<Option<SavedItem>>,
    next: Option<String>,
}

#[derive(Deserialize)]
struct SavedItem {
    album: Option<ApiAlbum>,
}

#[derive(Deserialize)]
struct ApiAlbum {
    id: Option<String>,
    uri: Option<String>,
    #[serde(default)]
    name: String,
    #[serde(default)]
    artists: Vec<ApiArtist>,
    #[serde(default)]
    images: Vec<ApiImage>,
}

#[derive(Deserialize)]
struct ApiArtist {
    #[serde(default)]
    name: String,
}

#[derive(Deserialize)]
struct ApiImage {
    url: Option<String>,
    width: Option<u32>,
}

#[derive(Deserialize)]
struct TrackPage {
    #[serde(default)]
    items: Vec<Option<ApiTrack>>,
    next: Option<String>,
}

#[derive(Deserialize)]
struct ApiTrack {
    uri: Option<String>,
    #[serde(default)]
    name: String,
    duration_ms: Option<u32>,
    disc_number: Option<u32>,
    track_number: Option<u32>,
}

/// The image closest to the preferred width; the first one when none says its
/// width.
fn cover(images: &[ApiImage]) -> Option<String> {
    images
        .iter()
        .filter_map(|image| Some((image.url.as_ref().filter(|u| !u.is_empty())?, image.width)))
        .min_by_key(|(_, width)| width.map_or(u32::MAX, |w| w.abs_diff(PREFERRED_COVER_WIDTH)))
        .map(|(url, _)| url.clone())
}

/// Playable tracks in play order. When every track states its disc and
/// number the list is ordered by them; otherwise the API order is trusted.
fn playable(items: Vec<Option<ApiTrack>>) -> Vec<Track> {
    let mut keyed: Vec<(Option<(u32, u32)>, Track)> = items
        .into_iter()
        .flatten()
        .filter_map(|api| {
            let uri = api.uri.filter(|u| !u.is_empty())?;
            let key = api.disc_number.zip(api.track_number);
            let track = Track {
                uri,
                title: api.name,
                duration_ms: api.duration_ms.unwrap_or(0),
                disc_number: api.disc_number,
            };
            Some((key, track))
        })
        .collect();
    if keyed.iter().all(|(key, _)| key.is_some()) {
        keyed.sort_by_key(|(key, _)| *key);
    }
    keyed.into_iter().map(|(_, track)| track).collect()
}

fn parse_offset(cursor: Option<&str>) -> PortResult<usize> {
    cursor.map_or(Ok(0), |raw| {
        raw.parse()
            .map_err(|_| PortError::new(PortErrorKind::Unexpected, "invalid library cursor"))
    })
}

impl SpotifyLibrary {
    /// One page of `request`, [`PAGE_SIZE`] items from `offset`.
    async fn page<T: serde::de::DeserializeOwned>(
        &self,
        request: ApiRequest,
        offset: usize,
    ) -> PortResult<T> {
        let request = request
            .query("limit", &PAGE_SIZE.to_string())
            .query("offset", &offset.to_string());
        Ok(self.http.get_json(request).await?)
    }

    async fn complete(&self, album: ApiAlbum) -> PortResult<Option<Album>> {
        let (Some(id), Some(uri)) = (album.id.clone(), album.uri.clone()) else {
            return Ok(None);
        };
        let tracks = self.album_tracks(&id).await?;
        Ok(Some(Album {
            id,
            uri,
            title: album.name,
            artists: album
                .artists
                .into_iter()
                .map(|artist| artist.name)
                .filter(|name| !name.is_empty())
                .collect(),
            image_url: cover(&album.images),
            tracks,
        }))
    }
}

#[async_trait]
impl LibraryPort for SpotifyLibrary {
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<Album>> {
        let offset = parse_offset(cursor.as_deref())?;
        let page: SavedPage = self.page(ApiRequest::get("me/albums"), offset).await?;

        let received = page.items.len();
        let mut albums = Vec::with_capacity(received);
        for album in page.items.into_iter().flatten().filter_map(|i| i.album) {
            albums.extend(self.complete(album).await?);
        }
        // An empty page with a `next` link would loop forever: stop there.
        let next_cursor =
            (page.next.is_some() && received > 0).then(|| (offset + received).to_string());
        Ok(Page {
            items: albums,
            next_cursor,
        })
    }

    async fn album_tracks(&self, album_id: &str) -> PortResult<Vec<Track>> {
        if album_id.is_empty() || !album_id.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err(PortError::new(PortErrorKind::NotFound, "unknown album"));
        }
        let path = format!("albums/{album_id}/tracks");
        let mut items = Vec::new();
        let mut offset = 0;
        loop {
            let page: TrackPage = self
                .page(ApiRequest::get(&path).query("market", MARKET), offset)
                .await?;
            let received = page.items.len();
            items.extend(page.items);
            if page.next.is_none() || received == 0 {
                break;
            }
            offset += received;
        }
        Ok(playable(items))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(url: &str, width: Option<u32>) -> ApiImage {
        ApiImage {
            url: Some(url.into()),
            width,
        }
    }

    #[test]
    fn picks_the_cover_nearest_to_the_preferred_width() {
        let cases: [(Vec<ApiImage>, Option<&str>); 4] = [
            (
                vec![
                    image("big", Some(640)),
                    image("mid", Some(300)),
                    image("small", Some(64)),
                ],
                Some("mid"),
            ),
            (
                vec![image("big", Some(500)), image("small", Some(64))],
                Some("big"),
            ),
            (vec![image("a", None), image("b", None)], Some("a")),
            (vec![], None),
        ];
        for (images, expected) in cases {
            assert_eq!(cover(&images).as_deref(), expected);
        }
    }
}
