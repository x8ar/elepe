//! Keeping the local play log in step with the provider's recently-played.

use crate::model::UtcMillis;
use crate::ports::{PlayLog, PortResult, RecentPlaysPort};

/// What a poll of recently-played did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PlaySync {
    /// Plays the provider returned.
    pub fetched: usize,
    /// Plays that were not stored before.
    pub added: usize,
    /// The sync cursor after the poll.
    pub cursor: Option<UtcMillis>,
}

/// Fetches the plays after the stored cursor, stores them and moves the
/// cursor to the newest one.
///
/// # Errors
///
/// The first error of the provider or the log. The cursor moves only after
/// the plays are stored, so a failed poll is simply repeated.
pub async fn sync_recent_plays(
    port: &dyn RecentPlaysPort,
    log: &dyn PlayLog,
) -> PortResult<PlaySync> {
    let after = log.cursor().await?;
    let plays = port.recently_played(after).await?;
    // The provider returns at most 50 plays. When more happened since the
    // last poll the oldest are lost; that gap is accepted and the cursor
    // still moves on to the newest play.
    let newest = plays.iter().map(|play| play.played_at).max();
    let added = if plays.is_empty() {
        0
    } else {
        log.insert(&plays).await?
    };
    let cursor = match newest {
        Some(newest) if after.is_none_or(|stored| newest > stored) => {
            log.set_cursor(newest).await?;
            Some(newest)
        }
        _ => after,
    };
    Ok(PlaySync {
        fetched: plays.len(),
        added,
        cursor,
    })
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use async_trait::async_trait;
    use futures::executor::block_on;

    use super::*;
    use crate::ports::{PlayRecord, PlaySource, PortError, PortErrorKind};
    use crate::testing::{FakeRecentPlays, InMemoryPlayLog};

    fn play(uri: &str, at: i64) -> PlayRecord {
        PlayRecord {
            track_uri: uri.into(),
            title: uri.to_uppercase(),
            artists: vec!["Artist".into()],
            played_at: UtcMillis(at),
            context_uri: None,
            source: PlaySource::RecentlyPlayed,
        }
    }

    /// Answers with fixed plays whatever the cursor, and remembers it.
    struct Ignoring {
        plays: Vec<PlayRecord>,
        asked: Mutex<Vec<Option<UtcMillis>>>,
    }

    impl Ignoring {
        fn new(plays: Vec<PlayRecord>) -> Self {
            Self {
                plays,
                asked: Mutex::new(Vec::new()),
            }
        }

        fn asked(&self) -> Vec<Option<UtcMillis>> {
            self.asked.lock().unwrap().clone()
        }
    }

    #[async_trait]
    impl RecentPlaysPort for Ignoring {
        async fn recently_played(&self, after: Option<UtcMillis>) -> PortResult<Vec<PlayRecord>> {
            self.asked.lock().unwrap().push(after);
            Ok(self.plays.clone())
        }
    }

    /// A log whose inserts fail.
    struct FullDisk(InMemoryPlayLog);

    #[async_trait]
    impl PlayLog for FullDisk {
        async fn insert(&self, _plays: &[PlayRecord]) -> PortResult<usize> {
            Err(PortError::new(PortErrorKind::Storage, "disk full"))
        }

        async fn recent(&self, limit: usize) -> PortResult<Vec<PlayRecord>> {
            self.0.recent(limit).await
        }

        async fn cursor(&self) -> PortResult<Option<UtcMillis>> {
            self.0.cursor().await
        }

        async fn set_cursor(&self, cursor: UtcMillis) -> PortResult<()> {
            self.0.set_cursor(cursor).await
        }
    }

    #[test]
    fn a_first_poll_stores_everything_and_puts_the_cursor_on_the_newest_play() {
        let log = InMemoryPlayLog::default();
        let port = FakeRecentPlays::new(vec![play("a", 10), play("b", 30), play("c", 20)]);

        let report = block_on(sync_recent_plays(&port, &log)).unwrap();

        assert_eq!(
            report,
            PlaySync {
                fetched: 3,
                added: 3,
                cursor: Some(UtcMillis(30))
            }
        );
        assert_eq!(block_on(log.recent(10)).unwrap().len(), 3);
        assert_eq!(block_on(log.cursor()), Ok(Some(UtcMillis(30))));
    }

    #[test]
    fn a_later_poll_asks_only_for_plays_after_the_stored_cursor() {
        let log = InMemoryPlayLog::default();
        block_on(log.insert(&[play("a", 10)])).unwrap();
        block_on(log.set_cursor(UtcMillis(10))).unwrap();
        let port = Ignoring::new(vec![]);

        block_on(sync_recent_plays(&port, &log)).unwrap();

        assert_eq!(port.asked(), [Some(UtcMillis(10))]);
    }

    #[test]
    fn a_play_returned_again_is_not_stored_twice() {
        let log = InMemoryPlayLog::default();
        let port = Ignoring::new(vec![play("a", 10), play("b", 20)]);
        block_on(sync_recent_plays(&port, &log)).unwrap();

        let report = block_on(sync_recent_plays(&port, &log)).unwrap();

        assert_eq!((report.fetched, report.added), (2, 0));
        assert_eq!(block_on(log.recent(10)).unwrap().len(), 2);
    }

    #[test]
    fn a_poll_with_nothing_new_leaves_the_cursor_where_it_was() {
        let log = InMemoryPlayLog::default();
        block_on(log.set_cursor(UtcMillis(50))).unwrap();
        let port = FakeRecentPlays::new(vec![play("a", 10)]);

        let report = block_on(sync_recent_plays(&port, &log)).unwrap();

        assert_eq!(
            report,
            PlaySync {
                fetched: 0,
                added: 0,
                cursor: Some(UtcMillis(50))
            }
        );
        assert_eq!(block_on(log.cursor()), Ok(Some(UtcMillis(50))));
    }

    #[test]
    fn a_full_page_of_fifty_still_moves_the_cursor_to_the_newest_play() {
        let log = InMemoryPlayLog::default();
        // The provider keeps at most 50; anything older was missed and that
        // gap is accepted.
        let plays = (0..50).map(|n| play(&format!("t{n}"), 1_000 + n)).collect();
        let port = FakeRecentPlays::new(plays);

        let report = block_on(sync_recent_plays(&port, &log)).unwrap();

        assert_eq!((report.fetched, report.added), (50, 50));
        assert_eq!(report.cursor, Some(UtcMillis(1_049)));
        assert_eq!(block_on(log.cursor()), Ok(Some(UtcMillis(1_049))));
    }

    #[test]
    fn the_cursor_does_not_move_when_the_plays_could_not_be_stored() {
        let log = FullDisk(InMemoryPlayLog::default());
        let port = FakeRecentPlays::new(vec![play("a", 10)]);

        let error = block_on(sync_recent_plays(&port, &log)).unwrap_err();

        assert_eq!(error.kind, PortErrorKind::Storage);
        assert_eq!(block_on(log.cursor()), Ok(None));
    }
}
