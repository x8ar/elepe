//! What a log line may hold besides its sentence: the fields of a short, fixed
//! list, each with a value of its own shape.
//!
//! A name that is not on the list, or a value of another shape, is written as
//! [`WITHHELD`]. This holds even when a line passes something it should not,
//! such as an error's text under a listed name.

/// What is written in place of a value the log does not hold.
pub const WITHHELD: &str = "(withheld)";

/// A field's value, as far as the rules care.
#[derive(Debug, Clone, Copy)]
pub enum Value<'a> {
    /// A string, or a value printed with `%` or `?`.
    Text(&'a str),
    /// A whole number.
    Number,
    /// Anything else. An error is one: its text is never written, also when it
    /// looks harmless.
    Other,
}

/// What the value of a listed name must be.
#[derive(Debug, Clone, Copy)]
enum Shape {
    /// ASCII letters and `_`, 32 at most. No digits: Spotify IDs nearly always
    /// hold one.
    Word,
    Number,
    /// One ASCII letter.
    Letter,
    /// ASCII letters, digits, `.`, `+` and `-`, 32 at most.
    Version,
}

/// The longest word or version.
const LONGEST: usize = 32;

/// The names whose values the log holds. `method` and `headers` are left out on
/// purpose: only the request trace of the HTTP client has them, and it is below
/// every level the log is kept at.
const ALLOWED: [(&str, Shape); 18] = [
    ("kind", Shape::Word),
    ("code", Shape::Word),
    ("outcome", Shape::Word),
    ("copy", Shape::Word),
    ("status", Shape::Number),
    ("count", Shape::Number),
    ("retries", Shape::Number),
    ("wait_ms", Shape::Number),
    ("requested", Shape::Number),
    ("found", Shape::Number),
    ("total", Shape::Number),
    ("added", Shape::Number),
    ("removed", Shape::Number),
    ("fetched", Shape::Number),
    ("left_out", Shape::Number),
    ("side", Shape::Letter),
    ("version", Shape::Version),
    ("windows", Shape::Version),
];

/// Whether `text` has from 1 to [`LONGEST`] bytes, all of them `allowed`.
fn made_of(text: &str, allowed: impl Fn(u8) -> bool) -> bool {
    (1..=LONGEST).contains(&text.len()) && text.bytes().all(allowed)
}

/// Whether the log may hold `value` under `name`.
pub fn allows(name: &str, value: Value<'_>) -> bool {
    let Some((_, shape)) = ALLOWED.iter().find(|(listed, _)| *listed == name) else {
        return false;
    };
    match (shape, value) {
        (Shape::Number, Value::Number) => true,
        (Shape::Word, Value::Text(text)) => {
            made_of(text, |byte| byte.is_ascii_alphabetic() || byte == b'_')
        }
        (Shape::Letter, Value::Text(text)) => {
            text.len() == 1 && made_of(text, |byte| byte.is_ascii_alphabetic())
        }
        (Shape::Version, Value::Text(text)) => made_of(text, |byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'+' | b'-')
        }),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::{Value, allows};

    const WORDS: [&str; 4] = ["kind", "code", "outcome", "copy"];
    const NUMBERS: [&str; 11] = [
        "status",
        "count",
        "retries",
        "wait_ms",
        "requested",
        "found",
        "total",
        "added",
        "removed",
        "fetched",
        "left_out",
    ];
    const VERSIONS: [&str; 2] = ["version", "windows"];

    fn assert_text(name: &str, allowed: &[&str], refused: &[&str]) {
        for text in allowed {
            assert!(allows(name, Value::Text(text)), "{name}={text}");
        }
        for text in refused {
            assert!(!allows(name, Value::Text(text)), "{name}={text}");
        }
    }

    #[test]
    fn a_word_is_ascii_letters_and_underscores_up_to_32() {
        for name in WORDS {
            assert_text(
                name,
                &[
                    "Network",
                    "provider_other",
                    "abcdefghijklmnopqrstuvwxyzabcdef",
                ],
                &[
                    "",
                    "abcdefghijklmnopqrstuvwxyzabcdefg",
                    "two words",
                    "4uLU6hMCjMI75M1A2tKUQC",
                    "spotify:album",
                    "caf\u{e9}",
                    r"C:\Users",
                ],
            );
        }
    }

    #[test]
    fn a_number_must_be_recorded_as_a_number() {
        for name in NUMBERS {
            assert!(allows(name, Value::Number), "{name}");
            assert_text(name, &[], &["7", "Network", ""]);
        }
    }

    #[test]
    fn a_side_is_one_letter() {
        assert_text("side", &["A", "D"], &["", "AB", "1", " ", "\u{e9}"]);
    }

    #[test]
    fn a_version_is_letters_digits_dots_and_signs_up_to_32() {
        for name in VERSIONS {
            assert_text(
                name,
                &["1.1.0", "10.0.26300", "2.0.0-rc.1+build5"],
                &["", "1.0 (x)", r"1\0", "123456789012345678901234567890123"],
            );
        }
    }

    #[test]
    fn a_number_is_only_a_number_and_a_word_only_text() {
        for name in WORDS.iter().chain(&["side"]).chain(&VERSIONS) {
            assert!(!allows(name, Value::Number), "{name}");
        }
    }

    #[test]
    fn another_sort_of_value_is_refused_under_every_listed_name() {
        for name in WORDS
            .iter()
            .chain(&NUMBERS)
            .chain(&VERSIONS)
            .chain(&["side"])
        {
            assert!(!allows(name, Value::Other), "{name}");
        }
    }

    #[test]
    fn a_name_that_is_not_listed_holds_nothing() {
        for name in [
            "error", "path", "album", "method", "headers", "message", "Code", "",
        ] {
            assert!(!allows(name, Value::Text("A")), "{name}");
            assert!(!allows(name, Value::Number), "{name}");
        }
    }
}
