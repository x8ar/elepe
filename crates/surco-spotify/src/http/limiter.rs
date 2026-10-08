//! Client-side rate limiting: a token bucket with a reserve for interactive
//! calls, a global `Retry-After` block and a background-only suspension.
//!
//! Spotify throttles per app over a rolling window and does not publish the
//! numbers, so the limiter's job is to stay comfortably below them and to
//! back off globally the moment Spotify says so.
//!
//! Time is measured with [`tokio::time::Instant`], so tests can drive the
//! limiter with a paused clock.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use thiserror::Error;
use tokio::time::{Instant, sleep};

/// Who is asking. Interactive calls (play, pause, state) may use the whole
/// bucket; background calls (shelf sync, history polling) leave a reserve
/// untouched so the UI never starves behind a sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Priority {
    /// A user is waiting for the answer.
    Interactive,
    /// Housekeeping that can wait.
    #[default]
    Background,
}

/// Token-bucket parameters.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LimiterConfig {
    /// Bucket size: the largest burst.
    pub capacity: u32,
    /// Steady-state requests per second.
    pub refill_per_second: f64,
    /// Tokens only interactive calls may take.
    pub interactive_reserve: u32,
}

impl Default for LimiterConfig {
    fn default() -> Self {
        Self {
            capacity: 10,
            refill_per_second: 2.0,
            interactive_reserve: 2,
        }
    }
}

/// A [`LimiterConfig`] that cannot work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("invalid limiter configuration: {0}")]
pub struct InvalidLimiterConfig(&'static str);

/// Why [`RateLimiter::acquire`] refused to hand out a token.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum Refusal {
    /// Background calls are suspended (the quota is exhausted).
    #[error("background calls are suspended")]
    BackgroundSuspended,
    /// A token would only be available after more than the caller is willing
    /// to wait.
    #[error("a token is only available in {0:?}")]
    WouldWait(Duration),
}

#[derive(Debug)]
struct State {
    tokens: f64,
    refilled_at: Instant,
    blocked_until: Option<Instant>,
    background_suspended_until: Option<Instant>,
}

/// The shared limiter. Cheap to share behind an `Arc`.
#[derive(Debug)]
pub struct RateLimiter {
    config: LimiterConfig,
    state: Mutex<State>,
}

impl RateLimiter {
    /// Creates a full bucket.
    pub fn new(config: LimiterConfig) -> Result<Self, InvalidLimiterConfig> {
        if config.capacity == 0 {
            return Err(InvalidLimiterConfig("capacity must be at least 1"));
        }
        if config.interactive_reserve >= config.capacity {
            return Err(InvalidLimiterConfig(
                "interactive reserve must be smaller than the capacity",
            ));
        }
        if !(config.refill_per_second.is_finite() && config.refill_per_second > 0.0) {
            return Err(InvalidLimiterConfig("refill rate must be positive"));
        }
        Ok(Self {
            config,
            state: Mutex::new(State {
                tokens: f64::from(config.capacity),
                refilled_at: Instant::now(),
                blocked_until: None,
                background_suspended_until: None,
            }),
        })
    }

    /// Waits for a token.
    ///
    /// Returns [`Refusal::WouldWait`] instead of sleeping when the wait
    /// would exceed `max_wait`, and [`Refusal::BackgroundSuspended`] for
    /// background calls during a suspension.
    pub async fn acquire(&self, priority: Priority, max_wait: Duration) -> Result<(), Refusal> {
        loop {
            let wait = self.try_take(priority)?;
            if wait.is_zero() {
                return Ok(());
            }
            if wait > max_wait {
                return Err(Refusal::WouldWait(wait));
            }
            sleep(wait).await;
        }
    }

    /// Blocks every caller for `duration` (a `Retry-After`). Never shortens
    /// an existing block.
    pub fn block_for(&self, duration: Duration) {
        let until = Instant::now() + duration;
        let mut state = self.lock();
        state.blocked_until = state.blocked_until.max(Some(until));
    }

    /// Refuses background calls for `duration`; interactive calls continue.
    pub fn suspend_background(&self, duration: Duration) {
        let until = Instant::now() + duration;
        let mut state = self.lock();
        state.background_suspended_until = state.background_suspended_until.max(Some(until));
    }

    /// Takes a token and returns zero, or returns how long to wait.
    fn try_take(&self, priority: Priority) -> Result<Duration, Refusal> {
        let now = Instant::now();
        let mut state = self.lock();

        if priority == Priority::Background
            && state
                .background_suspended_until
                .is_some_and(|until| until > now)
        {
            return Err(Refusal::BackgroundSuspended);
        }
        if let Some(until) = state.blocked_until.filter(|until| *until > now) {
            return Ok(until - now);
        }

        let elapsed = now
            .saturating_duration_since(state.refilled_at)
            .as_secs_f64();
        state.tokens = (state.tokens + elapsed * self.config.refill_per_second)
            .min(f64::from(self.config.capacity));
        state.refilled_at = now;

        let reserve = match priority {
            Priority::Interactive => 0,
            Priority::Background => self.config.interactive_reserve,
        };
        let needed = f64::from(reserve) + 1.0;
        if state.tokens >= needed {
            state.tokens -= 1.0;
            return Ok(Duration::ZERO);
        }
        let seconds = (needed - state.tokens) / self.config.refill_per_second;
        // Round up to the millisecond so the next attempt cannot land just
        // short of the token and spin.
        Ok(Duration::from_secs_f64(seconds).max(Duration::from_millis(1)))
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // The state is plain data; a poisoned lock is still consistent.
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
#[allow(clippy::expect_used, reason = "tests may unwrap valid fixtures")]
mod tests {
    use super::*;

    const FOREVER: Duration = Duration::from_secs(3600);

    fn limiter(capacity: u32, refill: f64, reserve: u32) -> RateLimiter {
        RateLimiter::new(LimiterConfig {
            capacity,
            refill_per_second: refill,
            interactive_reserve: reserve,
        })
        .expect("valid test config")
    }

    async fn elapsed_for(limiter: &RateLimiter, priority: Priority) -> Duration {
        let started = Instant::now();
        limiter
            .acquire(priority, FOREVER)
            .await
            .expect("acquire succeeds");
        started.elapsed()
    }

    #[test]
    fn rejects_configurations_that_cannot_work() {
        let bad = [
            LimiterConfig {
                capacity: 0,
                ..LimiterConfig::default()
            },
            LimiterConfig {
                interactive_reserve: 10,
                ..LimiterConfig::default()
            },
            LimiterConfig {
                refill_per_second: 0.0,
                ..LimiterConfig::default()
            },
            LimiterConfig {
                refill_per_second: f64::NAN,
                ..LimiterConfig::default()
            },
        ];

        for config in bad {
            assert!(RateLimiter::new(config).is_err(), "{config:?}");
        }
    }

    #[tokio::test(start_paused = true)]
    async fn a_full_bucket_allows_a_burst_then_paces_at_the_refill_rate() {
        let limiter = limiter(3, 2.0, 0);
        for _ in 0..3 {
            assert_eq!(
                elapsed_for(&limiter, Priority::Interactive).await,
                Duration::ZERO
            );
        }

        let waited = elapsed_for(&limiter, Priority::Interactive).await;

        assert!(
            waited >= Duration::from_millis(500) && waited < Duration::from_millis(520),
            "{waited:?}"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn background_calls_leave_the_interactive_reserve_alone() {
        let limiter = limiter(3, 1.0, 2);
        assert_eq!(
            elapsed_for(&limiter, Priority::Background).await,
            Duration::ZERO
        );

        // The second background call must wait for a refill, not eat the
        // two reserved tokens.
        let background = elapsed_for(&limiter, Priority::Background).await;
        let interactive = elapsed_for(&limiter, Priority::Interactive).await;

        assert!(background >= Duration::from_secs(1), "{background:?}");
        assert_eq!(interactive, Duration::ZERO);
    }

    #[tokio::test(start_paused = true)]
    async fn the_bucket_never_holds_more_than_its_capacity() {
        let limiter = limiter(2, 10.0, 0);
        sleep(Duration::from_secs(60)).await;
        for _ in 0..2 {
            assert_eq!(
                elapsed_for(&limiter, Priority::Interactive).await,
                Duration::ZERO
            );
        }

        let waited = elapsed_for(&limiter, Priority::Interactive).await;

        assert!(waited >= Duration::from_millis(100), "{waited:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn a_block_delays_every_caller_and_never_shrinks() {
        let limiter = limiter(10, 10.0, 0);
        limiter.block_for(Duration::from_secs(5));
        limiter.block_for(Duration::from_secs(1));

        let waited = elapsed_for(&limiter, Priority::Interactive).await;

        assert!(waited >= Duration::from_secs(5), "{waited:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn refuses_instead_of_waiting_past_max_wait() {
        let limiter = limiter(10, 10.0, 0);
        limiter.block_for(Duration::from_secs(60));

        let result = limiter
            .acquire(Priority::Interactive, Duration::from_secs(5))
            .await;

        assert_eq!(result, Err(Refusal::WouldWait(Duration::from_secs(60))));
    }

    #[tokio::test(start_paused = true)]
    async fn suspension_refuses_background_but_not_interactive_until_it_ends() {
        let limiter = limiter(10, 10.0, 2);
        limiter.suspend_background(Duration::from_secs(3600));

        assert_eq!(
            limiter.acquire(Priority::Background, FOREVER).await,
            Err(Refusal::BackgroundSuspended)
        );
        assert_eq!(
            limiter.acquire(Priority::Interactive, FOREVER).await,
            Ok(())
        );

        sleep(Duration::from_secs(3601)).await;

        assert_eq!(limiter.acquire(Priority::Background, FOREVER).await, Ok(()));
    }
}
