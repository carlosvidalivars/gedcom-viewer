use crate::{Person, Tree, gedcom, graph::birth_order};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchResult<'a> {
    pub id: &'a str,
    pub name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub alternate_names: &'a Vec<String>,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub birth: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub death: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub birth_place: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub occupation: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub match_field: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub match_text: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchResponse<'a> {
    total: usize,
    results: Vec<SearchResult<'a>>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Scope {
    All,
    Identity,
    Nickname,
    Place,
    Occupation,
    Date,
    Source,
    Notes,
}

impl Scope {
    fn parse(raw: &str) -> Self {
        match raw {
            "identity" | "name" => Self::Identity,
            "nickname" | "mote" => Self::Nickname,
            "place" | "lugar" => Self::Place,
            "occupation" | "oficio" => Self::Occupation,
            "date" | "year" | "año" | "ano" => Self::Date,
            "source" | "fuente" => Self::Source,
            "notes" | "nota" | "notas" => Self::Notes,
            _ => Self::All,
        }
    }
}

enum Term {
    Text {
        scope: Scope,
        value: String,
        month_gedcom: Option<&'static str>,
    },
    YearRange(i32, i32),
    Sex(&'static str),
}

fn spanish_month_to_gedcom(term: &str) -> Option<&'static str> {
    match term {
        "enero" | "ene" => Some("jan"),
        "febrero" | "feb" => Some("feb"),
        "marzo" => Some("mar"),
        "abril" | "abr" => Some("apr"),
        "mayo" => Some("may"),
        "junio" | "jun" => Some("jun"),
        "julio" | "jul" => Some("jul"),
        "agosto" | "ago" => Some("aug"),
        "septiembre" | "setiembre" | "sept" | "sep" => Some("sep"),
        "octubre" | "oct" => Some("oct"),
        "noviembre" | "nov" => Some("nov"),
        "diciembre" | "dic" => Some("dec"),
        _ => None,
    }
}

fn parse_year_range(token: &str) -> Option<(i32, i32)> {
    let (a, b) = token
        .split_once("..")
        .or_else(|| token.split_once('-'))?;
    if a.len() < 3 || a.len() > 4 || b.len() < 3 || b.len() > 4 {
        return None;
    }
    if !a.bytes().all(|c| c.is_ascii_digit()) || !b.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let y1: i32 = a.parse().ok()?;
    let y2: i32 = b.parse().ok()?;
    Some((y1.min(y2), y1.max(y2)))
}

fn parse_terms(query: &str, default_scope: Scope) -> Vec<Term> {
    let normalized = gedcom::normalize(query);
    let mut terms = Vec::new();
    for raw in normalized.split_whitespace() {
        if let Some((prefix, rest)) = raw.split_once(':') {
            if rest.is_empty() {
                continue;
            }
            match prefix {
                "nombre" | "name" => terms.push(Term::Text {
                    scope: Scope::Identity,
                    value: rest.to_owned(),
                    month_gedcom: None,
                }),
                "mote" | "apodo" | "nick" => terms.push(Term::Text {
                    scope: Scope::Nickname,
                    value: rest.to_owned(),
                    month_gedcom: None,
                }),
                "lugar" | "place" | "pueblo" | "ciudad" => terms.push(Term::Text {
                    scope: Scope::Place,
                    value: rest.to_owned(),
                    month_gedcom: None,
                }),
                "prof" | "profesion" | "oficio" | "ocupacion" | "occu" => terms.push(Term::Text {
                    scope: Scope::Occupation,
                    value: rest.to_owned(),
                    month_gedcom: None,
                }),
                "ano" | "anio" | "fecha" | "year" | "date" => {
                    if let Some((a, b)) = parse_year_range(rest) {
                        terms.push(Term::YearRange(a, b));
                    } else {
                        terms.push(Term::Text {
                            scope: Scope::Date,
                            month_gedcom: spanish_month_to_gedcom(rest),
                            value: rest.to_owned(),
                        });
                    }
                }
                "fuente" | "source" => terms.push(Term::Text {
                    scope: Scope::Source,
                    value: rest.to_owned(),
                    month_gedcom: None,
                }),
                "nota" | "notas" | "note" => terms.push(Term::Text {
                    scope: Scope::Notes,
                    value: rest.to_owned(),
                    month_gedcom: None,
                }),
                "sexo" | "sex" => match rest {
                    "m" | "h" | "hombre" | "varon" | "masculino" => terms.push(Term::Sex("M")),
                    "f" | "mujer" | "femenino" => terms.push(Term::Sex("F")),
                    _ => {}
                },
                _ => terms.push(Term::Text {
                    scope: default_scope,
                    month_gedcom: spanish_month_to_gedcom(raw),
                    value: raw.to_owned(),
                }),
            }
        } else if let Some((a, b)) = parse_year_range(raw) {
            terms.push(Term::YearRange(a, b));
        } else {
            terms.push(Term::Text {
                scope: default_scope,
                month_gedcom: spanish_month_to_gedcom(raw),
                value: raw.to_owned(),
            });
        }
    }
    terms
}

fn contains_word(haystack: &str, needle: &str) -> bool {
    haystack.starts_with(needle)
        || haystack
            .match_indices(needle)
            .any(|(pos, _)| pos == 0 || !haystack.as_bytes()[pos - 1].is_ascii_alphanumeric())
}

fn matches_text(haystack: &str, value: &str, month: Option<&str>) -> bool {
    haystack.contains(value) || month.is_some_and(|m| contains_word(haystack, m))
}

fn person_matches_year_range(tree: &Tree, person: &Person, start: i32, end: i32) -> bool {
    for event in &person.events {
        if let Some((y, _, _)) = birth_order::parse(&event.date) {
            if (start..=end).contains(&y) {
                return true;
            }
        }
    }
    for &f in &person.unions {
        for event in &tree.families[f].events {
            if let Some((y, _, _)) = birth_order::parse(&event.date) {
                if (start..=end).contains(&y) {
                    return true;
                }
            }
        }
    }
    false
}

fn resolve_note<'a>(tree: &'a Tree, raw: &'a str) -> &'a str {
    tree.notes.get(raw).map_or(raw, String::as_str)
}

fn person_matches_scope(
    tree: &Tree,
    person: &Person,
    scope: Scope,
    value: &str,
    month: Option<&str>,
) -> bool {
    match scope {
        Scope::All => {
            person.search.contains(value) || matches_text(&person.rich_search, value, month)
        }
        Scope::Identity => person.search.contains(value),
        Scope::Nickname => person
            .nicknames
            .iter()
            .any(|nick| gedcom::normalize(nick).contains(value)),
        Scope::Place => {
            if !person.rich_search.contains(value) {
                return false;
            }
            person
                .events
                .iter()
                .any(|e| !e.place.is_empty() && gedcom::normalize(&e.place).contains(value))
                || person.unions.iter().any(|&f| {
                    tree.families[f]
                        .events
                        .iter()
                        .any(|e| !e.place.is_empty() && gedcom::normalize(&e.place).contains(value))
                })
        }
        Scope::Occupation => {
            if !person.rich_search.contains(value) {
                return false;
            }
            person
                .events
                .iter()
                .any(|e| !e.value.is_empty() && gedcom::normalize(&e.value).contains(value))
        }
        Scope::Date => {
            if !matches_text(&person.rich_search, value, month) {
                return false;
            }
            person
                .events
                .iter()
                .any(|e| !e.date.is_empty() && matches_text(&gedcom::normalize(&e.date), value, month))
                || person.unions.iter().any(|&f| {
                    tree.families[f].events.iter().any(|e| {
                        !e.date.is_empty() && matches_text(&gedcom::normalize(&e.date), value, month)
                    })
                })
        }
        Scope::Source => {
            if !person.rich_search.contains(value) {
                return false;
            }
            let check = |ids: &[String]| {
                ids.iter().any(|id| {
                    tree.sources
                        .get(id)
                        .is_some_and(|s| gedcom::normalize(&s.title).contains(value))
                })
            };
            check(&person.evidence.source_ids)
                || person
                    .unions
                    .iter()
                    .any(|&f| check(&tree.families[f].evidence.source_ids))
        }
        Scope::Notes => {
            person
                .evidence
                .notes
                .iter()
                .any(|n| gedcom::normalize(resolve_note(tree, n)).contains(value))
                || person.unions.iter().any(|&f| {
                    tree.families[f]
                        .evidence
                        .notes
                        .iter()
                        .any(|n| gedcom::normalize(resolve_note(tree, n)).contains(value))
                })
        }
    }
}

fn event_label(kind: &str) -> &str {
    match kind {
        "BIRT" => "Nacimiento",
        "DEAT" => "Fallecimiento",
        "BAPM" | "CHR" => "Bautismo",
        "BURI" => "Entierro",
        "CREM" => "Cremación",
        "MARR" => "Matrimonio",
        "DIV" => "Divorcio",
        "RESI" => "Residencia",
        "CENS" => "Censo",
        "OCCU" => "Profesión",
        "EMIG" => "Emigración",
        "IMMI" => "Inmigración",
        "EDUC" => "Educación",
        _ => kind,
    }
}

fn note_snippet(text: &str, needle: &str) -> String {
    let clean: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() <= 96 {
        return clean;
    }
    let norm = gedcom::normalize(&clean);
    let approx_char = norm
        .find(needle)
        .map(|byte_pos| norm[..byte_pos].chars().count())
        .unwrap_or(0);
    let chars: Vec<char> = clean.chars().collect();
    let start = approx_char.saturating_sub(24);
    let end = (start + 88).min(chars.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(&chars[start..end]);
    if end < chars.len() {
        out.push('…');
    }
    out
}

fn explain_match(
    tree: &Tree,
    person: &Person,
    terms: &[Term],
) -> (Option<&'static str>, Option<String>) {
    // Prefer explaining explicit non-name matches so the user sees why the person appeared.
    let norm_name = gedcom::normalize(&person.name);
    let norm_id = gedcom::normalize(&person.id);

    for term in terms {
        match term {
            Term::YearRange(start, end) => {
                for event in &person.events {
                    if let Some((y, _, _)) = birth_order::parse(&event.date) {
                        if (*start..=*end).contains(&y) {
                            return (
                                Some("date"),
                                Some(format!("{} · {}", event_label(&event.kind), event.date)),
                            );
                        }
                    }
                }
                for &f in &person.unions {
                    for event in &tree.families[f].events {
                        if let Some((y, _, _)) = birth_order::parse(&event.date) {
                            if (*start..=*end).contains(&y) {
                                return (
                                    Some("date"),
                                    Some(format!("{} · {}", event_label(&event.kind), event.date)),
                                );
                            }
                        }
                    }
                }
            }
            Term::Sex(_) => {}
            Term::Text {
                scope,
                value,
                month_gedcom,
            } => {
                let month = *month_gedcom;
                if *scope == Scope::Notes {
                    for n in &person.evidence.notes {
                        let resolved = resolve_note(tree, n);
                        if gedcom::normalize(resolved).contains(value.as_str()) {
                            return (Some("note"), Some(note_snippet(resolved, value)));
                        }
                    }
                    for &f in &person.unions {
                        for n in &tree.families[f].evidence.notes {
                            let resolved = resolve_note(tree, n);
                            if gedcom::normalize(resolved).contains(value.as_str()) {
                                return (Some("note"), Some(note_snippet(resolved, value)));
                            }
                        }
                    }
                }
                // Check nickname match first if explicitly searching nicknames or not in main name.
                if *scope == Scope::Nickname
                    || (*scope != Scope::Place
                        && *scope != Scope::Occupation
                        && *scope != Scope::Date
                        && *scope != Scope::Source
                        && !norm_name.contains(value.as_str())
                        && !norm_id.contains(value.as_str()))
                {
                    for nick in &person.nicknames {
                        if gedcom::normalize(nick).contains(value.as_str()) {
                            return (Some("nickname"), Some(nick.clone()));
                        }
                    }
                    for alt in &person.alternate_names {
                        if gedcom::normalize(alt).contains(value.as_str()) {
                            return (Some("alias"), Some(alt.clone()));
                        }
                    }
                }
                if matches!(scope, Scope::All | Scope::Place)
                    && (*scope == Scope::Place || !norm_name.contains(value.as_str()))
                {
                    for event in &person.events {
                        if !event.place.is_empty()
                            && gedcom::normalize(&event.place).contains(value.as_str())
                        {
                            return (
                                Some("place"),
                                Some(format!("{} · {}", event_label(&event.kind), event.place)),
                            );
                        }
                    }
                    for &f in &person.unions {
                        for event in &tree.families[f].events {
                            if !event.place.is_empty()
                                && gedcom::normalize(&event.place).contains(value.as_str())
                            {
                                return (
                                    Some("place"),
                                    Some(format!(
                                        "{} · {}",
                                        event_label(&event.kind),
                                        event.place
                                    )),
                                );
                            }
                        }
                    }
                }
                if matches!(scope, Scope::All | Scope::Occupation)
                    && (*scope == Scope::Occupation || !norm_name.contains(value.as_str()))
                {
                    for event in &person.events {
                        if !event.value.is_empty()
                            && gedcom::normalize(&event.value).contains(value.as_str())
                        {
                            let detail = event
                                .value
                                .split_whitespace()
                                .collect::<Vec<_>>()
                                .join(" ");
                            return (Some("occupation"), Some(detail));
                        }
                    }
                }
                if matches!(scope, Scope::All | Scope::Date)
                    && (*scope == Scope::Date || !norm_name.contains(value.as_str()))
                {
                    for event in &person.events {
                        if !event.date.is_empty()
                            && matches_text(&gedcom::normalize(&event.date), value, month)
                        {
                            return (
                                Some("date"),
                                Some(format!("{} · {}", event_label(&event.kind), event.date)),
                            );
                        }
                    }
                    for &f in &person.unions {
                        for event in &tree.families[f].events {
                            if !event.date.is_empty()
                                && matches_text(&gedcom::normalize(&event.date), value, month)
                            {
                                return (
                                    Some("date"),
                                    Some(format!("{} · {}", event_label(&event.kind), event.date)),
                                );
                            }
                        }
                    }
                }
                if matches!(scope, Scope::All | Scope::Source)
                    && (*scope == Scope::Source || !norm_name.contains(value.as_str()))
                {
                    for id in &person.evidence.source_ids {
                        if let Some(src) = tree.sources.get(id) {
                            if gedcom::normalize(&src.title).contains(value.as_str()) {
                                return (Some("source"), Some(src.title.clone()));
                            }
                        }
                    }
                    for &f in &person.unions {
                        for id in &tree.families[f].evidence.source_ids {
                            if let Some(src) = tree.sources.get(id) {
                                if gedcom::normalize(&src.title).contains(value.as_str()) {
                                    return (Some("source"), Some(src.title.clone()));
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    (None, None)
}

fn score_match(person: &Person, trimmed_query: &str, terms: &[Term]) -> u8 {
    if person.id.eq_ignore_ascii_case(trimmed_query)
        || person
            .id
            .trim_matches('@')
            .eq_ignore_ascii_case(trimmed_query)
    {
        return 0;
    }
    let text_terms: Vec<&str> = terms
        .iter()
        .filter_map(|t| match t {
            Term::Text { value, .. } => Some(value.as_str()),
            _ => None,
        })
        .collect();
    if text_terms.is_empty() {
        return 4;
    }
    let all_in_identity = text_terms.iter().all(|term| person.search.contains(term));
    if all_in_identity {
        let after_id = person
            .search
            .split_once(' ')
            .map_or(person.search.as_str(), |(_, rest)| rest);
        if after_id.starts_with(text_terms[0]) {
            return 1;
        }
        if text_terms
            .iter()
            .all(|term| contains_word(&person.search, term))
        {
            return 2;
        }
        return 3;
    }
    if text_terms
        .iter()
        .all(|term| contains_word(&person.search, term) || contains_word(&person.rich_search, term))
    {
        return 4;
    }
    5
}

fn execute<'a>(
    tree: &'a Tree,
    query: &str,
    scope_raw: &str,
    limit: usize,
) -> (usize, Vec<SearchResult<'a>>) {
    let default_scope = Scope::parse(scope_raw);
    let terms = parse_terms(query, default_scope);
    let cap = limit.min(100);
    if terms.is_empty() || cap == 0 {
        return (0, Vec::new());
    }
    let trimmed = query.trim();

    let mut matches: Vec<(u8, usize)> = Vec::new();
    for (index, person) in tree.people.iter().enumerate() {
        let ok = terms.iter().all(|term| match term {
            Term::Text {
                scope,
                value,
                month_gedcom,
            } => person_matches_scope(tree, person, *scope, value, *month_gedcom),
            Term::YearRange(start, end) => person_matches_year_range(tree, person, *start, *end),
            Term::Sex(expected) => person.sex == *expected,
        });
        if !ok {
            continue;
        }
        let tier = score_match(person, trimmed, &terms);
        matches.push((tier, index));
    }

    let total = matches.len();
    if matches.len() > cap {
        matches.select_nth_unstable_by_key(cap, |&(tier, idx)| (tier, idx));
        matches.truncate(cap);
    }
    matches.sort_unstable_by_key(|&(tier, idx)| (tier, idx));

    let results = matches
        .into_iter()
        .map(|(_, index)| {
            let person = &tree.people[index];
            let birth = person.events.iter().find(|e| e.kind == "BIRT");
            let death = person.events.iter().find(|e| e.kind == "DEAT");
            let occupation = person
                .events
                .iter()
                .find(|e| e.kind == "OCCU" && !e.value.is_empty());
            let (match_field, match_text) = explain_match(tree, person, &terms);
            SearchResult {
                id: &person.id,
                name: &person.name,
                nicknames: &person.nicknames,
                alternate_names: &person.alternate_names,
                birth: birth.map_or("", |e| e.date.as_str()),
                death: death.map_or("", |e| e.date.as_str()),
                birth_place: birth.map_or("", |e| e.place.as_str()),
                occupation: occupation.map_or("", |e| e.value.as_str()),
                match_field,
                match_text,
            }
        })
        .collect();
    (total, results)
}

pub(crate) fn search_list(tree: &Tree, query: &str, limit: usize) -> String {
    let (_, results) = execute(tree, query, "all", limit);
    serde_json::to_string(&results).unwrap()
}

pub(crate) fn search_response(tree: &Tree, query: &str, scope: &str, limit: usize) -> String {
    let (total, results) = execute(tree, query, scope, limit);
    serde_json::to_string(&SearchResponse { total, results }).unwrap()
}
