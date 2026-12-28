//! What has to be quiet before an installer may start: the turntable and the
//! history behind it.

use std::sync::Arc;

use elepe_core::update::UpdateSource;

use crate::runtime::{DriverHandle, RecorderSink};

/// The turntable and the history, as an install needs them.
#[derive(Clone)]
pub struct Listening {
    /// The driver of the turntable.
    pub driver: DriverHandle,
    /// The recorder behind it.
    pub history: Arc<RecorderSink>,
}

/// Where updates come from, and what has to be quiet before one installs. A
/// copy that has the first cannot be built without the second.
#[derive(Clone)]
pub struct Source {
    /// Looks, downloads and starts the installer.
    pub updates: Arc<dyn UpdateSource>,
    /// What is put away before it starts.
    pub listening: Listening,
}

/// A turntable with nothing on it and an empty history, for the tests of the
/// service that are not about them. Needs a Tokio runtime.
#[cfg(test)]
pub(crate) fn idle_listening() -> Listening {
    use elepe_core::testing::{FakePlayback, InMemoryListenLog};

    let clock = Arc::new(crate::runtime::RuntimeClock::new());
    let (history, recording) =
        crate::runtime::recorder(Arc::new(InMemoryListenLog::default()), clock.clone());
    tokio::spawn(recording.run());
    let history = Arc::new(history);
    let (driver, task) =
        crate::runtime::driver(Arc::new(FakePlayback::new()), clock, history.clone());
    tokio::spawn(task.run());
    Listening { driver, history }
}
