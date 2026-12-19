//! A scripted Spotify device that follows Tokio's (paused) time.
//!
//! It plays the queue it was given, track by track, exactly like the real
//! player would, so tests can let a whole side run its course and look at
//! when the driver asked for things. Failures and latency are scripted.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::ports::{
    Clock, DeviceVolume, PlaybackPort, PlaybackSnapshot, PortError, PortErrorKind, PortResult,
};
use tokio::time::sleep;

/// A track that is not on any side: what Spotify plays when it carries on.
pub const FOREIGN: &str = "spotify:track:foreign";

const FOREIGN_MS: u64 = 300_000;

/// What the device was asked, and when (monotonic time).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Call {
    Play {
        uris: Vec<String>,
        offset: usize,
        position_ms: u32,
    },
    Prime {
        context_uri: String,
        track_uri: String,
        position_ms: u32,
    },
    Pause,
    State,
    Release,
    SetVolume(u8),
}

#[derive(Default)]
struct Inner {
    durations: HashMap<String, u64>,
    queue: Vec<String>,
    index: usize,
    progress_ms: u64,
    playing: bool,
    anchored_at: Duration,
    no_device: bool,
    autoplay: bool,
    latency: Duration,
    /// How long a `play_side` or `prime` takes to return, once it has started
    /// the player.
    request_latency: Duration,
    /// After each start, `state()` reports the previous item for this long.
    stale_for: Duration,
    /// Until when the current start reports `stale_item`.
    stale_until: Duration,
    /// What the player was on before the latest start, and whether it played.
    stale_item: Option<(String, bool)>,
    state_failures: VecDeque<PortError>,
    pause_failures: VecDeque<PortError>,
    prime_failures: VecDeque<PortError>,
    release_failures: VecDeque<PortError>,
    /// Tracks the player will not start from the side's URIs: it starts the
    /// given index of the side instead. `true` is a track that stays so even
    /// after a prime.
    stubborn: HashMap<String, (usize, bool)>,
    /// `None` is a device whose volume cannot be set.
    volume: Option<u8>,
    /// The track every `state()` answered with, and when.
    served: Vec<(Duration, Option<String>)>,
    calls: Vec<(Duration, Call)>,
}

impl Inner {
    fn duration(&self, uri: &str) -> u64 {
        self.durations.get(uri).copied().unwrap_or(FOREIGN_MS)
    }

    /// Moves the playhead to `now`, track by track.
    fn advance(&mut self, now: Duration) {
        let mut left =
            u64::try_from(now.saturating_sub(self.anchored_at).as_millis()).unwrap_or(u64::MAX);
        self.anchored_at = now;
        while self.playing && !self.queue.is_empty() {
            let room = self
                .duration(&self.queue[self.index])
                .saturating_sub(self.progress_ms);
            if left < room {
                self.progress_ms += left;
                return;
            }
            left -= room;
            if self.index + 1 < self.queue.len() {
                self.index += 1;
                self.progress_ms = 0;
            } else if self.autoplay {
                self.queue.push(FOREIGN.to_owned());
                self.index += 1;
                self.progress_ms = 0;
            } else {
                self.progress_ms += room;
                self.playing = false;
            }
        }
    }

    fn snapshot(&self) -> Option<PlaybackSnapshot> {
        if self.no_device {
            return None;
        }
        // `advance` has just moved `anchored_at` to now.
        if self.anchored_at < self.stale_until
            && let Some((uri, playing)) = &self.stale_item
        {
            return Some(PlaybackSnapshot {
                is_playing: *playing,
                track_uri: Some(uri.clone()),
                progress_ms: 0,
                volume: self
                    .volume
                    .map_or(DeviceVolume::Unsupported, DeviceVolume::Percent),
            });
        }
        Some(PlaybackSnapshot {
            is_playing: self.playing,
            track_uri: self.queue.get(self.index).cloned(),
            progress_ms: u32::try_from(self.progress_ms).unwrap_or(u32::MAX),
            volume: self
                .volume
                .map_or(DeviceVolume::Unsupported, DeviceVolume::Percent),
        })
    }
}

/// The scripted device.
pub struct SimPlayer {
    clock: Arc<dyn Clock>,
    inner: Mutex<Inner>,
}

fn lock(inner: &Mutex<Inner>) -> MutexGuard<'_, Inner> {
    inner.lock().unwrap_or_else(PoisonError::into_inner)
}

impl SimPlayer {
    /// A device that knows how long each `(uri, ms)` track lasts.
    pub fn new(clock: Arc<dyn Clock>, tracks: &[(String, u64)]) -> Arc<Self> {
        let inner = Inner {
            durations: tracks.iter().cloned().collect(),
            volume: Some(50),
            ..Inner::default()
        };
        Arc::new(Self {
            clock,
            inner: Mutex::new(inner),
        })
    }

    pub fn set_no_device(&self) {
        lock(&self.inner).no_device = true;
    }

    /// The volume the device reports; `None` is a device with a fixed volume.
    pub fn set_volume_level(&self, level: Option<u8>) {
        lock(&self.inner).volume = level;
    }

    /// Carry on with other content after the last track, as Spotify may.
    pub fn set_autoplay(&self) {
        lock(&self.inner).autoplay = true;
    }

    /// Every `state()` takes this long, answering at the midpoint.
    pub fn set_latency(&self, latency: Duration) {
        lock(&self.inner).latency = latency;
    }

    /// A `play_side` or a `prime` takes this long to return. The player starts
    /// the track when the request arrives and the reply comes back this much
    /// later, as the real ones do.
    pub fn set_request_latency(&self, latency: Duration) {
        lock(&self.inner).request_latency = latency;
    }

    /// After each start, `state()` keeps reporting what played before it (or
    /// other content, if nothing did) for this long, as Spotify may do.
    pub fn set_stale_reads(&self, duration: Duration) {
        lock(&self.inner).stale_for = duration;
    }

    /// The next `state()` fails with this kind of error.
    pub fn fail_next_state(&self, kind: PortErrorKind) {
        lock(&self.inner)
            .state_failures
            .push_back(PortError::new(kind, "scripted"));
    }

    /// The player does not start `track_uri` from the side's URIs: it starts
    /// track `instead` of the side. A prime of that track heals it.
    pub fn set_stubborn(&self, track_uri: &str, instead: usize) {
        lock(&self.inner)
            .stubborn
            .insert(track_uri.to_owned(), (instead, false));
    }

    /// Like [`Self::set_stubborn`], but a prime does not heal the track.
    pub fn set_stubborn_forever(&self, track_uri: &str, instead: usize) {
        lock(&self.inner)
            .stubborn
            .insert(track_uri.to_owned(), (instead, true));
    }

    /// The next `prime()` fails with this kind of error.
    pub fn fail_next_prime(&self, kind: PortErrorKind) {
        lock(&self.inner)
            .prime_failures
            .push_back(PortError::new(kind, "scripted"));
    }

    /// The next `pause()` fails with this kind of error.
    pub fn fail_next_pause(&self, kind: PortErrorKind) {
        lock(&self.inner)
            .pause_failures
            .push_back(PortError::new(kind, "scripted"));
    }

    /// The next `release()` fails with this kind of error.
    pub fn fail_next_release(&self, kind: PortErrorKind) {
        lock(&self.inner)
            .release_failures
            .push_back(PortError::new(kind, "scripted"));
    }

    /// The player jumps to content that is not on the side.
    pub fn leak_now(&self) {
        let now = self.clock.monotonic();
        let mut inner = lock(&self.inner);
        inner.advance(now);
        inner.queue = vec![FOREIGN.to_owned()];
        inner.index = 0;
        inner.progress_ms = 0;
        inner.playing = true;
    }

    pub fn calls(&self) -> Vec<(Duration, Call)> {
        lock(&self.inner).calls.clone()
    }

    /// When each call of one kind happened.
    pub fn times_of(&self, wanted: fn(&Call) -> bool) -> Vec<Duration> {
        lock(&self.inner)
            .calls
            .iter()
            .filter(|(_, call)| wanted(call))
            .map(|(at, _)| *at)
            .collect()
    }

    pub fn polls(&self) -> Vec<Duration> {
        self.times_of(|call| matches!(call, Call::State))
    }

    pub fn primes(&self) -> Vec<Call> {
        lock(&self.inner)
            .calls
            .iter()
            .filter(|(_, call)| matches!(call, Call::Prime { .. }))
            .map(|(_, call)| call.clone())
            .collect()
    }

    /// The track each `state()` answered with, and when.
    pub fn served(&self) -> Vec<(Duration, Option<String>)> {
        lock(&self.inner).served.clone()
    }

    pub fn pauses(&self) -> Vec<Duration> {
        self.times_of(|call| matches!(call, Call::Pause))
    }

    pub fn releases(&self) -> Vec<Duration> {
        self.times_of(|call| matches!(call, Call::Release))
    }

    pub fn plays(&self) -> Vec<Call> {
        lock(&self.inner)
            .calls
            .iter()
            .filter(|(_, call)| matches!(call, Call::Play { .. }))
            .map(|(_, call)| call.clone())
            .collect()
    }

    pub fn is_playing(&self) -> bool {
        let now = self.clock.monotonic();
        let mut inner = lock(&self.inner);
        inner.advance(now);
        inner.playing
    }

    fn record(&self, call: Call) {
        let now = self.clock.monotonic();
        lock(&self.inner).calls.push((now, call));
    }
}

#[async_trait]
impl PlaybackPort for SimPlayer {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        self.record(Call::Play {
            uris: uris.to_vec(),
            offset,
            position_ms,
        });
        let now = self.clock.monotonic();
        let latency = {
            let mut inner = lock(&self.inner);
            if inner.no_device {
                return Err(PortError::new(PortErrorKind::NoActiveDevice, "scripted"));
            }
            inner.stale_until = now + inner.stale_for;
            inner.stale_item = Some(match inner.queue.get(inner.index) {
                Some(uri) => (uri.clone(), inner.playing),
                None => (FOREIGN.to_owned(), true),
            });
            let wanted = uris.get(offset).and_then(|uri| inner.stubborn.get(uri));
            inner.index = wanted.map_or(offset, |(instead, _)| *instead);
            inner.queue = uris.to_vec();
            inner.progress_ms = u64::from(position_ms);
            inner.playing = true;
            inner.anchored_at = now;
            inner.request_latency
        };
        if !latency.is_zero() {
            sleep(latency).await;
        }
        Ok(())
    }

    /// The album as a context at one track. The sim has no albums, so it plays
    /// that track alone, which is what a read of the player shows of it.
    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        self.record(Call::Prime {
            context_uri: context_uri.to_owned(),
            track_uri: track_uri.to_owned(),
            position_ms,
        });
        let now = self.clock.monotonic();
        let latency = {
            let mut inner = lock(&self.inner);
            if inner.no_device {
                return Err(PortError::new(PortErrorKind::NoActiveDevice, "scripted"));
            }
            if let Some(error) = inner.prime_failures.pop_front() {
                return Err(error);
            }
            if inner
                .stubborn
                .get(track_uri)
                .is_some_and(|(_, forever)| !forever)
            {
                inner.stubborn.remove(track_uri);
            }
            inner.queue = vec![track_uri.to_owned()];
            inner.index = 0;
            inner.progress_ms = u64::from(position_ms);
            inner.playing = true;
            inner.anchored_at = now;
            inner.request_latency
        };
        if !latency.is_zero() {
            sleep(latency).await;
        }
        Ok(())
    }

    async fn pause(&self) -> PortResult<()> {
        self.record(Call::Pause);
        let now = self.clock.monotonic();
        let mut inner = lock(&self.inner);
        if let Some(error) = inner.pause_failures.pop_front() {
            return Err(error);
        }
        inner.advance(now);
        inner.playing = false;
        Ok(())
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        self.record(Call::SetVolume(percent));
        lock(&self.inner).volume = Some(percent);
        Ok(())
    }

    async fn release(&self) -> PortResult<()> {
        self.record(Call::Release);
        match lock(&self.inner).release_failures.pop_front() {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        self.record(Call::State);
        let half = lock(&self.inner).latency / 2;
        sleep(half).await;
        let answer = {
            let now = self.clock.monotonic();
            let mut inner = lock(&self.inner);
            inner.advance(now);
            if let Some(error) = inner.state_failures.pop_front() {
                Err(error)
            } else {
                let snapshot = inner.snapshot();
                let track = snapshot.as_ref().and_then(|s| s.track_uri.clone());
                inner.served.push((now, track));
                Ok(snapshot)
            }
        };
        sleep(half).await;
        answer
    }
}
