//! The log the unit tests read.

use std::cell::RefCell;
use std::io;
use std::sync::Once;

use tracing_subscriber::filter::{LevelFilter, Targets};
use tracing_subscriber::layer::SubscriberExt;

thread_local! {
    /// What this thread has logged.
    static LOG: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// The lines this crate wrote on the test's own thread, which is where the
/// tasks of a test run too: the test runtime has one thread. The subscriber is
/// the binary's only one, because a scoped one can miss a callsite that another
/// thread reached first.
pub struct Log;

impl Log {
    /// Starts this thread's log afresh.
    #[allow(clippy::expect_used, reason = "a second subscriber is a broken test")]
    pub fn listen() {
        static SUBSCRIBE: Once = Once::new();
        SUBSCRIBE.call_once(|| {
            let lines = tracing_subscriber::fmt::layer()
                .with_writer(|| Log)
                .with_ansi(false)
                .without_time();
            let ours = Targets::new().with_target("elepe_lib", LevelFilter::TRACE);
            let subscriber = tracing_subscriber::registry().with(lines).with(ours);
            tracing::subscriber::set_global_default(subscriber).expect("the only subscriber");
        });
        LOG.with_borrow_mut(Vec::clear);
    }

    /// Every line, down to trace, without the padding before its level.
    pub fn lines() -> Vec<String> {
        LOG.with_borrow(|bytes| {
            String::from_utf8_lossy(bytes)
                .lines()
                .map(|line| line.trim_start().to_owned())
                .collect()
        })
    }

    /// The lines a release copy keeps: information and above.
    pub fn shipped() -> Vec<String> {
        let mut lines = Self::lines();
        lines.retain(|line| !line.starts_with("DEBUG") && !line.starts_with("TRACE"));
        lines
    }

    pub fn lines_with(words: &str) -> usize {
        Self::lines()
            .iter()
            .filter(|line| line.contains(words))
            .count()
    }
}

impl io::Write for Log {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        LOG.with_borrow_mut(|log| log.extend_from_slice(bytes));
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
