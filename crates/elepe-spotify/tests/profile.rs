//! Contract tests for the profile reader, against a `wiremock` server that
//! serves recorded-shape JSON fixtures.

mod common;

use std::sync::Arc;

use common::{FakeTokens, TestResult, client_for, quota_refusal, request_count};
use elepe_core::ports::{LibraryPort, PortErrorKind, RequestKind};
use elepe_spotify::http::{ApiRequest, HttpError};
use elepe_spotify::library::SpotifyLibrary;
use elepe_spotify::profile::SpotifyProfile;
use wiremock::matchers::{header, method, path, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

const ME: &str = include_str!("fixtures/me.json");
const ME_WITHOUT_NAME: &str = include_str!("fixtures/me_no_display_name.json");

fn json_body(raw: &str) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_raw(raw, "application/json")
}

fn profile(server: &MockServer) -> Result<SpotifyProfile, Box<dyn std::error::Error>> {
    Ok(SpotifyProfile::new(Arc::new(client_for(
        server,
        FakeTokens::rotating(),
    )?)))
}

#[tokio::test]
async fn reads_display_name_from_the_recorded_fixture() -> TestResult {
    let server = MockServer::start().await;
    // The profile is read with the token alone: no query, no extra scope.
    Mock::given(method("GET"))
        .and(path("/v1/me"))
        .and(header("authorization", "Bearer old-token"))
        .and(query_param_is_missing("fields"))
        .respond_with(json_body(ME))
        .expect(1)
        .mount(&server)
        .await;

    let account = profile(&server)?.account().await?;

    assert_eq!(account.as_deref(), Some("Fixture Listener"));
    Ok(())
}

#[tokio::test]
async fn falls_back_to_the_id_when_display_name_is_null() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/v1/me"))
        .respond_with(json_body(ME_WITHOUT_NAME))
        .mount(&server)
        .await;

    let account = profile(&server)?.account().await?;

    assert_eq!(account.as_deref(), Some("fixture-listener-id"));
    Ok(())
}

#[tokio::test]
async fn an_empty_name_and_no_id_is_no_account() -> TestResult {
    let bodies = [
        r#"{ "display_name": "  ", "id": "" }"#,
        r#"{ "display_name": null }"#,
        "{}",
    ];
    for body in bodies {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/me"))
            .respond_with(json_body(body))
            .mount(&server)
            .await;

        assert_eq!(profile(&server)?.account().await?, None, "{body}");
    }
    Ok(())
}

#[tokio::test]
async fn a_failed_request_maps_through_the_port_error_kinds() -> TestResult {
    let cases = [
        (401, PortErrorKind::Unauthorized),
        (403, PortErrorKind::Unexpected),
        (404, PortErrorKind::NotFound),
    ];
    for (status, kind) in cases {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/me"))
            .respond_with(ResponseTemplate::new(status))
            .mount(&server)
            .await;
        let client = Arc::new(client_for(&server, FakeTokens::revoked())?);

        let error = SpotifyProfile::new(client).account().await.unwrap_err();

        assert_eq!(error.kind, kind, "status {status}");
    }

    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(json_body(
            "{\"display_name\": 7, \"secret\": \"Bearer abc.def\"}",
        ))
        .mount(&server)
        .await;
    let error = profile(&server)?.account().await.unwrap_err();
    assert_eq!(error.kind, PortErrorKind::Unexpected);
    assert!(!error.message.contains("abc.def"), "{}", error.message);
    Ok(())
}

#[tokio::test]
async fn a_refused_account_read_pauses_the_account_alone() -> TestResult {
    let server = MockServer::start().await;
    Mock::given(path("/v1/me"))
        .respond_with(quota_refusal(None))
        .mount(&server)
        .await;
    Mock::given(path("/v1/me/albums"))
        .respond_with(json_body(r#"{ "items": [], "next": null }"#))
        .expect(1)
        .mount(&server)
        .await;
    let client = Arc::new(client_for(&server, FakeTokens::rotating())?);
    let profile = SpotifyProfile::new(client.clone());

    let refused = profile.account().await.unwrap_err();
    let again = profile.account().await.unwrap_err();

    assert_eq!(
        refused.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(
        again.kind,
        PortErrorKind::QuotaExceeded { retry_after: None }
    );
    assert_eq!(request_count(&server).await, 1);
    SpotifyLibrary::new(client.clone())
        .saved_albums(None)
        .await?;
    let probe = client
        .send(ApiRequest::get("probe").kind(RequestKind::Account))
        .await;
    assert!(
        matches!(probe, Err(HttpError::QuotaExceeded { .. })),
        "{probe:?}"
    );
    Ok(())
}
