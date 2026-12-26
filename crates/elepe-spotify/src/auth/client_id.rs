//! The Spotify Client ID and who holds it.
//!
//! The ID is public and is not a secret, but it names the listener's own app,
//! so nothing here prints it.

use std::fmt;
use std::io;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use thiserror::Error;

/// How many characters a Client ID has.
const LENGTH: usize = 32;

/// A Spotify Client ID. Its `Debug` prints no value.
#[derive(Clone, PartialEq, Eq)]
pub struct ClientId(String);

/// Why a text is not a Client ID. It never holds the text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum ClientIdRefused {
    /// Nothing but spaces and line breaks.
    #[error("the Client ID is empty")]
    Empty,
    /// Not 32 hexadecimal characters.
    #[error("the Client ID is not 32 letters and numbers")]
    Shape,
}

impl ClientId {
    /// The ID in `text`: exactly 32 hexadecimal characters once the spaces and
    /// line breaks around them are removed. Every text that comes from outside
    /// is judged here.
    pub fn parse(text: &str) -> Result<Self, ClientIdRefused> {
        let text = text.trim();
        if text.is_empty() {
            return Err(ClientIdRefused::Empty);
        }
        if text.len() != LENGTH || !text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err(ClientIdRefused::Shape);
        }
        Ok(Self(text.to_owned()))
    }

    /// An ID taken as it is, whatever its shape: the variable as the examples
    /// read it, and the made-up IDs of tests.
    pub fn unchecked(text: impl Into<String>) -> Self {
        Self(text.into())
    }

    /// The text, to send to Spotify or to save.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for ClientId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ClientId(..)")
    }
}

/// The Client ID in force, shared by everyone who uses it. It is read at each
/// use, so a change needs no restart.
#[derive(Debug, Clone, Default)]
pub struct ClientIds(Arc<Mutex<Option<ClientId>>>);

impl ClientIds {
    /// A holder that starts with `id`.
    pub fn new(id: Option<ClientId>) -> Self {
        Self(Arc::new(Mutex::new(id)))
    }

    /// The ID in force, if there is one.
    pub fn current(&self) -> Option<ClientId> {
        self.slot().clone()
    }

    /// Puts `id` in force for every clone of this holder.
    pub fn set(&self, id: Option<ClientId>) {
        *self.slot() = id;
    }

    fn slot(&self) -> MutexGuard<'_, Option<ClientId>> {
        // A plain value: a poisoned lock is still consistent.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Where a Client ID is kept between runs. The shell implements it.
pub trait ClientIdFile: Send + Sync {
    /// Saves `id` and gives the one that was kept before.
    fn save(&self, id: &ClientId) -> io::Result<Option<ClientId>>;
}

#[cfg(test)]
mod tests {
    use super::*;

    const MADE_UP: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn parse_takes_32_hexadecimal_characters_and_trims_what_is_around_them() {
        for text in [
            MADE_UP.to_owned(),
            format!("  {MADE_UP} "),
            format!("\r\n{MADE_UP}\n"),
            MADE_UP.to_uppercase(),
        ] {
            let id = ClientId::parse(&text).map(|id| id.as_str().to_owned());

            assert_eq!(id.as_deref(), Ok(text.trim()), "{text:?}");
        }
    }

    #[test]
    fn parse_refuses_every_other_shape() {
        for text in [
            MADE_UP[..31].to_owned(),
            format!("{MADE_UP}0"),
            format!("{MADE_UP}01234567"),
            format!("g{}", &MADE_UP[1..]),
            format!("{} {}", &MADE_UP[..16], &MADE_UP[17..]),
            // 32 bytes and not 32 characters.
            format!("\u{e9}{}", &MADE_UP[2..]),
        ] {
            assert_eq!(
                ClientId::parse(&text).err(),
                Some(ClientIdRefused::Shape),
                "{text:?}"
            );
        }
    }

    #[test]
    fn parse_tells_an_empty_text_apart() {
        for text in ["", "   ", "\r\n\t"] {
            assert_eq!(
                ClientId::parse(text).err(),
                Some(ClientIdRefused::Empty),
                "{text:?}"
            );
        }
    }

    #[test]
    fn nothing_printed_for_debugging_holds_the_value() {
        let ids = ClientIds::new(Some(ClientId::unchecked(MADE_UP)));

        let printed = format!("{:?} {ids:?}", ids.current());

        assert!(printed.contains("ClientId"), "{printed}");
        assert!(!printed.contains("0123"), "{printed}");
    }

    #[test]
    fn every_clone_of_the_holder_sees_the_id_set_last() {
        let ids = ClientIds::default();
        let other = ids.clone();
        assert_eq!(other.current(), None);

        ids.set(Some(ClientId::unchecked("first")));
        assert_eq!(other.current(), Some(ClientId::unchecked("first")));

        ids.set(None);
        assert_eq!(other.current(), None);
    }
}
