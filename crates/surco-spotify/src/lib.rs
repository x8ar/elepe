//! Spotify Web API adapter for Surco.
//!
//! This crate is an outer ring of the hexagon: it talks to Spotify so that
//! `surco-core` never has to. Tokens live here and nowhere else.
//!
//! - [`http`]: the single, rate-limited HTTP client every Spotify call goes
//!   through (token bucket, `Retry-After`, 401 refresh, quota detection, log
//!   redaction).
//!
//! Authentication, library and playback adapters arrive in later slices and
//! build on [`http::SpotifyHttp`].

pub mod http;
