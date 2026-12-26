//! Developer smoke tool: one read-only look at the player.
//!
//! ```text
//! ELEPE_SPOTIFY_CLIENT_ID=<your client id> cargo run -p elepe-spotify --example player
//! ```
//!
//! It shows what Spotify reports for a player, for example one that was paused
//! and left alone. It restores the development login (`elepe-dev`) stored by
//! the `login` example (it never opens a browser), reads the player once and
//! prints only whether it plays, whether it has an item and the progress in
//! milliseconds, where a progress Spotify left out reads as 0. No names, URIs
//! or tokens. It changes nothing on the player and reads no device list.
//!
//! The read is one `GET /me/player`, never retried. Besides it, the login is
//! renewed when that is due; a `401` renews it and sends the read once more.

use std::process::ExitCode;
use std::sync::Arc;

use elepe_core::ports::{PlaybackPort, PlaybackSnapshot, SessionStatus};
use elepe_spotify::auth::{
    AuthConfig, BrowserError, BrowserOpener, ClientIds, KeyringTokenStore, Login, SpotifyAuth,
    TokenStore,
};
use elepe_spotify::http::{ClientConfig, RetryPolicy, SpotifyHttp};
use elepe_spotify::playback::SpotifyPlayback;
use url::Url;

/// Refuses to open anything: this tool must never start a login.
struct NoBrowser;

impl BrowserOpener for NoBrowser {
    fn open(&self, _url: &Url) -> Result<(), BrowserError> {
        Err(BrowserError::new("this tool never opens a browser"))
    }
}

type Failure = Box<dyn std::error::Error>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}

fn yes_no(yes: bool) -> &'static str {
    if yes { "yes" } else { "no" }
}

/// What the tool prints: nothing that names the music.
fn describe(player: Option<&PlaybackSnapshot>) -> String {
    player.map_or_else(
        || "no player".to_owned(),
        |player| {
            format!(
                "playing: {}, item: {}, progress: {} ms",
                yes_no(player.is_playing),
                yes_no(player.track_uri.is_some()),
                player.progress_ms
            )
        },
    )
}

async fn run() -> Result<(), Failure> {
    let store: Arc<dyn TokenStore> = Arc::new(KeyringTokenStore::for_login(Login::Development)?);
    let (config, client_id) = AuthConfig::from_env();
    let auth = Arc::new(SpotifyAuth::new(
        config,
        ClientIds::new(client_id),
        store,
        Arc::new(NoBrowser),
    )?);
    if !matches!(auth.status().await, Ok(SessionStatus::LoggedIn)) {
        return Err("no usable stored session: run the `login` example first".into());
    }
    // A retry would be a second read.
    let config = ClientConfig {
        retry: RetryPolicy {
            max_retries: 0,
            ..RetryPolicy::default()
        },
        ..ClientConfig::default()
    };
    let playback = SpotifyPlayback::new(Arc::new(SpotifyHttp::new(auth, config)?));

    // Only the kind of a failure: its message is not needed here.
    let player = playback
        .state()
        .await
        .map_err(|error| format!("{:?}", error.kind))?;
    println!("{}", describe(player.as_ref()));
    Ok(())
}
