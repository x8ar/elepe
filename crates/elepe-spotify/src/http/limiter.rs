//! Client-side rate limiting: a token bucket with a reserve for the
//! listener's presses and the player reads, two `Retry-After` waits and a
//! quota pause for each kind of background request.
//!
//! Spotify throttles per app over a rolling window and does not publish the
//! numbers, so the limiter's job is to stay comfortably below them and to
//! back off the moment Spotify says so. The listener's presses keep a wait of
//! their own, so that a refused read never holds back play, pause or volume;
//! a refused press holds everything, since Spotify counts them together.
//!
//! Time is measured with [`tokio::time::Instant`], so tests can drive the
//! limiter with a paused clock.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use elepe_core::ports::RequestKind;
use thiserror::Error;
use tokio::time::{Instant, sleep};

/// Who is asking. The listener's presses and the player reads may use the
/// whole bucket; background calls (shelf sync, history polling) leave a
/// reserve untouched so the UI never starves behind a sync.
///
/// A wait that Spotify asks for holds them differently. A refused press
/// starts a wait for every class, any other refusal one for the player reads
/// and the background calls only. While its wait runs, a press or a player
/// read is refused at once and a background call sleeps it out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Priority {
    /// The listener's own play, pause or volume, with every request it
    /// needs.
    Interactive,
    /// A read of the player, which the caller plans again.
    PlayerRead,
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
    /// This kind of background call is paused (the quota is exhausted).
    #[error("this kind of background call is paused")]
    BackgroundSuspended,
    /// A token would only be available after more than the caller is willing
    /// to wait, or a wait Spotify asked for holds a press or a player read.
    #[error("a token is only available in {0:?}")]
    WouldWait(Duration),
}

#[derive(Debug)]
struct State {
    tokens: f64,
    refilled_at: Instant,
    /// The wait that holds the listener's presses.
    presses_blocked_until: Option<Instant>,
    /// The wait that holds the player reads and the background calls.
    reads_blocked_until: Option<Instant>,
    /// When each quota pause ends. `None` is the one pause of the requests
    /// that state no kind, so that a forgotten kind still pauses.
    paused_until: HashMap<Option<RequestKind>, Instant>,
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
                presses_blocked_until: None,
                reads_blocked_until: None,
                paused_until: HashMap::new(),
            }),
        })
    }

    /// Waits for a token.
    ///
    /// Returns [`Refusal::WouldWait`] instead of sleeping when the wait
    /// would exceed `max_wait`, and also, whatever `max_wait` says, to a press
    /// or a player read held by a wait Spotify asked for. A background call
    /// whose `kind` is paused gets [`Refusal::BackgroundSuspended`], also when
    /// the pause started while the call was waiting. The other classes read no
    /// pause.
    pub async fn acquire(
        &self,
        priority: Priority,
        kind: Option<RequestKind>,
        max_wait: Duration,
    ) -> Result<(), Refusal> {
        loop {
            let wait = self.try_take(priority, kind)?;
            if wait.is_zero() {
                return Ok(());
            }
            if wait > max_wait {
                return Err(Refusal::WouldWait(wait));
            }
            sleep(wait).await;
        }
    }

    /// Starts the wait of `duration` (a `Retry-After`) that a refused call of
    /// class `refused` asks for: see [`Priority`]. Never shortens a running
    /// wait.
    pub fn block_for(&self, refused: Priority, duration: Duration) {
        let until = Some(Instant::now() + duration);
        let mut state = self.lock();
        state.reads_blocked_until = state.reads_blocked_until.max(until);
        if refused == Priority::Interactive {
            state.presses_blocked_until = state.presses_blocked_until.max(until);
        }
    }

    /// Refuses background calls of `kind` for `duration`; the other kinds and
    /// the presses and the player reads continue. Never shortens a running
    /// pause.
    pub fn suspend(&self, kind: Option<RequestKind>, duration: Duration) {
        let until = Instant::now() + duration;
        let mut state = self.lock();
        let paused_until = state.paused_until.entry(kind).or_insert(until);
        *paused_until = (*paused_until).max(until);
    }

    /// How long the quota pause of `kind` still runs, if one is running.
    pub fn paused_for(&self, kind: Option<RequestKind>) -> Option<Duration> {
        let now = Instant::now();
        let until = self.lock().paused_until.get(&kind).copied()?;
        (until > now).then(|| until - now)
    }

    /// Forgets both waits and every pause, for when they are of another
    /// Client ID. The bucket stays as it is: it protects the network.
    pub fn clear_pauses(&self) {
        let mut state = self.lock();
        state.presses_blocked_until = None;
        state.reads_blocked_until = None;
        state.paused_until.clear();
    }

    /// Takes a token and returns zero, or returns how long to wait.
    fn try_take(&self, priority: Priority, kind: Option<RequestKind>) -> Result<Duration, Refusal> {
        let now = Instant::now();
        let mut state = self.lock();

        if priority == Priority::Background
            && state
                .paused_until
                .get(&kind)
                .is_some_and(|until| *until > now)
        {
            return Err(Refusal::BackgroundSuspended);
        }
        let blocked_until = match priority {
            Priority::Interactive => state.presses_blocked_until,
            Priority::PlayerRead | Priority::Background => state.reads_blocked_until,
        };
        if let Some(until) = blocked_until.filter(|until| *until > now) {
            return match priority {
                Priority::Background => Ok(until - now),
                Priority::Interactive | Priority::PlayerRead => {
                    Err(Refusal::WouldWait(until - now))
                }
            };
        }

        let elapsed = now
            .saturating_duration_since(state.refilled_at)
            .as_secs_f64();
        state.tokens = (state.tokens + elapsed * self.config.refill_per_second)
            .min(f64::from(self.config.capacity));
        state.refilled_at = now;

        let reserve = match priority {
            Priority::Interactive | Priority::PlayerRead => 0,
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
            .acquire(priority, None, FOREVER)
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

    const CLASSES: [Priority; 3] = [
        Priority::Interactive,
        Priority::PlayerRead,
        Priority::Background,
    ];

    #[tokio::test(start_paused = true)]
    async fn a_refused_press_holds_every_class_and_the_wait_never_shrinks() {
        let limiter = limiter(10, 10.0, 0);
        limiter.block_for(Priority::Interactive, Duration::from_secs(5));
        limiter.block_for(Priority::Interactive, Duration::from_secs(1));

        for at_once in [Priority::Interactive, Priority::PlayerRead] {
            assert_eq!(
                limiter.acquire(at_once, None, FOREVER).await,
                Err(Refusal::WouldWait(Duration::from_secs(5))),
                "{at_once:?}"
            );
        }
        let waited = elapsed_for(&limiter, Priority::Background).await;
        assert!(waited >= Duration::from_secs(5), "{waited:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn a_refused_read_holds_the_reads_and_no_press() {
        for refused in [Priority::PlayerRead, Priority::Background] {
            let limiter = limiter(10, 10.0, 0);
            limiter.block_for(refused, Duration::from_secs(5));

            assert_eq!(
                elapsed_for(&limiter, Priority::Interactive).await,
                Duration::ZERO,
                "{refused:?}"
            );
            assert_eq!(
                limiter.acquire(Priority::PlayerRead, None, FOREVER).await,
                Err(Refusal::WouldWait(Duration::from_secs(5))),
                "{refused:?}"
            );
            let waited = elapsed_for(&limiter, Priority::Background).await;
            assert!(waited >= Duration::from_secs(5), "{refused:?}: {waited:?}");
        }
    }

    #[tokio::test(start_paused = true)]
    async fn a_background_call_refuses_instead_of_waiting_past_max_wait() {
        let limiter = limiter(10, 10.0, 0);
        limiter.block_for(Priority::Background, Duration::from_secs(60));

        let result = limiter
            .acquire(Priority::Background, None, Duration::from_secs(5))
            .await;

        assert_eq!(result, Err(Refusal::WouldWait(Duration::from_secs(60))));
    }

    #[tokio::test(start_paused = true)]
    async fn a_wait_that_has_ended_holds_nothing() {
        let limiter = limiter(10, 10.0, 0);
        limiter.block_for(Priority::Interactive, Duration::from_secs(5));
        sleep(Duration::from_secs(5)).await;

        for class in CLASSES {
            assert_eq!(elapsed_for(&limiter, class).await, Duration::ZERO);
        }
    }

    #[tokio::test(start_paused = true)]
    async fn a_player_read_may_take_the_reserve_too() {
        let limiter = limiter(3, 1.0, 2);

        for _ in 0..3 {
            assert_eq!(
                elapsed_for(&limiter, Priority::PlayerRead).await,
                Duration::ZERO
            );
        }
    }

    const KINDS: [Option<RequestKind>; 5] = [
        Some(RequestKind::SavedAlbums),
        Some(RequestKind::AlbumTracks),
        Some(RequestKind::RecentPlays),
        Some(RequestKind::Account),
        None,
    ];

    /// Which kinds of background request a token is refused to.
    async fn refused(limiter: &RateLimiter) -> Vec<Option<RequestKind>> {
        let mut refused = Vec::new();
        for kind in KINDS {
            match limiter.acquire(Priority::Background, kind, FOREVER).await {
                Ok(()) => {}
                Err(Refusal::BackgroundSuspended) => refused.push(kind),
                Err(other) => panic!("unexpected refusal: {other}"),
            }
        }
        refused
    }

    #[tokio::test(start_paused = true)]
    async fn each_kind_has_its_own_deadline() {
        let limiter = limiter(100, 10.0, 2);
        limiter.suspend(Some(RequestKind::SavedAlbums), Duration::from_secs(100));
        limiter.suspend(Some(RequestKind::AlbumTracks), Duration::from_secs(200));

        assert_eq!(
            refused(&limiter).await,
            [
                Some(RequestKind::SavedAlbums),
                Some(RequestKind::AlbumTracks)
            ]
        );

        sleep(Duration::from_secs(100)).await;
        assert_eq!(refused(&limiter).await, [Some(RequestKind::AlbumTracks)]);

        sleep(Duration::from_secs(100)).await;
        assert_eq!(refused(&limiter).await, []);
    }

    #[tokio::test(start_paused = true)]
    async fn a_pause_is_never_shortened() {
        let limiter = limiter(100, 10.0, 2);
        let kind = Some(RequestKind::RecentPlays);
        limiter.suspend(kind, Duration::from_secs(3600));
        limiter.suspend(kind, Duration::from_secs(1));

        sleep(Duration::from_secs(3599)).await;
        assert_eq!(refused(&limiter).await, [kind]);

        sleep(Duration::from_secs(1)).await;
        assert_eq!(refused(&limiter).await, []);
    }

    #[tokio::test(start_paused = true)]
    async fn background_without_a_kind_pauses_on_its_own() {
        let limiter = limiter(100, 10.0, 2);
        limiter.suspend(None, Duration::from_secs(60));

        assert_eq!(refused(&limiter).await, [None]);
    }

    #[tokio::test(start_paused = true)]
    async fn interactive_calls_are_never_refused_by_a_pause() {
        let limiter = limiter(100, 10.0, 2);
        for kind in KINDS {
            limiter.suspend(kind, Duration::from_secs(3600));
        }

        assert_eq!(refused(&limiter).await, KINDS);
        for kind in KINDS {
            assert_eq!(
                limiter.acquire(Priority::Interactive, kind, FOREVER).await,
                Ok(())
            );
        }
    }

    #[tokio::test(start_paused = true)]
    async fn clearing_the_pauses_forgets_both_waits_and_every_pause_and_keeps_the_bucket() {
        let limiter = limiter(10, 1.0, 0);
        for _ in 0..8 {
            elapsed_for(&limiter, Priority::Interactive).await;
        }
        limiter.block_for(Priority::Interactive, Duration::from_secs(3600));
        for kind in KINDS {
            limiter.suspend(kind, Duration::from_secs(3600));
        }

        limiter.clear_pauses();

        for class in [Priority::Interactive, Priority::PlayerRead] {
            assert_eq!(
                limiter.acquire(class, None, Duration::ZERO).await,
                Ok(()),
                "{class:?}"
            );
        }
        assert_eq!(limiter.paused_for(Some(RequestKind::SavedAlbums)), None);
        // Two tokens were left and both are taken: the bucket was not filled.
        assert!(matches!(
            limiter
                .acquire(Priority::Interactive, None, Duration::ZERO)
                .await,
            Err(Refusal::WouldWait(_))
        ));
        assert_eq!(refused(&limiter).await, []);
    }

    #[tokio::test(start_paused = true)]
    async fn a_call_waiting_for_a_token_is_refused_when_its_kind_pauses() {
        let limiter = limiter(2, 1.0, 1);
        let kind = Some(RequestKind::AlbumTracks);
        assert_eq!(
            limiter.acquire(Priority::Background, kind, FOREVER).await,
            Ok(())
        );

        let (waiting, ()) = tokio::join!(
            limiter.acquire(Priority::Background, kind, FOREVER),
            async {
                sleep(Duration::from_millis(100)).await;
                limiter.suspend(kind, Duration::from_secs(60));
            }
        );

        assert_eq!(waiting, Err(Refusal::BackgroundSuspended));
    }
}
