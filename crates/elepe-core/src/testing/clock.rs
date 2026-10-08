//! A clock that only moves when told to.

use std::sync::Mutex;
use std::time::Duration;

use super::lock;
use crate::model::UtcMillis;
use crate::ports::Clock;

/// Manually advanced [`Clock`]. Wall-clock and monotonic time move together.
#[derive(Debug)]
pub struct FakeClock {
    state: Mutex<(UtcMillis, Duration)>,
}

impl FakeClock {
    /// Starts at the given UTC instant with a zero monotonic origin.
    pub fn new(start: UtcMillis) -> Self {
        Self {
            state: Mutex::new((start, Duration::ZERO)),
        }
    }

    /// Moves both clocks forward.
    pub fn advance(&self, by: Duration) {
        let mut state = lock(&self.state);
        let millis = i64::try_from(by.as_millis()).unwrap_or(i64::MAX);
        state.0 = UtcMillis(state.0.0.saturating_add(millis));
        state.1 += by;
    }
}

impl Clock for FakeClock {
    fn now_utc(&self) -> UtcMillis {
        lock(&self.state).0
    }

    fn monotonic(&self) -> Duration {
        lock(&self.state).1
    }
}
