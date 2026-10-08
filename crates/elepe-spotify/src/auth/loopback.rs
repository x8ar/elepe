//! The one-shot loopback listener that receives Spotify's redirect.
//!
//! Spotify forbids `localhost` as a redirect host, so the listener binds the
//! IPv4 literal `127.0.0.1`. It answers exactly one `GET /callback`, replies
//! with a static page and is dropped, which closes the port. Requests for any
//! other path (a favicon, a scanner) get a `404` and do not end the wait.

use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use url::Url;

use super::error::AuthError;

/// Path Spotify redirects to.
pub(super) const CALLBACK_PATH: &str = "/callback";

/// Longest request head we read; a redirect is a few hundred bytes.
const MAX_REQUEST_BYTES: usize = 8 * 1024;

/// How long one connection may take to send its request line, so an idle
/// speculative browser connection cannot stall the login.
const READ_TIMEOUT: Duration = Duration::from_secs(2);

const PAGE: &str = "<!doctype html><meta charset=\"utf-8\"><title>Elepé</title>\
<body style=\"font-family:sans-serif;margin:3rem\">\
<p>You can close this tab and return to Elepé.</p></body>";

/// The query parameters of the redirect.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Callback {
    pub(super) code: Option<String>,
    pub(super) state: Option<String>,
    pub(super) error: Option<String>,
}

/// A bound, not yet accepting, listener.
pub(super) struct Loopback {
    listener: TcpListener,
    port: u16,
}

impl Loopback {
    /// Binds `127.0.0.1:port`. Port `0` lets the OS choose.
    pub(super) async fn bind(port: u16) -> Result<Self, AuthError> {
        let listener = TcpListener::bind(("127.0.0.1", port))
            .await
            .map_err(|e| AuthError::Bind(format!("127.0.0.1:{port}: {e}")))?;
        let port = listener
            .local_addr()
            .map_err(|e| AuthError::Bind(e.to_string()))?
            .port();
        Ok(Self { listener, port })
    }

    /// The redirect URI to register with the authorize request.
    pub(super) fn redirect_uri(&self) -> String {
        format!("http://127.0.0.1:{}{CALLBACK_PATH}", self.port)
    }

    /// Waits for the redirect, then closes the listener.
    pub(super) async fn accept_callback(self, limit: Duration) -> Result<Callback, AuthError> {
        timeout(limit, async {
            loop {
                let Ok((stream, _)) = self.listener.accept().await else {
                    continue;
                };
                if let Some(callback) = serve(stream).await {
                    return callback;
                }
            }
        })
        .await
        .map_err(|_| AuthError::Timeout)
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

    async fn get(port: u16, target: &str) -> std::io::Result<String> {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).await?;
        stream
            .write_all(format!("GET {target} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes())
            .await?;
        let mut reply = String::new();
        stream.read_to_string(&mut reply).await?;
        Ok(reply)
    }

    #[tokio::test]
    async fn returns_the_callback_parameters_and_serves_a_static_page() -> Result<(), AuthError> {
        let loopback = Loopback::bind(0).await?;
        let port = loopback.port;
        let wait = tokio::spawn(loopback.accept_callback(Duration::from_secs(5)));

        let reply = get(port, "/callback?code=abc&state=xyz")
            .await
            .map_err(|e| AuthError::Bind(e.to_string()))?;
        let callback = wait.await.map_err(|e| AuthError::Bind(e.to_string()))??;

        assert!(reply.starts_with("HTTP/1.1 200 OK"));
        assert!(reply.contains("close this tab"));
        assert_eq!(callback.code.as_deref(), Some("abc"));
        assert_eq!(callback.state.as_deref(), Some("xyz"));
        assert_eq!(callback.error, None);
        Ok(())
    }

    #[tokio::test]
    async fn other_paths_get_a_404_and_do_not_end_the_wait() -> Result<(), AuthError> {
        let loopback = Loopback::bind(0).await?;
        let port = loopback.port;
        let wait = tokio::spawn(loopback.accept_callback(Duration::from_secs(5)));

        let favicon = get(port, "/favicon.ico")
            .await
            .map_err(|e| AuthError::Bind(e.to_string()))?;
        get(port, "/callback?error=access_denied&state=s")
            .await
            .map_err(|e| AuthError::Bind(e.to_string()))?;
        let callback = wait.await.map_err(|e| AuthError::Bind(e.to_string()))??;

        assert!(favicon.starts_with("HTTP/1.1 404"));
        assert_eq!(callback.error.as_deref(), Some("access_denied"));
        assert_eq!(callback.code, None);
        Ok(())
    }

    #[tokio::test]
    async fn the_port_is_released_once_the_callback_arrived() -> Result<(), AuthError> {
        let loopback = Loopback::bind(0).await?;
        let port = loopback.port;
        let wait = tokio::spawn(loopback.accept_callback(Duration::from_secs(5)));
        get(port, "/callback?code=a&state=b")
            .await
            .map_err(|e| AuthError::Bind(e.to_string()))?;
        wait.await.map_err(|e| AuthError::Bind(e.to_string()))??;

        assert!(
            Loopback::bind(port).await.is_ok(),
            "port must be free again"
        );
        Ok(())
    }

    #[tokio::test]
    async fn gives_up_after_the_limit() -> Result<(), AuthError> {
        let loopback = Loopback::bind(0).await?;

        let result = loopback.accept_callback(Duration::from_millis(50)).await;

        assert_eq!(result, Err(AuthError::Timeout));
        Ok(())
    }
}
