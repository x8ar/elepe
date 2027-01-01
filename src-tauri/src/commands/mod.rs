//! The IPC surface: every function the webview may invoke.
//!
//! Commands return DTOs that are plain, serializable projections. A DTO never
//! has a field that could carry a token, an authorization code, a PKCE
//! verifier or a raw provider response; each module proves it with a
//! serialization test.

pub mod auth;
pub mod elepe_pages;
pub mod error;
pub mod history;
pub mod listener_data;
pub mod log;
pub mod preferences;
pub mod release_page;
pub mod screen;
pub mod shelf;
pub mod spotify_pages;
pub mod turntable;
pub mod update;
pub mod volume;
