//! Helpers shared by the turntable tests: an album factory, a scripted device
//! and an in-memory driver that wires them to the state machine.

mod commands;
mod landing;
mod observation;
mod properties;
mod scenarios;

use std::time::Duration;

use super::clock::{IDLE_POLL, MAX_POLL};
use super::*;
use crate::error::DomainError;
use crate::model::{Album, Track, UtcMillis};
use crate::packing::{PackingPolicy, pack};
use crate::ports::{Clock, DeviceVolume, PlaybackSnapshot};
use crate::testing::FakeClock;

pub const MINUTE: u32 = 60_000;

pub fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

pub fn mins(n: u64) -> Duration {
    Duration::from_secs(60 * n)
}

/// An album whose tracks last the given number of milliseconds.
pub fn album_ms(durations: &[u32]) -> Album {
    Album {
        id: "album-1".into(),
        uri: "spotify:album:1".into(),
        title: "Record".into(),
        artists: vec!["Artist".into()],
        image_url: None,
        tracks: durations
            .iter()
            .enumerate()
            .map(|(i, &duration_ms)| Track {
                uri: format!("spotify:track:{i}"),
                title: format!("Track {i}"),
                duration_ms,
                disc_number: None,
            })
            .collect(),
    }
}

/// An album whose tracks last the given number of minutes.
pub fn album(minutes: &[u32]) -> Album {
    let durations: Vec<u32> = minutes.iter().map(|m| m * MINUTE).collect();
    album_ms(&durations)
}

/// Four ten-minute tracks: side A holds tracks 0 and 1, side B tracks 2 and 3.
pub fn two_sides() -> Album {
    album(&[10, 10, 10, 10])
}

/// Eight ten-minute tracks: a double LP, two tracks to a side (A to D).
pub fn double_lp() -> Album {
    album(&[10; 8])
}

/// A snapshot of the device playing (or not) track `track` of the album.
pub fn snap(track: usize, progress_ms: u32, is_playing: bool) -> PlaybackSnapshot {
    PlaybackSnapshot {
        is_playing,
        track_uri: Some(format!("spotify:track:{track}")),
        progress_ms,
        volume: DeviceVolume::Unsupported,
    }
}

pub fn side_uris(album: &Album, tracks: std::ops::Range<usize>) -> Vec<String> {
    album.tracks[tracks].iter().map(|t| t.uri.clone()).collect()
}

/// A scripted Spotify device that plays exactly what it was told to.
#[derive(Debug)]
pub struct Device {
    catalog: Vec<(String, u32)>,
    queue: Vec<String>,
    index: usize,
    pos_ms: u64,
    playing: bool,
    since: Duration,
    /// After the last track the device continues with unrelated content.
    foreign: bool,
    /// After the last track the device stops instead of continuing.
    pub stop_at_end: bool,
}

impl Device {
    fn new(album: &Album) -> Self {
        Self {
            catalog: album
                .tracks
                .iter()
                .map(|t| (t.uri.clone(), t.duration_ms))
                .collect(),
            queue: Vec::new(),
            index: 0,
            pos_ms: 0,
            playing: false,
            since: Duration::ZERO,
            foreign: false,
            stop_at_end: false,
        }
    }

    fn duration(&self, index: usize) -> u64 {
        self.queue
            .get(index)
            .and_then(|uri| self.catalog.iter().find(|(u, _)| u == uri))
            .map_or(0, |(_, d)| u64::from(*d))
    }

    /// Where the device is: track index, progress, and whether the list ended.
    fn locate(&self, now: Duration) -> (usize, u64, bool) {
        if !self.playing || self.foreign {
            return (self.index, self.pos_ms, false);
        }
        let elapsed = u64::try_from(now.saturating_sub(self.since).as_millis()).unwrap();
        let mut index = self.index;
        let mut left = self.pos_ms + elapsed;
        while index < self.queue.len() {
            let length = self.duration(index);
            if left < length {
                return (index, left, false);
            }
            left -= length;
            index += 1;
        }
        let last = self.queue.len().saturating_sub(1);
        (last, self.duration(last), true)
    }

    pub fn play(&mut self, uris: &[String], offset: usize, position_ms: u32, now: Duration) {
        self.queue = uris.to_vec();
        self.index = offset;
        self.pos_ms = u64::from(position_ms);
        self.playing = true;
        self.foreign = false;
        self.since = now;
    }

    pub fn pause(&mut self, now: Duration) {
        let (index, pos, ended) = self.locate(now);
        self.index = index;
        self.pos_ms = pos;
        self.foreign |= ended && !self.stop_at_end;
        self.playing = false;
        self.since = now;
    }

    /// The listener moves the needle inside Spotify itself.
    pub fn jump_to(&mut self, index: usize, position_ms: u32, now: Duration) {
        self.index = index;
        self.pos_ms = u64::from(position_ms);
        self.playing = true;
        self.foreign = false;
        self.since = now;
    }

    pub fn snapshot(&self, now: Duration) -> PlaybackSnapshot {
        let (index, pos, ended) = self.locate(now);
        let unrelated = |is_playing| PlaybackSnapshot {
            is_playing,
            track_uri: Some("spotify:track:unrelated".into()),
            progress_ms: 0,
            volume: DeviceVolume::Unsupported,
        };
        if self.foreign {
            return unrelated(false);
        }
        if ended && !self.stop_at_end {
            return unrelated(true);
        }
        PlaybackSnapshot {
            is_playing: self.playing && !ended,
            track_uri: self.queue.get(index).cloned(),
            progress_ms: u32::try_from(pos).unwrap(),
            volume: DeviceVolume::Unsupported,
        }
    }
}

/// A turntable, a fake clock, a scripted device and the effects seen so far:
/// a miniature of the driver that the shell will implement.
pub struct Rig {
    pub deck: Turntable,
    pub time: FakeClock,
    pub device: Device,
    pub album: Album,
    /// Every effect the turntable has emitted, in order.
    pub log: Vec<Effect>,
    /// The monotonic instants at which the device was polled.
    pub polls: Vec<Duration>,
    tick: Option<Duration>,
}

impl Rig {
    pub fn new(album: Album) -> Self {
        Self {
            deck: Turntable::new(),
            time: FakeClock::new(UtcMillis(0)),
            device: Device::new(&album),
            album,
            log: Vec::new(),
            polls: Vec::new(),
            tick: None,
        }
    }

    /// A rig with the album already on the platter.
    pub fn loaded(album: Album) -> Self {
        let mut rig = Self::new(album);
        let plan = pack(&rig.album.tracks, PackingPolicy::default());
        let load = Command::Load {
            album: rig.album.clone(),
            plan,
        };
        rig.send(load).unwrap();
        rig
    }

    pub fn now(&self) -> Duration {
        self.time.monotonic()
    }

    pub fn advance(&mut self, by: Duration) {
        self.time.advance(by);
    }

    fn apply(&mut self, effects: &[Effect]) {
        let now = self.now();
        for effect in effects {
            match effect {
                Effect::PlaySide {
                    uris,
                    offset,
                    position_ms,
                } => self.device.play(uris, *offset, *position_ms, now),
                // The closest the scripted device gets to an album context: it
                // plays that track alone.
                Effect::Prime {
                    track_uri,
                    position_ms,
                    ..
                } => self
                    .device
                    .play(std::slice::from_ref(track_uri), 0, *position_ms, now),
                Effect::Pause => self.device.pause(now),
                Effect::ScheduleTick { at } => self.tick = Some(*at),
                Effect::CheckLanding { .. }
                | Effect::Mislanded { .. }
                | Effect::LogSide(_)
                | Effect::LogAlbumComplete { .. } => {}
            }
        }
        self.log.extend_from_slice(effects);
    }

    /// Sends a command and executes its effects against the device.
    pub fn send(&mut self, command: Command) -> Result<Vec<Effect>, DomainError> {
        let effects = self.deck.handle(command, self.now())?;
        self.apply(&effects);
        Ok(effects)
    }

    pub fn drop_needle(&mut self, track: Option<usize>) -> Vec<Effect> {
        self.send(Command::DropNeedle { track }).unwrap()
    }

    /// Feeds an observation and executes the resulting effects.
    pub fn see(&mut self, observation: Observation) -> Vec<Effect> {
        let effects = self.deck.observe(observation, self.now());
        self.apply(&effects);
        effects
    }

    /// A landing read that answered `snapshot`.
    pub fn land(&mut self, snapshot: Option<PlaybackSnapshot>) -> Vec<Effect> {
        self.see(Observation::Landed(snapshot))
    }

    /// A landing read `by` later than now.
    pub fn land_after(&mut self, by: Duration, snapshot: Option<PlaybackSnapshot>) -> Vec<Effect> {
        self.advance(by);
        self.land(snapshot)
    }

    /// One poll of the device.
    pub fn poll(&mut self) -> Vec<Effect> {
        self.polls.push(self.now());
        let snapshot = self.device.snapshot(self.now());
        self.see(Observation::Snapshot(Some(snapshot)))
    }

    /// Lets time pass the way the real driver would (adaptive polls plus the
    /// forced check) until the needle is no longer playing. Returns the
    /// monotonic instant at which the turntable noticed.
    pub fn run_while_playing(&mut self) -> Duration {
        for _ in 0..100_000 {
            if !matches!(self.deck.state(), State::Playing { .. }) {
                return self.now();
            }
            let now = self.now();
            let next_poll = now + self.deck.next_poll_delay(now);
            let at = self.tick.map_or(next_poll, |t| t.min(next_poll)).max(now);
            if self.tick == Some(at) {
                self.tick = None;
            }
            self.time.advance(at.saturating_sub(now));
            self.poll();
        }
        panic!("the turntable kept playing");
    }

    /// The side logs emitted so far.
    pub fn side_logs(&self) -> Vec<SideListen> {
        self.log
            .iter()
            .filter_map(|e| match e {
                Effect::LogSide(listen) => Some(listen.clone()),
                _ => None,
            })
            .collect()
    }

    /// How many times the player was asked to start something.
    pub fn play_requests(&self) -> usize {
        self.log
            .iter()
            .filter(|e| matches!(e, Effect::PlaySide { .. }))
            .count()
    }

    pub fn album_completions(&self) -> usize {
        self.log
            .iter()
            .filter(|e| matches!(e, Effect::LogAlbumComplete { .. }))
            .count()
    }
}
