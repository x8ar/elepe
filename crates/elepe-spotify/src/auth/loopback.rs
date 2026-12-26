//! The loopback listener that receives Spotify's redirect.
//!
//! Spotify forbids `localhost` as a redirect host, so the listener binds the
//! IPv4 literal `127.0.0.1`. It waits for the one `GET /callback` that carries
//! the `state` of its login and hands that one out. A `/callback` with another
//! `state`, or with none, gets the same static page and changes nothing: it
//! comes from a tab of an earlier try. Requests for any other path (a favicon,
//! a scanner) get a `404`.
//!
//! After the answer the listener stays for [`PAGE_LIFETIME`] as a
//! [`PageTask`], so that a reload shows the page again. That task takes nothing
//! from a request, so a code is never used twice.

use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio::time::{Instant, timeout, timeout_at};
use tracing::{info, warn};
use url::Url;

use super::error::AuthError;
use super::pkce;

/// Path Spotify redirects to.
pub(super) const CALLBACK_PATH: &str = "/callback";

/// Longest request head we read; a redirect is a few hundred bytes.
const MAX_REQUEST_BYTES: usize = 8 * 1024;

/// How long one connection may take to send its request line, so an idle
/// speculative browser connection cannot stall the login.
const READ_TIMEOUT: Duration = Duration::from_secs(2);

/// How long the page stays available after the answer arrived.
const PAGE_LIFETIME: Duration = Duration::from_secs(60);

const PAGE: &str = "<!doctype html><meta charset=\"utf-8\"><title>Elepé</title>\
<body style=\"font-family:sans-serif;margin:3rem\">\
<p>You can close this page and go back to Elepé.</p></body>";

/// The query parameters of the redirect.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Callback {
    pub(super) code: Option<String>,
    pub(super) state: Option<String>,
    pub(super) error: Option<String>,
}

/// Listens on `port`, or on a free port when that one cannot be used.
async fn first_free<T>(
    port: u16,
    bind: impl AsyncFn(u16) -> std::io::Result<T>,
) -> Result<T, AuthError> {
    let taken = match bind(port).await {
        Ok(bound) => return Ok(bound),
        Err(error) => error,
    };
    // Whatever the reason: Windows also refuses a port it keeps for itself.
    if port != 0 {
        info!("port 8898 could not be used; using another");
        if let Ok(bound) = bind(0).await {
            return Ok(bound);
        }
    }
    Err(AuthError::Bind(format!("127.0.0.1:{port}: {taken}")))
}

/// The redirect URI of a listener on `port`.
pub(super) fn redirect_uri_on(port: u16) -> String {
    format!("http://127.0.0.1:{port}{CALLBACK_PATH}")
}

/// A bound, not yet accepting, listener.
pub(super) struct Loopback {
    listener: TcpListener,
    port: u16,
}

impl Loopback {
    /// Binds `127.0.0.1:port`, or a free port of that address when `port`
    /// cannot be used. Port `0` lets the OS choose.
    pub(super) async fn bind(port: u16) -> Result<Self, AuthError> {
        let listener = first_free(port, async |port| {
            TcpListener::bind(("127.0.0.1", port)).await
        })
        .await?;
        let port = listener
            .local_addr()
            .map_err(|e| AuthError::Bind(e.to_string()))?
            .port();
        Ok(Self { listener, port })
    }

    /// The redirect URI to register with the authorize request.
    pub(super) fn redirect_uri(&self) -> String {
        redirect_uri_on(self.port)
    }

    /// Waits for the redirect of the login that sent `state`, then hands the
    /// listener to the task that goes on serving the page. Dropping the future
    /// closes the port.
    pub(super) async fn accept_callback(
        self,
        state: &str,
        limit: Duration,
    ) -> Result<(Callback, PageTask), AuthError> {
        let callback = timeout(limit, async {
            let mut warned = false;
            loop {
                let Ok((stream, _)) = self.listener.accept().await else {
                    continue;
                };
                let Some(callback) = serve(stream).await else {
                    continue;
                };
                let ours = callback
                    .state
                    .as_deref()
                    .is_some_and(|received| pkce::states_match(state, received));
                if ours {
                    return callback;
                }
                if !warned {
                    warn!("login redirect carried an unexpected state");
                    warned = true;
                }
            }
        })
        .await
        .map_err(|_| AuthError::Timeout)?;
        Ok((callback, PageTask::start(self.listener)))
    }
}

/// The task that shows the page again after the answer. It holds the port.
pub(super) struct PageTask(JoinHandle<()>);

impl PageTask {
    fn start(listener: TcpListener) -> Self {
        // Fixed here, so the time counts from the answer and not from the
        // task's first turn.
        let until = Instant::now() + PAGE_LIFETIME;
        Self(tokio::spawn(async move {
            let _ = timeout_at(until, show_page(&listener)).await;
        }))
    }

    /// Stops the task and waits until the port is closed.
    pub(super) async fn stop(self) {
        self.0.abort();
        let _ = self.0.await;
    }

    /// Ends when the task does by itself.
    #[cfg(test)]
    async fn ended(self) {
        let _ = self.0.await;
    }
}

/// Answers every connection with the page. What a request says is thrown away.
async fn show_page(listener: &TcpListener) {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else {
            continue;
        };
        // Read and dropped: closing a socket with unread data resets it, and
        // the browser would then show an error instead of the page.
        let _ = timeout(READ_TIMEOUT, read_target(&mut stream)).await;
        respond(&mut stream, true).await;
    }
}

/// Answers one connection. Returns the callback when it was `GET /callback`.
async fn serve(mut stream: TcpStream) -> Option<Callback> {
    let target = timeout(READ_TIMEOUT, read_target(&mut stream))
        .await
        .ok()
        .flatten()?;
    let url = Url::parse("http://127.0.0.1").ok()?.join(&target).ok()?;
    let is_callback = url.path() == CALLBACK_PATH;
    respond(&mut stream, is_callback).await;
    is_callback.then(|| parse_callback(&url))
}

/// Reads up to the end of the request line and returns the target of a `GET`.
async fn read_target(stream: &mut TcpStream) -> Option<String> {
    let mut buffer = Vec::with_capacity(512);
    let mut chunk = [0_u8; 512];
    while !buffer.windows(2).any(|w| w == b"\r\n") && buffer.len() < MAX_REQUEST_BYTES {
        let read = stream.read(&mut chunk).await.ok()?;
        if read == 0 {
            return None;
        }
        buffer.extend_from_slice(&chunk[..read]);
    }
    let line_end = buffer.windows(2).position(|w| w == b"\r\n")?;
    let line = std::str::from_utf8(&buffer[..line_end]).ok()?;
    let mut parts = line.split(' ');
    match (parts.next()?, parts.next()?) {
        ("GET", target) => Some(target.to_owned()),
        _ => None,
    }
}

fn parse_callback(url: &Url) -> Callback {
    let mut callback = Callback::default();
    for (key, value) in url.query_pairs() {
        let slot = match key.as_ref() {
            "code" => &mut callback.code,
            "state" => &mut callback.state,
            "error" => &mut callback.error,
            _ => continue,
        };
        *slot = Some(value.into_owned());
    }
    callback
}

async fn respond(stream: &mut TcpStream, found: bool) {
    let (status, body) = if found {
        ("200 OK", PAGE)
    } else {
        ("404 Not Found", "")
    };
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n\
Content-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n\
Connection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes()).await;
    let _ = stream.write_all(body.as_bytes()).await;
    let _ = stream.shutdown().await;
}

#[cfg(test)]
mod tests {
    use super::*;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    /// The `state` of the login that waits.
    const STATE: &str = "this-login";

    /// Generous: it only stops a test that would otherwise hang.
    const LIMIT: Duration = Duration::from_secs(10);

    async fn get(port: u16, target: &str) -> std::io::Result<String> {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).await?;
        stream
            .write_all(format!("GET {target} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes())
            .await?;
        let mut reply = String::new();
        stream.read_to_string(&mut reply).await?;
        Ok(reply)
    }

    fn answer(code: &str) -> String {
        format!("/callback?code={code}&state={STATE}")
    }

    type Wait = tokio::task::JoinHandle<Result<(Callback, PageTask), AuthError>>;

    async fn waiting() -> Result<(u16, Wait), AuthError> {
        let loopback = Loopback::bind(0).await?;
        let port = loopback.port;
        let wait = tokio::spawn(loopback.accept_callback(STATE, LIMIT));
        Ok((port, wait))
    }

    /// Ends the wait with the right answer and gives the code it handed out.
    async fn answered(
        port: u16,
        wait: Wait,
    ) -> Result<(String, PageTask), Box<dyn std::error::Error>> {
        get(port, &answer("right")).await?;
        let (callback, page) = wait.await??;
        Ok((callback.code.unwrap_or_default(), page))
    }

    /// Moves the clock without waiting.
    async fn later(duration: Duration) {
        tokio::time::pause();
        tokio::time::advance(duration).await;
        tokio::time::resume();
    }

    async fn is_free(port: u16) -> bool {
        TcpListener::bind(("127.0.0.1", port)).await.is_ok()
    }

    /// What Windows answers for a port it keeps for itself.
    fn refused() -> std::io::Error {
        std::io::ErrorKind::PermissionDenied.into()
    }

    #[tokio::test]
    async fn a_taken_port_uses_another() -> Outcome {
        let squatter = TcpListener::bind("127.0.0.1:0").await?;
        let taken = squatter.local_addr()?.port();

        let loopback = Loopback::bind(taken).await?;

        assert_ne!(loopback.port, taken);
        assert!(loopback.redirect_uri().ends_with("/callback"));
        assert_eq!(
            loopback.listener.local_addr()?.ip().to_string(),
            "127.0.0.1"
        );
        Ok(())
    }

    #[tokio::test]
    async fn any_bind_failure_falls_back_to_port_0() -> Outcome {
        let tried = std::sync::Mutex::new(Vec::new());

        let got = first_free(4000, async |port| {
            tried.lock().map(|mut ports| ports.push(port)).ok();
            if port == 0 {
                Ok("another")
            } else {
                Err(refused())
            }
        })
        .await?;

        assert_eq!(got, "another");
        assert_eq!(
            tried.lock().map(|ports| ports.clone()).ok(),
            Some(vec![4000, 0])
        );
        Ok(())
    }

    #[tokio::test]
    async fn only_both_failing_is_bind() {
        let result: Result<(), _> = first_free(4000, async |_| Err(refused())).await;

        assert!(matches!(result, Err(AuthError::Bind(_))), "{result:?}");
    }

    #[tokio::test]
    async fn returns_the_callback_parameters_and_serves_a_static_page() -> Outcome {
        let (port, wait) = waiting().await?;

        let reply = get(port, &answer("abc")).await?;
        let (callback, _page) = wait.await??;

        assert!(reply.starts_with("HTTP/1.1 200 OK"));
        assert!(reply.contains("<p>You can close this page and go back to Elepé.</p>"));
        assert_eq!(callback.code.as_deref(), Some("abc"));
        assert_eq!(callback.state.as_deref(), Some(STATE));
        assert_eq!(callback.error, None);
        Ok(())
    }

    #[tokio::test]
    async fn another_state_is_answered_with_the_page_and_the_wait_goes_on() -> Outcome {
        let (port, wait) = waiting().await?;

        let old = get(port, "/callback?code=old&state=an-old-login").await?;
        let (code, _page) = answered(port, wait).await?;

        assert!(old.starts_with("HTTP/1.1 200 OK"), "{old}");
        assert_eq!(code, "right");
        Ok(())
    }

    #[tokio::test]
    async fn a_missing_state_is_ignored() -> Outcome {
        let (port, wait) = waiting().await?;

        get(port, "/callback?code=stray").await?;
        get(port, "/callback").await?;
        let (code, _page) = answered(port, wait).await?;

        assert_eq!(code, "right");
        Ok(())
    }

    #[tokio::test]
    async fn an_error_with_no_state_is_ignored() -> Outcome {
        let (port, wait) = waiting().await?;

        get(port, "/callback?error=access_denied").await?;
        let (code, _page) = answered(port, wait).await?;

        assert_eq!(code, "right");
        Ok(())
    }

    #[tokio::test]
    async fn an_error_with_the_state_ends_the_wait() -> Outcome {
        let (port, wait) = waiting().await?;

        get(
            port,
            &format!("/callback?error=access_denied&state={STATE}"),
        )
        .await?;
        let (callback, _page) = wait.await??;

        assert_eq!(callback.error.as_deref(), Some("access_denied"));
        assert_eq!(callback.code, None);
        Ok(())
    }

    #[tokio::test]
    async fn a_silent_connection_does_not_end_the_wait() -> Outcome {
        let (port, wait) = waiting().await?;

        let _silent = TcpStream::connect(("127.0.0.1", port)).await?;
        let (code, _page) = answered(port, wait).await?;

        assert_eq!(code, "right");
        Ok(())
    }

    #[tokio::test]
    async fn a_head_over_8_kb_does_not_end_the_wait() -> Outcome {
        let (port, wait) = waiting().await?;

        // The right `state`, but the request line never ends within the limit.
        // The listener drops the connection, so the reply may be a reset.
        let oversized = format!("{}&pad={}", answer("huge"), "a".repeat(MAX_REQUEST_BYTES));
        let _ = get(port, &oversized).await;
        let (code, _page) = answered(port, wait).await?;

        assert_eq!(code, "right");
        Ok(())
    }

    #[tokio::test]
    async fn another_path_gets_404() -> Outcome {
        let (port, wait) = waiting().await?;

        let favicon = get(port, "/favicon.ico").await?;
        let (code, _page) = answered(port, wait).await?;

        assert!(favicon.starts_with("HTTP/1.1 404"));
        assert_eq!(code, "right");
        Ok(())
    }

    #[tokio::test]
    async fn a_reload_within_60_seconds_shows_the_same_page() -> Outcome {
        let (port, wait) = waiting().await?;
        let first = get(port, &answer("a")).await?;
        let (_callback, _page) = wait.await??;

        later(Duration::from_secs(59)).await;
        let again = get(port, &answer("a")).await?;

        assert_eq!(again, first);
        Ok(())
    }

    #[tokio::test]
    async fn a_repeated_answer_is_not_handed_out_twice() -> Outcome {
        let (port, wait) = waiting().await?;
        let (code, _page) = answered(port, wait).await?;

        // Nothing waits any more, so this one only gets the page.
        let repeated = get(port, &answer("second")).await?;

        assert_eq!(code, "right");
        assert!(repeated.starts_with("HTTP/1.1 200 OK"), "{repeated}");
        Ok(())
    }

    #[tokio::test]
    async fn the_port_is_closed_after_60_seconds() -> Outcome {
        let (port, wait) = waiting().await?;
        let (_code, page) = answered(port, wait).await?;
        assert!(!is_free(port).await, "the page holds the port");

        later(Duration::from_secs(61)).await;
        timeout(LIMIT, page.ended()).await?;

        assert!(is_free(port).await, "port must be free again");
        Ok(())
    }

    #[tokio::test]
    async fn a_stopped_page_frees_the_port_at_once() -> Outcome {
        let (port, wait) = waiting().await?;
        let (_code, page) = answered(port, wait).await?;
        assert!(!is_free(port).await, "the page holds the port");

        page.stop().await;

        assert!(is_free(port).await, "port must be free again");
        Ok(())
    }

    #[tokio::test]
    async fn the_port_is_released_after_a_cancel() -> Outcome {
        let (port, wait) = waiting().await?;

        wait.abort();
        let _ = wait.await;

        assert!(is_free(port).await, "port must be free again");
        Ok(())
    }

    #[tokio::test]
    async fn gives_up_after_the_limit() -> Outcome {
        let loopback = Loopback::bind(0).await?;

        let result = loopback
            .accept_callback(STATE, Duration::from_millis(50))
            .await;

        assert!(matches!(result, Err(AuthError::Timeout)));
        Ok(())
    }
}
