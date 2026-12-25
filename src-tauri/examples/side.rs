//! Developer tool for task 4.8: what does Spotify do after a side's last track?
//!
//! **This plays real audio on your Spotify desktop app.** It needs the app
//! open (idle is fine), a Premium account and a stored development login,
//! `elepe-dev` (run the `login` example of `elepe-spotify` first).
//!
//! ```text
//! cargo run -p elepe --example side -- <ALBUM> [--side A] [--driver [--from-track N]] [--play]
//! ```
//!
//! - `<ALBUM>`: 1-based position in your saved albums. Only counts, durations
//!   and indices are printed, never names or URIs.
//! - Without `--play` it only prints the side layout and what it would do.
//! - **Probe** (default): plays the last 20 seconds of the side's last track
//!   straight through the playback adapter, **never pausing**, and samples the
//!   player every second for a minute. It answers the open question: does
//!   Spotify carry on past the `uris` list, and how?
//! - **Driver** (`--driver`): plays the side through the real turntable
//!   driver, optionally starting at track N of the side (1-based, so a
//!   listener can skip to the last track), and logs every pause the driver
//!   sends and when the runout is detected. It then watches the player for 20
//!   seconds to check that nothing plays after the runout, says whether the
//!   player stopped by itself or was paused, and makes one read-only
//!   recently-played request to say whether the side's last track is listed.
//!
//! In both modes the player is paused before the tool exits.

use std::process::ExitCode;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use elepe_core::model::{Album, SidePlan, UtcMillis};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::{
    Clock, LibraryPort, PlayRecord, PlaybackPort, PlaybackSnapshot, PortResult, RecentPlaysPort,
    SavedAlbum, SessionStatus,
};
use elepe_core::turntable::{Command, Fault, State};
use elepe_lib::runtime::{Event, EventSink, RuntimeClock, driver};
use elepe_spotify::auth::{
    AuthConfig, BrowserError, BrowserOpener, ClientIds, KeyringTokenStore, Login, SpotifyAuth,
    TokenStore,
};
use elepe_spotify::history::SpotifyRecentPlays;
use elepe_spotify::http::{ClientConfig, SpotifyHttp};
use elepe_spotify::library::SpotifyLibrary;
use elepe_spotify::playback::SpotifyPlayback;
use tokio::time::sleep;
use url::Url;

/// How much of the last track the probe plays.
const PROBE_LEAD: Duration = Duration::from_secs(20);
/// How long the probe watches the player.
const PROBE_WINDOW: Duration = Duration::from_secs(60);
/// How long the probe keeps watching after its first finding.
const PROBE_AFTERMATH: Duration = Duration::from_secs(8);
/// How long the driver mode watches after the runout.
const WATCH_AFTER_RUNOUT: Duration = Duration::from_secs(20);
/// Sampling period of the raw observations.
const SAMPLE_EVERY: Duration = Duration::from_secs(1);
/// How long past the expected end the driver mode waits for the runout.
const RUNOUT_GRACE: Duration = Duration::from_secs(120);

const USAGE: &str = "usage: side <ALBUM> [--side A] [--driver [--from-track N]] [--play]\n  \
     <ALBUM> is the 1-based position in your saved albums; without --play nothing is played";

type Failure = Box<dyn std::error::Error>;

/// What to do.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Args {
    album: usize,
    side: char,
    driver: bool,
    from_track: Option<usize>,
    play: bool,
}

fn positive(value: Option<&String>, name: &str) -> Result<usize, String> {
    value
        .and_then(|raw| raw.parse().ok())
        .filter(|n| *n > 0)
        .ok_or_else(|| format!("{name} must be a positive number"))
}

fn letter(value: Option<&String>) -> Result<char, String> {
    let mut chars = value.map_or("", String::as_str).chars();
    match (chars.next(), chars.next()) {
        (Some(c), None) if c.is_ascii_alphabetic() => Ok(c.to_ascii_uppercase()),
        _ => Err("side must be a single letter".to_owned()),
    }
}

fn parse_args(args: &[String]) -> Result<Args, String> {
    let mut parsed = Args {
        album: 0,
        side: 'A',
        driver: false,
        from_track: None,
        play: false,
    };
    let mut remaining = args.iter();
    while let Some(arg) = remaining.next() {
        match arg.as_str() {
            "--play" => parsed.play = true,
            "--driver" => parsed.driver = true,
            "--side" => parsed.side = letter(remaining.next())?,
            "--from-track" => parsed.from_track = Some(positive(remaining.next(), "from-track")?),
            flag if flag.starts_with("--") => return Err(format!("unknown option {flag}")),
            _ => parsed.album = positive(Some(arg), "album")?,
        }
    }
    if parsed.album == 0 {
        return Err("missing album number".to_owned());
    }
    if parsed.from_track.is_some() && !parsed.driver {
        return Err("--from-track needs --driver".to_owned());
    }
    Ok(parsed)
}

/// One raw look at the player during the probe.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Sample {
    at: Duration,
    playing: bool,
    /// Index of the playing item within the side; `None` when it is not on
    /// the side (or there is no item).
    on_side: Option<usize>,
}

/// What the probe saw first.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Verdict {
    /// The player carried on with something that is not on the side.
    Continued { at: Duration },
    /// The player stopped by itself.
    Stopped { at: Duration },
    /// Neither happened within the window.
    Inconclusive,
}

fn verdict(samples: &[Sample]) -> Verdict {
    let mut was_playing = false;
    for sample in samples {
        if sample.playing && sample.on_side.is_none() {
            return Verdict::Continued { at: sample.at };
        }
        if !sample.playing && was_playing {
            return Verdict::Stopped { at: sample.at };
        }
        was_playing |= sample.playing;
    }
    Verdict::Inconclusive
}

/// How long after the drop the side's last track shows in recently-played, or
/// `None` when it is not listed. A play at or before the drop is an earlier
/// play of the same track and does not count.
fn listed_after_drop(
    plays: &[PlayRecord],
    track_uri: &str,
    dropped_at: UtcMillis,
) -> Option<Duration> {
    plays
        .iter()
        .filter(|play| play.track_uri == track_uri)
        .filter_map(|play| play.played_at.0.checked_sub(dropped_at.0))
        .filter_map(|ms| u64::try_from(ms).ok())
        .filter(|ms| *ms > 0)
        .map(Duration::from_millis)
        .min()
}

/// Refuses to open anything: this tool must never start a login.
struct NoBrowser;

impl BrowserOpener for NoBrowser {
    fn open(&self, _url: &Url) -> Result<(), BrowserError> {
        Err(BrowserError::new("this tool never opens a browser"))
    }
}

fn stamp(started: Instant) -> String {
    format!("[{:6.1}s]", started.elapsed().as_secs_f64())
}

fn minutes(ms: u64) -> f64 {
    // Display only: precision loss is irrelevant at this scale.
    #[allow(clippy::cast_precision_loss)]
    let ms = ms as f64;
    ms / 60_000.0
}

fn seconds(ms: u32) -> f64 {
    f64::from(ms) / 1_000.0
}

/// Where in the side an item is: its index, or `None` when it is not on it.
fn on_side(uris: &[String], snapshot: Option<&PlaybackSnapshot>) -> Option<usize> {
    let playing = snapshot?.track_uri.as_deref()?;
    uris.iter().position(|uri| uri == playing)
}

/// A snapshot as printed: indices and times, never URIs.
fn describe(snapshot: Option<&PlaybackSnapshot>, uris: &[String]) -> String {
    let Some(shot) = snapshot else {
        return "no active device".to_owned();
    };
    let item = match (&shot.track_uri, on_side(uris, snapshot)) {
        (_, Some(index)) => format!("side track {}", index + 1),
        (Some(_), None) => "an item that is NOT on the side".to_owned(),
        (None, None) => "no item".to_owned(),
    };
    format!(
        "playing={} item={item} progress={:.1}s",
        shot.is_playing,
        seconds(shot.progress_ms)
    )
}

/// Logs every call the driver makes to the player, with timing.
struct Logged {
    inner: Arc<SpotifyPlayback>,
    uris: Vec<String>,
    started: Instant,
    /// How many pauses the driver asked for.
    pauses: AtomicUsize,
}

#[async_trait]
impl PlaybackPort for Logged {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        println!(
            "{} -> play side track {} from {:.1}s",
            stamp(self.started),
            offset + 1,
            seconds(position_ms)
        );
        self.inner.play_side(uris, offset, position_ms).await
    }

    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        let index = self.uris.iter().position(|uri| uri == track_uri);
        let result = self.inner.prime(context_uri, track_uri, position_ms).await;
        let outcome = result.as_ref().map_err(|error| &error.kind);
        println!(
            "{} -> PRIME side track {} from {:.1}s: {outcome:?}",
            stamp(self.started),
            index.map_or_else(|| "?".to_owned(), |index| (index + 1).to_string()),
            seconds(position_ms)
        );
        result
    }

    async fn pause(&self) -> PortResult<()> {
        self.pauses.fetch_add(1, Ordering::Relaxed);
        let result = self.inner.pause().await;
        let outcome = result.as_ref().map_err(|error| &error.kind);
        println!("{} -> PAUSE requested: {outcome:?}", stamp(self.started));
        result
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        self.inner.set_volume(percent).await
    }

    async fn release(&self) -> PortResult<()> {
        let result = self.inner.release().await;
        println!(
            "{} -> player settings put back: {result:?}",
            stamp(self.started)
        );
        result
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        let result = self.inner.state().await;
        match &result {
            Ok(snapshot) => println!(
                "{} <- poll: {}",
                stamp(self.started),
                describe(snapshot.as_ref(), &self.uris)
            ),
            Err(error) => println!("{} <- poll failed: {:?}", stamp(self.started), error.kind),
        }
        result
    }
}

/// Prints what the driver reports, when it changes.
struct Printer {
    started: Instant,
    last: Mutex<Option<(&'static str, Option<Fault>)>>,
}

impl EventSink for Printer {
    fn emit(&self, event: Event) {
        let at = stamp(self.started);
        match event {
            Event::State(view) => {
                let key = (view.state.name(), view.fault);
                let mut last = self.last.lock().unwrap_or_else(PoisonError::into_inner);
                if *last != Some(key) {
                    println!("{at} state: {} (fault: {:?})", key.0, key.1);
                    *last = Some(key);
                }
            }
            Event::SideListened(listen) => println!(
                "{at} side {} listened: completed={} skipped={}",
                listen.side, listen.completed, listen.skipped
            ),
            Event::AlbumHeardInFull { .. } => println!("{at} the album was heard in full"),
            Event::RecordPutBack { .. } => println!("{at} the record went back in its sleeve"),
            Event::PauseFailed(fault) => println!("{at} the pause FAILED: {fault:?}"),
        }
    }
}

/// The album at `position` of the saved list, counting from 1, with the tracks
/// of its own read: the list may still show one the listener hid.
async fn saved_album(library: &SpotifyLibrary, position: usize) -> Result<Album, Failure> {
    let mut albums = saved_albums(library).await?;
    println!("{} saved albums", albums.len());
    if !(1..=albums.len()).contains(&position) {
        return Err("there is no album at that position".into());
    }
    let details = albums.swap_remove(position - 1).details;
    let tracks = library.album_tracks(&details.id).await?;
    Ok(Album {
        id: details.id,
        uri: details.uri,
        title: details.title,
        artists: details.artists,
        image_url: details.image_url,
        tracks,
    })
}

async fn saved_albums(library: &SpotifyLibrary) -> Result<Vec<SavedAlbum>, Failure> {
    let mut albums = Vec::new();
    let mut cursor = None;
    loop {
        let page = library.saved_albums(cursor).await?;
        albums.extend(page.items);
        cursor = page.next_cursor;
        if cursor.is_none() {
            return Ok(albums);
        }
    }
}

/// Plays the end of the side with no safety net and watches what Spotify does.
async fn probe(playback: &SpotifyPlayback, uris: &[String], last_ms: u32) -> Result<(), Failure> {
    let last = uris.len().checked_sub(1).ok_or("the side has no tracks")?;
    let lead = u32::try_from(PROBE_LEAD.as_millis()).unwrap_or(u32::MAX);
    let started = Instant::now();
    println!(
        "{} playing the last {}s of the side's last track; NOT pausing",
        stamp(started),
        PROBE_LEAD.as_secs()
    );
    playback
        .play_side(uris, last, last_ms.saturating_sub(lead))
        .await?;

    let mut samples = Vec::new();
    while started.elapsed() < PROBE_WINDOW {
        sleep(SAMPLE_EVERY).await;
        match playback.state().await {
            Ok(snapshot) => {
                println!(
                    "{} sample: {}",
                    stamp(started),
                    describe(snapshot.as_ref(), uris)
                );
                samples.push(Sample {
                    at: started.elapsed(),
                    playing: snapshot.as_ref().is_some_and(|s| s.is_playing),
                    on_side: on_side(uris, snapshot.as_ref()),
                });
            }
            Err(error) => println!("{} sample failed: {:?}", stamp(started), error.kind),
        }
        if let Verdict::Continued { at } | Verdict::Stopped { at } = verdict(&samples)
            && started.elapsed() >= at + PROBE_AFTERMATH
        {
            break;
        }
    }
    println!("{} pausing: {:?}", stamp(started), playback.pause().await);
    println!(
        "{} player settings put back: {:?}",
        stamp(started),
        playback.release().await
    );

    match verdict(&samples) {
        Verdict::Continued { at } => println!(
            "RESULT: Spotify CARRIED ON past the uris list (first off-side sample at +{:.1}s); \
             the runout pause is what stops it.",
            at.as_secs_f64()
        ),
        Verdict::Stopped { at } => println!(
            "RESULT: the player STOPPED by itself after the last track (at +{:.1}s); nothing leaked.",
            at.as_secs_f64()
        ),
        Verdict::Inconclusive => {
            println!(
                "RESULT: inconclusive: the player was still on the side when the window closed."
            );
        }
    }
    Ok(())
}

/// Says whether the side's last track made it into recently-played: yes with
/// how long after the drop, or no. Read-only; never prints names or URIs.
async fn report_listing(
    recent: &SpotifyRecentPlays,
    last_track: &str,
    dropped_at: UtcMillis,
    started: Instant,
) {
    match recent.recently_played(Some(dropped_at)).await {
        Ok(plays) => match listed_after_drop(&plays, last_track, dropped_at) {
            Some(after) => println!(
                "{} recently played: the side's last track IS listed ({:.1}s after the drop)",
                stamp(started),
                after.as_secs_f64()
            ),
            None => println!(
                "{} recently played: the side's last track is NOT listed (Spotify can list a \
                 play late: check again in about 30 s before calling it a failure)",
                stamp(started)
            ),
        },
        Err(error) => println!(
            "{} recently played failed: {:?}",
            stamp(started),
            error.kind
        ),
    }
}

/// Watches the player after the runout and says whether anything played.
async fn watch_after_runout(
    playback: &SpotifyPlayback,
    uris: &[String],
    started: Instant,
) -> Result<(), Failure> {
    let mut leaked = false;
    let watching = Instant::now();
    while watching.elapsed() < WATCH_AFTER_RUNOUT {
        sleep(2 * SAMPLE_EVERY).await;
        let snapshot = playback.state().await?;
        println!(
            "{} watch: {}",
            stamp(started),
            describe(snapshot.as_ref(), uris)
        );
        leaked |= snapshot.is_some_and(|s| s.is_playing);
    }
    println!(
        "RESULT: {}",
        if leaked {
            "audio was playing after the runout: LEAK"
        } else {
            "nothing played after the runout"
        }
    );
    Ok(())
}

/// Plays the side through the real driver and checks the runout.
async fn through_the_driver(
    playback: Arc<SpotifyPlayback>,
    recent: &SpotifyRecentPlays,
    album: &Album,
    plan: SidePlan,
    side_index: usize,
    from_track: Option<usize>,
) -> Result<(), Failure> {
    let side = plan.sides.get(side_index).ok_or("no such side")?;
    let tracks = &album.tracks[side.tracks.clone()];
    let uris: Vec<String> = tracks.iter().map(|track| track.uri.clone()).collect();
    let first = from_track.map_or(0, |n| n - 1);
    let remaining_ms: u64 = tracks
        .iter()
        .skip(first)
        .map(|track| u64::from(track.duration_ms))
        .sum();
    let deadline = Duration::from_millis(remaining_ms) + RUNOUT_GRACE;

    let started = Instant::now();
    let logged = Arc::new(Logged {
        inner: playback.clone(),
        uris: uris.clone(),
        started,
        pauses: AtomicUsize::new(0),
    });
    let printer = Arc::new(Printer {
        started,
        last: Mutex::new(None),
    });
    let clock = Arc::new(RuntimeClock::new());
    let (handle, task) = driver(logged.clone(), clock.clone(), printer);
    tokio::spawn(task.run());

    handle
        .command(Command::Load {
            album: album.clone(),
            plan,
        })
        .await?;
    handle.command(Command::SelectSide(side_index)).await?;
    println!(
        "{} dropping the needle ({:.1} min to play)",
        stamp(started),
        minutes(remaining_ms)
    );
    handle
        .command(Command::DropNeedle {
            track: from_track.map(|n| n - 1),
        })
        .await?;
    let dropped = Instant::now();
    let dropped_at = clock.now_utc();

    let outcome = loop {
        sleep(SAMPLE_EVERY).await;
        let view = handle.view().await?;
        match view.state {
            State::Runout { .. } => break Ok(dropped.elapsed()),
            State::Playing { .. } => {}
            other => {
                break Err(format!(
                    "stopped in state {} (fault: {:?})",
                    other.name(),
                    view.fault
                ));
            }
        }
        if started.elapsed() > deadline {
            break Err("gave up waiting for the runout".to_owned());
        }
    };

    if let Ok(reached) = &outcome {
        // The sampler looks once a second, so this is only good to about that.
        println!(
            "{} RUNOUT reached {:+.1}s from the expected end; watching the player",
            stamp(started),
            reached.as_secs_f64() - Duration::from_millis(remaining_ms).as_secs_f64()
        );
        watch_after_runout(&playback, &uris, started).await?;
        match logged.pauses.load(Ordering::Relaxed) {
            0 => println!("RESULT: the player stopped by itself; the driver sent no pause."),
            sent => println!(
                "RESULT: the driver paused the player {sent} time(s): it did not stop by itself."
            ),
        }
        if let Some(last) = uris.last() {
            report_listing(recent, last, dropped_at, started).await;
        }
    }
    // Whatever happened, leave the player quiet.
    println!(
        "{} final pause: {:?}",
        stamp(started),
        playback.pause().await
    );
    println!(
        "{} player settings put back: {:?}",
        stamp(started),
        playback.release().await
    );
    outcome.map(|_| ()).map_err(Into::into)
}

/// Prints how an album is pressed: counts and durations only.
fn print_layout(index: usize, album: &Album) -> SidePlan {
    let plan = pack(&album.tracks, PackingPolicy::default());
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
        "album {index}: {} tracks, {:.1} min -> {}",
        album.tracks.len(),
        minutes(album.total_duration_ms()),
        sides.join(" | ")
    );
    plan
}

async fn run(args: Args) -> Result<(), Failure> {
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
    let http = Arc::new(SpotifyHttp::new(auth, ClientConfig::default())?);
    let album = &saved_album(&SpotifyLibrary::new(http.clone()), args.album).await?;
    let plan = print_layout(args.album, album);

    let side_index = usize::try_from(u32::from(args.side) - u32::from('A'))?;
    let side = plan
        .sides
        .get(side_index)
        .ok_or("this record has no such side")?;
    if side.blank {
        return Err("that side is blank".into());
    }
    let tracks = &album.tracks[side.tracks.clone()];
    let uris: Vec<String> = tracks.iter().map(|track| track.uri.clone()).collect();
    let last_ms = tracks.last().map_or(0, |track| track.duration_ms);
    if args.from_track.is_some_and(|n| n > uris.len()) {
        return Err("--from-track is beyond the side's last track".into());
    }

    let what = if args.driver {
        "play the side through the driver"
    } else {
        "play the end of the side without any pause"
    };
    if !args.play {
        println!(
            "dry run: would {what} (side {}); pass --play to do it",
            args.side
        );
        return Ok(());
    }
    println!("playing for real: {what}. The Spotify desktop app must be open.");
    let playback = Arc::new(SpotifyPlayback::new(http.clone()));
    if args.driver {
        let recent = SpotifyRecentPlays::new(http);
        through_the_driver(playback, &recent, album, plan, side_index, args.from_track).await
    } else {
        probe(&playback, &uris, last_ms).await
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    let args = match parse_args(&raw) {
        Ok(args) => args,
        Err(message) => {
            eprintln!("error: {message}\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match run(args).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use elepe_core::ports::{DeviceVolume, PlaySource};

    use super::*;

    fn args(raw: &[&str]) -> Result<Args, String> {
        parse_args(&raw.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>())
    }

    fn secs(n: u64) -> Duration {
        Duration::from_secs(n)
    }

    fn sample(at: u64, playing: bool, on_side: Option<usize>) -> Sample {
        Sample {
            at: secs(at),
            playing,
            on_side,
        }
    }

    #[test]
    fn the_defaults_are_side_a_probe_and_a_dry_run() {
        assert_eq!(
            args(&["3"]),
            Ok(Args {
                album: 3,
                side: 'A',
                driver: false,
                from_track: None,
                play: false,
            })
        );
    }

    #[test]
    fn every_option_can_be_given_in_any_order() {
        assert_eq!(
            args(&[
                "--play",
                "--side",
                "b",
                "12",
                "--driver",
                "--from-track",
                "4"
            ]),
            Ok(Args {
                album: 12,
                side: 'B',
                driver: true,
                from_track: Some(4),
                play: true,
            })
        );
    }

    #[test]
    fn bad_input_is_explained() {
        let cases: [(&[&str], &str); 6] = [
            (&[], "album"),
            (&["0"], "album"),
            (&["1", "--side", "AB"], "side"),
            (&["1", "--from-track", "2"], "--driver"),
            (&["1", "--driver", "--from-track", "0"], "from-track"),
            (&["1", "--loud"], "--loud"),
        ];
        for (raw, needle) in cases {
            let error = args(raw).expect_err("these arguments are invalid");
            assert!(error.contains(needle), "{raw:?} -> {error}");
        }
    }

    #[test]
    fn carrying_on_with_something_else_is_a_leak() {
        let samples = [
            sample(1, true, Some(2)),
            sample(20, true, Some(2)),
            sample(22, true, None),
            sample(23, true, None),
        ];

        assert_eq!(verdict(&samples), Verdict::Continued { at: secs(22) });
    }

    #[test]
    fn stopping_by_itself_is_not_a_leak() {
        let samples = [
            sample(1, true, Some(2)),
            sample(21, false, Some(2)),
            sample(22, false, Some(2)),
        ];

        assert_eq!(verdict(&samples), Verdict::Stopped { at: secs(21) });
    }

    #[test]
    fn whichever_happens_first_decides() {
        let stopped_then_resumed = [
            sample(1, true, Some(2)),
            sample(21, false, Some(2)),
            sample(30, true, None),
        ];
        let leaked_then_stopped = [
            sample(1, true, Some(2)),
            sample(22, true, None),
            sample(40, false, None),
        ];

        assert_eq!(
            verdict(&stopped_then_resumed),
            Verdict::Stopped { at: secs(21) }
        );
        assert_eq!(
            verdict(&leaked_then_stopped),
            Verdict::Continued { at: secs(22) }
        );
    }

    #[test]
    fn a_player_that_never_leaves_the_side_proves_nothing() {
        let samples = [sample(1, true, Some(2)), sample(2, true, Some(2))];

        assert_eq!(verdict(&samples), Verdict::Inconclusive);
        assert_eq!(verdict(&[]), Verdict::Inconclusive);
    }

    #[test]
    fn a_player_that_was_never_playing_is_not_reported_as_stopped() {
        let samples = [sample(1, false, Some(2)), sample(2, false, Some(2))];

        assert_eq!(verdict(&samples), Verdict::Inconclusive);
    }

    fn played(track: &str, played_at: i64) -> PlayRecord {
        PlayRecord {
            track_uri: track.to_owned(),
            title: String::new(),
            artists: Vec::new(),
            played_at: UtcMillis(played_at),
            context_uri: None,
            source: PlaySource::RecentlyPlayed,
        }
    }

    #[test]
    fn the_last_track_is_listed_with_how_long_after_the_drop() {
        let plays = [
            played("spotify:track:other", 1_100_000),
            played("spotify:track:last", 1_130_500),
        ];

        let listed = listed_after_drop(&plays, "spotify:track:last", UtcMillis(1_000_000));

        assert_eq!(listed, Some(Duration::from_millis(130_500)));
    }

    #[test]
    fn a_track_that_is_not_in_the_listing_is_not_listed() {
        let plays = [
            played("spotify:track:other", 1_100_000),
            played("spotify:track:another", 1_130_500),
        ];

        assert_eq!(
            listed_after_drop(&plays, "spotify:track:last", UtcMillis(1_000_000)),
            None
        );
        assert_eq!(
            listed_after_drop(&[], "spotify:track:last", UtcMillis(1_000_000)),
            None
        );
    }

    #[test]
    fn an_earlier_play_of_the_same_track_does_not_count() {
        let drop = UtcMillis(1_000_000);
        let before = played("spotify:track:last", 900_000);
        let at_the_drop = played("spotify:track:last", 1_000_000);
        let after = played("spotify:track:last", 1_130_500);

        assert_eq!(
            listed_after_drop(
                &[before.clone(), at_the_drop.clone()],
                "spotify:track:last",
                drop
            ),
            None
        );
        assert_eq!(
            listed_after_drop(&[before, at_the_drop, after], "spotify:track:last", drop),
            Some(Duration::from_millis(130_500))
        );
    }

    #[test]
    fn items_are_reported_by_position_never_by_uri() {
        let uris = vec!["spotify:track:a".to_owned(), "spotify:track:b".to_owned()];
        let on = PlaybackSnapshot {
            is_playing: true,
            track_uri: Some("spotify:track:b".to_owned()),
            progress_ms: 12_300,
            volume: DeviceVolume::Unsupported,
        };
        let off = PlaybackSnapshot {
            is_playing: true,
            track_uri: Some("spotify:track:zzz".to_owned()),
            progress_ms: 500,
            volume: DeviceVolume::Unsupported,
        };

        assert_eq!(
            describe(Some(&on), &uris),
            "playing=true item=side track 2 progress=12.3s"
        );
        assert_eq!(
            describe(Some(&off), &uris),
            "playing=true item=an item that is NOT on the side progress=0.5s"
        );
        assert_eq!(describe(None, &uris), "no active device");
    }
}
