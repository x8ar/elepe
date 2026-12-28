//! The adapter against stand-in servers on this computer. Nothing here leaves
//! it, and nothing here can run a file.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::time::Duration;

use elepe_core::update::{Problem, Progress, UpdateSource, Version};
use serde_json::{Value, json};
use tauri::App;
use tauri::http::HeaderName;
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};
use tauri_plugin_updater::Error;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::{PluginSource, problem};

type TestResult = Result<(), Box<dyn std::error::Error>>;

/// The version of the copy that looks.
const RUNNING: &str = "1.1.0";

/// How long a test waits for the other side of a connection.
const PATIENCE: Duration = Duration::from_secs(10);

/// A download nobody watches.
fn quiet() -> Progress {
    Progress::new(|_| {})
}

/// The name the answer gives to this system.
fn system() -> String {
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        os => os,
    };
    format!("{os}-{}", std::env::consts::ARCH)
}

/// A copy at version `running` whose settings name `endpoint` and `key`.
fn copy(
    running: &str,
    endpoint: &str,
    key: &str,
) -> Result<App<MockRuntime>, Box<dyn std::error::Error>> {
    let mut context = mock_context(noop_assets());
    context.package_info_mut().version = Version::parse(running)?;
    context.config_mut().plugins.0.insert(
        "updater".into(),
        json!({ "endpoints": [endpoint], "pubkey": key, "requireSignedVersion": true }),
    );
    Ok(mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)?)
}

/// An answer that names `version` and its file for this system.
fn answer(version: &str, file: &str, signature: &str) -> Value {
    json!({
        "version": version,
        "platforms": { system(): { "url": file, "signature": signature } },
    })
}

/// A server whose `latest.json` answers `response`.
async fn stand_in(response: ResponseTemplate) -> MockServer {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/latest.json"))
        .respond_with(response)
        .mount(&server)
        .await;
    server
}

fn address(server: &MockServer) -> String {
    format!("{}/latest.json", server.uri())
}

/// What a look of a copy at `RUNNING` makes of `response`.
async fn looked(response: ResponseTemplate) -> Result<Option<Version>, Box<dyn std::error::Error>> {
    let server = stand_in(response).await;
    let app = copy(RUNNING, &address(&server), "")?;
    PluginSource::local(app.handle().clone())
        .look()
        .await
        .map_err(|problem| format!("{problem:?}").into())
}

async fn problem_of(response: ResponseTemplate) -> Result<Problem, Box<dyn std::error::Error>> {
    let server = stand_in(response).await;
    let app = copy(RUNNING, &address(&server), "")?;
    match PluginSource::local(app.handle().clone()).look().await {
        Err(problem) => Ok(problem),
        Ok(found) => Err(format!("a look was taken: {found:?}").into()),
    }
}

fn json_body(body: &Value) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(body)
}

/// Accepts one connection, reads its request and hands the stream to `serve`.
/// Gives the address of the server.
fn raw_server(serve: impl FnOnce(TcpStream) + Send + 'static) -> std::io::Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let base = format!("http://{}", listener.local_addr()?);
    std::thread::spawn(move || {
        let Ok((mut stream, _)) = listener.accept() else {
            return;
        };
        let _ = stream.set_read_timeout(Some(PATIENCE));
        let mut request = [0; 4096];
        if stream.read(&mut request).is_ok() {
            serve(stream);
        }
    });
    Ok(base)
}

/// Says when the other side has closed `stream`.
fn tell_when_closed(mut stream: TcpStream, closed: &mpsc::Sender<bool>) {
    let mut rest = [0; 64];
    // Reading ends at once with nothing, or with a reset. Running out of
    // patience means the connection is still open.
    let ended = match stream.read(&mut rest) {
        Ok(read) => read == 0,
        Err(error) => error.kind() == std::io::ErrorKind::ConnectionReset,
    };
    let _ = stream.flush();
    let _ = closed.send(ended);
}

/// Waits for `tell_when_closed` without holding up the runtime, which has to
/// close the connection.
async fn was_closed(closed: mpsc::Receiver<bool>) -> Result<bool, Box<dyn std::error::Error>> {
    Ok(tokio::task::spawn_blocking(move || closed.recv_timeout(PATIENCE)).await??)
}

#[tokio::test]
async fn an_answer_that_is_not_whole_is_a_bad_answer() -> TestResult {
    let file = "http://127.0.0.1:9/setup.exe";
    let no_address = json!({ "version": "1.2.0", "platforms": { system(): { "signature": "s" } } });
    let no_signature = json!({ "version": "1.2.0", "platforms": { system(): { "url": file } } });
    let another_system = json!({
        "version": "1.2.0",
        "platforms": { "plan9-mips": { "url": file, "signature": "s" } },
    });
    let too_long = format!("1.2.0-{}", "a".repeat(40));
    let cases = [
        ("not found", ResponseTemplate::new(404)),
        ("a failing server", ResponseTemplate::new(500)),
        (
            "not JSON",
            ResponseTemplate::new(200).set_body_string("<html>"),
        ),
        ("no version", json_body(&json!({ "platforms": {} }))),
        ("no file address", json_body(&no_address)),
        ("no signature", json_body(&no_signature)),
        ("no entry for this system", json_body(&another_system)),
        (
            "a version too long",
            json_body(&answer(&too_long, file, "s")),
        ),
        (
            "a version that is not semver",
            json_body(&answer("latest", file, "s")),
        ),
    ];
    for (case, response) in cases {
        assert_eq!(problem_of(response).await?, Problem::BadAnswer, "{case}");
    }
    Ok(())
}

#[tokio::test]
async fn an_equal_or_lower_version_is_nothing_higher() -> TestResult {
    for version in [RUNNING, "1.0.9", "0.9.0"] {
        let body = answer(version, "http://127.0.0.1:9/setup.exe", "s");
        assert_eq!(looked(json_body(&body)).await?, None, "{version}");
    }
    Ok(())
}

#[tokio::test]
async fn versions_are_compared_as_numbers() -> TestResult {
    let server = stand_in(json_body(&answer(
        "1.10.0",
        "http://127.0.0.1:9/setup.exe",
        "s",
    )))
    .await;
    let app = copy("1.9.0", &address(&server), "")?;
    let found = PluginSource::local(app.handle().clone()).look().await;
    assert_eq!(found, Ok(Some(Version::new(1, 10, 0))));
    Ok(())
}

#[tokio::test]
async fn an_address_that_nothing_answers_at_is_unreachable() -> TestResult {
    let gone = TcpListener::bind("127.0.0.1:0")?;
    let endpoint = format!("http://{}/latest.json", gone.local_addr()?);
    drop(gone);
    let app = copy(RUNNING, &endpoint, "")?;
    let found = PluginSource::local(app.handle().clone()).look().await;
    assert_eq!(found, Err(Problem::Unreachable));
    Ok(())
}

#[tokio::test]
async fn dropping_a_look_that_is_never_answered_closes_its_connection() -> TestResult {
    let (closed, was) = mpsc::channel();
    let base = raw_server(move |stream| tell_when_closed(stream, &closed))?;
    let app = copy(RUNNING, &format!("{base}/latest.json"), "")?;
    let source = PluginSource::local(app.handle().clone());
    let look = tokio::time::timeout(Duration::from_millis(500), source.look()).await;
    assert!(look.is_err(), "the look ended by itself: {look:?}");
    assert!(was_closed(was).await?);
    Ok(())
}

#[tokio::test]
async fn a_release_source_asks_over_https_only() -> TestResult {
    let server = stand_in(json_body(&answer(
        "1.2.0",
        "https://example.invalid/s",
        "s",
    )))
    .await;
    let app = copy(RUNNING, &address(&server), "")?;
    let source = PluginSource::new(app.handle().clone());
    assert!(source.https_answer && source.https_file);
    assert_eq!(source.look().await, Err(Problem::Unreachable));
    let requests = server.received_requests().await.unwrap_or_default();
    assert!(requests.is_empty(), "a request left over plain HTTP");
    Ok(())
}

#[tokio::test]
async fn a_file_address_that_is_not_https_is_refused() -> TestResult {
    for (file, expected) in [
        ("http://127.0.0.1:9/setup.exe", Err(Problem::BadAnswer)),
        ("ftp://example.invalid/setup.exe", Err(Problem::BadAnswer)),
        ("file:///setup.exe", Err(Problem::BadAnswer)),
        // Only looked at: nothing is downloaded from it.
        (
            "https://example.invalid/setup.exe",
            Ok(Some(Version::new(1, 2, 0))),
        ),
    ] {
        let server = stand_in(json_body(&answer("1.2.0", file, "s"))).await;
        let app = copy(RUNNING, &address(&server), "")?;
        // The answer over plain HTTP, the file held to the release rule.
        let source = PluginSource {
            https_file: true,
            ..PluginSource::local(app.handle().clone())
        };
        assert_eq!(source.look().await, expected, "{file}");
    }
    Ok(())
}

#[tokio::test]
async fn a_look_sends_nothing_of_the_copy_or_the_listener() -> TestResult {
    let server = stand_in(json_body(&answer("1.2.0", "http://127.0.0.1:9/s", "s"))).await;
    let app = copy(RUNNING, &address(&server), "")?;
    PluginSource::local(app.handle().clone())
        .look()
        .await
        .map_err(|p| format!("{p:?}"))?;

    let requests = server.received_requests().await.unwrap_or_default();
    let [request] = requests.as_slice() else {
        return Err(format!("{} requests", requests.len()).into());
    };
    assert_eq!(request.url.path(), "/latest.json");
    assert_eq!(request.url.query(), None);
    assert_eq!(request.body.len(), 0);
    let mut headers: Vec<&str> = request.headers.keys().map(HeaderName::as_str).collect();
    headers.sort_unstable();
    assert_eq!(headers, ["accept", "host", "user-agent"]);
    assert_eq!(request.headers["accept"], "application/json");
    assert_eq!(request.headers["user-agent"], "tauri-plugin-updater/2.14.1");
    Ok(())
}

#[test]
fn an_error_of_no_known_kind_is_unknown_and_carries_no_text() {
    let error = Error::Io(std::io::Error::other("marker-in-an-error"));
    let problem = problem(&error);
    assert_eq!(problem, Problem::Unknown);
    assert!(!format!("{problem:?}").contains("marker"));
}

#[tokio::test]
async fn only_the_version_of_the_look_is_downloaded() -> TestResult {
    let server = stand_in(ResponseTemplate::new(404)).await;
    let app = copy(RUNNING, &address(&server), "")?;
    let source = PluginSource::local(app.handle().clone());
    let before = source.download(&Version::new(1, 2, 0), quiet()).await;
    assert_eq!(before, Err(Problem::WrongVersion));

    let file = MockServer::start().await;
    let body = answer("1.2.0", &format!("{}/setup.exe", file.uri()), "s");
    server.reset().await;
    Mock::given(method("GET"))
        .respond_with(json_body(&body))
        .mount(&server)
        .await;
    assert_eq!(source.look().await, Ok(Some(Version::new(1, 2, 0))));
    let other = source.download(&Version::new(1, 3, 0), quiet()).await;
    assert_eq!(other, Err(Problem::WrongVersion));
    let asked = file.received_requests().await.unwrap_or_default();
    assert!(
        asked.is_empty(),
        "the file of another version was asked for"
    );
    Ok(())
}
