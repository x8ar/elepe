//! The news after an update, over several runs of one folder.

use std::fs;

use super::{Copy, FILE_NAME, UpdateService, idle, settle, version};

/// The service of one run of `copy` at version `installed`, with its window
/// shown.
async fn run_of(copy: &Copy, installed: &str) -> UpdateService {
    let service = UpdateService::new(
        version(installed),
        Some(idle(copy.source.clone())),
        copy.dir.path(),
        copy.clock.clone(),
    );
    tokio::spawn(service.clone().run());
    settle().await;
    service
}

#[tokio::test(start_paused = true)]
async fn a_first_install_has_no_news_and_remembers_its_version() {
    let copy = Copy::new();

    let service = run_of(&copy, "1.1.0").await;

    assert!(!service.snapshot().news);
    assert_eq!(copy.file()["newsSeen"], "1.1.0");
}

#[tokio::test(start_paused = true)]
async fn an_update_has_news_in_every_run_until_they_are_seen() {
    let copy = Copy::new();
    run_of(&copy, "1.1.0").await;

    assert!(run_of(&copy, "1.2.0").await.snapshot().news);
    let service = run_of(&copy, "1.2.0").await;
    assert!(service.snapshot().news);
    let mut changes = service.changes();

    assert!(!service.news_seen().news);

    assert!(changes.has_changed().unwrap());
    assert!(!changes.borrow_and_update().news);
    assert_eq!(copy.file()["newsSeen"], "1.2.0");
    assert!(!run_of(&copy, "1.2.0").await.snapshot().news);
}

#[tokio::test(start_paused = true)]
async fn an_older_version_put_back_has_no_news_and_the_next_update_has_them() {
    let copy = Copy::new();
    run_of(&copy, "1.2.0").await;

    assert!(!run_of(&copy, "1.1.0").await.snapshot().news);
    assert!(run_of(&copy, "1.2.0").await.snapshot().news);
}

#[tokio::test(start_paused = true)]
async fn a_version_that_is_not_understood_counts_as_a_first_install() {
    let copy = Copy::new();
    fs::write(copy.dir.path().join(FILE_NAME), r#"{"newsSeen": 7}"#).unwrap();

    assert!(!run_of(&copy, "1.2.0").await.snapshot().news);
    assert_eq!(copy.file()["newsSeen"], "1.2.0");
}

#[tokio::test(start_paused = true)]
async fn seeing_no_news_writes_nothing() {
    let copy = Copy::new();
    let service = copy.service();

    assert!(!service.news_seen().news);

    assert!(!copy.dir.path().join(FILE_NAME).exists());
}
