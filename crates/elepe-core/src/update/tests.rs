//! The rows of the update machine.

use proptest::prelude::*;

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

/// A machine that offers 1.2.0.
fn offering() -> Updates {
    let mut updates = updates();
    found(&mut updates, false, names("1.2.0"));
    updates
}

/// A machine with the yes for 1.2.0: downloading, or installing.
fn under_way() -> [Updates; 2] {
    let mut downloading = offering();
    downloading.update(&version("1.2.0"), false);
    let mut installing = downloading.clone();
    installing.downloaded(&version("1.2.0"));
    [downloading, installing]
}

#[test]
fn a_yes_with_no_side_playing_downloads_and_then_installs() {
    let mut updates = offering();

    let answer = updates.update(&version("1.2.0"), false);

    assert_eq!(answer, UpdateAnswer::Started);
    assert_eq!(updates.phase(), Phase::Downloading);
    assert_eq!(updates.offered(), Some(&version("1.2.0")));
    assert!(updates.downloaded(&version("1.2.0")));
    assert_eq!(updates.phase(), Phase::Installing);
}

#[test]
fn a_yes_while_a_side_plays_keeps_the_offer_and_downloads_nothing() {
    let mut updates = offering();

    let answer = updates.update(&version("1.2.0"), true);

    assert_eq!(answer, UpdateAnswer::SidePlaying);
    assert_eq!(updates.phase(), Phase::Offered);
    assert_eq!(updates.problem(), Some(Problem::SidePlaying));
    assert!(!updates.downloaded(&version("1.2.0")));
    assert_eq!(updates.phase(), Phase::Offered);

    let answer = updates.update(&version("1.2.0"), false);

    assert_eq!(answer, UpdateAnswer::Started);
    assert_eq!(updates.problem(), None);
}

#[test]
fn a_second_yes_is_under_way_and_changes_nothing() {
    for mut updates in under_way() {
        let phase = updates.phase();

        for (text, side_playing) in [("1.2.0", false), ("1.2.0", true), ("1.3.0", false)] {
            let answer = updates.update(&version(text), side_playing);
            assert_eq!(answer, UpdateAnswer::UnderWay);
        }

        assert_eq!(updates.phase(), phase);
        assert_eq!(updates.offered(), Some(&version("1.2.0")));
        assert_eq!(updates.problem(), None);
    }
}

#[test]
fn a_choice_for_a_version_that_is_not_offered_changes_nothing() {
    let [idle, up_to_date, offered] = at_rest();

    for mut updates in [idle, up_to_date, offered] {
        let (phase, before) = (updates.phase(), updates.offered().cloned());
        let stale = version("1.3.0");

        assert_eq!(updates.update(&stale, false), UpdateAnswer::NoOffer);
        assert_eq!(updates.update(&stale, true), UpdateAnswer::NoOffer);
        assert!(!updates.not_now(&stale));
        assert!(!updates.skip(&stale));

        assert_eq!(updates.phase(), phase);
        assert_eq!(updates.offered(), before.as_ref());
        assert_eq!(updates.problem(), None);
        let outcome = found(&mut updates, false, names("1.3.0"));
        assert_eq!(outcome, Some(Looked::Offer));
    }
}

#[test]
fn not_now_and_skip_do_nothing_during_a_download_or_an_install() {
    for mut updates in under_way() {
        let phase = updates.phase();

        assert!(!updates.not_now(&version("1.2.0")));
        assert!(!updates.skip(&version("1.2.0")));

        assert_eq!(updates.phase(), phase);
        assert_eq!(updates.offered(), Some(&version("1.2.0")));
    }
}

#[test]
fn not_now_drops_the_offer_until_it_is_asked_for_or_the_next_run() {
    let mut updates = offering();

    assert!(updates.not_now(&version("1.2.0")));

    assert_eq!(updates.phase(), Phase::Idle);
    assert_eq!(updates.offered(), None);
    let outcome = found(&mut updates, false, names("1.2.0"));
    assert_eq!(outcome, Some(Looked::PutOff));
    let outcome = found(&mut updates, true, names("1.2.0"));
    assert_eq!(outcome, Some(Looked::Offer));
    let outcome = found(&mut self::updates(), false, names("1.2.0"));
    assert_eq!(outcome, Some(Looked::Offer));
}

#[test]
fn every_version_put_off_stays_put_off() {
    let mut updates = offering();
    updates.not_now(&version("1.2.0"));
    found(&mut updates, false, names("1.3.0"));
    updates.not_now(&version("1.3.0"));

    for text in ["1.2.0", "1.3.0"] {
        let outcome = found(&mut updates, false, names(text));
        assert_eq!(outcome, Some(Looked::PutOff), "{text}");
    }
}

#[test]
fn skip_drops_the_offer_and_takes_the_place_of_an_earlier_skip() {
    let mut updates = Updates::new(version("1.1.0"), Some(version("1.2.0")));
    found(&mut updates, false, names("1.3.0"));

    assert!(updates.skip(&version("1.3.0")));

    assert_eq!(updates.phase(), Phase::Idle);
    assert_eq!(updates.offered(), None);
    let outcome = found(&mut updates, false, names("1.3.0"));
    assert_eq!(outcome, Some(Looked::Skipped));
    let outcome = found(&mut updates, false, names("1.2.0"));
    assert_eq!(outcome, Some(Looked::Offer));
}

#[test]
fn not_now_and_skip_take_the_problem_of_the_offer_with_them() {
    for skip in [false, true] {
        let mut updates = offering();
        updates.update(&version("1.2.0"), true);

        if skip {
            updates.skip(&version("1.2.0"));
        } else {
            updates.not_now(&version("1.2.0"));
        }

        assert_eq!(updates.problem(), None);
    }
}

#[test]
fn a_failure_returns_to_the_offer_and_nothing_starts_again_by_itself() {
    for mut updates in under_way() {
        updates.failed(Problem::NotLaunched);

        assert_eq!(updates.phase(), Phase::Offered);
        assert_eq!(updates.offered(), Some(&version("1.2.0")));
        assert_eq!(updates.problem(), Some(Problem::NotLaunched));
        // No file is kept: a look, or a late end of a download, installs
        // nothing.
        found(&mut updates, false, names("1.2.0"));
        assert!(!updates.downloaded(&version("1.2.0")));
        assert_eq!(updates.phase(), Phase::Offered);

        let answer = updates.update(&version("1.2.0"), false);
        assert_eq!(answer, UpdateAnswer::Started);
        assert_eq!(updates.phase(), Phase::Downloading);
    }
}

#[test]
fn the_file_of_another_version_is_refused() {
    let [mut updates, _] = under_way();

    assert!(!updates.downloaded(&version("1.3.0")));

    assert_eq!(updates.phase(), Phase::Offered);
    assert_eq!(updates.problem(), Some(Problem::WrongVersion));
}

#[test]
fn a_failure_with_nothing_under_way_changes_nothing() {
    for mut updates in at_rest() {
        let phase = updates.phase();

        updates.failed(Problem::Unknown);

        assert_eq!(updates.phase(), phase);
        assert_eq!(updates.problem(), None);
    }
}

/// A machine whose yes for 1.2.0 went nowhere: refused for a side, or the
/// download or the install failed.
fn after_a_lost_update() -> [Updates; 3] {
    let mut refused = offering();
    refused.update(&version("1.2.0"), true);
    let [mut download, mut install] = under_way();
    download.failed(Problem::Unreachable);
    install.failed(Problem::NotLaunched);
    [refused, download, install]
}

#[test]
fn an_automatic_look_that_finds_the_same_offer_keeps_the_problem_of_the_update() {
    for mut updates in after_a_lost_update() {
        let problem = updates.problem();

        for text in ["1.2.0", "1.2.0+build.2"] {
            let outcome = found(&mut updates, false, names(text));

            assert_eq!(outcome, Some(Looked::Offer));
            assert_eq!(updates.phase(), Phase::Offered);
            assert_eq!(updates.problem(), problem);
        }
    }
}

#[test]
fn an_asked_look_a_new_choice_or_another_answer_ends_the_problem_of_the_update() {
    for (asked, answer) in [
        (true, names("1.2.0")),
        (false, names("1.3.0")),
        (false, Ok(None)),
    ] {
        for mut updates in after_a_lost_update() {
            found(&mut updates, asked, answer.clone());

            assert_eq!(updates.problem(), None, "{asked} {answer:?}");
        }
    }
    for mut updates in after_a_lost_update() {
        updates.update(&version("1.2.0"), false);

        assert_eq!(updates.problem(), None);
    }
}

#[test]
fn an_automatic_look_ends_the_problem_of_an_asked_look() {
    let mut updates = offering();
    updates.update(&version("1.2.0"), true);
    found(&mut updates, true, Err(Problem::TimedOut));

    found(&mut updates, false, names("1.2.0"));

    assert_eq!(updates.problem(), None);
}

#[test]
fn a_yes_while_a_look_runs_drops_the_look() {
    let mut updates = offering();
    updates.look(true);

    let answer = updates.update(&version("1.2.0"), false);

    assert_eq!(answer, UpdateAnswer::Started);
    assert_eq!(updates.phase(), Phase::Downloading);
    assert_eq!(updates.looked(names("1.3.0")), None);
    assert_eq!(updates.offered(), Some(&version("1.2.0")));
}

#[test]
fn a_refused_yes_while_a_look_runs_lets_the_look_go_on() {
    let mut updates = offering();
    updates.look(false);

    let answer = updates.update(&version("1.2.0"), true);

    assert_eq!(answer, UpdateAnswer::SidePlaying);
    assert_eq!(updates.phase(), Phase::Looking);
    updates.looked(Err(Problem::Unreachable));
    assert_eq!(updates.phase(), Phase::Offered);
    assert_eq!(updates.problem(), Some(Problem::SidePlaying));
}

#[test]
fn not_now_and_skip_count_while_a_look_runs() {
    for (skip, outcome) in [(false, Looked::PutOff), (true, Looked::Skipped)] {
        let mut updates = offering();
        updates.look(false);

        let taken = if skip {
            updates.skip(&version("1.2.0"))
        } else {
            updates.not_now(&version("1.2.0"))
        };

        assert!(taken);
        assert_eq!(updates.phase(), Phase::Looking);
        assert_eq!(updates.looked(names("1.2.0")), Some(outcome));
        assert_eq!(updates.phase(), Phase::Idle);
    }
}

/// Anything that can happen to the machine. Versions are places in
/// [`VERSIONS`], so that choices often name the offered one.
#[derive(Debug, Clone)]
enum Event {
    Look(bool),
    Looked(Result<Option<usize>, ()>),
    Update(usize, bool),
    NotNow(usize),
    Skip(usize),
    Downloaded(usize),
    Failed,
}

const VERSIONS: [&str; 3] = ["1.0.0", "1.2.0", "1.3.0"];

fn event() -> impl Strategy<Value = Event> {
    let place = 0..VERSIONS.len();
    let answer = prop_oneof![
        4 => prop::option::of(place.clone()).prop_map(Ok),
        1 => Just(Err(())),
    ];
    prop_oneof![
        3 => any::<bool>().prop_map(Event::Look),
        3 => answer.prop_map(Event::Looked),
        4 => (place.clone(), any::<bool>()).prop_map(|(at, side)| Event::Update(at, side)),
        1 => place.clone().prop_map(Event::NotNow),
        1 => place.clone().prop_map(Event::Skip),
        3 => place.prop_map(Event::Downloaded),
        1 => Just(Event::Failed),
    ]
}

proptest! {
    #[test]
    fn nothing_downloads_or_installs_without_a_yes_for_that_version(
        events in prop::collection::vec(event(), 0..80),
    ) {
        let at = |place: usize| version(VERSIONS[place]);
        let mut updates = updates();
        // The version with a yes that has not ended yet.
        let mut yes = None;

        for event in events {
            let before = updates.phase();
            match event {
                Event::Look(asked) => {
                    updates.look(asked);
                }
                Event::Looked(answer) => {
                    let answer = answer
                        .map(|place| place.map(at))
                        .map_err(|()| Problem::Unreachable);
                    updates.looked(answer);
                }
                Event::Update(place, side_playing) => {
                    let offered = updates.offered().cloned();
                    if updates.update(&at(place), side_playing) == UpdateAnswer::Started {
                        prop_assert!(!side_playing);
                        prop_assert_eq!(offered, Some(at(place)));
                        prop_assert_eq!(&yes, &None);
                        yes = Some(at(place));
                    }
                }
                Event::NotNow(place) => {
                    updates.not_now(&at(place));
                }
                Event::Skip(place) => {
                    updates.skip(&at(place));
                }
                Event::Downloaded(place) => {
                    let install = updates.downloaded(&at(place));
                    let wanted = before == Phase::Downloading && yes == Some(at(place));
                    prop_assert_eq!(install, wanted);
                    if before == Phase::Downloading && !install {
                        yes = None;
                    }
                }
                Event::Failed => {
                    updates.failed(Problem::Unknown);
                    yes = None;
                }
            }
            let under_way = matches!(updates.phase(), Phase::Downloading | Phase::Installing);
            prop_assert_eq!(under_way, yes.is_some());
            if under_way {
                prop_assert_eq!(updates.offered(), yes.as_ref());
            }
        }
    }
}
