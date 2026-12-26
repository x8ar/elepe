//! The poller against fakes: a scripted session, a scripted provider and the
//! in-memory play log. Timing runs on Tokio's paused clock.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use async_trait::async_trait;
use elepe_core::model::UtcMillis;
use elepe_core::ports::{
    PlayLog, PlayRecord, PlaySource, PortError, PortErrorKind, PortResult, RecentPlaysPort,
    SessionStatus,
};
use elepe_core::testing::InMemoryPlayLog;
use elepe_spotify::auth::{AuthError, SessionReport, SessionState};
use tokio::sync::watch;
use tokio::time::sleep;

use super::{INTERVAL, LOGGED_OUT_RECHECK, Poller, QUOTA_SUSPENSION, RETRY};
use crate::auth_backend::AuthBackend;
use crate::test_log::Log;

/// A session that is logged in or out, or fails to say.
struct Session {
    logged_in: AtomicBool,
    broken: bool,
    configured: bool,
    asked: AtomicUsize,
    told: watch::Sender<SessionReport>,
}

impl Session {
    fn logged_in() -> Arc<Self> {
        Arc::new(Self {
            logged_in: AtomicBool::new(true),
            broken: false,
            configured: true,
            asked: AtomicUsize::new(0),
            told: watch::Sender::default(),
        })
    }

    fn logged_out() -> Arc<Self> {
        let session = Self::logged_in();
        session.logged_in.store(false, Ordering::SeqCst);
        session
    }

    fn unknown() -> Arc<Self> {
        Arc::new(Self {
            logged_in: AtomicBool::new(false),
            broken: true,
            configured: true,
            asked: AtomicUsize::new(0),
            told: watch::Sender::default(),
        })
    }

    fn without_client_id() -> Arc<Self> {
        Arc::new(Self {
            logged_in: AtomicBool::new(true),
            broken: false,
            configured: false,
            asked: AtomicUsize::new(0),
            told: watch::Sender::default(),
        })
    }

    /// Publishes where the session stands, only when it differs.
    fn say(&self, session: SessionState) {
        self.told.send_if_modified(|report| {
            let differs = report.session != session;
            report.session = session;
            differs
        });
    }
}

#[async_trait]
impl AuthBackend for Session {
    fn client_id_configured(&self) -> bool {
        self.configured
    }

    async fn status(&self) -> Result<SessionStatus, AuthError> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        if self.broken {
            return Err(AuthError::Network("offline".into()));
        }
        Ok(if self.logged_in.load(Ordering::SeqCst) {
            self.say(SessionState::LoggedIn);
            SessionStatus::LoggedIn
        } else {
            self.say(SessionState::LoggedOut { ended: false });
            SessionStatus::LoggedOut
        })
    }

    async fn login(&self, _client_id: Option<&str>) -> Result<(), AuthError> {
        Err(AuthError::LoggedOut)
    }

    async fn logout(&self) -> Result<(), AuthError> {
        Err(AuthError::LoggedOut)
    }

    async fn cancel(&self) {}

    fn changes(&self) -> watch::Receiver<SessionReport> {
        self.told.subscribe()
    }
}

/// A provider that answers from a script, then with the plays it has.
struct Provider {
    plays: Vec<PlayRecord>,
    script: Mutex<VecDeque<PortError>>,
    calls: AtomicUsize,
}

impl Provider {
    fn with(plays: Vec<PlayRecord>) -> Arc<Self> {
        Arc::new(Self {
            plays,
            script: Mutex::new(VecDeque::new()),
            calls: AtomicUsize::new(0),
        })
    }

    fn failing(kind: PortErrorKind) -> Arc<Self> {
        let provider = Self::with(Vec::new());
        provider
            .script
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push_back(PortError::new(kind, "refused"));
        provider
    }

    fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }
}

#[async_trait]
impl RecentPlaysPort for Provider {
    async fn recently_played(&self, after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if let Some(error) = self
            .script
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .pop_front()
        {
            return Err(error);
        }
        Ok(self
            .plays
            .iter()
            .filter(|play| after.is_none_or(|after| play.played_at > after))
            .cloned()
            .collect())
    }
}

fn play(track: &str, at: i64) -> PlayRecord {
    PlayRecord {
        track_uri: format!("spotify:track:{track}"),
        title: track.to_owned(),
        artists: vec!["Artist".to_owned()],
        played_at: UtcMillis(at),
        context_uri: None,
        source: PlaySource::RecentlyPlayed,
    }
}

fn poller(session: &Arc<Session>, provider: &Arc<Provider>, log: &Arc<InMemoryPlayLog>) -> Poller {
    Poller::new(session.clone(), provider.clone(), log.clone())
}

#[tokio::test]
async fn a_poll_stores_the_plays_and_waits_the_full_interval() {
    let provider = Provider::with(vec![play("one", 1_000), play("two", 2_000)]);
    let log = Arc::new(InMemoryPlayLog::default());

    let wait = poller(&Session::logged_in(), &provider, &log)
        .poll_once()
        .await;

    assert_eq!(wait, INTERVAL);
    assert_eq!(log.recent(10).await.unwrap().len(), 2);
    assert_eq!(log.cursor().await.unwrap(), Some(UtcMillis(2_000)));
}

#[tokio::test]
async fn a_second_poll_asks_only_for_what_came_after_the_first() {
    let provider = Provider::with(vec![play("one", 1_000), play("two", 2_000)]);
    let log = Arc::new(InMemoryPlayLog::default());
    let poller = poller(&Session::logged_in(), &provider, &log);

    poller.poll_once().await;
    poller.poll_once().await;

    assert_eq!(provider.calls(), 2);
    assert_eq!(log.recent(10).await.unwrap().len(), 2, "no duplicates");
}

#[tokio::test]
async fn a_logged_out_session_is_not_polled_and_is_checked_again_soon() {
    let provider = Provider::with(vec![play("one", 1_000)]);
    let log = Arc::new(InMemoryPlayLog::default());

    let wait = poller(&Session::logged_out(), &provider, &log)
        .poll_once()
        .await;

    assert_eq!(wait, LOGGED_OUT_RECHECK);
    assert_eq!(provider.calls(), 0);
    assert_eq!(log.recent(10).await.unwrap(), []);
}

#[tokio::test]
async fn a_session_that_cannot_be_read_is_not_polled_and_is_retried_later() {
    let provider = Provider::with(vec![play("one", 1_000)]);
    let log = Arc::new(InMemoryPlayLog::default());
    Log::listen();

    let wait = poller(&Session::unknown(), &provider, &log)
        .poll_once()
        .await;

    assert_eq!(wait, RETRY);
    assert_eq!(provider.calls(), 0);
    assert_eq!(
        Log::shipped(),
        [
            "WARN elepe_lib::runtime::poller: the session could not be read; \
          not polling recently-played code=\"Network\""
        ]
    );
}

#[tokio::test]
async fn a_rate_limit_is_waited_out_but_never_for_less_than_the_retry_pause() {
    let log = Arc::new(InMemoryPlayLog::default());
    let session = Session::logged_in();
    let waits = [
        (Some(Duration::from_hours(2)), Duration::from_hours(2)),
        (Some(Duration::from_secs(10)), RETRY),
        (None, RETRY),
    ];

    for (retry_after, expected) in waits {
        let provider = Provider::failing(PortErrorKind::RateLimited { retry_after });
        let wait = poller(&session, &provider, &log).poll_once().await;
        assert_eq!(wait, expected, "retry-after {retry_after:?}");
    }
}

#[tokio::test]
async fn an_exhausted_quota_suspends_the_poller_for_an_hour() {
    let provider = Provider::failing(PortErrorKind::QuotaExceeded { retry_after: None });
    let log = Arc::new(InMemoryPlayLog::default());

    let wait = poller(&Session::logged_in(), &provider, &log)
        .poll_once()
        .await;

    assert_eq!(wait, QUOTA_SUSPENSION);
    assert_eq!(wait, Duration::from_hours(1));
}

#[tokio::test]
async fn other_failures_are_retried_later_and_leave_the_log_alone() {
    let log = Arc::new(InMemoryPlayLog::default());
    let session = Session::logged_in();

    for kind in [
        PortErrorKind::Network,
        PortErrorKind::Unauthorized,
        PortErrorKind::Storage,
        PortErrorKind::Unexpected,
    ] {
        let provider = Provider::failing(kind.clone());
        let wait = poller(&session, &provider, &log).poll_once().await;
        assert_eq!(wait, RETRY, "{kind:?}");
    }

    assert_eq!(log.recent(10).await.unwrap(), []);
    assert_eq!(log.cursor().await.unwrap(), None);
}

#[tokio::test]
async fn a_failed_poll_is_made_up_by_the_next_one() {
    let provider = Provider::with(vec![play("one", 1_000)]);
    provider
        .script
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push_back(PortError::new(PortErrorKind::Network, "offline"));
    let log = Arc::new(InMemoryPlayLog::default());
    let poller = poller(&Session::logged_in(), &provider, &log);

    let failed = poller.poll_once().await;
    let recovered = poller.poll_once().await;

    assert_eq!((failed, recovered), (RETRY, INTERVAL));
    assert_eq!(log.recent(10).await.unwrap().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn the_task_polls_at_startup_and_then_once_per_interval() {
    let provider = Provider::with(vec![play("one", 1_000)]);
    let log = Arc::new(InMemoryPlayLog::default());
    let task = tokio::spawn(poller(&Session::logged_in(), &provider, &log).run());

    sleep(Duration::from_secs(1)).await;
    assert_eq!(provider.calls(), 1, "at startup");
    sleep(INTERVAL.saturating_sub(Duration::from_secs(60))).await;
    assert_eq!(provider.calls(), 1, "not before the interval is over");
    sleep(Duration::from_secs(120)).await;
    assert_eq!(provider.calls(), 2, "once the interval is over");

    task.abort();
}

#[tokio::test(start_paused = true)]
async fn the_task_starts_polling_within_a_minute_of_the_login() {
    let provider = Provider::with(vec![play("one", 1_000)]);
    let log = Arc::new(InMemoryPlayLog::default());
    let session = Session::logged_out();
    let task = tokio::spawn(poller(&session, &provider, &log).run());

    sleep(Duration::from_secs(150)).await;
    assert_eq!(provider.calls(), 0, "logged out: no request");
    session.logged_in.store(true, Ordering::SeqCst);
    sleep(LOGGED_OUT_RECHECK + Duration::from_secs(1)).await;

    assert_eq!(provider.calls(), 1);
    assert_eq!(log.recent(10).await.unwrap().len(), 1);
    task.abort();
}

#[tokio::test(start_paused = true)]
async fn a_poll_refused_at_startup_waits_out_the_pause_and_then_catches_up() {
    let provider = Provider::with(vec![play("one", 1_000), play("two", 2_000)]);
    provider
        .script
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push_back(PortError::new(
            PortErrorKind::QuotaExceeded { retry_after: None },
            "refused",
        ));
    let log = Arc::new(InMemoryPlayLog::default());
    log.insert(&[play("one", 1_000)]).await.unwrap();
    log.set_cursor(UtcMillis(1_000)).await.unwrap();

    let running = tokio::spawn(poller(&Session::logged_in(), &provider, &log).run());
    sleep(QUOTA_SUSPENSION.saturating_sub(Duration::from_secs(1))).await;

    assert_eq!(provider.calls(), 1, "nothing more until the sleep ends");
    assert_eq!(log.cursor().await.unwrap(), Some(UtcMillis(1_000)));
    assert_eq!(log.recent(10).await.unwrap(), [play("one", 1_000)]);

    sleep(Duration::from_secs(2)).await;
    assert_eq!(provider.calls(), 2);
    assert_eq!(log.cursor().await.unwrap(), Some(UtcMillis(2_000)));
    assert_eq!(
        log.recent(10).await.unwrap(),
        [play("two", 2_000), play("one", 1_000)]
    );
    running.abort();
}

#[tokio::test]
async fn without_a_client_id_a_poll_counts_as_logged_out_and_writes_nothing() {
    let session = Session::without_client_id();
    let provider = Provider::with(vec![play("one", 1_000)]);
    let log = Arc::new(InMemoryPlayLog::default());
    Log::listen();

    let wait = poller(&session, &provider, &log).poll_once().await;

    assert_eq!(wait, LOGGED_OUT_RECHECK);
    assert_eq!(session.asked.load(Ordering::SeqCst), 0, "no store read");
    assert_eq!(provider.calls(), 0);
    assert_eq!(Log::shipped(), Vec::<String>::new());
}

#[tokio::test(start_paused = true)]
async fn a_session_that_becomes_connected_ends_a_long_sleep() {
    let session = Session::logged_in();
    let provider = Provider::failing(PortErrorKind::QuotaExceeded { retry_after: None });
    let log = Arc::new(InMemoryPlayLog::default());
    let task = tokio::spawn(poller(&session, &provider, &log).run());
    sleep(Duration::from_secs(1)).await;
    // The first poll connected the session itself: that is not a new one.
    assert_eq!(provider.calls(), 1);

    session.say(SessionState::LoggedOut { ended: false });
    sleep(Duration::from_secs(1)).await;
    assert_eq!(provider.calls(), 1, "a logout does not wake it");
    session.say(SessionState::LoggedIn);
    sleep(Duration::from_secs(1)).await;

    assert_eq!(provider.calls(), 2);
    task.abort();
}
