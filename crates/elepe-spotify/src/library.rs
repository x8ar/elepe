//! The user's saved albums, read from `GET /me/albums`.
//!
//! Spotify answers with whole album objects whose first 50 tracks come inline.
//! Those are passed on only when they are the whole list, so a partial album
//! can never be stored by mistake; an album with more has no tracks here. No
//! request for tracks is made on this path: the core decides which albums need
//! one.
//!
//! The inline lists never show a track the listener has hidden. The album's own
//! `GET /albums/{id}/tracks` does, and names the listener's market
//! (`market=from_token`), which the albums request does not: a market on
//! `GET /me/albums` could in principle hide a saved album from the shelf.
//!
//! With a market, Spotify marks a track the listener cannot play: one the
//! listener hid shows `is_playable: false` and a `restrictions.reason`, with
//! the same URI as before. Such a track is left out of the album, so it is
//! never pressed on a side or sent to the player (see `listener_can_play`).
//! The tracks that remain keep Spotify's order and URIs. An album whose every
//! track is left out stays on the shelf with no tracks.
//!
//! Parsing is deliberately forgiving: Spotify has been removing fields from
//! responses (`popularity`, `available_markets`, ...), so everything but what
//! the shelf truly needs is optional. An entry that cannot be used (no id, no
//! track URI) is skipped rather than failing the whole page. A track that
//! states nothing about its playability is kept, and a `restrictions` value of
//! any shape parses: only a stated `reason` counts.

use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::Track;
use elepe_core::ports::{
    AlbumDetails, LibraryPort, Page, PortError, PortErrorKind, PortResult, RequestKind, SavedAlbum,
};
use serde::Deserialize;
use tracing::debug;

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
    tracks: Option<InlineTracks>,
}

/// The track list that comes with a saved album: its first 50 tracks.
#[derive(Deserialize)]
struct InlineTracks {
    items: Option<Vec<Option<ApiTrack>>>,
    total: Option<usize>,
    next: Option<String>,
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
    /// Only sent when the request names a market.
    is_playable: Option<bool>,
    /// Kept as raw JSON so that no shape of it can fail the page; only a
    /// stated `reason` counts (see [`listener_can_play`]).
    restrictions: Option<serde_json::Value>,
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

/// Whether Spotify lets the listener play this track. A track is left out when
/// Spotify says it is not playable, or when it states a restriction, whatever
/// the reason, known or not. A track that states neither is kept, and so is one
/// whose `restrictions` states no reason (`null`, `{}`, a bare value).
fn listener_can_play(track: &ApiTrack) -> bool {
    let restricted = track
        .restrictions
        .as_ref()
        .and_then(|r| r.get("reason"))
        .is_some_and(|reason| !reason.is_null());
    track.is_playable != Some(false) && !restricted
}

/// The tracks the listener can play, in play order, and how many were left out
/// because Spotify says the listener cannot play them. An entry without a URI
/// cannot be used and is skipped without being counted. When every kept track
/// states its disc and number the list is ordered by them; otherwise the API
/// order is trusted.
fn in_play_order(items: Vec<Option<ApiTrack>>) -> (Vec<Track>, usize) {
    let mut left_out = 0;
    let mut keyed: Vec<(Option<(u32, u32)>, Track)> = Vec::new();
    for api in items.into_iter().flatten() {
        let Some(uri) = api.uri.clone().filter(|u| !u.is_empty()) else {
            continue;
        };
        if !listener_can_play(&api) {
            left_out += 1;
            continue;
        }
        let key = api.disc_number.zip(api.track_number);
        let track = Track {
            uri,
            title: api.name,
            duration_ms: api.duration_ms.unwrap_or(0),
            disc_number: api.disc_number,
        };
        keyed.push((key, track));
    }
    if keyed.iter().all(|(key, _)| key.is_some()) {
        keyed.sort_by_key(|(key, _)| *key);
    }
    (
        keyed.into_iter().map(|(_, track)| track).collect(),
        left_out,
    )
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
}

/// The inline list when it is the whole list: present, with no page after it,
/// and as long as it says it is. The length is that of the list as Spotify sent
/// it, before any track is left out.
fn whole_list(inline: Option<InlineTracks>) -> Option<Vec<Option<ApiTrack>>> {
    let inline = inline.filter(|inline| inline.next.is_none())?;
    let items = inline.items?;
    inline
        .total
        .is_none_or(|total| total == items.len())
        .then_some(items)
}

/// The tracks of `items` the listener can play, noting how many were left out.
fn playable(album_id: &str, items: Vec<Option<ApiTrack>>) -> Vec<Track> {
    let (tracks, left_out) = in_play_order(items);
    if left_out > 0 {
        debug!(album = %album_id, left_out, "left out tracks the listener cannot play");
    }
    tracks
}

/// An entry of the saved list, or nothing when it cannot be used.
fn saved(album: ApiAlbum) -> Option<SavedAlbum> {
    let (Some(id), Some(uri)) = (album.id, album.uri) else {
        return None;
    };
    let tracks = whole_list(album.tracks).map(|items| playable(&id, items));
    Some(SavedAlbum {
        details: AlbumDetails {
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
        },
        tracks,
    })
}

#[async_trait]
impl LibraryPort for SpotifyLibrary {
    async fn saved_albums(&self, cursor: Option<String>) -> PortResult<Page<SavedAlbum>> {
        let offset = parse_offset(cursor.as_deref())?;
        let page: SavedPage = self
            .page(
                ApiRequest::get("me/albums").kind(RequestKind::SavedAlbums),
                offset,
            )
            .await?;

        let received = page.items.len();
        let albums = page
            .items
            .into_iter()
            .flatten()
            .filter_map(|item| saved(item.album?))
            .collect();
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
                .page(
                    ApiRequest::get(&path)
                        .kind(RequestKind::AlbumTracks)
                        .query("market", MARKET),
                    offset,
                )
                .await?;
            let received = page.items.len();
            items.extend(page.items);
            if page.next.is_none() || received == 0 {
                break;
            }
            offset += received;
        }
        Ok(playable(album_id, items))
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

    /// A track as Spotify would send it, parsed the way the adapter parses it.
    fn api_track(value: serde_json::Value) -> Result<ApiTrack, serde_json::Error> {
        serde_json::from_value(value)
    }

    fn numbered(uri: &str, disc: u32, number: u32) -> serde_json::Value {
        serde_json::json!({
            "uri": uri, "name": uri, "duration_ms": 1,
            "disc_number": disc, "track_number": number
        })
    }

    #[test]
    fn the_drop_rule_follows_what_spotify_states() -> Result<(), serde_json::Error> {
        use serde_json::{Value, json};
        // (is_playable, restrictions, kept). `None` means the field is absent.
        let cases: [(Option<bool>, Option<Value>, bool); 13] = [
            (Some(false), None, false),
            (Some(false), Some(json!({ "reason": "market" })), false),
            (None, Some(json!({ "reason": "market" })), false),
            (None, Some(json!({ "reason": "something_new" })), false),
            (Some(true), Some(json!({ "reason": "explicit" })), false),
            (Some(true), None, true),
            (None, None, true),
            (None, Some(Value::Null), true),
            (None, Some(json!({})), true),
            (None, Some(json!("market")), true),
            (Some(true), Some(Value::Null), true),
            (Some(true), Some(json!({})), true),
            (Some(true), Some(json!("market")), true),
        ];
        for (is_playable, restrictions, kept) in cases {
            let mut value = json!({ "uri": "spotify:track:t", "name": "T" });
            if let Some(flag) = is_playable {
                value["is_playable"] = json!(flag);
            }
            if let Some(restrictions) = &restrictions {
                value["restrictions"] = restrictions.clone();
            }
            let track = api_track(value)?;
            assert_eq!(
                listener_can_play(&track),
                kept,
                "is_playable {is_playable:?}, restrictions {restrictions:?}"
            );
        }
        Ok(())
    }

    #[test]
    fn left_out_tracks_are_counted_and_the_rest_keep_their_order() -> Result<(), serde_json::Error>
    {
        use serde_json::json;
        let mut hidden = numbered("u:hidden", 1, 2);
        hidden["is_playable"] = json!(false);
        hidden["restrictions"] = json!({ "reason": "market" });
        let items = vec![
            Some(api_track(numbered("u:one", 1, 1))?),
            None,
            Some(api_track(hidden)?),
            Some(api_track(
                json!({ "name": "no uri", "disc_number": 1, "track_number": 4 }),
            )?),
            Some(api_track(numbered("u:three", 1, 3))?),
        ];

        let (tracks, left_out) = in_play_order(items);

        // Only the hidden track is counted: a null entry and one without a URI
        // are skipped without being counted.
        assert_eq!(left_out, 1);
        let uris: Vec<&str> = tracks.iter().map(|t| t.uri.as_str()).collect();
        assert_eq!(uris, ["u:one", "u:three"]);
        Ok(())
    }

    #[test]
    fn a_left_out_track_does_not_decide_whether_the_rest_are_ordered()
    -> Result<(), serde_json::Error> {
        use serde_json::json;
        // The hidden track states no numbers; the kept ones do, and are sorted.
        let items = vec![
            Some(api_track(numbered("u:two", 1, 2))?),
            Some(api_track(
                json!({ "uri": "u:hidden", "is_playable": false }),
            )?),
            Some(api_track(numbered("u:one", 1, 1))?),
        ];

        let (tracks, left_out) = in_play_order(items);

        assert_eq!(left_out, 1);
        let uris: Vec<&str> = tracks.iter().map(|t| t.uri.as_str()).collect();
        assert_eq!(uris, ["u:one", "u:two"]);
        Ok(())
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
