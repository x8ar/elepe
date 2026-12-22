//! The signed-in account's name, read from `GET /me`.
//!
//! The name is only shown in the settings panel, so nothing else of the
//! profile is read: no e-mail, no country, no product. The request carries the
//! token alone; the scope it needs (expected none, since `display_name` and
//! `id` are public profile fields) is **unverified** and pinned by a recorded
//! fixture until the live check at gate G3.

use std::sync::Arc;

use elepe_core::ports::{PortResult, RequestKind};
use serde::Deserialize;

use crate::http::{ApiRequest, SpotifyHttp};

/// Reads the account name through the shared, rate-limited client.
#[derive(Debug, Clone)]
pub struct SpotifyProfile {
    http: Arc<SpotifyHttp>,
}

impl SpotifyProfile {
    /// Reads the profile through the shared, rate-limited client.
    pub fn new(http: Arc<SpotifyHttp>) -> Self {
        Self { http }
    }

    /// The display name, or the account id when the account has no display
    /// name, or `None` when Spotify sends neither.
    pub async fn account(&self) -> PortResult<Option<String>> {
        let request = ApiRequest::get("me").kind(RequestKind::Account);
        let me: Me = self.http.get_json(request).await?;
        Ok(me.account())
    }
}

#[derive(Deserialize)]
struct Me {
    display_name: Option<String>,
    id: Option<String>,
}

impl Me {
    fn account(self) -> Option<String> {
        [self.display_name, self.id]
            .into_iter()
            .flatten()
            .map(|name| name.trim().to_owned())
            .find(|name| !name.is_empty())
    }
}
