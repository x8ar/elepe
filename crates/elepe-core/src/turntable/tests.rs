//! Helpers shared by the turntable tests: an album factory, a scripted device
//! and an in-memory driver that wires them to the state machine.

mod commands;
mod landing;
mod observation;
mod owed;
mod properties;
mod scenarios;
mod track;

use std::time::Duration;

use super::clock::{FINAL_CHECK_DELAY, MAX_POLL, RUNOUT_GRACE_MS, RUNOUT_TAIL_MS, WATCH_POLL};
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

/// How long before its end the last track's reported progress freezes. Spotify
/// does this at the end of a side, with crossfade off and on.
const FREEZE_MS: u64 = 1_000;

/// How Spotify ends a side, as the probes saw it (and one shape never seen).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum End {
    /// Crossfade off: the player stops by itself and reports the queue's
    /// first track, not playing, at 0.
    Stops,
    /// Crossfade on, several tracks: the player keeps reporting the last track
    /// as playing, at its frozen progress, until it is paused.
    Sticks,
    /// There is no player from the end on.
    Vanishes,
    /// Never seen live: the player carries on with other content.
    Continues,
}

/// Every shape a side can end in.
pub const ENDS: [End; 4] = [End::Stops, End::Sticks, End::Vanishes, End::Continues];

/// A scripted Spotify device that plays exactly what it was told to.
#[derive(Debug)]
pub struct Device {
    catalog: Vec<(String, u32)>,
    queue: Vec<String>,
    index: usize,
    pos_ms: u64,
    playing: bool,
    since: Duration,
    /// The player is on other content than the queue.
    foreign: bool,
    /// The player is gone: it reports nothing.
    vanished: bool,
    /// How the device ends the queue.
    pub end: End,
    /// When the device was asked to pause, in order.
    pub paused_at: Vec<Duration>,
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
            vanished: false,
            end: End::Stops,
            paused_at: Vec::new(),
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

    fn reported(is_playing: bool, track_uri: Option<String>, progress_ms: u64) -> PlaybackSnapshot {
        PlaybackSnapshot {
            is_playing,
            track_uri,
            progress_ms: u32::try_from(progress_ms).unwrap(),
            volume: DeviceVolume::Unsupported,
        }
    }

    pub fn play(&mut self, uris: &[String], offset: usize, position_ms: u32, now: Duration) {
        self.queue = uris.to_vec();
        self.index = offset;
        self.pos_ms = u64::from(position_ms);
        self.playing = true;
        self.foreign = false;
        self.vanished = false;
        self.since = now;
    }

    pub fn pause(&mut self, now: Duration) {
        self.paused_at.push(now);
        let (index, pos, ended) = self.locate(now);
        self.index = index;
        self.pos_ms = pos;
        if ended {
            match self.end {
                End::Stops => (self.index, self.pos_ms) = (0, 0),
                End::Sticks => {}
                End::Vanishes => self.vanished = true,
                End::Continues => self.foreign = true,
            }
        }
        self.playing = false;
        self.since = now;
    }

    /// The listener moves the needle inside Spotify itself.
    pub fn jump_to(&mut self, index: usize, position_ms: u32, now: Duration) {
        self.index = index;
        self.pos_ms = u64::from(position_ms);
        self.playing = true;
        self.foreign = false;
        self.vanished = false;
        self.since = now;
    }

    /// What Spotify answers a poll with: `None` is no active player.
    pub fn read(&self, now: Duration) -> Option<PlaybackSnapshot> {
        if self.vanished {
            return None;
        }
        if self.foreign {
            return Some(Self::reported(
                false,
                Some("spotify:track:unrelated".into()),
                0,
            ));
        }
        let (index, pos, ended) = self.locate(now);
        // The last track's progress freezes a second before its end.
        let reported = |is_playing| {
            let last = self.queue.len().saturating_sub(1);
            let pos = if index == last {
                pos.min(self.duration(last).saturating_sub(FREEZE_MS))
            } else {
                pos
            };
            Self::reported(is_playing, self.queue.get(index).cloned(), pos)
        };
        if !ended {
            return Some(reported(self.playing));
        }
        match self.end {
            End::Stops => Some(Self::reported(false, self.queue.first().cloned(), 0)),
            End::Sticks => Some(reported(true)),
            End::Vanishes => None,
            End::Continues => Some(Self::reported(
                true,
                Some("spotify:track:unrelated".into()),
                0,
            )),
        }
    }

    /// Like [`Self::read`], for the tests that look at the device itself: a
    /// player that is gone is not playing anything.
    pub fn snapshot(&self, now: Duration) -> PlaybackSnapshot {
        self.read(now)
            .unwrap_or_else(|| Self::reported(false, None, 0))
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
                | Effect::StuckAtEnd { .. }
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
        let snapshot = self.device.read(self.now());
        self.see(Observation::Snapshot(snapshot))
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
            let next_poll = now + self.deck.next_poll_delay(now).expect("a playing side");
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

#[test]
fn the_scripted_device_ends_a_side_in_each_observed_shape() {
    let album = two_sides();
    let uris = side_uris(&album, 0..2);
    let end = mins(20);
    let before_end = |ms: u64| Duration::from_millis(20 * 60_000 - ms);
    let frozen = 599_000;
    let on_last = |is_playing: bool, progress_ms: u32| PlaybackSnapshot {
        is_playing,
        track_uri: Some("spotify:track:1".into()),
        progress_ms,
        volume: DeviceVolume::Unsupported,
    };
    let elsewhere = |is_playing: bool| PlaybackSnapshot {
        is_playing,
        track_uri: Some("spotify:track:unrelated".into()),
        progress_ms: 0,
        volume: DeviceVolume::Unsupported,
    };

    for shape in ENDS {
        let mut device = Device::new(&album);
        device.end = shape;
        device.play(&uris, 0, 0, Duration::ZERO);

        // Every shape plays the last track up to a second before its end, then
        // freezes the progress it reports while it still says it plays.
        assert_eq!(
            device.read(before_end(2_000)),
            Some(on_last(true, 598_000)),
            "{shape:?}"
        );
        assert_eq!(
            device.read(before_end(1_000)),
            Some(on_last(true, frozen)),
            "{shape:?}"
        );
        assert_eq!(
            device.read(before_end(1)),
            Some(on_last(true, frozen)),
            "{shape:?}"
        );

        // At the end, and for as long as nobody pauses it, each shape differs.
        let (at_end, after_pause) = match shape {
            End::Stops => (Some(snap(0, 0, false)), Some(snap(0, 0, false))),
            End::Sticks => (Some(on_last(true, frozen)), Some(on_last(false, frozen))),
            End::Vanishes => (None, None),
            End::Continues => (Some(elsewhere(true)), Some(elsewhere(false))),
        };
        assert_eq!(device.read(end), at_end, "{shape:?}");
        assert_eq!(device.read(end + secs(30)), at_end, "{shape:?}");

        // Pausing is recorded, and leaves the device not playing.
        assert_eq!(device.paused_at, Vec::<Duration>::new(), "{shape:?}");
        device.pause(end + secs(2));
        device.pause(end + secs(3));
        assert_eq!(
            device.paused_at,
            [end + secs(2), end + secs(3)],
            "{shape:?}"
        );
        assert_eq!(device.read(end + secs(4)), after_pause, "{shape:?}");
    }
}
