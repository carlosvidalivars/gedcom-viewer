use crate::Person;

type DateKey = (i32, u8, u8);

pub(super) fn key(person: &Person) -> (bool, i32, u8, u8) {
    let date = person
        .events
        .iter()
        .filter(|event| event.kind == "BIRT")
        .find_map(|event| parse(&event.date));
    let (year, month, day) = date.unwrap_or_default();
    (date.is_none(), year, month, day)
}

pub(crate) fn is_exact(value: &str) -> bool {
    let mut saw_date = false;
    for token in value.split_whitespace() {
        let token = token.to_ascii_uppercase();
        match token.as_str() {
            "GREGORIAN" | "@#DGREGORIAN@" | "@#DJULIAN@" => continue,
            "ABT" | "CAL" | "EST" | "BEF" | "AFT" | "BET" | "FROM" | "TO" => return false,
            _ => {
                saw_date = true;
                break;
            }
        }
    }
    saw_date
}

fn parse_year(token: &str) -> Option<i32> {
    if !token.is_empty() && token.bytes().all(|byte| byte.is_ascii_digit()) {
        let year: i32 = token.parse().ok()?;
        return (year != 0).then_some(year);
    }
    // Old-style double years such as 1720/21 and 1720/1721 use the first year
    // as the recorded reference year.
    let (year, alternate) = token.split_once('/')?;
    if !(3..=4).contains(&year.len())
        || !matches!(alternate.len(), 2 | 4)
        || !year.bytes().all(|byte| byte.is_ascii_digit())
        || !alternate.bytes().all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    let year: i32 = year.parse().ok()?;
    (year != 0).then_some(year)
}

pub(crate) fn parse(value: &str) -> Option<DateKey> {
    let value = value.to_ascii_uppercase();
    let mut parts: Vec<_> = value.split_whitespace().collect();
    // Qualified dates retain their recorded reference date for layout ordering.
    // A range uses its first endpoint, without estimating an unrecorded birth date.
    let mut qualifier: Option<&str> = None;
    loop {
        match parts.first().copied() {
            Some("GREGORIAN" | "@#DGREGORIAN@" | "@#DJULIAN@") => {
                parts.remove(0);
            }
            Some(first @ ("ABT" | "CAL" | "EST" | "BEF" | "AFT" | "BET" | "FROM" | "TO"))
                if qualifier.is_none() =>
            {
                qualifier = Some(first);
                parts.remove(0);
            }
            _ => break,
        }
    }
    let separator = match qualifier {
        Some("BET") => Some("AND"),
        Some("FROM") => Some("TO"),
        _ => None,
    };
    if let Some(end) =
        separator.and_then(|separator| parts.iter().position(|&part| part == separator))
    {
        parts.truncate(end);
    }
    let bce = matches!(parts.last(), Some(&"BCE" | &"B.C."));
    if bce {
        parts.pop();
    }
    let (&year_token, rest) = parts.split_last()?;
    let mut year = parse_year(year_token)?;
    if bce {
        year = 1 - year;
    }
    let (month, day) = match rest {
        [] => (0, 0),
        [month] => (month_number(month)?, 0),
        [day, month] => (month_number(month)?, day.parse::<u8>().ok()?),
        _ => return None,
    };
    if rest.len() == 2 {
        let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
        let max_day = match month {
            2 => {
                if leap {
                    29
                } else {
                    28
                }
            }
            4 | 6 | 9 | 11 => 30,
            _ => 31,
        };
        if day == 0 || day > max_day {
            return None;
        }
    }
    Some((year, month, day))
}

fn month_number(value: &str) -> Option<u8> {
    [
        "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
    ]
    .iter()
    .position(|month| *month == value)
    .map(|index| index as u8 + 1)
}

#[cfg(test)]
mod tests {
    use super::{is_exact, key, parse};
    use crate::{Event, Person};

    #[test]
    fn parses_recorded_dates_and_reference_dates_for_ordering() {
        for (value, expected) in [
            ("1900", (1900, 0, 0)),
            ("FEB 1900", (1900, 2, 0)),
            ("14 FEB 1900", (1900, 2, 14)),
            ("ABT 1900", (1900, 0, 0)),
            ("BEF 2 JAN 1900", (1900, 1, 2)),
            ("BET 1898 AND 1902", (1898, 0, 0)),
            ("FROM 1898 TO 1902", (1898, 0, 0)),
            ("29 FEB 2000", (2000, 2, 29)),
            ("@#DGREGORIAN@ 2 JAN 1900", (1900, 1, 2)),
            ("@#DJULIAN@ 2 JAN 1900", (1900, 1, 2)),
            ("ABT @#DJULIAN@ 2 JAN 1900", (1900, 1, 2)),
            ("GREGORIAN 2 JAN 1900", (1900, 1, 2)),
            ("12 FEB 1720/21", (1720, 2, 12)),
            ("1720/1721", (1720, 0, 0)),
            ("@#DJULIAN@ 1720/21", (1720, 0, 0)),
            ("BET 1700/01 AND 1702", (1700, 0, 0)),
            ("553 BCE", (-552, 0, 0)),
        ] {
            assert_eq!(parse(value), Some(expected), "{value}");
        }
        for value in [
            "",
            "(unknown)",
            "29 FEB 1900",
            "31 APR 1900",
            "0 JAN 1900",
            "0",
            "1720/",
            "1720/2a",
            "0/1",
            "JULIAN 1900",
            "@#DHEBREW@ 5530",
        ] {
            assert_eq!(parse(value), None, "{value}");
        }
    }

    #[test]
    fn distinguishes_exact_from_bounded_and_approximate_dates() {
        for value in ["1900", "14 FEB 1900", "@#DJULIAN@ 2 JAN 1900"] {
            assert!(is_exact(value), "{value}");
        }
        for value in [
            "ABT 1900",
            "CAL 1900",
            "EST 1900",
            "BEF 1900",
            "AFT 1900",
            "BET 1898 AND 1902",
            "FROM 1898 TO 1902",
            "TO 1902",
            "",
        ] {
            assert!(!is_exact(value), "{value}");
        }
    }

    #[test]
    fn unknown_dates_sort_last_and_keep_their_source_order() {
        let person = |name: &str, date: &str| Person {
            name: name.into(),
            events: vec![Event {
                kind: "BIRT".into(),
                date: date.into(),
                ..Event::default()
            }],
            ..Person::default()
        };
        let mut siblings = [
            person("unknown", ""),
            person("younger", "8 JAN 1900"),
            person("unrecognized", "(winter)"),
            person("older", "7 JAN 1900"),
        ];
        siblings.sort_by_key(key);
        assert_eq!(
            siblings.map(|person| person.name),
            ["older", "younger", "unknown", "unrecognized"]
        );
    }
}
