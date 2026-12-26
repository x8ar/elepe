//! The check of a Client ID: one question to Spotify before the browser opens.
//!
//! It asks for tokens with a made-up code, so Spotify has to say whether it
//! knows the ID. It holds no login. Its answers have their own reading, apart
//! from the one of a refresh, where a failure never ends the login.

use reqwest::StatusCode;
use reqwest::header::CONTENT_TYPE;
use tracing::info;
use url::Url;

use super::client_id::ClientId;
use super::error::AuthError;
use super::loopback;
use super::pkce::Pkce;
use super::{DEFAULT_REDIRECT_PORT, INVALID_CLIENT, INVALID_GRANT, OAuthError};

/// Sent in the place of an authorization code. It is the same every time and
/// opens nothing.
const MADE_UP_CODE: &str = "elepe-made-up-code";

/// What Spotify said about a Client ID.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Checked {
    /// It knows the ID: it refused only the made-up code.
    Known,
    /// It does not know the ID.
    Unknown,
    /// The whole answer did not arrive in time.
    NoAnswer,
    /// Something else arrived whole, which says nothing about the ID.
    Other,
}

/// Asks Spotify about `client_id`, within the time `http` allows.
pub(super) async fn check(
    http: &reqwest::Client,
    token_url: &Url,
    client_id: &ClientId,
) -> Result<Checked, AuthError> {
    let pkce = Pkce::generate()?;
    let redirect_uri = loopback::redirect_uri_on(DEFAULT_REDIRECT_PORT);
    let body = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs([
            ("grant_type", "authorization_code"),
            ("code", MADE_UP_CODE),
            ("redirect_uri", &redirect_uri),
            ("client_id", client_id.as_str()),
            ("code_verifier", &pkce.verifier),
        ])
        .finish();
    let answer = ask(http, token_url, body).await;
    let (checked, word) = match answer {
        None => (Checked::NoAnswer, "no_answer"),
        Some((status, bytes)) => match refusal(status, &bytes).as_deref() {
            Some(INVALID_CLIENT) => (Checked::Unknown, "unknown"),
            Some(INVALID_GRANT) => (Checked::Known, "known"),
            _ => (Checked::Other, "other"),
        },
    };
    info!(outcome = word, "a Client ID was checked with Spotify");
    Ok(checked)
}

/// The status and the whole body of the answer, or nothing when they did not
/// both arrive.
async fn ask(http: &reqwest::Client, url: &Url, body: String) -> Option<(StatusCode, Vec<u8>)> {
    let response = http
        .post(url.clone())
        .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .ok()?;
    let status = response.status();
    let bytes = response.bytes().await.ok()?;
    Some((status, bytes.to_vec()))
}

/// The OAuth code of a refusal. A 429 says only that Spotify is busy, and
/// tokens that came back by surprise are dropped unread.
fn refusal(status: StatusCode, body: &[u8]) -> Option<String> {
    if !status.is_client_error() || status == StatusCode::TOO_MANY_REQUESTS {
        return None;
    }
    serde_json::from_slice::<OAuthError>(body)
        .ok()
        .map(|refused| refused.error)
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::time::Duration;

    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;
    use crate::auth::REQUEST_TIMEOUT;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    const MADE_UP_ID: &str = "0123456789abcdef0123456789abcdef";

    fn client() -> reqwest::Result<reqwest::Client> {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(REQUEST_TIMEOUT)
            .build()
    }

    async fn asked(url: &str) -> Result<Checked, Box<dyn std::error::Error>> {
        let id = ClientId::parse(MADE_UP_ID)?;
        Ok(check(&client()?, &Url::parse(url)?, &id).await?)
    }

    async fn answering(response: ResponseTemplate) -> Result<Checked, Box<dyn std::error::Error>> {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/api/token"))
            .respond_with(response)
            .mount(&server)
            .await;
        asked(&format!("{}/api/token", server.uri())).await
    }

    fn oauth(status: u16, code: &str) -> ResponseTemplate {
        ResponseTemplate::new(status).set_body_json(serde_json::json!({ "error": code }))
    }

    #[tokio::test]
    async fn invalid_client_is_unknown_and_invalid_grant_is_known() -> Outcome {
        for status in [400, 401] {
            assert_eq!(
                answering(oauth(status, "invalid_client")).await?,
                Checked::Unknown
            );
        }
        assert_eq!(
            answering(oauth(400, "invalid_grant")).await?,
            Checked::Known
        );
        Ok(())
    }

    #[tokio::test]
    async fn every_other_whole_answer_is_other() -> Outcome {
        let tokens = serde_json::json!({
            "access_token": "surprise", "expires_in": 1, "refresh_token": "surprise"
        });
        for (name, response) in [
            ("500", oauth(500, "invalid_client")),
            ("429", oauth(429, "invalid_grant")),
            ("429 plain", ResponseTemplate::new(429)),
            (
                "redirect",
                ResponseTemplate::new(302).insert_header("location", "http://127.0.0.1:1/"),
            ),
            ("another code", oauth(400, "invalid_request")),
            (
                "broken body",
                ResponseTemplate::new(400).set_body_string("{\"error\":"),
            ),
            ("tokens", ResponseTemplate::new(200).set_body_json(tokens)),
        ] {
            assert_eq!(answering(response).await?, Checked::Other, "{name}");
        }
        Ok(())
    }

    /// A server that reads the request and then does what `answer` says: write
    /// it and close, or with none, stay silent.
    async fn raw(answer: Option<&'static str>) -> std::io::Result<String> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let url = format!("http://{}/api/token", listener.local_addr()?);
        tokio::spawn(async move {
            let mut held = Vec::new();
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut request = [0; 4096];
                let _ = stream.read(&mut request).await;
                match answer {
                    Some(text) => {
                        let _ = stream.write_all(text.as_bytes()).await;
                        let _ = stream.shutdown().await;
                    }
                    None => held.push(stream),
                }
            }
        });
        Ok(url)
    }

    #[tokio::test]
    async fn a_dropped_connection_and_a_body_cut_short_are_no_answer() -> Outcome {
        let cut = "HTTP/1.1 400 Bad Request\r\ncontent-length: 500\r\n\r\n{\"error\":";
        for answer in ["", cut] {
            assert_eq!(
                asked(&raw(Some(answer)).await?).await?,
                Checked::NoAnswer,
                "{answer:?}"
            );
        }
        Ok(())
    }

    /// The clock is paused, so nothing waits the real 15 seconds.
    #[tokio::test(start_paused = true)]
    async fn fifteen_seconds_of_silence_are_no_answer() -> Outcome {
        let url = raw(None).await?;
        let began = tokio::time::Instant::now();

        assert_eq!(asked(&url).await?, Checked::NoAnswer);

        assert!(began.elapsed() >= Duration::from_secs(15));
        Ok(())
    }

    #[tokio::test]
    async fn the_question_holds_no_login() -> Outcome {
        let server = MockServer::start().await;
        let url = format!("{}/api/token", server.uri());

        asked(&url).await?;
        asked(&url).await?;

        let sent = server.received_requests().await.unwrap_or_default();
        let forms: Vec<HashMap<String, String>> = sent
            .iter()
            .map(|r| url::form_urlencoded::parse(&r.body).into_owned().collect())
            .collect();
        assert_eq!(forms.len(), 2, "one request for each question");
        let mut names: Vec<&str> = forms[0].keys().map(String::as_str).collect();
        names.sort_unstable();
        assert_eq!(
            names,
            [
                "client_id",
                "code",
                "code_verifier",
                "grant_type",
                "redirect_uri"
            ]
        );
        assert_eq!(forms[0]["grant_type"], "authorization_code");
        assert_eq!(forms[0]["code"], MADE_UP_CODE);
        assert_eq!(forms[0]["client_id"], MADE_UP_ID);
        assert_eq!(forms[0]["redirect_uri"], "http://127.0.0.1:8898/callback");
        assert!((43..=128).contains(&forms[0]["code_verifier"].len()));
        assert_ne!(forms[0]["code_verifier"], forms[1]["code_verifier"]);
        Ok(())
    }
}
