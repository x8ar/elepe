//! Driver tests: a simulated Spotify device, Tokio's paused time and the real
//! turntable. Nothing here waits: sleeping in a test advances virtual time.

mod faults;
mod landing;
mod polling;
mod side;
mod sim;
mod volume;

use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use elepe_core::model::{Album, Track};
use elepe_core::packing::{PackingPolicy, pack};
use elepe_core::ports::Clock;
use elepe_core::turntable::{Command, Fault, SideListen};
use tokio::task::JoinHandle;
use tokio::time::sleep;

use super::{DriverHandle, Event, EventSink, RuntimeClock, Tee, TurntableView, driver};
use sim::SimPlayer;

pub const MINUTE: u32 = 60_000;

pub fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

pub fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

/// An album whose tracks last the given number of minutes.
pub fn album(minutes: &[u32]) -> Album {
    Album {
        id: "album-1".into(),
        uri: "spotify:album:1".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: minutes
            .iter()
            .enumerate()
            .map(|(i, m)| Track {
                uri: format!("spotify:track:{i}"),
                title: format!("Track {i}"),
                duration_ms: m * MINUTE,
                disc_number: None,
            })
            .collect(),
    }
}

/// Four one-minute tracks: side A holds tracks 0 and 1 (two minutes), side B
/// tracks 2 and 3.
pub fn short_record() -> Album {
    album(&[1, 1, 1, 1])
}

/// Four ten-minute tracks: sides of twenty minutes.
pub fn lp() -> Album {
    album(&[10, 10, 10, 10])
}

pub fn side_uris(album: &Album, tracks: std::ops::Range<usize>) -> Vec<String> {
    album.tracks[tracks].iter().map(|t| t.uri.clone()).collect()
}

/// Collects everything the driver emits.
#[derive(Default)]
pub struct Collector {
    events: Mutex<Vec<Event>>,
}

impl EventSink for Collector {
    fn emit(&self, event: Event) {
        self.events
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(event);
    }
}

impl Collector {
    pub fn all(&self) -> Vec<Event> {
        self.events
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    pub fn views(&self) -> Vec<TurntableView> {
        self.all()
            .into_iter()
            .filter_map(|event| match event {
                Event::State(view) => Some(view),
                _ => None,
            })
            .collect()
    }

    pub fn listens(&self) -> Vec<SideListen> {
        self.all()
            .into_iter()
            .filter_map(|event| match event {
                Event::SideListened(listen) => Some(listen),
                _ => None,
            })
            .collect()
    }

    /// The `(album, placement)` of every record put back, in order.
    pub fn put_backs(&self) -> Vec<(String, u64)> {
        self.all()
            .into_iter()
            .filter_map(|event| match event {
                Event::RecordPutBack {
                    album_id,
                    placement,
                } => Some((album_id, placement)),
                _ => None,
            })
            .collect()
    }

    pub fn pause_failures(&self) -> Vec<Fault> {
        self.all()
            .into_iter()
            .filter_map(|event| match event {
                Event::PauseFailed(fault) => Some(fault),
                _ => None,
            })
            .collect()
    }
}

/// A running driver wired to a simulated device.
pub struct Bench {
    pub handle: DriverHandle,
    pub player: Arc<SimPlayer>,
    pub events: Arc<Collector>,
    pub album: Album,
    pub task: JoinHandle<()>,
}

pub fn bench(album: Album) -> Bench {
    bench_with(album, None)
}

/// Like [`bench`], with one more sink hearing every event.
pub fn bench_with(album: Album, extra: Option<Arc<dyn EventSink>>) -> Bench {
    let clock = Arc::new(RuntimeClock::new());
    let tracks: Vec<(String, u64)> = album
        .tracks
        .iter()
        .map(|t| (t.uri.clone(), u64::from(t.duration_ms)))
        .collect();
    let player = SimPlayer::new(clock.clone() as Arc<dyn Clock>, &tracks);
    let events = Arc::new(Collector::default());
    let mut sinks: Vec<Arc<dyn EventSink>> = vec![events.clone()];
    sinks.extend(extra);
    let (handle, task) = driver(player.clone(), clock, Arc::new(Tee::new(sinks)));
    Bench {
        handle,
        player,
        events,
        album,
        task: tokio::spawn(task.run()),
    }
}

impl Bench {
    pub async fn send(&self, command: Command) -> TurntableView {
        self.handle
            .command(command)
            .await
            .expect("the turntable accepts the command")
    }

    /// Puts the record on the platter, packed with the default policy.
    pub async fn load(&self) -> TurntableView {
        let plan = pack(&self.album.tracks, PackingPolicy::default());
        self.send(Command::Load {
            album: self.album.clone(),
            plan,
        })
        .await
    }

    /// Puts the record on with sides of up to four hours.
    pub async fn load_long(&self) -> TurntableView {
        let policy = PackingPolicy::new(4 * 60 * MINUTE).expect("a positive limit");
        let plan = pack(&self.album.tracks, policy);
        self.send(Command::Load {
            album: self.album.clone(),
            plan,
        })
        .await
    }

    pub async fn drop_needle(&self) -> TurntableView {
        self.send(Command::DropNeedle { track: None }).await
    }
}

/// Lets virtual time pass.
pub async fn elapse(by: Duration) {
    sleep(by).await;
}
