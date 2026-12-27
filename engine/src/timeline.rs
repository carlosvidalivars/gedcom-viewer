use crate::{PersonLabel, Tree, graph::birth_order, insights};
use serde::Serialize;
use std::collections::HashSet;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LifeEvent<'a> {
    pub kind: &'a str,
    pub scope: &'static str,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub date: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub place: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub value: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub age_years: Option<i32>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub age_approx: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub related: Vec<PersonLabel<'a>>,
}

fn lifecycle_rank(kind: &str) -> u8 {
    match kind {
        "BIRT" => 0,
        "BAPM" | "CHR" => 1,
        "ADOP" => 2,
        "EDUC" | "OCCU" | "RESI" | "CENS" | "EMIG" | "IMMI" | "NATU" | "EVEN" | "FACT" => 3,
        "ENGA" => 4,
        "MARR" => 5,
        "CHIL_BIRT" => 6,
        "DIV" => 7,
        "RETI" => 8,
        "DEAT" => 9,
        "BURI" | "CREM" => 10,
        "PROB" | "WILL" => 11,
        _ => 4,
    }
}

fn is_post_mortem_kind(kind: &str) -> bool {
    matches!(kind, "BURI" | "CREM" | "PROB" | "WILL")
}

fn is_after_date(ev: (i32, u8, u8), death: (i32, u8, u8)) -> bool {
    if ev.0 != death.0 {
        return ev.0 > death.0;
    }
    if ev.1 > 0 && death.1 > 0 {
        if ev.1 != death.1 {
            return ev.1 > death.1;
        }
        if ev.2 > 0 && death.2 > 0 {
            return ev.2 > death.2;
        }
    }
    false
}

fn compute_age(
    birth: Option<((i32, u8, u8), bool)>,
    death: Option<((i32, u8, u8), bool)>,
    kind: &str,
    ev_date: Option<((i32, u8, u8), bool)>,
) -> (Option<i32>, bool) {
    if kind == "BIRT" || is_post_mortem_kind(kind) {
        return (None, false);
    }
    let (Some((b, b_exact)), Some((e, e_exact))) = (birth, ev_date) else {
        return (None, false);
    };
    if kind != "DEAT"
        && let Some((d, d_exact)) = death
        && d_exact
        && e_exact
        && is_after_date(e, d)
    {
        return (None, false);
    }
    let years = insights::age_years(b, e);
    if !(0..=125).contains(&years) {
        return (None, false);
    }
    let approx = !b_exact
        || !e_exact
        || b.1 == 0
        || e.1 == 0
        || (b.1 == e.1 && (b.2 == 0 || e.2 == 0));
    (Some(years), approx)
}

pub(crate) fn life_timeline<'a>(tree: &'a Tree, person_idx: usize) -> Vec<LifeEvent<'a>> {
    let person = &tree.people[person_idx];
    let birth = person
        .events
        .iter()
        .filter(|e| e.kind == "BIRT")
        .find_map(|e| birth_order::parse(&e.date).map(|d| (d, birth_order::is_exact(&e.date))));
    let death = person
        .events
        .iter()
        .filter(|e| e.kind == "DEAT")
        .find_map(|e| birth_order::parse(&e.date).map(|d| (d, birth_order::is_exact(&e.date))));

    struct Entry<'a> {
        sort_key: (bool, i32, u8, u8, u8, usize),
        event: LifeEvent<'a>,
    }

    let mut entries: Vec<Entry<'a>> = Vec::new();
    let mut seq = 0usize;

    let mut push_entry = |kind: &'a str,
                          scope: &'static str,
                          date: &'a str,
                          place: &'a str,
                          value: &'a str,
                          related: Vec<PersonLabel<'a>>| {
        let parsed = birth_order::parse(date);
        let ev_info = parsed.map(|d| (d, birth_order::is_exact(date)));
        let (age_years, age_approx) = compute_age(birth, death, kind, ev_info);
        let (undated, year, month, day) = match parsed {
            Some((y, m, d)) => (false, y, m, d),
            None => (true, 0, 0, 0),
        };
        entries.push(Entry {
            sort_key: (undated, year, month, day, lifecycle_rank(kind), seq),
            event: LifeEvent {
                kind,
                scope,
                date,
                place,
                value,
                year: parsed.map(|(y, _, _)| y),
                age_years,
                age_approx,
                related,
            },
        });
        seq += 1;
    };

    // 1. Personal events
    for ev in &person.events {
        push_entry(
            &ev.kind,
            "personal",
            &ev.date,
            &ev.place,
            &ev.value,
            Vec::new(),
        );
    }

    // 2. Family union events & births of children
    let mut seen_children = HashSet::new();
    for &fam_idx in &person.unions {
        let family = &tree.families[fam_idx];
        let partners: Vec<PersonLabel<'a>> = family
            .adults
            .iter()
            .filter(|&&a| a != person_idx)
            .map(|&a| tree.label(a))
            .collect();

        for ev in &family.events {
            if ev.date.is_empty() && ev.place.is_empty() && ev.value.is_empty() {
                continue;
            }
            push_entry(
                &ev.kind,
                "family",
                &ev.date,
                &ev.place,
                &ev.value,
                partners.clone(),
            );
        }

        for &child_idx in &family.children {
            if !seen_children.insert(child_idx) {
                continue;
            }
            let child = &tree.people[child_idx];
            if let Some(child_birth) = child
                .events
                .iter()
                .find(|e| e.kind == "BIRT" && birth_order::parse(&e.date).is_some())
            {
                push_entry(
                    "CHIL_BIRT",
                    "family",
                    &child_birth.date,
                    &child_birth.place,
                    "",
                    vec![tree.label(child_idx)],
                );
            }
        }
    }

    entries.sort_by_key(|entry| entry.sort_key);
    entries.into_iter().map(|entry| entry.event).collect()
}
