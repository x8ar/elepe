//! Log redaction: tokens and credentials must never reach `tracing` output
//! or error messages.
//!
//! Two complementary tools:
//!
//! - [`headers`] renders a header map for logging with sensitive values
//!   masked, so the client can trace requests safely.
//! - [`secrets`] scrubs free-form text (response bodies, error messages)
//!   for bearer tokens and well-known credential fields.
//!
//! Redaction fails closed: if the scrubbing patterns ever fail to compile,
//! the whole text is replaced.

use std::sync::LazyLock;

use regex::Regex;
use reqwest::header::HeaderMap;

/// Replacement for any masked value.
pub const REDACTED: &str = "[REDACTED]";

/// Header names whose values are credentials.
const SENSITIVE_HEADERS: [&str; 4] = [
    "authorization",
    "proxy-authorization",
    "cookie",
    "set-cookie",
];

static BEARER: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]+").ok());

static FIELDS: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r#"(?i)(\b(?:access_token|refresh_token|client_secret|code_verifier|code)"?\s*[:=]\s*"?)[^"&\s,}]+"#,
    )
    .ok()
});

/// Masks bearer/basic credentials and token-like fields (`access_token`,
/// `refresh_token`, `client_secret`, `code_verifier`, `code`) in free text,
/// in both JSON (`"key": "value"`) and form (`key=value`) notation.
pub fn secrets(input: &str) -> String {
    let (Some(bearer), Some(fields)) = (BEARER.as_ref(), FIELDS.as_ref()) else {
        return REDACTED.to_owned();
    };
    let masked = bearer.replace_all(input, format!("$1 {REDACTED}"));
    fields
        .replace_all(&masked, format!("${{1}}{REDACTED}"))
        .into_owned()
}

/// Renders headers as `name: value` pairs for logging, masking the values
/// of credential headers.
pub fn headers(map: &HeaderMap) -> String {
    map.iter()
        .map(|(name, value)| {
            if SENSITIVE_HEADERS.contains(&name.as_str()) {
                format!("{name}: {REDACTED}")
            } else {
                format!("{name}: {}", String::from_utf8_lossy(value.as_bytes()))
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

#[cfg(test)]
mod tests {
    use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderValue};

    use super::*;

    #[test]
    fn masks_bearer_tokens() {
        let out = secrets("failed with Bearer BQD-abc.def_123 today");

        assert_eq!(out, "failed with Bearer [REDACTED] today");
    }

    #[test]
    fn masks_json_token_fields() {
        let out = secrets(r#"{"access_token":"AAA","refresh_token": "BBB","expires_in":3600}"#);

        assert!(!out.contains("AAA") && !out.contains("BBB"), "{out}");
        assert!(out.contains("expires_in"), "{out}");
    }

    #[test]
    fn masks_form_encoded_credentials() {
        let out = secrets("grant_type=authorization_code&code=XYZ&code_verifier=VER&redirect=1");

        assert!(!out.contains("XYZ") && !out.contains("VER"), "{out}");
        assert!(out.contains("grant_type=authorization_code"), "{out}");
    }

    #[test]
    fn leaves_innocent_text_alone() {
        let text = "Player command failed: No active device found (status_code 404)";

        assert_eq!(secrets(text), text);
    }

    #[test]
    fn masks_credential_headers_only() {
        let mut map = HeaderMap::new();
        map.insert(AUTHORIZATION, HeaderValue::from_static("Bearer top-secret"));
        map.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

        let out = headers(&map);

        assert!(out.contains("authorization: [REDACTED]"), "{out}");
        assert!(out.contains("content-type: application/json"), "{out}");
        assert!(!out.contains("top-secret"), "{out}");
    }
}
