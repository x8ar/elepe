//! The production [`Clock`].

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use elepe_core::model::UtcMillis;
use elepe_core::ports::Clock;
use tokio::time::Instant;

/// Wall-clock time from the system and monotonic time from Tokio.
///
/// The monotonic origin is the moment the clock is created. It is measured
/// with [`tokio::time::Instant`], so a test that pauses Tokio's time
/// (`start_paused`) moves this clock and the driver's timers together, which
/// is how the driver is tested without waiting.
#[derive(Debug, Clone, Copy)]
pub struct RuntimeClock {
    origin: Instant,
}

impl RuntimeClock {
    /// A clock whose monotonic time starts at zero now.
    pub fn new() -> Self {
        Self {
            origin: Instant::now(),
        }
    }
}

impl Default for RuntimeClock {
    fn default() -> Self {
        Self::new()
    }
}

impl Clock for RuntimeClock {
    fn now_utc(&self) -> UtcMillis {
        let since_epoch = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or(Duration::ZERO);
        UtcMillis(i64::try_from(since_epoch.as_millis()).unwrap_or(i64::MAX))
    }

    fn monotonic(&self) -> Duration {
        self.origin.elapsed()
    }
}
