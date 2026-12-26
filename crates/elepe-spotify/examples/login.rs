//! Developer smoke tool: a real Spotify PKCE login from the terminal.
//!
//! ```text
//! ELEPE_SPOTIFY_CLIENT_ID=<your client id> cargo run -p elepe-spotify --example login
//! cargo run -p elepe-spotify --example login -- --logout
//! ```
//!
//! It opens your browser, waits for the loopback redirect on
//! `http://127.0.0.1:8898/callback` (register that URI in the Spotify
//! dashboard, or set `ELEPE_SPOTIFY_REDIRECT_PORT`), stores the refresh token
//! in the OS credential store and reads your profile with the rate-limited
//! client. Only non-secret facts are printed: the display name and how long
//! the access token stays valid.
//!
//! It uses the development login (`elepe-dev`), so logging in or out here
//! leaves the released app's login as it is.

use std::process::ExitCode;
use std::sync::Arc;

use elepe_core::ports::SessionStatus;
use elepe_spotify::auth::{
    AuthConfig, AuthError, BrowserError, BrowserOpener, CLIENT_ID_VAR, ClientIds,
    KeyringTokenStore, Login, SpotifyAuth, TokenStore,
};
use elepe_spotify::http::{ApiRequest, ClientConfig, SpotifyHttp};
use serde::Deserialize;
use url::Url;

/// Opens URLs with the platform default browser.
struct SystemBrowser;

impl BrowserOpener for SystemBrowser {
    fn open(&self, url: &Url) -> Result<(), BrowserError> {
        open::that(url.as_str()).map_err(|e| BrowserError::new(e.to_string()))
    }
}

/// The only profile field this tool reads.
#[derive(Deserialize)]
struct Profile {
    display_name: Option<String>,
}

type Failure = Box<dyn std::error::Error>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    match run(std::env::args().skip(1).collect()).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run(args: Vec<String>) -> Result<(), Failure> {
    let logout = match args.as_slice() {
        [] => false,
        [flag] if flag == "--logout" => true,
        _ => return Err("usage: login [--logout]".into()),
    };

    let (config, client_id) = AuthConfig::from_env();
    if !logout && client_id.is_none() {
        return Err(format!("{}: set {CLIENT_ID_VAR}", AuthError::MissingClientId).into());
    }
    let store: Arc<dyn TokenStore> = Arc::new(KeyringTokenStore::for_login(Login::Development)?);
    let auth = Arc::new(SpotifyAuth::new(
        config,
        ClientIds::new(client_id),
        store,
        Arc::new(SystemBrowser),
    )?);

    if logout {
        auth.logout().await?;
        println!("logged out: the stored credential was removed");
        return Ok(());
    }

    // A failing refresh also lands in the `else` branch: logging in again is
    // the right answer to a session that cannot be restored.
    if let Ok(SessionStatus::LoggedIn) = auth.status().await {
        println!("session found: already logged in");
    } else {
        println!("opening your browser to log in to Spotify...");
        auth.login().await?;
    }

    let http = SpotifyHttp::new(auth.clone(), ClientConfig::default())?;
    let profile: Profile = http.get_json(ApiRequest::get("me")).await?;
    match profile.display_name.as_deref().filter(|n| !n.is_empty()) {
        Some(name) => println!("logged in as {name}"),
        None => println!("logged in"),
    }
    if let Some(left) = auth.session_expires_in() {
        println!("access token valid for another {} s", left.as_secs());
    }
    Ok(())
}
