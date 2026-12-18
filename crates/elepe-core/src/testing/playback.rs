//! A playback device driven by a script of snapshots.

use std::collections::VecDeque;
use std::sync::Mutex;

use async_trait::async_trait;

use super::lock;
use crate::ports::{DeviceVolume, PlaybackPort, PlaybackSnapshot, PortError, PortResult};

/// A command received by [`FakePlayback`], recorded for assertions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlaybackCall {
    /// `play_side(uris, offset, position_ms)`.
    Play {
        /// Exact URIs sent.
        uris: Vec<String>,
        /// Track index to start at.
        offset: usize,
        /// Position inside that track.
        position_ms: u32,
    },
    /// `prime(context_uri, track_uri, position_ms)`.
    Prime {
        /// The album context sent.
        context_uri: String,
        /// The track the context was started at.
        track_uri: String,
        /// Position inside that track.
        position_ms: u32,
    },
    /// `pause()`.
    Pause,
    /// `release()`.
    Release,
    /// `set_volume(percent)`.
    SetVolume(u8),
}

#[derive(Debug, Default)]
struct State {
    script: VecDeque<PortResult<Option<PlaybackSnapshot>>>,
    last: Option<PortResult<Option<PlaybackSnapshot>>>,
    calls: Vec<PlaybackCall>,
    command_error: Option<PortError>,
    volume_error: Option<PortError>,
    idle_device: Option<DeviceVolume>,
}

/// Scriptable [`PlaybackPort`]. `state()` replays queued results in order and
/// then repeats the last one; commands are recorded and always succeed unless
/// an error is set with [`FakePlayback::fail_commands_with`] (`release` is
/// recorded and never fails). `set_volume` has its own switch,
/// [`FakePlayback::fail_volume_with`]. A device that is available but not
/// active, set with [`FakePlayback::set_idle_device`], is seen by `volume()`
/// and never by `state()`.
#[derive(Debug, Default)]
pub struct FakePlayback {
    state: Mutex<State>,
}

impl FakePlayback {
    /// Creates a device that reports no active device.
    pub fn new() -> Self {
        Self::default()
    }

    /// Queues the next result of `state()`.
    pub fn push_state(&self, result: PortResult<Option<PlaybackSnapshot>>) {
        lock(&self.state).script.push_back(result);
    }

    /// Makes every `play_side`, `prime` and `pause` call fail with `error`.
    pub fn fail_commands_with(&self, error: PortError) {
        lock(&self.state).command_error = Some(error);
    }

    /// Makes every `set_volume` call fail with `error`; the other commands are
    /// not affected.
    pub fn fail_volume_with(&self, error: PortError) {
        lock(&self.state).volume_error = Some(error);
    }

    /// Adds a device that is available but not active: `volume()` reports it
    /// while `state()` has no player to show, and `state()` never does.
    pub fn set_idle_device(&self, volume: DeviceVolume) {
        lock(&self.state).idle_device = Some(volume);
    }

    /// Commands received so far.
    pub fn calls(&self) -> Vec<PlaybackCall> {
        lock(&self.state).calls.clone()
    }

    fn record(&self, call: PlaybackCall) -> PortResult<()> {
        let mut state = lock(&self.state);
        state.calls.push(call);
        state.command_error.clone().map_or(Ok(()), Err)
    }
}

#[async_trait]
impl PlaybackPort for FakePlayback {
    async fn play_side(&self, uris: &[String], offset: usize, position_ms: u32) -> PortResult<()> {
        self.record(PlaybackCall::Play {
            uris: uris.to_vec(),
            offset,
            position_ms,
        })
    }

    async fn prime(&self, context_uri: &str, track_uri: &str, position_ms: u32) -> PortResult<()> {
        self.record(PlaybackCall::Prime {
            context_uri: context_uri.to_owned(),
            track_uri: track_uri.to_owned(),
            position_ms,
        })
    }

    async fn pause(&self) -> PortResult<()> {
        self.record(PlaybackCall::Pause)
    }

    async fn set_volume(&self, percent: u8) -> PortResult<()> {
        let mut state = lock(&self.state);
        state.calls.push(PlaybackCall::SetVolume(percent));
        state.volume_error.clone().map_or(Ok(()), Err)
    }

    async fn volume(&self) -> PortResult<Option<DeviceVolume>> {
        let active = self.state().await?.map(|snapshot| snapshot.volume);
        Ok(active.or(lock(&self.state).idle_device))
    }

    async fn release(&self) -> PortResult<()> {
        lock(&self.state).calls.push(PlaybackCall::Release);
        Ok(())
    }

    async fn state(&self) -> PortResult<Option<PlaybackSnapshot>> {
        let mut state = lock(&self.state);
        if let Some(next) = state.script.pop_front() {
            state.last = Some(next);
        }
        state.last.clone().unwrap_or(Ok(None))
    }
}
