mod arrangement;
pub(crate) mod birth_order;
mod branches;

use crate::{PortraitCrop, Tree};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, VecDeque};

use branches::Branches;

type Collapsed = HashMap<String, HashMap<String, Vec<String>>>;
const MAX_NODES: usize = 12_000;
const ROW: f32 = 232.0;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Node<'a> {
    id: &'a str,
    key: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alternate_names: &'a Vec<String>,
    sex: &'a str,
    birth: &'a str,
    birth_place: &'a str,
    death: &'a str,
    death_place: &'a str,
    occupation: &'a str,
    child_count: usize,
    source_count: usize,
    note_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    milestone: Option<&'a crate::Event>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    portraits: Vec<&'a str>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    portrait_crops: BTreeMap<&'a str, PortraitCrop>,
    generation: i32,
    x: f32,
    y: f32,
    can_up: bool,
    can_down: bool,
    up_families: Vec<&'a str>,
    down_families: Vec<&'a str>,
    distance: usize,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    uncertain: bool,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Union<'a> {
    id: &'a str,
    adults: Vec<usize>,
    children: Vec<usize>,
    married: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    uncertain: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    uncertain_children: Vec<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    marriage_date: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    marriage_place: Option<&'a str>,
}

#[derive(Serialize)]
struct Layout<'a> {
    nodes: Vec<Node<'a>>,
    unions: Vec<Union<'a>>,
    truncated: bool,
}

pub(crate) fn layout(
    tree: &Tree,
    root: usize,
    mode: &str,
    depth: usize,
    collapsed: Collapsed,
    show_siblings: bool,
) -> Result<String, String> {
    let (up, down, siblings) = match mode {
        "ancestors" => (true, false, false),
        "descendants" => (false, true, false),
        "relatives" => (true, true, show_siblings),
        _ => return Err("Vista genealógica desconocida.".into()),
    };
    let branches = Branches::build(tree, root, up, down, siblings, depth, &collapsed);
    let unions: Vec<_> = branches
        .unions
        .iter()
        .filter(|union| union.adults.len() + union.children.len() >= 2)
        .map(|union| {
            let family = &tree.families[union.family];
            let mut children = union.children.clone();
            if children.len() > 1 {
                let source_order: HashMap<_, _> = family
                    .children
                    .iter()
                    .enumerate()
                    .map(|(index, &person)| (person, index))
                    .collect();
                children.sort_by_cached_key(|&slot| {
                    let person = branches.nodes[slot].person;
                    (
                        birth_order::key(&tree.people[person]),
                        source_order[&person],
                    )
                });
            }
            // Keep date and place from the same event, preferring the first
            // record with the most complete marriage details.
            let marriage = family
                .events
                .iter()
                .filter(|event| event.kind == "MARR")
                .min_by_key(|event| {
                    usize::from(event.date.is_empty()) + usize::from(event.place.is_empty())
                });
            let uncertain_children: Vec<_> = children
                .iter()
                .copied()
                .filter(|&slot| {
                    tree.people[branches.nodes[slot].person]
                        .uncertain_parents
                        .contains(&union.family)
                })
                .collect();
            Union {
                id: &family.id,
                adults: union.adults.clone(),
                children,
                married: marriage.is_some(),
                uncertain: Tree::is_uncertain(&family.evidence),
                uncertain_children,
                marriage_date: marriage
                    .map(|event| event.date.as_str())
                    .filter(|date| !date.is_empty()),
                marriage_place: marriage
                    .map(|event| event.place.as_str())
                    .filter(|place| !place.is_empty()),
            }
        })
        .collect();
    let generations: Vec<_> = branches.nodes.iter().map(|node| node.generation).collect();
    let x = arrangement::positions(&generations, &unions, up && !siblings);
    let offset = x[0];
    let nodes = branches
        .nodes
        .iter()
        .enumerate()
        .map(|(slot, at)| {
            let p = &tree.people[at.person];
            let event = |kind| p.events.iter().find(|event| event.kind == kind);
            let birth = event("BIRT");
            let death = event("DEAT");
            let occupation = p
                .events
                .iter()
                .find(|event| event.kind == "OCCU" && !event.value.is_empty());
            let family_ids = |families: &[usize]| {
                families
                    .iter()
                    .map(|&f| tree.families[f].id.as_str())
                    .collect()
            };
            Node {
                id: &p.id,
                key: &at.key,
                name: &p.name,
                nicknames: &p.nicknames,
                alternate_names: &p.alternate_names,
                sex: &p.sex,
                birth: birth.map_or("", |event| event.date.as_str()),
                birth_place: birth.map_or("", |event| event.place.as_str()),
                death: death.map_or("", |event| event.date.as_str()),
                death_place: death.map_or("", |event| event.place.as_str()),
                occupation: occupation.map_or("", |event| event.value.as_str()),
                child_count: match p.unions.as_slice() {
                    [] => 0,
                    &[f] => tree.families[f].children.len(),
                    unions => {
                        let mut seen = Vec::new();
                        for &f in unions {
                            for &c in &tree.families[f].children {
                                if !seen.contains(&c) {
                                    seen.push(c);
                                }
                            }
                        }
                        seen.len()
                    }
                },
                source_count: p.evidence.source_ids.len(),
                note_count: p.evidence.notes.len(),
                milestone: p.events.iter().find(|event| {
                    !matches!(event.kind.as_str(), "BIRT" | "DEAT" | "OCCU")
                        && (!event.place.is_empty()
                            || !event.date.is_empty()
                            || !event.value.is_empty())
                }),
                portraits: tree.portraits(p),
                portrait_crops: tree.portrait_crops(p),
                generation: at.generation,
                x: x[slot] - offset,
                y: ROW * at.generation as f32,
                can_up: at.can_up,
                can_down: at.can_down,
                up_families: family_ids(&at.up_families),
                down_families: family_ids(&at.down_families),
                distance: at.distance,
                uncertain: Tree::is_uncertain(&p.evidence),
            }
        })
        .collect();
    Ok(serde_json::to_string(&Layout {
        nodes,
        unions,
        truncated: branches.truncated,
    })
    .unwrap())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Step<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alternate_names: &'a Vec<String>,
    #[serde(skip_serializing_if = "str::is_empty")]
    sex: &'a str,
    relation: &'static str,
}

pub(crate) fn kinship(tree: &Tree, from: usize, to: usize) -> String {
    let mut queue = VecDeque::from([from]);
    let mut previous = vec![None; tree.people.len()];
    let mut visited = vec![[false; 2]; tree.families.len()];
    previous[from] = Some((from, "Inicio"));
    while let Some(p) = queue.pop_front() {
        if p == to {
            break;
        }
        let person = &tree.people[p];
        for (as_adult, links) in [(false, &person.parents), (true, &person.unions)] {
            let slot = usize::from(as_adult);
            for &f in links {
                if visited[f][slot] {
                    continue;
                }
                visited[f][slot] = true;
                let family = &tree.families[f];
                let groups = if as_adult {
                    [(&family.adults, "Pareja"), (&family.children, "Hijo/a")]
                } else {
                    [
                        (&family.adults, "Progenitor/a"),
                        (&family.children, "Hermano/a"),
                    ]
                };
                for (members, relation) in groups {
                    for &i in members {
                        if previous[i].is_some() {
                            continue;
                        }
                        previous[i] = Some((p, relation));
                        queue.push_back(i);
                    }
                }
            }
        }
    }
    let mut path = Vec::new();
    if previous[to].is_some() {
        let mut current = to;
        loop {
            let (prior, relation) = previous[current].unwrap();
            let p = &tree.people[current];
            path.push(Step {
                id: &p.id,
                name: &p.name,
                nicknames: &p.nicknames,
                alternate_names: &p.alternate_names,
                sex: &p.sex,
                relation,
            });
            if current == from {
                break;
            }
            current = prior;
        }
        path.reverse();
    }
    serde_json::to_string(&path).unwrap()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AncestorEventPlace<'a> {
    kind: &'a str,
    date: &'a str,
    place: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    lat: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lng: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AncestorLocation<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alternate_names: &'a Vec<String>,
    sex: &'a str,
    generation: usize,
    birth: &'a str,
    death: &'a str,
    places: Vec<AncestorEventPlace<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AncestorLocations<'a> {
    root: crate::PersonLabel<'a>,
    total_ancestors: usize,
    people: Vec<AncestorLocation<'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    links: Vec<(&'a str, &'a str)>,
}

pub(crate) fn ancestor_locations(tree: &Tree, root: usize) -> String {
    let mut visited = vec![false; tree.people.len()];
    let mut has_places = vec![false; tree.people.len()];
    let mut raw_links: Vec<(usize, usize)> = Vec::new();
    let mut queue = VecDeque::from([(root, 0usize)]);
    visited[root] = true;
    let mut total_ancestors = 0usize;
    let mut people = Vec::new();

    while let Some((idx, generation)) = queue.pop_front() {
        let person = &tree.people[idx];
        if generation > 0 {
            total_ancestors += 1;
        }

        let mut places: Vec<AncestorEventPlace<'_>> = Vec::new();
        for event in &person.events {
            let place = event.place.trim();
            if !place.is_empty() {
                places.push(AncestorEventPlace {
                    kind: &event.kind,
                    date: &event.date,
                    place,
                    lat: event.lat,
                    lng: event.lng,
                });
            }
        }
        for &family_idx in &person.unions {
            let family = &tree.families[family_idx];
            for event in &family.events {
                let place = event.place.trim();
                if place.is_empty() {
                    continue;
                }
                if !places.iter().any(|existing| {
                    existing.kind == event.kind
                        && existing.date == event.date
                        && existing.place == place
                }) {
                    places.push(AncestorEventPlace {
                        kind: &event.kind,
                        date: &event.date,
                        place,
                        lat: event.lat,
                        lng: event.lng,
                    });
                }
            }
        }

        if !places.is_empty() {
            has_places[idx] = true;
            let birth = person
                .events
                .iter()
                .find(|event| event.kind == "BIRT")
                .map_or("", |event| event.date.as_str());
            let death = person
                .events
                .iter()
                .find(|event| event.kind == "DEAT")
                .map_or("", |event| event.date.as_str());
            people.push(AncestorLocation {
                id: &person.id,
                name: &person.name,
                nicknames: &person.nicknames,
                alternate_names: &person.alternate_names,
                sex: &person.sex,
                generation,
                birth,
                death,
                places,
            });
        }

        for &family_idx in &person.parents {
            for &parent_idx in &tree.families[family_idx].adults {
                raw_links.push((parent_idx, idx));
                if !visited[parent_idx] {
                    visited[parent_idx] = true;
                    queue.push_back((parent_idx, generation + 1));
                }
            }
        }
    }

    let links: Vec<(&str, &str)> = raw_links
        .into_iter()
        .filter(|&(parent, child)| has_places[parent] && has_places[child])
        .map(|(parent, child)| (tree.people[parent].id.as_str(), tree.people[child].id.as_str()))
        .collect();

    serde_json::to_string(&AncestorLocations {
        root: tree.label(root),
        total_ancestors,
        people,
        links,
    })
    .unwrap()
}
