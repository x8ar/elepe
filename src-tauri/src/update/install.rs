//! What has to be quiet before an installer may start: the record back in its
//! sleeve, no pause still owed to the player, and the history written. The
//! order and the limits are here; the service decides what comes of it.

use std::sync::Arc;
use std::time::Duration;

use elepe_core::turntable::Unpaused;
use elepe_core::update::{Problem, UpdateSource};
use tokio::time::timeout;

use crate::runtime::{DriverHandle, Hold, PutAwayError, RecorderSink};

/// The longest the put-back and the player's answers may take together. Longer
/// than on a close, because here nobody waits for the window to vanish.
const SETTLE_LIMIT: Duration = Duration::from_secs(10);

/// The longest the history may take to be written.
const FLUSH_LIMIT: Duration = Duration::from_secs(5);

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

impl Listening {
    /// Makes things quiet for an installer: the record back in its sleeve and
    /// nothing owed to the player, then the history written. On `Ok` no record
    /// goes on for as long as `hold` is kept. Each step has a limit, and each
    /// refusal or silence is the problem of the update.
    pub(super) async fn quiet(&self, hold: &Arc<Hold>) -> Result<(), Problem> {
        timeout(SETTLE_LIMIT, self.put_away(hold))
            .await
            .unwrap_or(Err(Problem::PlayerSilent))?;
        if !self.history.flush_within(FLUSH_LIMIT).await {
            return Err(Problem::HistoryNotWritten);
        }
        Ok(())
    }

    async fn put_away(&self, hold: &Arc<Hold>) -> Result<(), Problem> {
        // Before as well as after: the put-back forgets a runout pause that
        // waits to be sent again, and then nothing would tell of it.
        self.no_pause_waiting().await?;
        self.driver
            .put_away(hold)
            .await
            .map_err(|error| match error {
                PutAwayError::SidePlaying => Problem::SidePlaying,
                PutAwayError::Stopped => Problem::Unknown,
            })?;
        // The record is back; this waits for the player to have been told.
        self.driver.settled().await.map_err(|_| Problem::Unknown)?;
        self.no_pause_waiting().await
    }

    /// A pause that will be sent again means that music may still sound. An
    /// error of Spotify that ends the tries does not.
    async fn no_pause_waiting(&self) -> Result<(), Problem> {
        let view = self.driver.view().await.map_err(|_| Problem::Unknown)?;
        if view.unpaused == Some(Unpaused::WillRetry) {
            return Err(Problem::PlayerSilent);
        }
        Ok(())
    }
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
