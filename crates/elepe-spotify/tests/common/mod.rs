//! Shared fixtures for the `elepe-spotify` integration tests.

#![allow(dead_code)] // each test binary uses a different subset

use std::cell::RefCell;
use std::error::Error;
use std::io;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Once};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{Clock, QuotaPause, QuotaPauseRepo, RequestKind};
use elepe_spotify::auth::{ClientId, ClientIds};
use elepe_spotify::http::{
    AccessToken, AccessTokenProvider, ClientConfig, RetryPolicy, SpotifyHttp, TokenError,
};
use serde_json::Value;
use tracing::Level;
use tracing_subscriber::filter::Targets;
use tracing_subscriber::layer::SubscriberExt;
use url::Url;
use wiremock::{MockServer, ResponseTemplate};

pub type TestResult = Result<(), Box<dyn Error>>;

thread_local! {
    static LOG: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// The lines this crate wrote on the test's own thread, which is where the
/// tasks of a test run too: the test runtime has one thread. The subscriber is
/// the binary's only one, because a scoped one can miss a callsite that another
/// thread reached first.
pub struct Log;

impl Log {
    /// Starts this thread's log afresh.
    #[allow(clippy::expect_used, reason = "a second subscriber is a broken test")]
    pub fn listen() {
        static SUBSCRIBE: Once = Once::new();
        SUBSCRIBE.call_once(|| {
            let lines = tracing_subscriber::fmt::layer()
                .with_writer(|| Log)
                .with_ansi(false)
                .without_time();
            let ours = Targets::new().with_target("elepe_spotify", Level::TRACE);
            let subscriber = tracing_subscriber::registry().with(lines).with(ours);
            tracing::subscriber::set_global_default(subscriber).expect("the only subscriber");
        });
        LOG.with_borrow_mut(Vec::clear);
    }

    /// Every line, down to trace, without the padding before its level.
    pub fn lines() -> Vec<String> {
        LOG.with_borrow(|bytes| {
            String::from_utf8_lossy(bytes)
                .lines()
                .map(|line| line.trim_start().to_owned())
                .collect()
        })
    }

    /// The lines a release copy keeps: information and above.
    pub fn shipped() -> Vec<String> {
        let mut lines = Self::lines();
        lines.retain(|line| !line.starts_with("DEBUG") && !line.starts_with("TRACE"));
        lines
    }
}

impl io::Write for Log {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        LOG.with_borrow_mut(|log| log.extend_from_slice(bytes));
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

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

/// 2026-12-21T12:00:00.000Z, the time of the saved-pause tests.
pub const NOON: i64 = 1_797_854_400_000;

pub const HOUR_MS: i64 = 3_600_000;

/// A Client ID, and what stands for it beside a saved pause: the first 16 hex
/// characters of its SHA-256.
pub const CLIENT_ID: &str = "abc";
pub const OWNER: &str = "ba7816bf8f01cfea";

/// A pause of `kind` between two times given in hours from [`NOON`].
pub fn pause_from_noon(kind: RequestKind, from: i64, until: i64) -> QuotaPause {
    QuotaPause {
        kind,
        from: UtcMillis(NOON + from * HOUR_MS),
        until: UtcMillis(NOON + until * HOUR_MS),
    }
}

/// A client of its own, as after a restart, over the pauses in `pauses`.
pub fn client_with_pauses(
    server: &MockServer,
    pauses: Arc<dyn QuotaPauseRepo>,
    clock: Arc<dyn Clock>,
    client_id: &str,
) -> Result<SpotifyHttp, Box<dyn Error>> {
    let ids = ClientIds::new(Some(ClientId::unchecked(client_id)));
    client_following(server, pauses, clock, ids)
}

/// A client over the pauses in `pauses` that follows the Client ID of `ids`.
pub fn client_following(
    server: &MockServer,
    pauses: Arc<dyn QuotaPauseRepo>,
    clock: Arc<dyn Clock>,
    ids: ClientIds,
) -> Result<SpotifyHttp, Box<dyn Error>> {
    Ok(client_for(server, FakeTokens::rotating())?.with_saved_pauses(pauses, clock, ids))
}

pub async fn request_count(server: &MockServer) -> usize {
    server.received_requests().await.map_or(0, |r| r.len())
}

pub fn fixture(raw: &str) -> Result<Value, serde_json::Error> {
    serde_json::from_str(raw)
}

/// A refusal that says the quota is used up, with the `Retry-After` header as
/// Spotify would send it, or without one.
pub fn quota_refusal(retry_after: Option<&str>) -> ResponseTemplate {
    let refusal = ResponseTemplate::new(429).set_body_raw(
        include_str!("../fixtures/quota_exceeded.provisional.json"),
        "application/json",
    );
    match retry_after {
        Some(seconds) => refusal.insert_header("Retry-After", seconds),
        None => refusal,
    }
}

/// Moves the clock the client counts its waits on, without waiting. The clock
/// is paused only for the jump: while a request is under way, a paused clock
/// would run ahead to that request's own timeout.
pub async fn later(duration: Duration) {
    tokio::time::pause();
    tokio::time::advance(duration).await;
    tokio::time::resume();
}
