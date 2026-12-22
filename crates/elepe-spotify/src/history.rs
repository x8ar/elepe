//! Recently-played, read from `GET /me/player/recently-played`.
//!
//! Spotify keeps only the last 50 plays, so one request is all a poll needs.
//! The `after` parameter is a Unix time in milliseconds; Elepé passes its
//! stored cursor, and also drops anything at or before it from the answer, so
//! a play seen on an earlier poll can never come back as new.
//!
//! Parsing is deliberately forgiving, like the library's: an entry without a
//! track, a URI or a usable time is skipped rather than failing the poll.

use std::sync::Arc;

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{PlayRecord, PlaySource, PortResult, RecentPlaysPort, RequestKind};
use serde::Deserialize;

use crate::http::{ApiRequest, SpotifyHttp};

/// The most Spotify returns for one request.
const LIMIT: u32 = 50;

/// [`RecentPlaysPort`] over the Spotify Web API.
#[derive(Debug, Clone)]
pub struct SpotifyRecentPlays {
    http: Arc<SpotifyHttp>,
}

impl SpotifyRecentPlays {
    /// Reads the history through the shared, rate-limited client.
    pub fn new(http: Arc<SpotifyHttp>) -> Self {
        Self { http }
    }
}

#[derive(Deserialize)]
struct History {
    #[serde(default)]
    items: Vec<Option<ApiPlay>>,
}

#[derive(Deserialize)]
struct ApiPlay {
    track: Option<ApiTrack>,
    played_at: Option<String>,
    context: Option<ApiContext>,
}

#[derive(Deserialize)]
struct ApiTrack {
    uri: Option<String>,
    #[serde(default)]
    name: String,
    #[serde(default)]
    artists: Vec<ApiArtist>,
}

#[derive(Deserialize)]
struct ApiArtist {
    #[serde(default)]
    name: String,
}

#[derive(Deserialize)]
struct ApiContext {
    uri: Option<String>,
}

fn play_from(api: ApiPlay) -> Option<PlayRecord> {
    let track = api.track?;
    Some(PlayRecord {
        track_uri: track.uri.filter(|uri| !uri.is_empty())?,
        title: track.name,
        artists: track
            .artists
            .into_iter()
            .map(|artist| artist.name)
            .filter(|name| !name.is_empty())
            .collect(),
        played_at: UtcMillis::parse_rfc3339(&api.played_at?)?,
        context_uri: api.context.and_then(|context| context.uri),
        source: PlaySource::RecentlyPlayed,
    })
}

#[async_trait]
impl RecentPlaysPort for SpotifyRecentPlays {
    async fn recently_played(&self, after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
        let mut request = ApiRequest::get("me/player/recently-played")
            .kind(RequestKind::RecentPlays)
            .query("limit", &LIMIT.to_string());
        if let Some(after) = after {
            request = request.query("after", &after.0.to_string());
        }
        let history: History = self.http.get_json(request).await?;
        Ok(history
            .items
            .into_iter()
            .flatten()
            .filter_map(play_from)
            .filter(|play| after.is_none_or(|seen| play.played_at > seen))
            .collect())
    }
}
