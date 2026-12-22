//! Telling that the computer slept, from how late a wait came back.
//!
//! Platforms differ on whether the monotonic clock counts a sleep; the wall
//! clock always moves on. Both are read, so that either kind is noticed.

use std::time::Duration;

/// A timer this late, or this much time the monotonic clock did not count, is
/// a sleep. A shorter sleep passes as a late read.
pub const SLEEP_SIGN: Duration = Duration::from_secs(60);

/// How much time passed between two instants, on both clocks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Elapsed {
    /// On the monotonic clock.
    pub monotonic: Duration,
    /// On the wall clock; zero when it was set back.
    pub wall: Duration,
}

/// Whether the computer slept, and if so how long the monotonic clock missed.
///
/// `planned` is how long the wait was meant to take and `wait` what it took,
/// so that work awaited outside the wait is not mistaken for a sleep. A wait
/// that came back early is not late. `since_wake` runs from the previous
/// wake: only what the two clocks disagree on counts there, so a slow answer
/// is no sleep.
pub fn slept(planned: Duration, wait: Elapsed, since_wake: Elapsed) -> Option<Duration> {
    let late = wait.monotonic.max(wait.wall).saturating_sub(planned);
    let uncounted = since_wake.wall.saturating_sub(since_wake.monotonic);
    (late > SLEEP_SIGN || uncounted > SLEEP_SIGN).then_some(uncounted)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn elapsed(monotonic: u64, wall: u64) -> Elapsed {
        Elapsed {
            monotonic: Duration::from_secs(monotonic),
            wall: Duration::from_secs(wall),
        }
    }

    /// The verdict on a wait of 30 s, the only thing since the previous wake.
    fn after(monotonic: u64, wall: u64) -> Option<Duration> {
        let wait = elapsed(monotonic, wall);
        slept(Duration::from_secs(30), wait, wait)
    }

    #[test]
    fn a_clock_that_counts_sleep_shows_it_as_a_late_timer() {
        // An hour went by on both clocks: nothing is missing from the clock.
        assert_eq!(after(3_600, 3_600), Some(Duration::ZERO));
        // A minute late is still a busy machine.
        assert_eq!(after(90, 90), None);
        assert_eq!(after(91, 91), Some(Duration::ZERO));
    }

    #[test]
    fn a_clock_that_does_not_count_sleep_falls_behind_the_wall_clock() {
        assert_eq!(after(30, 3_630), Some(Duration::from_secs(3_600)));
        assert_eq!(after(30, 90), None);
        assert_eq!(after(30, 91), Some(Duration::from_secs(61)));
    }

    #[test]
    fn a_slow_answer_is_not_a_sleep() {
        // Ninety seconds were spent on a request before the wait began.
        let verdict = slept(Duration::from_secs(30), elapsed(30, 30), elapsed(120, 120));

        assert_eq!(verdict, None);
    }

    #[test]
    fn a_wall_clock_set_back_is_not_a_sleep() {
        assert_eq!(after(30, 0), None);
    }

    #[test]
    fn a_wake_before_the_timer_is_judged_by_the_clocks_alone() {
        assert_eq!(after(5, 5), None);
        assert_eq!(after(5, 605), Some(Duration::from_secs(600)));
    }
}
