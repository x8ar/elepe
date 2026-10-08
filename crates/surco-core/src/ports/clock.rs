//! Time source.

use std::time::Duration;

use crate::model::UtcMillis;

/// Wall-clock and monotonic time. Faked in tests so timing is deterministic.
pub trait Clock: Send + Sync {
    /// Current UTC time.
    fn now_utc(&self) -> UtcMillis;

    /// Monotonic time since an arbitrary origin, immune to clock changes.
    fn monotonic(&self) -> Duration;
}
