//! The rows of the update machine.

use super::*;

fn version(text: &str) -> Version {
    parse_version(text).unwrap()
}

/// A copy of version 1.1.0 with nothing skipped.
fn updates() -> Updates {
    Updates::new(version("1.1.0"), None)
}

/// Makes a whole look, `asked` for by the listener or not.
fn found(
    updates: &mut Updates,
    asked: bool,
    answer: Result<Option<Version>, Problem>,
) -> Option<Looked> {
    updates.look(asked);
    updates.looked(answer)
}

/// The answer of an address that names `text`.
#[expect(clippy::unnecessary_wraps, reason = "it reads as what a look answers")]
fn names(text: &str) -> Result<Option<Version>, Problem> {
    Ok(Some(version(text)))
}

/// A machine at rest in every phase a look can start from.
fn at_rest() -> [Updates; 3] {
    let idle = updates();
    let mut up_to_date = updates();
    found(&mut up_to_date, false, Ok(None));
    let mut offered = updates();
    found(&mut offered, false, names("1.2.0"));
    [idle, up_to_date, offered]
}

#[test]
fn a_version_text_that_is_too_long_or_not_semver_is_a_bad_answer() {
    let longest = format!("1.0.0-{}", "a".repeat(26));
    assert_eq!(longest.len(), 32);
    assert!(parse_version(&longest).is_ok());

    for text in [
        format!("{longest}a"),
        String::new(),
        "1.2".into(),
        "v1.2.0".into(),
        "1.2.0 ".into(),
        "latest".into(),
    ] {
        assert_eq!(parse_version(&text), Err(Problem::BadAnswer), "{text:?}");
    }
}

#[test]
fn a_higher_version_is_offered_and_compared_as_numbers() {
    let mut updates = updates();

    found(&mut updates, false, Ok(Some(version("1.10.0"))));

    assert_eq!(updates.phase(), Phase::Offered);
    assert_eq!(updates.offered(), Some(&version("1.10.0")));
    assert_eq!(updates.installed(), &version("1.1.0"));
}

#[test]
fn an_equal_or_lower_version_is_nothing_higher() {
    for text in ["1.1.0", "1.1.0+build.2", "1.1.0-rc.1", "1.0.9", "0.9.0"] {
        let mut updates = updates();

        found(&mut updates, false, Ok(Some(version(text))));

        assert_eq!(updates.phase(), Phase::UpToDate, "{text}");
        assert_eq!(updates.offered(), None, "{text}");
    }
}

#[test]
fn nothing_higher_drops_an_older_offer() {
    for answer in [None, Some(version("1.1.0"))] {
        let mut updates = updates();
        found(&mut updates, false, Ok(Some(version("1.2.0"))));

        found(&mut updates, false, Ok(answer));

        assert_eq!(updates.phase(), Phase::UpToDate);
        assert_eq!(updates.offered(), None);
    }
}

#[test]
fn a_version_too_long_from_the_source_is_not_offered() {
    let long = Version::parse(&format!("2.0.0-{}", "a".repeat(27))).unwrap();
    let mut updates = updates();

    found(&mut updates, false, Ok(Some(long)));

    assert_eq!(updates.offered(), None);
    assert_eq!(updates.phase(), Phase::Idle);
}

#[test]
fn a_look_starts_from_every_phase_at_rest() {
    for mut updates in at_rest() {
        for asked in [false, true] {
            assert!(updates.look(asked));
            assert_eq!(updates.phase(), Phase::Looking);
            updates.looked(Err(Problem::Unreachable));
        }
    }
}

#[test]
fn a_look_due_during_a_download_or_an_install_waits() {
    for busy in [Phase::Downloading, Phase::Installing] {
        for asked in [false, true] {
            let [_, _, mut updates] = at_rest();
            updates.resting = busy;

            assert!(!updates.look(asked));
            assert_eq!(updates.looked(names("1.3.0")), None);

            assert_eq!(updates.phase(), busy);
            assert_eq!(updates.offered(), Some(&version("1.2.0")));
        }
    }
}

#[test]
fn only_one_look_runs_and_one_asked_for_meanwhile_makes_it_asked() {
    for (first, second) in [(false, true), (true, false)] {
        let mut updates = updates();

        assert!(updates.look(first));
        assert!(!updates.look(second));
        updates.looked(Err(Problem::Unreachable));

        assert_eq!(updates.problem(), Some(Problem::Unreachable));
        assert_eq!(updates.phase(), Phase::Idle);
    }
}

#[test]
fn an_answer_with_no_look_under_way_changes_nothing() {
    let mut updates = updates();

    assert_eq!(updates.looked(names("1.2.0")), None);

    assert_eq!(updates.phase(), Phase::Idle);
    assert_eq!(updates.offered(), None);
}

#[test]
fn a_higher_version_is_an_offer_and_ends_an_earlier_problem() {
    for asked in [false, true] {
        let mut updates = updates();
        found(&mut updates, true, Err(Problem::TimedOut));

        let outcome = found(&mut updates, asked, names("1.2.0"));

        assert_eq!(outcome, Some(Looked::Offer));
        assert_eq!(updates.phase(), Phase::Offered);
        assert_eq!(updates.problem(), None);
    }
}

#[test]
fn nothing_higher_ends_an_earlier_problem() {
    for asked in [false, true] {
        let mut updates = updates();
        found(&mut updates, true, Err(Problem::TimedOut));

        let outcome = found(&mut updates, asked, Ok(None));

        assert_eq!(outcome, Some(Looked::UpToDate));
        assert_eq!(updates.phase(), Phase::UpToDate);
        assert_eq!(updates.problem(), None);
    }
}

#[test]
fn a_skipped_version_is_only_offered_when_asked_for() {
    let mut updates = Updates::new(version("1.1.0"), Some(version("1.2.0")));

    let outcome = found(&mut updates, false, names("1.2.0"));

    assert_eq!(outcome, Some(Looked::Skipped));
    assert_eq!(updates.phase(), Phase::Idle);
    assert_eq!(updates.offered(), None);
    assert_eq!(updates.problem(), None);

    let outcome = found(&mut updates, true, names("1.2.0"));

    assert_eq!(outcome, Some(Looked::Offer));
    assert_eq!(updates.offered(), Some(&version("1.2.0")));
    // The offer the listener asked for stays through the next daily look.
    found(&mut updates, false, names("1.2.0"));
    assert_eq!(updates.phase(), Phase::Offered);
}

#[test]
fn a_version_higher_than_the_skipped_one_is_offered() {
    let mut updates = Updates::new(version("1.1.0"), Some(version("1.2.0")));

    found(&mut updates, false, names("1.3.0"));

    assert_eq!(updates.offered(), Some(&version("1.3.0")));
}

#[test]
fn a_version_put_off_is_only_offered_when_asked_for() {
    let mut updates = updates();
    updates.put_off.push(version("1.2.0"));

    let outcome = found(&mut updates, false, names("1.2.0"));

    assert_eq!(outcome, Some(Looked::PutOff));
    assert_eq!(updates.phase(), Phase::Idle);
    assert_eq!(updates.offered(), None);

    assert_eq!(
        found(&mut updates, true, names("1.2.0")),
        Some(Looked::Offer)
    );
}

#[test]
fn an_automatic_failure_leaves_everything_as_it_was() {
    for mut updates in at_rest() {
        let (phase, offered) = (updates.phase(), updates.offered().cloned());

        let outcome = found(&mut updates, false, Err(Problem::Unreachable));

        assert_eq!(outcome, Some(Looked::Failed(Problem::Unreachable)));
        assert_eq!(updates.phase(), phase);
        assert_eq!(updates.offered(), offered.as_ref());
        assert_eq!(updates.problem(), None);
    }
}

#[test]
fn a_failure_of_an_asked_look_is_told_and_keeps_the_phase() {
    for mut updates in at_rest() {
        let (phase, offered) = (updates.phase(), updates.offered().cloned());

        let outcome = found(&mut updates, true, Err(Problem::TimedOut));

        assert_eq!(outcome, Some(Looked::Failed(Problem::TimedOut)));
        assert_eq!(updates.phase(), phase);
        assert_eq!(updates.offered(), offered.as_ref());
        assert_eq!(updates.problem(), Some(Problem::TimedOut));

        // A later automatic failure adds and removes nothing.
        found(&mut updates, false, Err(Problem::Unreachable));
        assert_eq!(updates.problem(), Some(Problem::TimedOut));
    }
}
