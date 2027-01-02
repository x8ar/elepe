//! The key that opens the database and its copies.

use std::fmt;

use rusqlite::Connection;

/// How many bytes a key has.
const BYTES: usize = 32;

/// The key of a database, as 64 hexadecimal digits. Its [`Debug`](fmt::Debug)
/// output never shows it.
#[derive(Clone, PartialEq, Eq)]
pub struct DatabaseKey(String);

impl DatabaseKey {
    /// The key made of `bytes`, which must be random: they are used as they
    /// are, and nothing is added to make a weak one stronger.
    pub fn new(bytes: [u8; BYTES]) -> Self {
        let digits = bytes.iter().flat_map(|byte| [byte >> 4, byte & 0xf]);
        Self(
            digits
                .filter_map(|digit| char::from_digit(digit.into(), 16))
                .collect(),
        )
    }

    /// The key that [`expose`](Self::expose) gave. `None` is any other text.
    pub fn parse(text: &str) -> Option<Self> {
        let whole = text.len() == 2 * BYTES && text.bytes().all(|byte| byte.is_ascii_hexdigit());
        whole.then(|| Self(text.to_ascii_lowercase()))
    }

    /// The key itself. Call this only to store it.
    pub fn expose(&self) -> &str {
        &self.0
    }

    /// The key as `SQLCipher` takes one that it must use as it is.
    pub(crate) fn raw(&self) -> String {
        format!("x'{}'", self.0)
    }

    /// Gives the key to a connection, before anything else is asked of it. A
    /// wrong one shows at the first read.
    pub(crate) fn unlock(&self, conn: &Connection) -> rusqlite::Result<()> {
        conn.pragma_update(None, "key", self.raw())
    }
}

impl fmt::Debug for DatabaseKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("DatabaseKey([REDACTED])")
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// The key of every test.
    pub(crate) fn key() -> DatabaseKey {
        DatabaseKey::new([0xa7; BYTES])
    }

    #[test]
    fn a_key_is_read_back_as_it_was_stored() {
        let mut bytes = [0; BYTES];
        bytes[0] = 0x0f;
        bytes[31] = 0xf0;

        let key = DatabaseKey::new(bytes);

        assert_eq!(key.expose(), format!("0f{}f0", "00".repeat(30)));
        assert_eq!(DatabaseKey::parse(key.expose()), Some(key.clone()));
        assert_eq!(
            DatabaseKey::parse(&key.expose().to_uppercase()),
            Some(key.clone())
        );
    }

    #[test]
    fn a_text_of_another_shape_is_no_key() {
        for text in [
            String::new(),
            "a7".repeat(31),
            "a7".repeat(33),
            "g7".repeat(32),
            format!("{}'", "a".repeat(63)),
            "é".repeat(32),
        ] {
            assert_eq!(DatabaseKey::parse(&text), None, "{text}");
        }
    }

    #[test]
    fn a_printed_key_shows_nothing_of_it() {
        assert_eq!(format!("{:?}", key()), "DatabaseKey([REDACTED])");
    }
}
