//! Spotify Web API adapter for Elepé.
//!
//! This crate is an outer ring of the hexagon: it talks to Spotify so that
//! `elepe-core` never has to. Tokens live here and nowhere else.
//!
//! - [`auth`]: Authorization Code with PKCE through a one-shot loopback
//!   redirect, refresh-token storage in the OS credential store, and the
//!   [`http::AccessTokenProvider`] the client uses.
//! - [`http`]: the single, rate-limited HTTP client every Spotify call goes
//!   through (token bucket, `Retry-After`, 401 refresh, quota detection, log
//!   redaction).
//! - [`library`]: the user's saved albums, as the [`LibraryPort`](elepe_core::ports::LibraryPort).
//!
//! - [`playback`]: Spotify Connect remote control, as the
//!   [`PlaybackPort`](elepe_core::ports::PlaybackPort).
//!
//! - [`history`]: the last 50 plays, as the
//!   [`RecentPlaysPort`](elepe_core::ports::RecentPlaysPort).
//!
//! - [`profile`]: the signed-in account name.

pub mod auth;
pub mod history;
pub mod http;
pub mod library;
pub mod playback;
pub mod profile;
