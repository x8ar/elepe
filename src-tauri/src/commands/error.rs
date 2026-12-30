//! The error the webview sees.

use elepe_core::error::DomainError;
use elepe_core::ports::{PortError, PortErrorKind};
use elepe_core::turntable::Fault;
use elepe_spotify::auth::AuthError;
use serde::Serialize;
use ts_rs::TS;

use crate::runtime::DriverError;

/// Stable, machine-readable failure identifiers. The UI maps them to copy; the
/// strings are part of the IPC contract and never change meaning.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub enum ErrorCode {
    /// There is no Client ID yet.
    MissingClientId,
    /// An auth setting could not be used.
    InvalidConfig,
    /// Spotify does not know the client ID.
    ClientIdUnknown,
    /// The entered client ID is nothing but spaces.
    ClientIdEmpty,
    /// The entered text does not have the shape of a client ID.
    ClientIdShape,
    /// The client ID could not be saved.
    ClientIdNotSaved,
    /// A login is already waiting for the browser.
    LoginInProgress,
    /// The loopback port for the redirect could not be bound.
    LoginPortUnavailable,
    /// The system browser could not be opened.
    BrowserUnavailable,
    /// The browser never came back.
    LoginTimeout,
    /// The redirect did not belong to this login attempt.
    LoginRejected,
    /// The user declined access in the browser.
    LoginDenied,
    /// Spotify refused the request.
    SpotifyRejected,
    /// There is no valid session.
    LoggedOut,
    /// Spotify could not be reached.
    Network,
    /// The OS credential store failed.
    CredentialStore,
    /// Spotify asked Elepé to slow down.
    RateLimited,
    /// There is no Spotify device to ask.
    NoDevice,
    /// The account needs Premium.
    PremiumRequired,
    /// The device has a fixed volume that cannot be changed from here.
    VolumeUnsupported,
    /// Elepé's Spotify request quota is used up.
    QuotaExceeded,
    /// The requested album is not on the shelf.
    NotFound,
    /// The local database failed.
    Storage,
    /// The turntable cannot do that in its current state.
    NotAllowed,
    /// The record has nothing that can be played.
    NothingToPlay,
    /// The record has no such side or track.
    UnknownTarget,
    /// The turntable driver is no longer running.
    TurntableStopped,
    /// Anything else; the details stay in the backend.
    Unexpected,
}

impl ErrorCode {
    /// The word the log gets for this code: the variant's name.
    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::MissingClientId => "MissingClientId",
            Self::InvalidConfig => "InvalidConfig",
            Self::ClientIdUnknown => "ClientIdUnknown",
            Self::ClientIdEmpty => "ClientIdEmpty",
            Self::ClientIdShape => "ClientIdShape",
            Self::ClientIdNotSaved => "ClientIdNotSaved",
            Self::LoginInProgress => "LoginInProgress",
            Self::LoginPortUnavailable => "LoginPortUnavailable",
            Self::BrowserUnavailable => "BrowserUnavailable",
            Self::LoginTimeout => "LoginTimeout",
            Self::LoginRejected => "LoginRejected",
            Self::LoginDenied => "LoginDenied",
            Self::SpotifyRejected => "SpotifyRejected",
            Self::LoggedOut => "LoggedOut",
            Self::Network => "Network",
            Self::CredentialStore => "CredentialStore",
            Self::RateLimited => "RateLimited",
            Self::NoDevice => "NoDevice",
            Self::PremiumRequired => "PremiumRequired",
            Self::VolumeUnsupported => "VolumeUnsupported",
            Self::QuotaExceeded => "QuotaExceeded",
            Self::NotFound => "NotFound",
            Self::Storage => "Storage",
            Self::NotAllowed => "NotAllowed",
            Self::NothingToPlay => "NothingToPlay",
            Self::UnknownTarget => "UnknownTarget",
            Self::TurntableStopped => "TurntableStopped",
            Self::Unexpected => "Unexpected",
        }
    }
}

/// A failed command. Messages are fixed English sentences and never embed
/// provider text, so no secret can travel through an error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../ui/src/ipc/bindings/")]
pub struct IpcError {
    /// What went wrong, for the UI to switch on.
    pub code: ErrorCode,
    /// A sentence safe to show as a fallback.
    pub message: String,
    /// Whether trying the same action again can succeed.
    pub retryable: bool,
}

impl IpcError {
    /// Every error is made here, so this writes the one line of a command that
    /// failed. Build one only for an error that is returned to the screen.
    fn new(code: ErrorCode, message: &str, retryable: bool) -> Self {
        tracing::warn!(code = code.code(), "a command failed");
        Self {
            code,
            message: message.to_owned(),
            retryable,
        }
    }
}

impl IpcError {
    /// The preferences could not be written to disk.
    pub(crate) fn preferences_not_saved() -> Self {
        Self::new(
            ErrorCode::Storage,
            "Your display preferences could not be saved.",
            true,
        )
    }

    /// Some of the listener's data may still be here.
    pub(crate) fn not_deleted() -> Self {
        Self::new(
            ErrorCode::Storage,
            "Not everything was deleted. Try again.",
            true,
        )
    }

    /// The log folder could not be shown.
    pub(crate) fn log_folder_not_opened() -> Self {
        Self::new(ErrorCode::Unexpected, "Log folder did not open.", true)
    }

    /// The window refused a change.
    pub(crate) fn window_refused() -> Self {
        Self::new(
            ErrorCode::Unexpected,
            "The window could not be changed.",
            false,
        )
    }
}

impl IpcError {
    /// A player failure on a volume command. It goes through the same
    /// classification as every device fault ([`Fault::from_kind`]), so the UI
    /// has one set of copy for them. `PortError::message` is not forwarded.
    pub(crate) fn for_volume(error: &PortError) -> Self {
        use ErrorCode as C;
        match Fault::from_kind(&error.kind) {
            Fault::NoDevice => Self::new(C::NoDevice, "There is no Spotify device to ask.", false),
            Fault::PremiumRequired => Self::new(
                C::PremiumRequired,
                "Spotify Premium is required to control the volume.",
                false,
            ),
            Fault::Unauthorized => Self::new(
                C::LoggedOut,
                "There is no valid Spotify session. Log in again.",
                false,
            ),
            Fault::RateLimited => Self::new(
                C::RateLimited,
                "Spotify asked Elepé to slow down. Try again in a little while.",
                true,
            ),
            Fault::QuotaExceeded => Self::new(
                C::QuotaExceeded,
                "Elepé has used up its Spotify request quota. Try again later.",
                false,
            ),
            Fault::Unreachable => Self::new(C::Network, "Spotify could not be reached.", true),
            Fault::VolumeUnsupported => Self::new(
                C::VolumeUnsupported,
                "This device does not let its volume be changed from here.",
                false,
            ),
            Fault::Unexpected => Self::new(
                C::Unexpected,
                "Something went wrong with the player.",
                false,
            ),
        }
    }
}

impl From<&AuthError> for IpcError {
    fn from(error: &AuthError) -> Self {
        use ErrorCode as C;
        // The inner strings of `AuthError` are for logs and are deliberately
        // not forwarded: the copy below is fixed.
        match error {
            AuthError::MissingClientId => Self::new(
                C::MissingClientId,
                "Elepé needs your Client ID first.",
                false,
            ),
            AuthError::InvalidConfig(_) => Self::new(
                C::InvalidConfig,
                "A Spotify setting is wrong. Fix it, then restart Elepé.",
                false,
            ),
            AuthError::ClientIdEmpty => {
                Self::new(C::ClientIdEmpty, "Paste your Client ID here first.", true)
            }
            AuthError::ClientIdShape => Self::new(
                C::ClientIdShape,
                "That is not a Client ID. Copy it again from Spotify.",
                true,
            ),
            AuthError::ClientIdNotSaved => Self::new(
                C::ClientIdNotSaved,
                "Elepé could not save it. Try again.",
                true,
            ),
            AuthError::ClientIdUnknown => Self::new(
                C::ClientIdUnknown,
                "Spotify does not know this code. Copy \"Client\u{a0}ID\", not \"Client\u{a0}secret\".",
                true,
            ),
            AuthError::LoginInProgress => Self::new(
                C::LoginInProgress,
                "A login is already waiting for the browser.",
                false,
            ),
            AuthError::Bind(_) => Self::new(
                C::LoginPortUnavailable,
                "Elepé could not get ready. Restart your computer and try again.",
                true,
            ),
            AuthError::Browser(_) => Self::new(
                C::BrowserUnavailable,
                "The system browser could not be opened.",
                true,
            ),
            AuthError::Timeout => Self::new(
                C::LoginTimeout,
                "Ten minutes passed. Try again when you are ready.",
                true,
            ),
            AuthError::InvalidCallback => Self::new(
                C::LoginRejected,
                "The browser response did not belong to this login. Please try again.",
                true,
            ),
            AuthError::Denied => Self::new(
                C::LoginDenied,
                "Access was not granted in the browser.",
                true,
            ),
            AuthError::Provider(_) => Self::new(
                C::SpotifyRejected,
                "Spotify said no. Try again later.",
                false,
            ),
            AuthError::LoggedOut => Self::new(
                C::LoggedOut,
                "Your login ended. Connect to Spotify again.",
                false,
            ),
            AuthError::Network(_) => Self::new(
                C::Network,
                "Spotify did not answer. Check your internet.",
                true,
            ),
            AuthError::Store(_) => Self::new(
                C::CredentialStore,
                "Elepé could not use your login. Restart your computer.",
                false,
            ),
            // Entropy and decoding failures, and any variant added later.
            _ => Self::new(C::Unexpected, "Something went wrong. Restart Elepé.", false),
        }
    }
}

impl From<&PortError> for IpcError {
    fn from(error: &PortError) -> Self {
        use ErrorCode as C;
        // `PortError::message` is for logs and is deliberately not forwarded.
        match error.kind {
            PortErrorKind::Unauthorized => Self::new(
                C::LoggedOut,
                "Your login ended. Connect to Spotify again.",
                false,
            ),
            PortErrorKind::RateLimited { .. } => Self::new(
                C::RateLimited,
                "Spotify asked Elepé to slow down. Try again in a little while.",
                true,
            ),
            PortErrorKind::QuotaExceeded { .. } => Self::new(
                C::QuotaExceeded,
                "Elepé asked Spotify too often. Try again later.",
                false,
            ),
            PortErrorKind::Network => Self::new(
                C::Network,
                "Spotify did not answer. Check your internet.",
                true,
            ),
            PortErrorKind::NotFound => Self::new(
                C::NotFound,
                "That album is not on your shelf. Choose another one.",
                false,
            ),
            PortErrorKind::Storage => Self::new(
                C::Storage,
                "Your shelf could not be opened. Restart Elepé.",
                false,
            ),
            // Playback kinds do not occur on the shelf, and any kind added later.
            _ => Self::new(C::Unexpected, "Something went wrong. Restart Elepé.", false),
        }
    }
}

impl From<&DomainError> for IpcError {
    fn from(error: &DomainError) -> Self {
        use ErrorCode as C;
        // The state and command names inside the error are for logs and are
        // deliberately not forwarded.
        match error {
            DomainError::InvalidTransition { .. } => Self::new(
                C::NotAllowed,
                "The turntable cannot do that right now.",
                false,
            ),
            DomainError::EmptyAlbum | DomainError::BlankSide(_) => {
                Self::new(C::NothingToPlay, "That record has nothing to play.", false)
            }
            DomainError::UnknownSide(_) | DomainError::UnknownTrack(_) => Self::new(
                C::UnknownTarget,
                "That side or track is not on this record.",
                false,
            ),
            // A packing mismatch is a bug, and so is any variant added later.
            _ => Self::new(C::Unexpected, "Something went wrong.", false),
        }
    }
}

impl From<&DriverError> for IpcError {
    fn from(error: &DriverError) -> Self {
        match error {
            DriverError::Domain(refused) => Self::from(refused),
            DriverError::Stopped => Self::new(
                ErrorCode::TurntableStopped,
                "The turntable has stopped. Restart Elepé.",
                false,
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use elepe_core::ports::PortErrorKind;
    use elepe_spotify::auth::TokenStoreError;

    use super::*;
    use crate::test_log::Log;

    /// Every `AuthError` and the code and retry hint the UI receives.
    fn table() -> Vec<(AuthError, ErrorCode, bool)> {
        vec![
            (
                AuthError::MissingClientId,
                ErrorCode::MissingClientId,
                false,
            ),
            (
                AuthError::InvalidConfig("port".into()),
                ErrorCode::InvalidConfig,
                false,
            ),
            (AuthError::ClientIdUnknown, ErrorCode::ClientIdUnknown, true),
            (AuthError::ClientIdEmpty, ErrorCode::ClientIdEmpty, true),
            (AuthError::ClientIdShape, ErrorCode::ClientIdShape, true),
            (
                AuthError::ClientIdNotSaved,
                ErrorCode::ClientIdNotSaved,
                true,
            ),
            (
                AuthError::LoginInProgress,
                ErrorCode::LoginInProgress,
                false,
            ),
            (
                AuthError::Bind("in use".into()),
                ErrorCode::LoginPortUnavailable,
                true,
            ),
            (
                AuthError::Browser("none".into()),
                ErrorCode::BrowserUnavailable,
                true,
            ),
            (AuthError::Timeout, ErrorCode::LoginTimeout, true),
            (AuthError::InvalidCallback, ErrorCode::LoginRejected, true),
            (AuthError::Denied, ErrorCode::LoginDenied, true),
            (
                AuthError::Provider("invalid_client".into()),
                ErrorCode::SpotifyRejected,
                false,
            ),
            (AuthError::LoggedOut, ErrorCode::LoggedOut, false),
            (
                AuthError::Entropy("rng".into()),
                ErrorCode::Unexpected,
                false,
            ),
            (AuthError::Network("down".into()), ErrorCode::Network, true),
            (
                AuthError::Decode("shape".into()),
                ErrorCode::Unexpected,
                false,
            ),
            (
                AuthError::Store(TokenStoreError("locked".into())),
                ErrorCode::CredentialStore,
                false,
            ),
        ]
    }

    #[test]
    fn every_auth_error_maps_to_a_stable_code_and_retry_hint() {
        for (error, code, retryable) in table() {
            let mapped = IpcError::from(&error);
            assert_eq!(
                (mapped.code, mapped.retryable),
                (code, retryable),
                "{error:?}"
            );
            assert!(!mapped.message.is_empty(), "{error:?}");
        }
    }

    /// Every kind of port failure and the code and retry hint the UI receives.
    fn port_table() -> Vec<(PortErrorKind, ErrorCode, bool)> {
        vec![
            (PortErrorKind::Unauthorized, ErrorCode::LoggedOut, false),
            (
                PortErrorKind::RateLimited {
                    retry_after: Some(Duration::from_secs(30)),
                },
                ErrorCode::RateLimited,
                true,
            ),
            (
                PortErrorKind::QuotaExceeded { retry_after: None },
                ErrorCode::QuotaExceeded,
                false,
            ),
            (PortErrorKind::Network, ErrorCode::Network, true),
            (PortErrorKind::NotFound, ErrorCode::NotFound, false),
            (PortErrorKind::Storage, ErrorCode::Storage, false),
            (PortErrorKind::NoActiveDevice, ErrorCode::Unexpected, false),
            (PortErrorKind::PremiumRequired, ErrorCode::Unexpected, false),
            (PortErrorKind::Unexpected, ErrorCode::Unexpected, false),
        ]
    }

    #[test]
    fn every_port_error_maps_to_a_stable_code_and_retry_hint() {
        for (kind, code, retryable) in port_table() {
            let mapped = IpcError::from(&PortError::new(kind.clone(), "detail"));
            assert_eq!(
                (mapped.code, mapped.retryable),
                (code, retryable),
                "{kind:?}"
            );
            assert!(!mapped.message.is_empty(), "{kind:?}");
        }
    }

    /// Every error a shelf command (the list, the sync, the sides) can answer,
    /// with what the listener reads: what happened, then what to do.
    fn shelf_table() -> Vec<(IpcError, &'static str)> {
        let auth = |error: AuthError| IpcError::from(&error);
        let port = |kind| IpcError::from(&PortError::new(kind, "detail"));
        let ended = "Your login ended. Connect to Spotify again.";
        let offline = "Spotify did not answer. Check your internet.";
        let restart = "Something went wrong. Restart Elepé.";
        vec![
            (
                auth(AuthError::InvalidConfig("port".into())),
                "A Spotify setting is wrong. Fix it, then restart Elepé.",
            ),
            (
                auth(AuthError::Provider("invalid_client".into())),
                "Spotify said no. Try again later.",
            ),
            (auth(AuthError::LoggedOut), ended),
            (auth(AuthError::Network("down".into())), offline),
            (
                auth(AuthError::Store(TokenStoreError("locked".into()))),
                "Elepé could not use your login. Restart your computer.",
            ),
            (auth(AuthError::Decode("shape".into())), restart),
            (port(PortErrorKind::Unauthorized), ended),
            (
                port(PortErrorKind::RateLimited { retry_after: None }),
                "Spotify asked Elepé to slow down. Try again in a little while.",
            ),
            (
                port(PortErrorKind::QuotaExceeded { retry_after: None }),
                "Elepé asked Spotify too often. Try again later.",
            ),
            (port(PortErrorKind::Network), offline),
            (
                port(PortErrorKind::NotFound),
                "That album is not on your shelf. Choose another one.",
            ),
            (
                port(PortErrorKind::Storage),
                "Your shelf could not be opened. Restart Elepé.",
            ),
            (port(PortErrorKind::Unexpected), restart),
            (
                IpcError::from(&DriverError::Stopped),
                "The turntable has stopped. Restart Elepé.",
            ),
        ]
    }

    #[test]
    fn every_error_a_shelf_command_can_answer_says_what_to_do_next() {
        for (error, text) in shelf_table() {
            assert_eq!(error.message, text, "{:?}", error.code);
            assert_eq!(text.matches('.').count(), 2, "{text}");
            let lower = text.to_lowercase();
            for word in ["playlist", "credential", "quota", "session", "elepe_"] {
                assert!(!lower.contains(word), "{text}");
            }
        }
    }

    #[test]
    fn a_client_id_refusal_reads_as_the_approved_words() {
        for (error, text) in [
            (AuthError::ClientIdEmpty, "Paste your Client ID here first."),
            (
                AuthError::ClientIdShape,
                "That is not a Client ID. Copy it again from Spotify.",
            ),
            (
                AuthError::ClientIdUnknown,
                "Spotify does not know this code. Copy \"Client\u{a0}ID\", not \"Client\u{a0}secret\".",
            ),
            (
                AuthError::ClientIdNotSaved,
                "Elepé could not save it. Try again.",
            ),
        ] {
            assert_eq!(IpcError::from(&error).message, text);
        }
    }

    /// Every error a command can answer.
    fn every_answer() -> Vec<IpcError> {
        let mut all: Vec<IpcError> = table()
            .into_iter()
            .map(|(error, _, _)| IpcError::from(&error))
            .collect();
        for (kind, _, _) in port_table() {
            let error = PortError::new(kind, "");
            all.push(IpcError::from(&error));
            all.push(IpcError::for_volume(&error));
        }
        all.extend(
            domain_table()
                .into_iter()
                .map(|(error, _, _)| IpcError::from(&error)),
        );
        all.push(IpcError::from(&DriverError::Stopped));
        all.push(IpcError::preferences_not_saved());
        all.push(IpcError::log_folder_not_opened());
        all.push(IpcError::window_refused());
        all
    }

    /// The message is the listener's last resort, and a release copy can show
    /// any of them: no word of programming, no variable.
    #[test]
    fn no_message_holds_a_word_of_programming() {
        let all = every_answer();
        assert!(all.len() > 40);
        for IpcError { message, .. } in all {
            let lower = message.to_lowercase();
            let words: Vec<&str> = lower
                .split(|c: char| !(c.is_alphanumeric() || c == '_'))
                .collect();
            for word in ["pkce", "token", "port", "loopback", "playlist"] {
                assert!(!words.contains(&word), "{message}");
            }
            assert!(!lower.contains("environment variable"), "{message}");
            assert!(!lower.contains("elepe_"), "{message}");
        }
    }

    #[test]
    fn port_error_text_never_reaches_the_webview() {
        for (kind, _, _) in port_table() {
            let leaky = PortError::new(kind, "Bearer abc.def at /home/someone/elepe.db");
            let mapped = IpcError::from(&leaky);

            assert!(!mapped.message.contains("abc.def"), "{mapped:?}");
            assert!(!mapped.message.contains("someone"), "{mapped:?}");
        }
    }

    /// Every refusal the turntable can make and the code and retry hint the
    /// UI receives.
    fn domain_table() -> Vec<(DomainError, ErrorCode, bool)> {
        vec![
            (
                DomainError::InvalidTransition {
                    state: "playing",
                    command: "flip",
                },
                ErrorCode::NotAllowed,
                false,
            ),
            (DomainError::EmptyAlbum, ErrorCode::NothingToPlay, false),
            (DomainError::BlankSide('B'), ErrorCode::NothingToPlay, false),
            (DomainError::UnknownSide(7), ErrorCode::UnknownTarget, false),
            (
                DomainError::UnknownTrack(9),
                ErrorCode::UnknownTarget,
                false,
            ),
            (DomainError::PlanMismatch, ErrorCode::Unexpected, false),
            (DomainError::InvalidSideLimit, ErrorCode::Unexpected, false),
        ]
    }

    #[test]
    fn every_turntable_refusal_maps_to_a_stable_code_and_retry_hint() {
        for (error, code, retryable) in domain_table() {
            let mapped = IpcError::from(&error);
            assert_eq!(
                (mapped.code, mapped.retryable),
                (code, retryable),
                "{error:?}"
            );
            assert!(!mapped.message.is_empty(), "{error:?}");
        }
    }

    #[test]
    fn a_stopped_driver_is_its_own_code_and_a_refusal_keeps_its_own() {
        let stopped = IpcError::from(&DriverError::Stopped);
        let refused = IpcError::from(&DriverError::Domain(DomainError::UnknownSide(3)));

        assert_eq!(
            (stopped.code, stopped.retryable),
            (ErrorCode::TurntableStopped, false)
        );
        assert_eq!(refused.code, ErrorCode::UnknownTarget);
    }

    #[test]
    fn turntable_messages_never_echo_the_refusal_details() {
        for (error, _, _) in domain_table() {
            let mapped = IpcError::from(&error);

            assert!(!mapped.message.contains("playing"), "{mapped:?}");
            assert!(!mapped.message.contains('7'), "{mapped:?}");
        }
    }

    #[test]
    fn turntable_codes_serialize_as_screaming_snake_case() {
        let codes = [
            (ErrorCode::NotAllowed, "NOT_ALLOWED"),
            (ErrorCode::NothingToPlay, "NOTHING_TO_PLAY"),
            (ErrorCode::UnknownTarget, "UNKNOWN_TARGET"),
            (ErrorCode::TurntableStopped, "TURNTABLE_STOPPED"),
        ];
        for (code, wire) in codes {
            assert_eq!(serde_json::to_value(code).unwrap(), wire);
        }
    }

    #[test]
    fn every_error_code_has_its_name_as_the_word_for_the_log() {
        let table = [
            (ErrorCode::MissingClientId, "MissingClientId"),
            (ErrorCode::InvalidConfig, "InvalidConfig"),
            (ErrorCode::ClientIdUnknown, "ClientIdUnknown"),
            (ErrorCode::ClientIdEmpty, "ClientIdEmpty"),
            (ErrorCode::ClientIdShape, "ClientIdShape"),
            (ErrorCode::ClientIdNotSaved, "ClientIdNotSaved"),
            (ErrorCode::LoginInProgress, "LoginInProgress"),
            (ErrorCode::LoginPortUnavailable, "LoginPortUnavailable"),
            (ErrorCode::BrowserUnavailable, "BrowserUnavailable"),
            (ErrorCode::LoginTimeout, "LoginTimeout"),
            (ErrorCode::LoginRejected, "LoginRejected"),
            (ErrorCode::LoginDenied, "LoginDenied"),
            (ErrorCode::SpotifyRejected, "SpotifyRejected"),
            (ErrorCode::LoggedOut, "LoggedOut"),
            (ErrorCode::Network, "Network"),
            (ErrorCode::CredentialStore, "CredentialStore"),
            (ErrorCode::RateLimited, "RateLimited"),
            (ErrorCode::NoDevice, "NoDevice"),
            (ErrorCode::PremiumRequired, "PremiumRequired"),
            (ErrorCode::VolumeUnsupported, "VolumeUnsupported"),
            (ErrorCode::QuotaExceeded, "QuotaExceeded"),
            (ErrorCode::NotFound, "NotFound"),
            (ErrorCode::Storage, "Storage"),
            (ErrorCode::NotAllowed, "NotAllowed"),
            (ErrorCode::NothingToPlay, "NothingToPlay"),
            (ErrorCode::UnknownTarget, "UnknownTarget"),
            (ErrorCode::TurntableStopped, "TurntableStopped"),
            (ErrorCode::Unexpected, "Unexpected"),
        ];

        for (code, word) in table {
            assert_eq!(code.code(), word, "{code:?}");
            assert!(word.len() <= 32, "{word}");
            assert!(word.chars().all(|c| c.is_ascii_alphabetic()), "{word}");
        }
    }

    #[test]
    fn codes_serialize_as_screaming_snake_case() {
        let json = serde_json::to_value(IpcError::from(&AuthError::MissingClientId)).unwrap();
        assert_eq!(json["code"], "MISSING_CLIENT_ID");
        assert_eq!(json["retryable"], false);

        let json = serde_json::to_value(IpcError::from(&AuthError::Timeout)).unwrap();
        assert_eq!(json["code"], "LOGIN_TIMEOUT");
        assert_eq!(json["retryable"], true);
    }

    #[test]
    fn a_wait_that_cannot_start_or_ends_says_what_to_do() {
        let timeout = IpcError::from(&AuthError::Timeout);
        let port = IpcError::from(&AuthError::Bind("in use".into()));

        assert_eq!(
            timeout.message,
            "Ten minutes passed. Try again when you are ready."
        );
        assert_eq!(
            port.message,
            "Elepé could not get ready. Restart your computer and try again."
        );
    }

    #[test]
    fn messages_are_fixed_sentences_never_provider_text() {
        let a = IpcError::from(&AuthError::Network("alpha".into()));
        let b = IpcError::from(&AuthError::Network("beta".into()));

        assert_eq!(a.message, b.message);
    }

    /// The one line of a command that failed with `code`.
    fn failed(code: ErrorCode) -> String {
        format!(
            "WARN elepe_lib::commands::error: a command failed code=\"{}\"",
            code.code()
        )
    }

    /// Every way an error of a command is made, and the code it must record.
    fn made() -> Vec<(Box<dyn Fn() -> IpcError>, ErrorCode)> {
        let mut made: Vec<(Box<dyn Fn() -> IpcError>, ErrorCode)> = Vec::new();
        for (error, code, _) in table() {
            made.push((Box::new(move || IpcError::from(&error)), code));
        }
        for (kind, code, _) in port_table() {
            let error = PortError::new(kind, "detail at /home/someone");
            made.push((Box::new(move || IpcError::from(&error)), code));
        }
        for (error, code, _) in domain_table() {
            // A refusal that comes through the driver is recorded once too.
            let driver = DriverError::Domain(error.clone());
            made.push((Box::new(move || IpcError::from(&error)), code));
            made.push((Box::new(move || IpcError::from(&driver)), code));
        }
        made.push((
            Box::new(|| IpcError::from(&DriverError::Stopped)),
            ErrorCode::TurntableStopped,
        ));
        made.push((
            Box::new(IpcError::preferences_not_saved),
            ErrorCode::Storage,
        ));
        made.push((Box::new(IpcError::window_refused), ErrorCode::Unexpected));
        made.push((
            Box::new(IpcError::log_folder_not_opened),
            ErrorCode::Unexpected,
        ));
        made.push((
            Box::new(|| {
                IpcError::for_volume(&PortError::new(PortErrorKind::Unsupported, "detail"))
            }),
            ErrorCode::VolumeUnsupported,
        ));
        made
    }

    #[test]
    fn every_error_made_writes_one_warning_with_its_code() {
        for (make, code) in made() {
            Log::listen();

            let error = make();

            assert_eq!(Log::lines(), [failed(code)], "{error:?}");
        }
    }

    #[test]
    fn a_copy_of_an_error_writes_nothing_more() {
        Log::listen();
        let error = IpcError::from(&DriverError::Stopped);

        let copy = error.clone();

        assert_eq!(copy, error);
        assert_eq!(Log::lines(), [failed(ErrorCode::TurntableStopped)]);
    }
}
