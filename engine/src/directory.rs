use crate::{Tree, gedcom, graph::birth_order, insights};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryPerson<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alternate_names: &'a Vec<String>,
    #[serde(skip_serializing_if = "str::is_empty")]
    birth: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    death: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryEntry<'a> {
    label: String,
    normalized: String,
    count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    earliest_year: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    latest_year: Option<i32>,
    people: Vec<DirectoryPerson<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TreeDirectory<'a> {
    total_people: usize,
    surnames: Vec<DirectoryEntry<'a>>,
    places: Vec<DirectoryEntry<'a>>,
}

struct Bucket {
    label: String,
    normalized: String,
    earliest_year: Option<i32>,
    latest_year: Option<i32>,
    members: Vec<usize>,
}

impl Bucket {
    fn new(label: String, normalized: String) -> Self {
        Self {
            label,
            normalized,
            earliest_year: None,
            latest_year: None,
            members: Vec::new(),
        }
    }

    fn record_year(&mut self, year: Option<i32>) {
        if let Some(y) = year {
            self.earliest_year = Some(self.earliest_year.map_or(y, |prev| prev.min(y)));
            self.latest_year = Some(self.latest_year.map_or(y, |prev| prev.max(y)));
        }
    }
}

fn finalize_buckets<'a>(tree: &'a Tree, map: HashMap<String, Bucket>) -> Vec<DirectoryEntry<'a>> {
    let mut buckets: Vec<Bucket> = map.into_values().collect();
    buckets.sort_by(|a, b| {
        b.members
            .len()
            .cmp(&a.members.len())
            .then_with(|| a.normalized.cmp(&b.normalized))
    });
    buckets
        .into_iter()
        .map(|mut bucket| {
            bucket.members.sort_by_cached_key(|&idx| {
                let p = &tree.people[idx];
                (birth_order::key(p), gedcom::normalize(&p.name))
            });
            let people = bucket
                .members
                .into_iter()
                .map(|idx| {
                    let p = &tree.people[idx];
                    let birth = p
                        .events
                        .iter()
                        .find(|e| e.kind == "BIRT")
                        .map_or("", |e| e.date.as_str());
                    let death = p
                        .events
                        .iter()
                        .find(|e| e.kind == "DEAT")
                        .map_or("", |e| e.date.as_str());
                    DirectoryPerson {
                        id: &p.id,
                        name: &p.name,
                        nicknames: &p.nicknames,
                        alternate_names: &p.alternate_names,
                        birth,
                        death,
                    }
                })
                .collect::<Vec<_>>();
            DirectoryEntry {
                label: bucket.label,
                normalized: bucket.normalized,
                count: people.len(),
                earliest_year: bucket.earliest_year,
                latest_year: bucket.latest_year,
                people,
            }
        })
        .collect()
}

pub(crate) fn compute(tree: &Tree) -> String {
    let mut surname_map: HashMap<String, Bucket> = HashMap::new();
    let mut place_map: HashMap<String, Bucket> = HashMap::new();

    for (idx, person) in tree.people.iter().enumerate() {
        let birth_year = person
            .events
            .iter()
            .find(|e| e.kind == "BIRT")
            .and_then(|e| birth_order::parse(&e.date))
            .map(|(y, _, _)| y);
        let death_year = person
            .events
            .iter()
            .find(|e| e.kind == "DEAT")
            .and_then(|e| birth_order::parse(&e.date))
            .map(|(y, _, _)| y);

        if let Some(surname) = insights::primary_surname(person) {
            let norm = gedcom::normalize(surname);
            if norm.len() >= 2 {
                let bucket = surname_map
                    .entry(norm.clone())
                    .or_insert_with(|| Bucket::new(surname.to_owned(), norm));
                bucket.members.push(idx);
                bucket.record_year(birth_year);
                bucket.record_year(death_year);
            }
        }

        let mut seen_places: HashSet<String> = HashSet::new();
        let mut add_place = |place: &str, date: &str| {
            if place.trim().is_empty() {
                return;
            }
            if let Some(loc) = insights::short_locality(place) {
                let norm = gedcom::normalize(&loc);
                if norm.is_empty() {
                    return;
                }
                let bucket = place_map
                    .entry(norm.clone())
                    .or_insert_with(|| Bucket::new(loc, norm.clone()));
                if seen_places.insert(norm) {
                    bucket.members.push(idx);
                }
                bucket.record_year(birth_order::parse(date).map(|(y, _, _)| y));
            }
        };

        for event in &person.events {
            add_place(&event.place, &event.date);
        }
        for &fam_idx in &person.unions {
            for event in &tree.families[fam_idx].events {
                add_place(&event.place, &event.date);
            }
        }
    }

    let surnames = finalize_buckets(tree, surname_map);
    let places = finalize_buckets(tree, place_map);

    serde_json::to_string(&TreeDirectory {
        total_people: tree.people.len(),
        surnames,
        places,
    })
    .unwrap()
}
