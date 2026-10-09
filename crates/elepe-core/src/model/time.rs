//! A minimal UTC instant, so the domain needs no date-time dependency.

/// Milliseconds since the Unix epoch, UTC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct UtcMillis(pub i64);

const MS_PER_SECOND: i64 = 1_000;
const MS_PER_DAY: i64 = 86_400_000;

/// Days since 1970-01-01 of a proleptic Gregorian date (Hinnant's
/// `days_from_civil`).
const fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let day_of_year = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// The date of a day count since 1970-01-01 (Hinnant's `civil_from_days`).
const fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let day_of_era = shifted - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + if month <= 2 { 1 } else { 0 };
    (year, month, day)
}

const fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Reads exactly `width` ASCII digits from the front of `text`.
fn digits(text: &mut &str, width: usize) -> Option<i64> {
    let (head, rest) = text.split_at_checked(width)?;
    if !head.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    *text = rest;
    head.parse().ok()
}

/// Consumes `expected` from the front of `text`.
fn expect(text: &mut &str, expected: char) -> Option<()> {
    *text = text.strip_prefix(expected)?;
    Some(())
}

impl UtcMillis {
    /// The instant as `2026-10-08T12:34:56.789Z`: UTC, always with three
    /// fractional digits, so the text sorts like the instants do.
    pub fn to_rfc3339(self) -> String {
        let days = self.0.div_euclid(MS_PER_DAY);
        let of_day = self.0.rem_euclid(MS_PER_DAY);
        let (year, month, day) = civil_from_days(days);
        let seconds = of_day / MS_PER_SECOND;
        format!(
            "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
            seconds / 3_600,
            seconds / 60 % 60,
            seconds % 60,
            of_day % MS_PER_SECOND
        )
    }

    /// Reads an RFC 3339 instant written in UTC (`Z`), with or without a
    /// fraction. Digits beyond milliseconds are dropped. Anything else,
    /// including a numeric offset or an impossible date, is `None`.
    pub fn parse_rfc3339(text: &str) -> Option<Self> {
        let mut rest = text;
        let year = digits(&mut rest, 4)?;
        expect(&mut rest, '-')?;
        let month = digits(&mut rest, 2)?;
        expect(&mut rest, '-')?;
        let day = digits(&mut rest, 2)?;
        expect(&mut rest, 'T')?;
        let hour = digits(&mut rest, 2)?;
        expect(&mut rest, ':')?;
        let minute = digits(&mut rest, 2)?;
        expect(&mut rest, ':')?;
        let second = digits(&mut rest, 2)?;

        let mut millis = 0;
        if expect(&mut rest, '.').is_some() {
            let end = rest.find(|c: char| !c.is_ascii_digit())?;
            let (fraction, tail) = rest.split_at(end);
            if fraction.is_empty() {
                return None;
            }
            // The first three digits are the milliseconds; a shorter
            // fraction is padded on the right (".5" is 500 ms).
            let first_three = format!("{:0<3}", &fraction[..fraction.len().min(3)]);
            millis = first_three.parse().ok()?;
            rest = tail;
        }
        expect(&mut rest, 'Z')?;
        if !rest.is_empty()
            || !(1..=12).contains(&month)
            || day < 1
            || day > days_in_month(year, month)
            || hour > 23
            || minute > 59
            || second > 59
        {
            return None;
        }

        let seconds =
            days_from_civil(year, month, day) * 86_400 + hour * 3_600 + minute * 60 + second;
        Some(Self(seconds * MS_PER_SECOND + millis))
    }
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    #[test]
    fn formats_the_epoch_and_a_millisecond_instant() {
        assert_eq!(UtcMillis(0).to_rfc3339(), "1970-01-01T00:00:00.000Z");
        assert_eq!(
            UtcMillis(1_700_000_000_123).to_rfc3339(),
            "2023-11-14T22:13:20.123Z"
        );
    }

    #[test]
    fn formats_a_leap_day_and_the_end_of_a_year() {
        assert_eq!(
            UtcMillis(951_782_400_000).to_rfc3339(),
            "2000-02-29T00:00:00.000Z"
        );
        assert_eq!(
            UtcMillis(1_735_689_599_999).to_rfc3339(),
            "2024-12-31T23:59:59.999Z"
        );
    }

    #[test]
    fn parses_what_it_formats_and_the_forms_spotify_sends() {
        assert_eq!(
            UtcMillis::parse_rfc3339("2023-11-14T22:13:20.123Z"),
            Some(UtcMillis(1_700_000_000_123))
        );
        assert_eq!(
            UtcMillis::parse_rfc3339("2023-11-14T22:13:20Z"),
            Some(UtcMillis(1_700_000_000_000))
        );
        // A short fraction is a fraction of a second, not a count of ms.
        assert_eq!(
            UtcMillis::parse_rfc3339("2023-11-14T22:13:20.5Z"),
            Some(UtcMillis(1_700_000_000_500))
        );
        assert_eq!(
            UtcMillis::parse_rfc3339("2023-11-14T22:13:20.123456Z"),
            Some(UtcMillis(1_700_000_000_123))
        );
    }

    #[test]
    fn rejects_text_that_is_not_a_utc_instant() {
        for text in [
            "",
            "yesterday",
            "2023-11-14",
            "2023-11-14T22:13:20",
            "2023-11-14T22:13:20+01:00",
            "2023-13-14T22:13:20Z",
            "2023-02-30T22:13:20Z",
            "2023-11-14T24:13:20Z",
            "2023-11-14T22:13:20.Z",
        ] {
            assert_eq!(UtcMillis::parse_rfc3339(text), None, "{text:?}");
        }
    }

    proptest! {
        #[test]
        fn every_instant_survives_a_round_trip(ms in 0_i64..4_102_444_800_000) {
            let instant = UtcMillis(ms);
            prop_assert_eq!(UtcMillis::parse_rfc3339(&instant.to_rfc3339()), Some(instant));
        }

        #[test]
        fn the_text_sorts_like_the_instants(a in 0_i64..4_102_444_800_000, b in 0_i64..4_102_444_800_000) {
            prop_assert_eq!(
                UtcMillis(a).to_rfc3339().cmp(&UtcMillis(b).to_rfc3339()),
                a.cmp(&b)
            );
        }
    }
}
