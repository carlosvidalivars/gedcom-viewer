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

pub(crate) fn parse(value: &str) -> Option<DateKey> {
    let value = value.to_ascii_uppercase();
    let mut parts: Vec<_> = value.split_whitespace().collect();
    // Qualified dates retain their recorded reference date for layout ordering.
    // A range uses its first endpoint, without estimating an unrecorded birth date.
    if let Some(&qualifier @ ("ABT" | "CAL" | "EST" | "BEF" | "AFT" | "BET" | "FROM" | "TO")) =
        parts.first()
    {
        parts.remove(0);
        let separator = match qualifier {
            "BET" => Some("AND"),
            "FROM" => Some("TO"),
            _ => None,
        };
        if let Some(end) =
            separator.and_then(|separator| parts.iter().position(|&part| part == separator))
        {
            parts.truncate(end);
        }
    }
    if matches!(parts.first(), Some(&"GREGORIAN" | &"@#DGREGORIAN@")) {
        parts.remove(0);
    }
    let bce = matches!(parts.last(), Some(&"BCE" | &"B.C."));
    if bce {
        parts.pop();
    }
    let (&year, rest) = parts.split_last()?;
    if !year.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let mut year: i32 = year.parse().ok()?;
    if year == 0 {
        return None;
    }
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
    use super::{key, parse};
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
            ("GREGORIAN 2 JAN 1900", (1900, 1, 2)),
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
            "JULIAN 1900",
            "@#DHEBREW@ 5530",
        ] {
            assert_eq!(parse(value), None, "{value}");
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
