//! Classification of non-success Spotify responses.
//!
//! Spotify reports errors as `{"error": {"status", "message", "reason"}}`
//! (Web API) or `{"error": "...", "error_description": "..."}` (accounts
//! service). The `reason` is the most reliable signal, so it is consulted
//! before the status code.
//!
//! The `QUOTA_EXCEEDED` signal is **provisional**: its exact shape has not
//! been captured from a live account yet (see `tests/fixtures/README.md`).
//! It is therefore detected from the body in either envelope, regardless of
//! the status code.

use std::time::Duration;

use serde::Deserialize;

use super::error::HttpError;
use super::redact;

/// Longest error message kept from a response body.
const MAX_MESSAGE_CHARS: usize = 200;

/// What the client should do about an error response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Failure {
    /// The app's quota is exhausted: stop, and pause that kind of request.
    Quota(Option<Duration>),
    /// Throttled: wait for `Retry-After` and retry.
    RateLimited(Option<Duration>),
    /// A `5xx`: back off and retry.
    Server(u16),
    /// Final, report to the caller.
    Terminal(HttpError),
}

#[derive(Debug, Deserialize)]
struct Envelope {
    error: Option<ErrorField>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum ErrorField {
    Object {
        message: Option<String>,
        reason: Option<String>,
    },
    Code(String),
}

impl ErrorField {
    fn reason(&self) -> Option<&str> {
        match self {
            Self::Object { reason, .. } => reason.as_deref(),
            Self::Code(code) => Some(code),
        }
    }

    fn message(&self) -> Option<&str> {
        match self {
            Self::Object { message, .. } => message.as_deref(),
            Self::Code(code) => Some(code),
        }
    }
}

/// Decides how to react to a non-success, non-`401` response.
pub(super) fn classify(status: u16, retry_after: Option<Duration>, body: &[u8]) -> Failure {
    let error = serde_json::from_slice::<Envelope>(body)
        .ok()
        .and_then(|envelope| envelope.error);
    let reason = error
        .as_ref()
        .and_then(ErrorField::reason)
        .unwrap_or_default();

    if reason.eq_ignore_ascii_case("QUOTA_EXCEEDED") {
        return Failure::Quota(retry_after);
    }
    if reason.eq_ignore_ascii_case("NO_ACTIVE_DEVICE") {
        return Failure::Terminal(HttpError::NoActiveDevice);
    }
    if reason.eq_ignore_ascii_case("PREMIUM_REQUIRED") {
        return Failure::Terminal(HttpError::PremiumRequired);
    }
    // UNVERIFIED shape (403 with this reason): pinned by a fixture, to be
    // confirmed against a device with a fixed volume (see `tests/fixtures/README.md`).
    if reason.eq_ignore_ascii_case("VOLUME_CONTROL_DISALLOW") {
        return Failure::Terminal(HttpError::Unsupported);
    }
    match status {
        429 => Failure::RateLimited(retry_after),
        500..=599 => Failure::Server(status),
        404 => Failure::Terminal(HttpError::NotFound),
        _ => Failure::Terminal(HttpError::Api {
            status,
            message: safe_message(error.as_ref().and_then(ErrorField::message)),
        }),
    }
}

fn safe_message(message: Option<&str>) -> String {
    let Some(message) = message else {
        return "no error details".to_owned();
    };
    redact::secrets(message)
        .chars()
        .take(MAX_MESSAGE_CHARS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_is_detected_from_the_reason_whatever_the_status() {
        let body = br#"{"error":{"status":403,"message":"x","reason":"QUOTA_EXCEEDED"}}"#;

        assert_eq!(classify(403, None, body), Failure::Quota(None));
        assert_eq!(
            classify(429, Some(Duration::from_secs(3)), body),
            Failure::Quota(Some(Duration::from_secs(3)))
        );
    }

    #[test]
    fn a_quota_keeps_the_wait_the_provider_gives() {
        let body = br#"{"error":{"status":429,"message":"x","reason":"QUOTA_EXCEEDED"}}"#;
        let wait = Duration::from_hours(6);

        assert_eq!(classify(429, Some(wait), body), Failure::Quota(Some(wait)));
        assert_eq!(classify(429, None, body), Failure::Quota(None));
    }

    #[test]
    fn quota_is_detected_in_the_accounts_envelope_too() {
        let body = br#"{"error":"quota_exceeded","error_description":"nope"}"#;

        assert_eq!(classify(400, None, body), Failure::Quota(None));
    }

    #[test]
    fn a_device_that_disallows_volume_control_is_not_a_plain_403() {
        let body = br#"{"error":{"status":403,"message":"x","reason":"VOLUME_CONTROL_DISALLOW"}}"#;
        let other = br#"{"error":{"status":403,"message":"x","reason":"UNKNOWN"}}"#;

        assert_eq!(
            classify(403, None, body),
            Failure::Terminal(HttpError::Unsupported)
        );
        assert!(matches!(
            classify(403, None, other),
            Failure::Terminal(HttpError::Api { status: 403, .. })
        ));
    }

    #[test]
    fn a_plain_429_is_retryable_with_its_delay() {
        assert_eq!(
            classify(429, Some(Duration::from_secs(2)), b""),
            Failure::RateLimited(Some(Duration::from_secs(2)))
        );
    }

    #[test]
    fn server_errors_are_retryable() {
        assert_eq!(classify(503, None, b"<html>"), Failure::Server(503));
    }

    #[test]
    fn long_messages_are_truncated() {
        let body = format!(r#"{{"error":{{"message":"{}"}}}}"#, "x".repeat(500));

        let failure = classify(400, None, body.as_bytes());

        assert!(
            matches!(
                &failure,
                Failure::Terminal(HttpError::Api { message, .. })
                    if message.chars().count() == MAX_MESSAGE_CHARS
            ),
            "{failure:?}"
        );
    }

    #[test]
    fn unparseable_bodies_still_classify_by_status() {
        assert_eq!(
            classify(400, None, b"nope"),
            Failure::Terminal(HttpError::Api {
                status: 400,
                message: "no error details".into()
            })
        );
    }
}
