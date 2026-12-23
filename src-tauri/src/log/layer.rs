//! The layer that turns a `tracing` event of our own crates into one line.
//!
//! A line is the time in UTC, the level, the sentence and the fields:
//! `2026-10-08T12:34:56.789Z WARN shelf sync failed kind=Network`. Spans are
//! not written, and nothing of another crate is taken, at any level.

use std::error::Error;
use std::fmt::{self, Write as _};
use std::time::{SystemTime, UNIX_EPOCH};

use elepe_core::model::UtcMillis;
use tracing::field::{Field, Visit};
use tracing::{Event, Subscriber};
use tracing_subscriber::Layer;
use tracing_subscriber::filter::{LevelFilter, Targets};
use tracing_subscriber::layer::Context;
use tracing_subscriber::registry::LookupSpan;

use super::fields::{self, Value};

/// The level the app's log is kept at, in both copies. It is a constant: no
/// setting and no environment variable changes it.
pub const LEVEL: LevelFilter = LevelFilter::INFO;

/// The start of the targets of our own crates: `elepe_lib`, `elepe_core`,
/// `elepe_spotify` and `elepe_store`.
const OURS: &str = "elepe";

/// Where the lines go.
pub trait LineSink: Send + Sync + 'static {
    /// Takes one whole line, without a line break.
    fn line(&self, text: &str);
}

/// The layer that hands `sink` the lines of our own crates from `level` up.
pub fn layer<S>(sink: impl LineSink, level: LevelFilter) -> impl Layer<S>
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    Lines { sink }.with_filter(Targets::new().with_target(OURS, level))
}

struct Lines<K> {
    sink: K,
}

impl<S: Subscriber, K: LineSink> Layer<S> for Lines<K> {
    fn on_event(&self, event: &Event<'_>, _context: Context<'_, S>) {
        let mut written = Written::default();
        event.record(&mut written);
        let line = format!(
            "{} {}{}{}",
            now().to_rfc3339(),
            event.metadata().level(),
            written.sentence,
            written.fields
        );
        self.sink.line(&line);
    }
}

pub(super) fn now() -> UtcMillis {
    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    UtcMillis(i64::try_from(since_epoch.as_millis()).unwrap_or(i64::MAX))
}

/// What one event writes, each part with the space before it.
#[derive(Default)]
struct Written {
    sentence: String,
    fields: String,
}

impl Written {
    /// Writes `name=text`, or the name alone with [`fields::WITHHELD`] when the
    /// rules do not let the value through.
    fn field(&mut self, name: &str, value: Value<'_>, text: &dyn fmt::Display) {
        let text: &dyn fmt::Display = if fields::allows(name, value) {
            text
        } else {
            &fields::WITHHELD
        };
        // Writing to a String does not fail.
        let _ = write!(self.fields, " {name}={text}");
    }

    fn number(&mut self, field: &Field, number: &dyn fmt::Display) {
        self.field(field.name(), Value::Number, number);
    }

    fn text(&mut self, field: &Field, text: &str) {
        self.field(field.name(), Value::Text(text), &text);
    }
}

impl Visit for Written {
    /// The sentence of a line arrives here, as does every value printed with
    /// `%` or `?`.
    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        let text = format!("{value:?}");
        if field.name() == "message" {
            let _ = write!(self.sentence, " {text}");
        } else {
            self.text(field, &text);
        }
    }

    /// A string is never the sentence, not even under the name `message`.
    fn record_str(&mut self, field: &Field, value: &str) {
        self.text(field, value);
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.number(field, &value);
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.number(field, &value);
    }

    fn record_u128(&mut self, field: &Field, value: u128) {
        self.number(field, &value);
    }

    fn record_i128(&mut self, field: &Field, value: i128) {
        self.number(field, &value);
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        self.field(field.name(), Value::Other, &value);
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.field(field.name(), Value::Other, &value);
    }

    fn record_bytes(&mut self, field: &Field, _value: &[u8]) {
        self.field(field.name(), Value::Other, &fields::WITHHELD);
    }

    fn record_error(&mut self, field: &Field, value: &(dyn Error + 'static)) {
        self.field(field.name(), Value::Other, &value);
    }
}

#[cfg(test)]
mod tests {
    use std::error::Error;
    use std::io;
    use std::sync::{Arc, Mutex};
    use std::time::{SystemTime, UNIX_EPOCH};

    use elepe_core::model::UtcMillis;
    use tracing::field::debug as debugged;
    use tracing_subscriber::filter::LevelFilter;
    use tracing_subscriber::layer::SubscriberExt;

    use super::{LEVEL, LineSink, layer};

    // Every test writes from callsites of its own, never from a shared helper:
    // a scoped subscriber can miss a callsite that another thread reached first.

    #[derive(Clone, Default)]
    struct Memory(Arc<Mutex<Vec<String>>>);

    impl LineSink for Memory {
        fn line(&self, text: &str) {
            self.0.lock().unwrap().push(text.to_owned());
        }
    }

    /// The lines `write` gave a layer at `level`, as they were handed over.
    fn written_at(level: LevelFilter, write: impl FnOnce()) -> Vec<String> {
        let sink = Memory::default();
        let subscriber = tracing_subscriber::registry().with(layer(sink.clone(), level));
        tracing::subscriber::with_default(subscriber, write);
        sink.0.lock().unwrap().clone()
    }

    /// The lines of the shipped log, without their times.
    fn shipped(write: impl FnOnce()) -> Vec<String> {
        untimed(written_at(LEVEL, write))
    }

    fn untimed(lines: Vec<String>) -> Vec<String> {
        lines
            .into_iter()
            .map(|line| line.split_once(' ').unwrap().1.to_owned())
            .collect()
    }

    fn now() -> String {
        let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        UtcMillis(i64::try_from(since.as_millis()).unwrap()).to_rfc3339()
    }

    #[test]
    fn a_line_holds_the_utc_time_the_level_the_sentence_and_the_fields() {
        let before = now();

        let lines = written_at(LEVEL, || {
            tracing::warn!(kind = "Network", retries = 3_u32, "shelf sync failed");
        });

        let after = now();
        let [line] = lines.as_slice() else {
            panic!("{lines:?}")
        };
        let (time, rest) = line.split_once(' ').unwrap();
        assert!(before.as_str() <= time && time <= after.as_str(), "{time}");
        assert_eq!(time.len(), "2026-10-08T12:34:56.789Z".len());
        assert_eq!(rest, "WARN shelf sync failed kind=Network retries=3");
    }

    #[test]
    fn every_allowed_shape_is_written_as_its_value() {
        let lines = shipped(|| {
            tracing::error!(
                code = "provider_other",
                status = Some(503_u16),
                wait_ms = 1_500_u64,
                requested = 2_usize,
                side = %'B',
                windows = "10.0.26300",
                version = display("1.1.0"),
                "a line"
            );
        });

        assert_eq!(
            lines,
            [
                "ERROR a line code=provider_other status=503 wait_ms=1500 requested=2 \
              side=B windows=10.0.26300 version=1.1.0"
            ]
        );
    }

    #[test]
    fn a_field_with_no_value_is_not_written() {
        let lines = shipped(|| {
            tracing::warn!(status = None::<u16>, wait_ms = None::<u64>, "no answer");
        });

        assert_eq!(lines, ["WARN no answer"]);
    }

    #[test]
    fn an_unknown_name_keeps_the_name_and_loses_the_value() {
        let lines = shipped(|| {
            tracing::info!(album = "planted-album", tracks = 9_u32, "an album");
        });

        assert_eq!(lines, ["INFO an album album=(withheld) tracks=(withheld)"]);
    }

    #[test]
    fn an_error_under_a_listed_name_is_withheld() {
        let error = io::Error::new(io::ErrorKind::NotFound, r"C:\Users\planted\elepe.db");
        // One plain word, which the shape of a word would let through.
        let word = io::Error::other("Plantedname");

        let lines = shipped(|| {
            tracing::warn!(
                kind = display(&error),
                code = debugged(&error),
                outcome = &word as &(dyn Error + 'static),
                "failed"
            );
        });

        assert_eq!(
            lines,
            ["WARN failed kind=(withheld) code=(withheld) outcome=(withheld)"]
        );
    }

    #[test]
    fn a_value_of_the_wrong_shape_is_withheld() {
        let lines = shipped(|| {
            tracing::warn!(
                kind = "two words",
                total = "12",
                retries = true,
                wait_ms = 1.5_f64,
                side = "AB",
                version = 3_u32,
                "shapes"
            );
        });

        assert_eq!(
            lines,
            [
                "WARN shapes kind=(withheld) total=(withheld) retries=(withheld) \
              wait_ms=(withheld) side=(withheld) version=(withheld)"
            ]
        );
    }

    #[test]
    fn only_a_fixed_sentence_is_a_message() {
        let text = String::from("planted title");

        let lines = shipped(|| {
            tracing::info!(message = text.as_str());
        });

        assert_eq!(lines, ["INFO message=(withheld)"]);
    }

    #[test]
    fn a_line_of_a_library_is_dropped_at_every_level() {
        let lines = written_at(LevelFilter::TRACE, || {
            tracing::error!(target: "hyper", "a library failed");
            tracing::trace!(target: "tauri::app", "a library traced");
        });

        assert_eq!(lines, Vec::<String>::new());
    }

    #[test]
    fn the_lines_of_each_of_our_crates_are_taken() {
        let lines = shipped(|| {
            tracing::info!(target: "elepe_lib::window", "the shell");
            tracing::info!(target: "elepe_core::shelf", "the core");
            tracing::info!(target: "elepe_spotify::auth", "the adapter");
            tracing::info!(target: "elepe_store::db", "the store");
        });

        assert_eq!(
            lines,
            [
                "INFO the shell",
                "INFO the core",
                "INFO the adapter",
                "INFO the store"
            ]
        );
    }

    #[test]
    fn the_shipped_level_is_information() {
        assert_eq!(LEVEL, LevelFilter::INFO);

        let lines = shipped(|| {
            tracing::trace!("a trace");
            tracing::debug!("a detail");
            tracing::info!("kept");
        });

        assert_eq!(lines, ["INFO kept"]);
    }

    #[test]
    fn a_lower_level_takes_the_details_too() {
        let lines = untimed(written_at(LevelFilter::DEBUG, || {
            tracing::trace!("a trace of the detailed log");
            tracing::debug!("a detail of the detailed log");
        }));

        assert_eq!(lines, ["DEBUG a detail of the detailed log"]);
    }
}
