//! Log redaction tests. They live in their own test binary because they
//! install a thread-local `tracing` subscriber, and `tracing` caches callsite
//! interest process-wide: sharing a binary with tests that emit spans on other
//! threads made the captured output intermittently empty.

mod common;

use std::io;
use std::sync::{Arc, Mutex};

use common::{FakeTokens, TestResult, client_for};
use elepe_spotify::http::{AccessToken, ApiRequest};
use serde_json::json;
use tracing_subscriber::fmt::MakeWriter;
use wiremock::matchers::header;
use wiremock::{Mock, MockServer, ResponseTemplate};

/// Collects `tracing` output so tests can assert on what would be logged.
#[derive(Clone, Default)]
struct LogBuffer(Arc<Mutex<Vec<u8>>>);

impl io::Write for LogBuffer {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if let Ok(mut inner) = self.0.lock() {
            inner.extend_from_slice(buf);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl<'a> MakeWriter<'a> for LogBuffer {
    type Writer = Self;

    fn make_writer(&'a self) -> Self::Writer {
        self.clone()
    }
}

impl LogBuffer {
    fn contents(&self) -> String {
        self.0
            .lock()
            .map(|inner| String::from_utf8_lossy(&inner).into_owned())
            .unwrap_or_default()
    }
}

#[tokio::test]
async fn tokens_never_reach_the_logs() -> TestResult {
    let logs = LogBuffer::default();
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_writer(logs.clone())
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);
    let server = MockServer::start().await;
    Mock::given(header("authorization", "Bearer old-token"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    Mock::given(header("authorization", "Bearer new-token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;
    let client = client_for(&server, FakeTokens::rotating())?;

    client.send(ApiRequest::get("me")).await?;

    let output = logs.contents();
    assert!(
        output.contains("authorization: [REDACTED]"),
        "headers are traced, redacted: {output}"
    );
    assert!(!output.contains("old-token"), "{output}");
    assert!(!output.contains("new-token"), "{output}");
    Ok(())
}

#[test]
fn access_tokens_do_not_print_their_value() {
    let token = AccessToken::new("super-secret");

    assert!(!format!("{token:?}").contains("super-secret"));
    assert_eq!(token.expose(), "super-secret");
}
