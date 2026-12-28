//! The adapter against stand-in servers on this computer. Nothing here leaves
//! it, and nothing here can run a file.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use elepe_core::model::UtcMillis;
use elepe_core::testing::FakeClock;
use elepe_core::update::{Package, Phase, Problem, Progress, Received, UpdateSource, Version};
use minisign::{KeyAlgorithm, KeyPair};
use serde_json::{Value, json};
use tauri::App;
use tauri::http::HeaderName;
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};
use tauri_plugin_updater::Error;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::{PluginSource, install_problem, installer_starting, problem};
use crate::test_log::Log;
use crate::update::install::{Source, idle_listening};
use crate::update::service::UpdateService;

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

/// Reads the request of every connection and hands the stream to `serve`, with
/// the number of the connection from 0. Gives the address of the server.
fn raw_server(mut serve: impl FnMut(usize, TcpStream) + Send + 'static) -> std::io::Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let base = format!("http://{}", listener.local_addr()?);
    std::thread::spawn(move || {
        for (number, stream) in listener.incoming().enumerate() {
            let Ok(mut stream) = stream else {
                return;
            };
            let _ = stream.set_read_timeout(Some(PATIENCE));
            let mut request = [0; 4096];
            if stream.read(&mut request).is_ok() {
                serve(number, stream);
            }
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
    let base = raw_server(move |_, stream| tell_when_closed(stream, &closed))?;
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

/// Stands in for an installer. It is not a program: it could not be run even by
/// mistake.
const FILE: &[u8] = b"Not a program: a stand-in for an installer of a test.";

/// A throwaway key, made in memory for one test.
struct Signer(KeyPair);

impl Signer {
    fn new() -> Result<Self, minisign::PError> {
        Ok(Self(KeyPair::generate_unencrypted_keypair(
            KeyAlgorithm::Ed25519,
        )?))
    }

    /// The public key as the settings hold it.
    fn public(&self) -> Result<String, minisign::PError> {
        Ok(STANDARD.encode(self.0.pk.to_box()?.into_string()))
    }

    /// The signature of `data` as the answer holds it.
    fn sign(&self, data: &[u8], comment: &str) -> Result<String, minisign::PError> {
        let signature = minisign::sign(Some(&self.0.pk), &self.0.sk, data, Some(comment), None)?;
        Ok(STANDARD.encode(signature.into_string()))
    }
}

/// The trusted comment as the Tauri build writes it.
fn comment(version: &str) -> String {
    format!("timestamp:1766620800\tfile:setup.exe\tversion:{version}")
}

/// A source that has looked and found `version`, its file being at `file`.
/// The server and the app have to live as long as the source.
struct Offered {
    server: MockServer,
    _app: App<MockRuntime>,
    source: PluginSource<MockRuntime>,
}

async fn offered(
    key: &str,
    version: &str,
    file: Option<&str>,
    signature: &str,
) -> Result<Offered, Box<dyn std::error::Error>> {
    let server = MockServer::start().await;
    let own = format!("{}/setup.exe", server.uri());
    Mock::given(method("GET"))
        .and(path("/latest.json"))
        .respond_with(json_body(&answer(version, file.unwrap_or(&own), signature)))
        .mount(&server)
        .await;
    let app = copy(RUNNING, &address(&server), key)?;
    let source = PluginSource::local(app.handle().clone());
    let found = source.look().await;
    if found != Ok(Some(Version::parse(version)?)) {
        return Err(format!("the look found {found:?}").into());
    }
    Ok(Offered {
        server,
        _app: app,
        source,
    })
}

/// Serves `bytes` as the file of the offer.
async fn serve_file(offer: &Offered, bytes: &[u8]) {
    Mock::given(method("GET"))
        .and(path("/setup.exe"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(bytes))
        .mount(&offer.server)
        .await;
}

/// A progress that keeps every report.
fn kept() -> (Progress, mpsc::Receiver<Received>) {
    let (report, reports) = mpsc::channel();
    let progress = Progress::new(move |received| {
        let _ = report.send(received);
    });
    (progress, reports)
}

/// The request for the file is as bare as the one of the look.
#[tokio::test]
async fn a_download_sends_nothing_of_the_copy_or_the_listener() -> TestResult {
    let signer = Signer::new()?;
    let signature = signer.sign(FILE, &comment("1.2.0"))?;
    let offer = offered(&signer.public()?, "1.2.0", None, &signature).await?;
    serve_file(&offer, FILE).await;

    offer
        .source
        .download(&Version::new(1, 2, 0), quiet())
        .await
        .map_err(|p| format!("{p:?}"))?;

    let requests = offer.server.received_requests().await.unwrap_or_default();
    let [_look, request] = requests.as_slice() else {
        return Err(format!("{} requests", requests.len()).into());
    };
    assert_eq!(request.url.path(), "/setup.exe");
    assert_eq!(request.url.query(), None);
    assert_eq!(request.body.len(), 0);
    let mut headers: Vec<&str> = request.headers.keys().map(HeaderName::as_str).collect();
    headers.sort_unstable();
    assert_eq!(headers, ["accept", "host", "user-agent"]);
    assert_eq!(request.headers["accept"], "application/octet-stream");
    assert_eq!(request.headers["user-agent"], "tauri-plugin-updater/2.14.1");
    Ok(())
}

#[tokio::test]
async fn the_right_file_gives_a_package() -> TestResult {
    let signer = Signer::new()?;
    let signature = signer.sign(FILE, &comment("1.2.0"))?;
    let offer = offered(&signer.public()?, "1.2.0", None, &signature).await?;
    serve_file(&offer, FILE).await;

    let version = Version::new(1, 2, 0);
    let (progress, reports) = kept();
    let package = offer.source.download(&version, progress).await;
    assert_eq!(package, Ok(Package::new(version, FILE.to_vec())));
    let size = FILE.len() as u64;
    assert_eq!(
        reports.try_iter().last(),
        Some(Received {
            bytes: size,
            total: Some(size)
        })
    );

    let requests = offer.server.received_requests().await.unwrap_or_default();
    let [_, request] = requests.as_slice() else {
        return Err(format!("{} requests", requests.len()).into());
    };
    assert_eq!(request.url.path(), "/setup.exe");
    assert_eq!(request.url.query(), None);
    assert_eq!(request.body.len(), 0);
    let mut headers: Vec<&str> = request.headers.keys().map(HeaderName::as_str).collect();
    headers.sort_unstable();
    assert_eq!(headers, ["accept", "host", "user-agent"]);
    assert_eq!(request.headers["accept"], "application/octet-stream");
    assert_eq!(request.headers["user-agent"], "tauri-plugin-updater/2.14.1");
    Ok(())
}

#[tokio::test]
async fn a_file_that_is_not_signed_for_the_offer_gives_no_package() -> TestResult {
    let signer = Signer::new()?;
    let key = signer.public()?;
    let right = signer.sign(FILE, &comment("1.3.0"))?;
    let foreign = Signer::new()?.sign(FILE, &comment("1.3.0"))?;
    let unversioned = signer.sign(FILE, "timestamp:1766620800\tfile:setup.exe")?;
    let older = signer.sign(FILE, &comment("1.0.0"))?;
    let mut changed = FILE.to_vec();
    changed[0] ^= 1;
    let cut = &FILE[..FILE.len() - 1];

    let cases = [
        ("another key", foreign.as_str(), FILE, Problem::BadSignature),
        ("no signature", "", FILE, Problem::BadSignature),
        (
            "not a signature",
            "bm90IG9uZQ==",
            FILE,
            Problem::BadSignature,
        ),
        ("one changed byte", &right, &changed, Problem::BadSignature),
        ("a file cut short", &right, cut, Problem::BadSignature),
        (
            "no signed version",
            &unversioned,
            FILE,
            Problem::WrongVersion,
        ),
        ("an older signed file", &older, FILE, Problem::WrongVersion),
    ];
    for (case, signature, bytes, expected) in cases {
        let offer = offered(&key, "1.3.0", None, signature).await?;
        serve_file(&offer, bytes).await;
        let package = offer.source.download(&Version::new(1, 3, 0), quiet()).await;
        assert_eq!(package, Err(expected), "{case}");
    }
    Ok(())
}

#[tokio::test]
async fn a_file_that_is_not_there_is_a_bad_answer() -> TestResult {
    let offer = offered("", "1.2.0", None, "s").await?;
    let package = offer.source.download(&Version::new(1, 2, 0), quiet()).await;
    assert_eq!(package, Err(Problem::BadAnswer));
    Ok(())
}

#[tokio::test]
async fn a_look_that_failed_keeps_the_offer() -> TestResult {
    let signer = Signer::new()?;
    let signature = signer.sign(FILE, &comment("1.2.0"))?;
    let offer = offered(&signer.public()?, "1.2.0", None, &signature).await?;
    offer.server.reset().await;
    serve_file(&offer, FILE).await;
    assert_eq!(offer.source.look().await, Err(Problem::BadAnswer));

    let version = Version::new(1, 2, 0);
    let package = offer.source.download(&version, quiet()).await;
    assert_eq!(package, Ok(Package::new(version, FILE.to_vec())));
    Ok(())
}

/// The head of an answer that announces `length` bytes of a file.
fn head(length: usize) -> String {
    format!("HTTP/1.1 200 OK\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n")
}

#[tokio::test]
async fn a_dropped_connection_fails_and_a_new_attempt_works() -> TestResult {
    let signer = Signer::new()?;
    let signature = signer.sign(FILE, &comment("1.2.0"))?;
    let base = raw_server(|number, mut stream| {
        // The first time, the connection is gone after half of the file.
        let sent = if number == 0 {
            &FILE[..FILE.len() / 2]
        } else {
            FILE
        };
        let _ = stream.write_all(head(FILE.len()).as_bytes());
        let _ = stream.write_all(sent);
    })?;
    let file = format!("{base}/setup.exe");
    let offer = offered(&signer.public()?, "1.2.0", Some(&file), &signature).await?;

    let version = Version::new(1, 2, 0);
    let package = offer.source.download(&version, quiet()).await;
    assert_eq!(package, Err(Problem::Unreachable));
    let package = offer.source.download(&version, quiet()).await;
    assert_eq!(package, Ok(Package::new(version, FILE.to_vec())));
    Ok(())
}

#[tokio::test]
async fn every_chunk_is_reported_as_it_arrives() -> TestResult {
    let signer = Signer::new()?;
    let signature = signer.sign(b"abcdefghi", &comment("1.2.0"))?;
    let (progress, reports) = kept();
    let (seen, all) = mpsc::channel();
    let base = raw_server(move |_, mut stream| {
        let _ = stream.write_all(head(9).as_bytes());
        // Each piece is sent only when the one before it has been reported.
        for piece in [b"abc", b"def", b"ghi"] {
            let _ = stream.write_all(piece);
            let Ok(received) = reports.recv_timeout(PATIENCE) else {
                return;
            };
            let _ = seen.send(received);
        }
    })?;
    let file = format!("{base}/setup.exe");
    let offer = offered(&signer.public()?, "1.2.0", Some(&file), &signature).await?;

    let package = offer
        .source
        .download(&Version::new(1, 2, 0), progress)
        .await;
    assert!(package.is_ok(), "{package:?}");
    // Not to the end of the channel: the server keeps its side of it.
    let reported: Vec<(u64, Option<u64>)> = std::iter::from_fn(|| all.recv_timeout(PATIENCE).ok())
        .take(3)
        .map(|received| (received.bytes, received.total))
        .collect();
    assert_eq!(reported, [(3, Some(9)), (6, Some(9)), (9, Some(9))]);
    Ok(())
}

#[tokio::test]
async fn dropping_a_download_closes_its_connection() -> TestResult {
    let (closed, was) = mpsc::channel();
    let base = raw_server(move |_, mut stream| {
        let _ = stream.write_all(head(1000).as_bytes());
        let _ = stream.write_all(b"abc");
        tell_when_closed(stream, &closed);
    })?;
    let file = format!("{base}/setup.exe");
    let offer = offered("", "1.2.0", Some(&file), "s").await?;

    let (report, mut reports) = tokio::sync::mpsc::unbounded_channel();
    let progress = Progress::new(move |received| {
        let _ = report.send(received);
    });
    let version = Version::new(1, 2, 0);
    let mut download = offer.source.download(&version, progress);
    tokio::select! {
        ended = &mut download => return Err(format!("the download ended: {ended:?}").into()),
        first = reports.recv() => assert_eq!(first.map(|received| received.bytes), Some(3)),
    }
    drop(download);
    assert!(was_closed(was).await?);
    Ok(())
}

/// The line of the log for an installer that is about to be started.
const STARTING: &str = "the installer of an update is starting";

/// The hook the plugin runs before it starts the installer, on its own: our
/// own, in the place of the one that hides the windows and frees the single
/// instance lock. It takes no handle of the app, so it can do neither.
#[test]
fn before_the_installer_one_line_is_written() {
    Log::listen();
    let launching = AtomicBool::new(false);
    installer_starting(&launching);
    assert!(launching.load(Ordering::SeqCst));
    assert_eq!(
        Log::lines(),
        [format!("INFO elepe_lib::update::plugin: {STARTING}")]
    );
}

#[test]
fn a_failure_after_the_hook_is_of_the_launch_and_one_before_it_of_the_save() {
    assert_eq!(install_problem(false), Problem::NotSaved);
    assert_eq!(install_problem(true), Problem::NotLaunched);
}

/// The only tests that reach the plugin's `install`. Read in its source at
/// 2.14.1 (`updater.rs`), on Windows: `install` checks the signature, then
/// `install_inner` calls `extract`, which gives `InvalidUpdaterFormat` for
/// bytes that start neither as a program nor as an MSI package. That is before
/// any file is written, before `on_before_exit`, before `ShellExecuteW` and
/// before the process ends. So with [`FILE`], a plain text, nothing can be
/// launched. On other systems `install` does something else, so these stay on
/// Windows.
#[cfg(windows)]
mod installing {
    use super::*;

    /// Refuses to go on with bytes the plugin could take for a program.
    fn not_a_program(bytes: &[u8]) {
        assert!(!bytes.starts_with(b"MZ") && !bytes.starts_with(&[0xD0, 0xCF]));
    }

    async fn downloaded() -> Result<(Offered, Package), Box<dyn std::error::Error>> {
        not_a_program(FILE);
        let signer = Signer::new()?;
        let signature = signer.sign(FILE, &comment("1.2.0"))?;
        let offer = offered(&signer.public()?, "1.2.0", None, &signature).await?;
        serve_file(&offer, FILE).await;
        let version = Version::new(1, 2, 0);
        let package = offer
            .source
            .download(&version, quiet())
            .await
            .map_err(|problem| format!("{problem:?}"))?;
        Ok((offer, package))
    }

    #[tokio::test]
    async fn the_plugin_refuses_a_file_that_is_not_a_program_before_the_hook() -> TestResult {
        let (offer, package) = downloaded().await?;
        let update = offer
            .source
            .offered(package.version())
            .ok_or("no update is kept")?;
        let bytes = package.into_bytes();
        not_a_program(&bytes);
        let error = offer.source.hand_over(update, bytes).await;
        assert!(
            matches!(error, Some(Error::InvalidUpdaterFormat)),
            "{error:?}"
        );
        assert!(!offer.source.launching.load(Ordering::SeqCst));
        Ok(())
    }

    #[tokio::test]
    async fn an_install_that_fails_before_the_launch_was_not_saved() -> TestResult {
        let (offer, package) = downloaded().await?;
        assert_eq!(offer.source.install(package).await, Problem::NotSaved);

        // Bytes that the signature is not of are refused by the plugin too.
        let other = b"Not a program either.".to_vec();
        not_a_program(&other);
        let package = Package::new(Version::new(1, 2, 0), other);
        assert_eq!(offer.source.install(package).await, Problem::NotSaved);

        // And a package of a version that is not the offer is not handed over.
        let package = Package::new(Version::new(1, 3, 0), b"text".to_vec());
        assert_eq!(offer.source.install(package).await, Problem::NotSaved);
        Ok(())
    }
}

/// Planted in the answer, in the file address and so in the errors. None of it
/// may reach the log.
const MARKER: &str = "marker-planted-by-the-test";

/// A service at `RUNNING` whose source is `source`.
fn service(source: PluginSource<MockRuntime>, dir: &std::path::Path) -> UpdateService {
    UpdateService::new(
        Version::new(1, 1, 0),
        Some(Source {
            updates: Arc::new(source),
            listening: idle_listening(),
        }),
        dir,
        Arc::new(FakeClock::new(UtcMillis(1_766_620_800_000))),
    )
}

/// The lines of this module and of the service, and no marker or address in
/// any line.
fn assert_nothing_planted_in(lines: &[String]) {
    for line in lines {
        for planted in [MARKER, "127.0.0.1", "setup.exe", "http"] {
            assert!(!line.contains(planted), "{planted} is in: {line}");
        }
    }
}

#[tokio::test]
async fn a_look_that_fails_writes_a_code_and_nothing_of_the_answer() -> TestResult {
    Log::listen();
    let server = stand_in(json_body(
        &json!({ "version": "1.2.0", "platforms": MARKER }),
    ))
    .await;
    let app = copy(RUNNING, &address(&server), "")?;
    let source = PluginSource::local(app.handle().clone());
    // The plugin's own error quotes the answer.
    let Err(error) = source.updater()?.check().await else {
        return Err("the look was taken".into());
    };
    assert!(error.to_string().contains(MARKER), "{error}");

    let dir = tempfile::tempdir()?;
    service(source, dir.path()).check().await;

    let lines = Log::lines();
    assert_eq!(
        lines,
        ["WARN elepe_lib::update::service: a look for an update failed code=\"BadAnswer\""]
    );
    assert_nothing_planted_in(&lines);
    Ok(())
}

#[tokio::test]
async fn a_download_that_fails_writes_a_code_and_nothing_of_the_answer() -> TestResult {
    Log::listen();
    let signer = Signer::new()?;
    let signature = signer.sign(FILE, &comment(&format!("9.9.9-{MARKER}")))?;
    let server = MockServer::start().await;
    let file = format!("{}/{MARKER}/setup.exe", server.uri());
    let mut body = answer("1.2.0", &file, &signature);
    body["notes"] = json!(MARKER);
    Mock::given(method("GET"))
        .and(path("/latest.json"))
        .respond_with(json_body(&body))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(FILE))
        .mount(&server)
        .await;
    let app = copy(RUNNING, &address(&server), &signer.public()?)?;
    let source = PluginSource::local(app.handle().clone());
    assert_eq!(source.look().await, Ok(Some(Version::new(1, 2, 0))));
    let update = source
        .offered(&Version::new(1, 2, 0))
        .ok_or("no update is kept")?;
    let Err(error) = update.download(|_, _| {}, || {}).await else {
        return Err("the file was taken".into());
    };
    assert!(error.to_string().contains(MARKER), "{error}");

    let dir = tempfile::tempdir()?;
    let service = service(source, dir.path());
    let mut changes = service.changes();
    service.check().await;
    service.start(&Version::new(1, 2, 0), false);
    tokio::time::timeout(
        PATIENCE,
        changes.wait_for(|now| now.problem.is_some() && now.phase == Some(Phase::Offered)),
    )
    .await??;

    let lines = Log::lines();
    assert_eq!(
        lines,
        [
            "INFO elepe_lib::update::service: a look for an update ended code=\"Offer\"",
            "WARN elepe_lib::update::service: the download of an update failed \
             code=\"WrongVersion\"",
        ]
    );
    assert_nothing_planted_in(&lines);
    Ok(())
}

/// The error of an install is of the plugin's own words or names a path on this
/// computer, so nothing can be planted in it from outside. What is checked is
/// that the line holds a code and nothing else.
#[cfg(windows)]
#[tokio::test]
async fn an_install_that_fails_writes_a_code_and_nothing_of_the_answer() -> TestResult {
    let signer = Signer::new()?;
    let signature = signer.sign(FILE, &comment("1.2.0"))?;
    let server = MockServer::start().await;
    let file = format!("{}/{MARKER}/setup.exe", server.uri());
    Mock::given(method("GET"))
        .and(path("/latest.json"))
        .respond_with(json_body(&answer("1.2.0", &file, &signature)))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(FILE))
        .mount(&server)
        .await;
    let app = copy(RUNNING, &address(&server), &signer.public()?)?;
    let source = PluginSource::local(app.handle().clone());
    assert_eq!(source.look().await, Ok(Some(Version::new(1, 2, 0))));
    let version = Version::new(1, 2, 0);
    let package = source
        .download(&version, quiet())
        .await
        .map_err(|problem| format!("{problem:?}"))?;
    assert!(!FILE.starts_with(b"MZ"));

    Log::listen();
    assert_eq!(source.install(package).await, Problem::NotSaved);

    let lines = Log::lines();
    assert_eq!(
        lines,
        [
            "WARN elepe_lib::update::plugin: the installer of an update did not start \
          code=\"NotSaved\""
        ]
    );
    assert_nothing_planted_in(&lines);
    Ok(())
}
