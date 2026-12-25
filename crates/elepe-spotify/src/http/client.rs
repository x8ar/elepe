//! The single choke point for Spotify Web API calls.
//!
//! Every call goes through [`SpotifyHttp::send`], which owns, in order:
//!
//! 1. the rate limiter (token bucket, the `Retry-After` wait that holds the
//!    request's class and the quota pause of its kind, read first from the
//!    saved ones; both are of one Client ID, see `saved_pauses`),
//! 2. the bearer token from the [`AccessTokenProvider`],
//! 3. the retry policy: `429` honours `Retry-After` and is repeated for a
//!    background request only, `5xx` and network failures back off with
//!    jitter, a `401` refreshes the token once,
//! 4. error classification into [`HttpError`], and
//! 5. log redaction: only the method, path and status are logged, and
//!    headers are traced through [`redact::headers`].
//!
//! All M1 calls are idempotent, so retrying any method is safe.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::ports::{Clock, QuotaPauseRepo, RequestKind};
use reqwest::redirect::Policy;
use reqwest::{Client, Method, Request};
use serde::de::DeserializeOwned;
use serde_json::Value;
use tokio::time::sleep;
use tracing::{debug, info, trace, warn};
use url::Url;

use crate::auth::ClientIds;

use super::api_error::{Failure, classify};
use super::error::HttpError;
use super::limiter::{LimiterConfig, Priority, RateLimiter, Refusal};
use super::redact;
use super::saved_pauses::{Owner, SavedPauses};
use super::token::{AccessToken, AccessTokenProvider};

/// The production API root.
const SPOTIFY_API: &str = "https://api.spotify.com/v1/";

/// The quota pause when the refusal gives no `Retry-After`.
const DEFAULT_QUOTA_PAUSE: Duration = Duration::from_hours(1);

/// The longest wait taken from `Retry-After`, of a quota refusal or of a rate
/// limit. An absurd value would overflow the clock arithmetic and panic; after
/// this long the app asks once more.
const MAX_RETRY_AFTER: Duration = Duration::from_hours(7 * 24);

/// Assumed `Retry-After` when a `429` does not carry a usable one.
const DEFAULT_RETRY_AFTER: Duration = Duration::from_secs(1);

/// Retry behaviour for throttling, server errors and network failures.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RetryPolicy {
    /// Retries after the first attempt, shared by all retryable failures.
    pub max_retries: u32,
    /// First backoff delay; doubles on each retry, plus up to one base of
    /// jitter.
    pub backoff_base: Duration,
    /// Longest the client will sleep (limiter or `Retry-After`). Anything
    /// longer is reported to the caller instead of blocking it.
    pub max_wait: Duration,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            max_retries: 3,
            backoff_base: Duration::from_millis(250),
            max_wait: Duration::from_secs(30),
        }
    }
}

/// Client configuration. The defaults target the real Spotify API.
#[derive(Debug, Clone)]
pub struct ClientConfig {
    /// API root; requests are resolved relative to it.
    pub base_url: Url,
    /// Rate-limiter parameters.
    pub limiter: LimiterConfig,
    /// Retry behaviour.
    pub retry: RetryPolicy,
    /// Total time allowed for one HTTP exchange.
    pub request_timeout: Duration,
}

impl Default for ClientConfig {
    #[allow(clippy::expect_used, reason = "parsing a compile-time constant URL")]
    fn default() -> Self {
        Self {
            base_url: Url::parse(SPOTIFY_API).expect("SPOTIFY_API is a valid URL"),
            limiter: LimiterConfig::default(),
            retry: RetryPolicy::default(),
            request_timeout: Duration::from_secs(15),
        }
    }
}

/// A request to the Spotify Web API. `path` is relative to the base URL.
#[derive(Debug, Clone)]
pub struct ApiRequest {
    method: Method,
    path: String,
    query: Vec<(String, String)>,
    body: Option<Value>,
    priority: Priority,
    kind: Option<RequestKind>,
}

impl ApiRequest {
    fn new(method: Method, path: &str) -> Self {
        Self {
            method,
            path: path.to_owned(),
            query: Vec::new(),
            body: None,
            priority: Priority::default(),
            kind: None,
        }
    }

    /// A `GET`.
    pub fn get(path: &str) -> Self {
        Self::new(Method::GET, path)
    }

    /// A `PUT`.
    pub fn put(path: &str) -> Self {
        Self::new(Method::PUT, path)
    }

    /// A `POST`.
    pub fn post(path: &str) -> Self {
        Self::new(Method::POST, path)
    }

    /// Adds a query parameter.
    #[must_use]
    pub fn query(mut self, key: &str, value: &str) -> Self {
        self.query.push((key.to_owned(), value.to_owned()));
        self
    }

    /// Sets a JSON body.
    #[must_use]
    pub fn json(mut self, body: Value) -> Self {
        self.body = Some(body);
        self
    }

    /// Sets who is asking; defaults to [`Priority::Background`].
    #[must_use]
    pub fn priority(mut self, priority: Priority) -> Self {
        self.priority = priority;
        self
    }

    /// States what a background request asks for, which decides the quota
    /// pause it obeys and starts.
    #[must_use]
    pub fn kind(mut self, kind: RequestKind) -> Self {
        self.kind = Some(kind);
        self
    }
}

/// A successful response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiResponse {
    /// HTTP status code (`2xx`).
    pub status: u16,
    /// Raw body; empty for `204`.
    pub body: Vec<u8>,
}

/// The rate-limited, self-refreshing Spotify HTTP client.
pub struct SpotifyHttp {
    http: Client,
    base_url: Url,
    limiter: RateLimiter,
    tokens: Arc<dyn AccessTokenProvider>,
    retry: RetryPolicy,
    saved: Option<SavedPauses>,
}

impl std::fmt::Debug for SpotifyHttp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SpotifyHttp")
            .field("base_url", &self.base_url.as_str())
            .finish_non_exhaustive()
    }
}

impl SpotifyHttp {
    /// Builds a client.
    pub fn new(
        tokens: Arc<dyn AccessTokenProvider>,
        config: ClientConfig,
    ) -> Result<Self, HttpError> {
        let limiter = RateLimiter::new(config.limiter)
            .map_err(|error| HttpError::InvalidRequest(error.to_string()))?;
        let http = Client::builder()
            .timeout(config.request_timeout)
            .connect_timeout(Duration::from_secs(5))
            // The API never redirects; refusing keeps the bearer token on
            // the configured host.
            .redirect(Policy::none())
            .build()
            .map_err(|error| HttpError::InvalidRequest(error.without_url().to_string()))?;
        let mut base_url = config.base_url;
        if !base_url.path().ends_with('/') {
            let path = format!("{}/", base_url.path());
            base_url.set_path(&path);
        }
        Ok(Self {
            http,
            base_url,
            limiter,
            tokens,
            retry: config.retry,
            saved: None,
        })
    }

    /// Keeps the quota pauses in `repo`, so that closing the app does not end
    /// them. They count against the Client ID in `ids` at the time, by the
    /// time of `clock`: after a change of ID, neither a pause nor a wait of the
    /// old one holds anything. Without this a pause lasts as long as the
    /// client.
    #[must_use]
    pub fn with_saved_pauses(
        mut self,
        repo: Arc<dyn QuotaPauseRepo>,
        clock: Arc<dyn Clock>,
        ids: ClientIds,
    ) -> Self {
        self.saved = Some(SavedPauses::new(repo, clock, ids));
        self
    }

    /// Sends a request and decodes the JSON body of the answer.
    pub async fn get_json<T: DeserializeOwned>(&self, request: ApiRequest) -> Result<T, HttpError> {
        let response = self.send(request).await?;
        serde_json::from_slice(&response.body)
            .map_err(|error| HttpError::Decode(redact::secrets(&error.to_string())))
    }

    /// Sends a request through the limiter and retry policy.
    pub async fn send(&self, request: ApiRequest) -> Result<ApiResponse, HttpError> {
        let url = self.resolve(&request)?;
        // Also for a press: a wait of another Client ID must not hold it.
        let began = self
            .saved
            .as_ref()
            .and_then(|saved| saved.owner(&self.limiter));
        // Presses and player reads read no pause, so they wait for none.
        if request.priority == Priority::Background
            && let Some(saved) = &self.saved
        {
            saved.load_into(&self.limiter, MAX_RETRY_AFTER).await;
        }
        let mut token = self.tokens.access_token().await?;
        let mut retries = 0_u32;
        let mut refreshed = false;

        loop {
            self.acquire(request.priority, request.kind).await?;
            let response = match self.transmit(&request, &url, &token).await {
                Ok(response) => response,
                Err(error) => {
                    self.back_off(&mut retries, error).await?;
                    continue;
                }
            };

            debug!(status = response.status, "spotify response");
            if (200..300).contains(&response.status) {
                return Ok(response.into_success());
            }
            if response.status == 401 {
                if refreshed {
                    warn!("Spotify did not accept the refreshed login");
                    return Err(HttpError::Unauthorized);
                }
                refreshed = true;
                info!("Spotify did not accept the login; refreshing it");
                token = self.tokens.refresh().await?;
                continue;
            }

            match classify(response.status, response.retry_after, &response.body) {
                Failure::Quota(wait) => {
                    self.pause(&request, &began, wait).await;
                    return Err(HttpError::QuotaExceeded { retry_after: wait });
                }
                Failure::RateLimited(retry_after) => {
                    let wait = retry_after.unwrap_or(DEFAULT_RETRY_AFTER);
                    let blocked = wait + self.jitter();
                    let held = self.under(&began, |limiter| {
                        limiter.block_for(request.priority, blocked);
                    });
                    // A refusal of the old Client ID holds nothing, so it is
                    // not repeated either.
                    if !held {
                        return Err(HttpError::RateLimited { retry_after });
                    }
                    // A press and a player read are never repeated here: the
                    // listener presses again and the driver plans its reads.
                    if request.priority != Priority::Background
                        || wait > self.retry.max_wait
                        || retries >= self.retry.max_retries
                    {
                        refused_for(request.priority, wait);
                        return Err(HttpError::RateLimited { retry_after });
                    }
                    retries += 1;
                    warn!(
                        wait_ms = millis(wait),
                        retries, "Spotify rate limit; waiting"
                    );
                }
                Failure::Server(status) => {
                    self.back_off(&mut retries, HttpError::Server { status })
                        .await?;
                }
                Failure::Terminal(error) => return Err(error),
            }
        }
    }

    /// Joins the request path to the base URL, refusing anything that would
    /// leave the API host (the bearer token must never travel elsewhere).
    fn resolve(&self, request: &ApiRequest) -> Result<Url, HttpError> {
        let mut url = self
            .base_url
            .join(request.path.trim_start_matches('/'))
            .map_err(|error| HttpError::InvalidRequest(error.to_string()))?;
        if url.origin() != self.base_url.origin() {
            return Err(HttpError::InvalidRequest(
                "request path must be relative to the API base".to_owned(),
            ));
        }
        if !request.query.is_empty() {
            url.query_pairs_mut().extend_pairs(&request.query);
        }
        Ok(url)
    }

    async fn acquire(
        &self,
        priority: Priority,
        kind: Option<RequestKind>,
    ) -> Result<(), HttpError> {
        self.limiter
            .acquire(priority, kind, self.retry.max_wait)
            .await
            .map_err(|refusal| match refusal {
                Refusal::BackgroundSuspended => HttpError::QuotaExceeded { retry_after: None },
                Refusal::WouldWait(wait) => HttpError::RateLimited {
                    retry_after: Some(wait),
                },
            })
    }

    /// Starts the quota pause of a refused background request. A refusal of
    /// the listener's own action or of a player read pauses nothing here: it
    /// must not silence the shelf or the history.
    async fn pause(&self, request: &ApiRequest, began: &Owner, wait: Option<Duration>) {
        if request.priority != Priority::Background {
            warn!(wait_ms = wait.map(millis), "Spotify quota exceeded");
            return;
        }
        let pause = wait.unwrap_or(DEFAULT_QUOTA_PAUSE);
        if !self.under(began, |limiter| limiter.suspend(request.kind, pause)) {
            warn!(wait_ms = wait.map(millis), "Spotify quota exceeded");
            return;
        }
        warn!(
            wait_ms = millis(pause),
            "Spotify quota exceeded; pausing that kind of request"
        );
        // A request that states no kind pauses in memory only.
        if let (Some(kind), Some(saved)) = (request.kind, &self.saved) {
            saved.save(began, kind, &self.limiter).await;
        }
    }

    /// Runs `apply` on the limiter unless the Client ID changed since a
    /// request began under `began`. Says whether it ran.
    fn under(&self, began: &Owner, apply: impl FnOnce(&RateLimiter)) -> bool {
        if let Some(saved) = &self.saved {
            saved.under(began, &self.limiter, apply).is_some()
        } else {
            apply(&self.limiter);
            true
        }
    }

    /// Sleeps for the next backoff step, or returns `error` once the retry
    /// budget is spent.
    async fn back_off(&self, retries: &mut u32, error: HttpError) -> Result<(), HttpError> {
        if *retries >= self.retry.max_retries {
            warn!(
                code = error.code(),
                status = error.status(),
                retries = *retries,
                "Spotify call failed after every retry"
            );
            return Err(error);
        }
        let delay = self
            .retry
            .backoff_base
            .saturating_mul(1_u32 << (*retries).min(6))
            + self.jitter();
        *retries += 1;
        debug!(
            code = error.code(),
            status = error.status(),
            wait_ms = millis(delay),
            retries = *retries,
            "retrying Spotify call"
        );
        sleep(delay).await;
        Ok(())
    }

    fn jitter(&self) -> Duration {
        self.retry.backoff_base.mul_f64(fastrand::f64())
    }

    /// One HTTP exchange. Only transport failures are errors here.
    async fn transmit(
        &self,
        request: &ApiRequest,
        url: &Url,
        token: &AccessToken,
    ) -> Result<RawResponse, HttpError> {
        let mut builder = self
            .http
            .request(request.method.clone(), url.clone())
            .bearer_auth(token.expose());
        if let Some(body) = &request.body {
            builder = builder.json(body);
        } else if request.method != Method::GET {
            // Spotify answers a body-less write without `Content-Length`
            // with `411 Length Required`.
            builder = builder.header(reqwest::header::CONTENT_LENGTH, 0);
        }
        let built: Request = builder
            .build()
            .map_err(|error| HttpError::InvalidRequest(error.without_url().to_string()))?;
        trace!(
            method = %request.method,
            headers = %redact::headers(built.headers()),
            "spotify request"
        );

        let network = |error: reqwest::Error| {
            HttpError::Network(redact::secrets(&error.without_url().to_string()))
        };
        let response = self.http.execute(built).await.map_err(network)?;
        let status = response.status().as_u16();
        let retry_after = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse::<u64>().ok())
            .map(|seconds| Duration::from_secs(seconds).min(MAX_RETRY_AFTER));
        let body = response.bytes().await.map_err(network)?.to_vec();
        Ok(RawResponse {
            status,
            retry_after,
            body,
        })
    }
}

struct RawResponse {
    status: u16,
    retry_after: Option<Duration>,
    body: Vec<u8>,
}

impl RawResponse {
    fn into_success(self) -> ApiResponse {
        ApiResponse {
            status: self.status,
            body: self.body,
        }
    }
}

/// Records a `429` that is not repeated here, and who waits it out: see
/// [`Priority`].
fn refused_for(refused: Priority, wait: Duration) {
    let wait_ms = millis(wait);
    if refused == Priority::Interactive {
        warn!(wait_ms, "Spotify rate limit; presses and reads wait");
    } else {
        warn!(wait_ms, "Spotify rate limit; reads wait");
    }
}

/// A wait as the log writes it, in whole milliseconds.
fn millis(wait: Duration) -> u64 {
    u64::try_from(wait.as_millis()).unwrap_or(u64::MAX)
}
