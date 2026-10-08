//! Spotify Web API adapter for Surco.
//!
//! This crate is an outer ring of the hexagon: it talks to Spotify so that
//! `surco-core` never has to. Tokens live here and nowhere else.
//!
//! - [`auth`]: Authorization Code with PKCE through a one-shot loopback
//!   redirect, refresh-token storage in the OS credential store, and the
//!   [`http::AccessTokenProvider`] the client uses.
//! - [`http`]: the single, rate-limited HTTP client every Spotify call goes
//!   through (token bucket, `Retry-After`, 401 refresh, quota detection, log
//!   redaction).
//! - [`library`]: the user's saved albums, as the [`LibraryPort`](surco_core::ports::LibraryPort).
//!
//! The playback and history adapters arrive in later slices and build on
//! [`http::SpotifyHttp`].

pub mod auth;
pub mod http;
pub mod library;
