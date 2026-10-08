//! The pure parts of the PKCE flow (RFC 7636): verifier, challenge, state and
//! the authorize URL.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use url::Url;

use super::error::AuthError;

/// Random bytes behind the code verifier: 64 bytes encode to 86 characters,
/// inside the 43 to 128 the RFC allows.
const VERIFIER_BYTES: usize = 64;

/// Random bytes behind the `state` value.
const STATE_BYTES: usize = 32;

/// A code verifier and the challenge derived from it.
pub(super) struct Pkce {
    pub(super) verifier: String,
    pub(super) challenge: String,
}

impl Pkce {
    /// A fresh pair from the operating system's random source.
    pub(super) fn generate() -> Result<Self, AuthError> {
        let verifier = random_token(VERIFIER_BYTES)?;
        let challenge = challenge_for(&verifier);
        Ok(Self {
            verifier,
            challenge,
        })
    }
}

/// An unguessable `state` value.
pub(super) fn new_state() -> Result<String, AuthError> {
    random_token(STATE_BYTES)
}

/// `S256` challenge: `BASE64URL(SHA256(verifier))`.
pub(super) fn challenge_for(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// Compares two `state` values without leaking where they differ.
pub(super) fn states_match(expected: &str, received: &str) -> bool {
    expected.as_bytes().ct_eq(received.as_bytes()).into()
}

/// Everything the authorize URL carries.
pub(super) struct AuthorizeRequest<'a> {
    pub(super) endpoint: &'a Url,
    pub(super) client_id: &'a str,
    pub(super) redirect_uri: &'a str,
    pub(super) scopes: &'a [String],
    pub(super) challenge: &'a str,
    pub(super) state: &'a str,
}

impl AuthorizeRequest<'_> {
    /// The URL the user opens in the browser. There is no client secret.
    pub(super) fn url(&self) -> Url {
        let mut url = self.endpoint.clone();
        url.query_pairs_mut()
            .append_pair("response_type", "code")
            .append_pair("client_id", self.client_id)
            .append_pair("redirect_uri", self.redirect_uri)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", self.challenge)
            .append_pair("state", self.state)
            .append_pair("scope", &self.scopes.join(" "));
        url
    }
}

fn random_token(bytes: usize) -> Result<String, AuthError> {
    let mut buffer = vec![0_u8; bytes];
    getrandom::fill(&mut buffer)
        .map_err(|e| AuthError::Entropy(format!("operating system random source failed: {e}")))?;
    Ok(URL_SAFE_NO_PAD.encode(buffer))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn challenge_matches_the_rfc_7636_test_vector() {
        // RFC 7636, Appendix B.
        assert_eq!(
            challenge_for("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn generated_pairs_are_unique_urlsafe_and_consistent() -> Result<(), AuthError> {
        let first = Pkce::generate()?;
        let second = Pkce::generate()?;

        assert_eq!(first.verifier.len(), 86);
        assert!(
            first
                .verifier
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        );
        assert_ne!(first.verifier, second.verifier);
        assert_eq!(first.challenge, challenge_for(&first.verifier));
        assert_ne!(new_state()?, new_state()?);
        Ok(())
    }

    #[test]
    fn state_comparison_accepts_only_an_exact_match() {
        assert!(states_match("abc123", "abc123"));
        assert!(!states_match("abc123", "abc124"));
        assert!(!states_match("abc123", "abc12"));
        assert!(!states_match("abc123", ""));
    }

    #[test]
    fn the_authorize_url_carries_every_pkce_parameter_and_no_secret() -> Result<(), url::ParseError>
    {
        let endpoint = Url::parse("https://accounts.spotify.com/authorize")?;
        let scopes = vec![
            "user-library-read".to_owned(),
            "user-read-playback-state".to_owned(),
        ];
        let url = AuthorizeRequest {
            endpoint: &endpoint,
            client_id: "client-123",
            redirect_uri: "http://127.0.0.1:8898/callback",
            scopes: &scopes,
            challenge: "challenge-value",
            state: "state-value",
        }
        .url();

        let pairs: std::collections::HashMap<_, _> = url.query_pairs().collect();
        assert_eq!(pairs["response_type"], "code");
        assert_eq!(pairs["client_id"], "client-123");
        assert_eq!(pairs["redirect_uri"], "http://127.0.0.1:8898/callback");
        assert_eq!(pairs["code_challenge_method"], "S256");
        assert_eq!(pairs["code_challenge"], "challenge-value");
        assert_eq!(pairs["state"], "state-value");
        assert_eq!(pairs["scope"], "user-library-read user-read-playback-state");
        assert!(!pairs.contains_key("client_secret"));
        Ok(())
    }
}
