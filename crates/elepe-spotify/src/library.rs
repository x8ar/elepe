//! The user's saved albums, read from `GET /me/albums`.
//!
//! Spotify answers with whole album objects whose first 50 tracks come
//! inline. An album with more tracks (or one without an inline list) is
//! completed with `GET /albums/{id}/tracks`, so a [`LibraryPort`] page never
//! carries a partial album.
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
    tracks: Option<TrackPage>,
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
    total: Option<usize>,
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

fn is_complete(tracks: &TrackPage) -> bool {
    tracks.next.is_none() && tracks.total.is_none_or(|total| total <= tracks.items.len())
}

fn parse_offset(cursor: Option<&str>) -> PortResult<usize> {
    cursor.map_or(Ok(0), |raw| {
        raw.parse()
            .map_err(|_| PortError::new(PortErrorKind::Unexpected, "invalid library cursor"))
    })
}

impl SpotifyLibrary {
    async fn page<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        offset: usize,
    ) -> PortResult<T> {
        let request = ApiRequest::get(path)
            .query("limit", &PAGE_SIZE.to_string())
            .query("offset", &offset.to_string());
        Ok(self.http.get_json(request).await?)
    }

    async fn complete(&self, album: ApiAlbum) -> PortResult<Option<Album>> {
        let (Some(id), Some(uri)) = (album.id.clone(), album.uri.clone()) else {
            return Ok(None);
        };
        let tracks = match album.tracks {
            Some(page) if is_complete(&page) => playable(page.items),
            _ => self.album_tracks(&id).await?,
        };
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
        let page: SavedPage = self.page("me/albums", offset).await?;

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
            let page: TrackPage = self.page(&path, offset).await?;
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

    #[test]
    fn a_track_list_is_complete_only_when_nothing_is_left_to_fetch() {
        let page = |items: usize, total: Option<usize>, next: Option<&str>| TrackPage {
            items: (0..items).map(|_| None).collect(),
            total,
            next: next.map(str::to_owned),
        };
        assert!(is_complete(&page(3, Some(3), None)));
        assert!(is_complete(&page(3, None, None)));
        assert!(!is_complete(&page(2, Some(4), None)));
        assert!(!is_complete(&page(2, Some(2), Some("more"))));
    }
}
