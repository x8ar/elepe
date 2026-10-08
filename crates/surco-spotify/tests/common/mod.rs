//! Shared fixtures for the `surco-spotify` integration tests.

#![allow(dead_code)] // each test binary uses a different subset

use std::error::Error;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use serde_json::Value;
use surco_spotify::http::{
    AccessToken, AccessTokenProvider, ClientConfig, RetryPolicy, SpotifyHttp, TokenError,
};
use url::Url;
use wiremock::MockServer;

pub type TestResult = Result<(), Box<dyn Error>>;

/// Hands out `old-token` until refreshed, then `new-token`.
pub struct FakeTokens {
    refreshes: AtomicUsize,
    refresh_result: Result<&'static str, TokenError>,
}

impl FakeTokens {
    pub fn rotating() -> Arc<Self> {
        Arc::new(Self {
            refreshes: AtomicUsize::new(0),
            refresh_result: Ok("new-token"),
        })
    }

    pub fn revoked() -> Arc<Self> {
        Arc::new(Self {
            refreshes: AtomicUsize::new(0),
            refresh_result: Err(TokenError::LoggedOut),
        })
    }

    pub fn refreshes(&self) -> usize {
        self.refreshes.load(Ordering::SeqCst)
    }
}

#[async_trait]
impl AccessTokenProvider for FakeTokens {
    async fn access_token(&self) -> Result<AccessToken, TokenError> {
        let name = if self.refreshes() == 0 {
            "old-token"
        } else {
            "new-token"
        };
        Ok(AccessToken::new(name))
    }

    async fn refresh(&self) -> Result<AccessToken, TokenError> {
        self.refreshes.fetch_add(1, Ordering::SeqCst);
        self.refresh_result.clone().map(AccessToken::new)
    }
}

pub fn fast_retries() -> RetryPolicy {
    RetryPolicy {
        max_retries: 3,
        backoff_base: Duration::from_millis(1),
        max_wait: Duration::from_secs(5),
    }
}

pub fn client_for(
    server: &MockServer,
    tokens: Arc<FakeTokens>,
) -> Result<SpotifyHttp, Box<dyn Error>> {
    let config = ClientConfig {
        base_url: Url::parse(&format!("{}/v1/", server.uri()))?,
        retry: fast_retries(),
        ..ClientConfig::default()
    };
    Ok(SpotifyHttp::new(tokens, config)?)
}

pub async fn request_count(server: &MockServer) -> usize {
    server.received_requests().await.map_or(0, |r| r.len())
}

pub fn fixture(raw: &str) -> Result<Value, serde_json::Error> {
    serde_json::from_str(raw)
}
