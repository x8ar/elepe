//! The rate-limited Spotify Web API client.
//!
//! [`SpotifyHttp`] is the one place that talks HTTP to Spotify. Adapters for
//! the library, playback and history ports are thin layers on top of it.
//! Authentication is injected through [`AccessTokenProvider`], so this
//! module never learns how tokens are obtained.

mod api_error;
mod client;
mod error;
mod limiter;
pub mod redact;
mod saved_pauses;
mod token;

pub use client::{ApiRequest, ApiResponse, ClientConfig, RetryPolicy, SpotifyHttp};
pub use error::HttpError;
pub use limiter::{InvalidLimiterConfig, LimiterConfig, Priority, RateLimiter, Refusal};
pub use token::{AccessToken, AccessTokenProvider, TokenError};
