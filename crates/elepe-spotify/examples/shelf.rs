//! Developer smoke tool: a read-only look at your real saved albums.
//!
//! ```text
//! ELEPE_SPOTIFY_CLIENT_ID=<your client id> cargo run -p elepe-spotify --example shelf
//! ```
//!
//! It restores the development login (`elepe-dev`) stored by the `login`
//! example (it never opens a browser), reads every page of `GET /me/albums` through the rate-limited
//! client and prints how many albums there are plus the side layout of the
//! first few, whose tracks it reads one album at a time, as the app does when
//! an album is used. Only counts and durations are printed: no titles, artists
//! or other personal data.

use std::process::ExitCode;
use std::sync::Arc;

use elepe_core::model::Track;
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{LibraryPort, SessionStatus};
use elepe_spotify::auth::{
    AuthConfig, BrowserError, BrowserOpener, ClientIds, KeyringTokenStore, Login, SpotifyAuth,
    TokenStore,
};
use elepe_spotify::http::{ClientConfig, SpotifyHttp};
use elepe_spotify::library::SpotifyLibrary;
use url::Url;

/// How many albums get their side layout printed.
const SAMPLE: usize = 3;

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

fn minutes(ms: u64) -> f64 {
    // Display only: precision loss is irrelevant at this scale.
    #[allow(clippy::cast_precision_loss)]
    let ms = ms as f64;
    ms / 60_000.0
}

fn total_ms(tracks: &[Track]) -> u64 {
    tracks
        .iter()
        .map(|track| u64::from(track.duration_ms))
        .sum()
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
    let library = SpotifyLibrary::new(Arc::new(SpotifyHttp::new(auth, ClientConfig::default())?));

    let mut albums = Vec::new();
    let mut cursor = None;
    loop {
        let page = library.saved_albums(cursor).await?;
        albums.extend(page.items);
        cursor = page.next_cursor;
        if cursor.is_none() {
            break;
        }
    }
    println!("{} saved albums", albums.len());

    let policy = PackingPolicy::default();
    for (n, album) in albums.iter().take(SAMPLE).enumerate() {
        let tracks = library.album_tracks(&album.details.id).await?;
        let plan = pack(&tracks, policy);
        let sides: Vec<String> = plan
            .sides
            .iter()
            .map(|side| {
                if side.blank {
                    format!("{}: blank", side.label)
                } else {
                    format!(
                        "{}: {} tracks, {:.1} min",
                        side.label,
                        side.tracks.len(),
                        minutes(side.duration_ms)
                    )
                }
            })
            .collect();
        println!(
            "album {}: {} tracks, {:.1} min -> {}",
            n + 1,
            tracks.len(),
            minutes(total_ms(&tracks)),
            sides.join(" | ")
        );
    }
    Ok(())
}
