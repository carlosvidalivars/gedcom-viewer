mod arrangement;

use crate::Tree;
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};

type Collapsed = HashMap<String, HashMap<String, Vec<String>>>;
const MAX_NODES: usize = 12_000;
const ROW: f32 = 232.0;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Node<'a> {
    id: &'a str,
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
    #[serde(skip_serializing_if = "Vec::is_empty")]
    portraits: Vec<&'a str>,
    generation: i32,
    x: f32,
    y: f32,
    can_up: bool,
    can_down: bool,
    up_families: Vec<&'a str>,
    down_families: Vec<&'a str>,
    distance: usize,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Union<'a> {
    id: &'a str,
    adults: Vec<usize>,
    children: Vec<usize>,
    married: bool,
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

struct Placement {
    generation: i32,
    distance: usize,
    slot: usize,
    ascent: Option<usize>,
    descent: Option<usize>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Direction {
    Up,
    Down,
}

impl Direction {
    fn key(self) -> &'static str {
        match self {
            Self::Up => "up",
            Self::Down => "down",
        }
    }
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
    let direct_only = mode == "relatives" && !show_siblings;
    let mut placements = HashMap::from([(
        root,
        Placement {
            generation: 0,
            distance: 0,
            slot: 0,
            ascent: up.then_some(0),
            descent: down.then_some(0),
        },
    )]);
    let suppressed: HashSet<_> = collapsed
        .values()
        .flat_map(|directions| directions.values().flatten().map(String::as_str))
        .collect();
    let mut order = vec![root];
    let mut queue = VecDeque::from([(root, 0)]);
    let mut owners = HashMap::new();
    let mut shown = Vec::new();
    let mut truncated = false;
    while let Some((p, distance)) = queue.pop_front() {
        let person = &tree.people[p];
        let at = &placements[&p];
        let generation = at.generation;
        let ascend = at.ascent == Some(distance);
        let descend = at.descent == Some(distance);
        if depth != 0 && distance >= depth {
            continue;
        }
        let links = [
            (ascend, Direction::Up, &person.parents),
            (descend, Direction::Down, &person.unions),
        ];
        for (enabled, direction, families) in links {
            if !enabled {
                continue;
            }
            for &f in families {
                let family = &tree.families[f];
                if suppressed.contains(family.id.as_str()) {
                    continue;
                }
                match owners.get(&f) {
                    None => shown.push(f),
                    // A family previously reached from a child did not expand
                    // its descendants. It may do so once reached from the focus's line.
                    Some(&(_, Direction::Up)) if direct_only && direction == Direction::Down => {}
                    Some(_) => continue,
                }
                owners.insert(f, (p, direction));
                let parent_gen = if direction == Direction::Up {
                    generation - 1
                } else {
                    generation
                };
                // Keep both sides of the focal couple in the family view.
                // Partners reached farther down only appear beside their family.
                let ancestor = direction == Direction::Up;
                let focal_union = !ancestor && p == root && mode == "relatives";
                let adults = family
                    .adults
                    .iter()
                    .map(|&i| (i, parent_gen, ancestor || focal_union, ancestor && siblings));
                let children = family
                    .children
                    .iter()
                    .filter(|_| siblings || direction == Direction::Down)
                    .map(|&i| (i, parent_gen + 1, false, down));
                let next_distance = distance + 1;
                for (i, g, ascend, descend) in adults.chain(children) {
                    if let Some(existing) = placements.get_mut(&i) {
                        let start_ascent = ascend && existing.ascent.is_none();
                        let start_descent = descend && existing.descent.is_none();
                        if start_ascent {
                            existing.ascent = Some(next_distance);
                        }
                        if start_descent {
                            existing.descent = Some(next_distance);
                        }
                        if start_ascent || start_descent {
                            queue.push_back((i, next_distance));
                        }
                        continue;
                    }
                    if order.len() == MAX_NODES {
                        truncated = true;
                        continue;
                    }
                    placements.insert(
                        i,
                        Placement {
                            generation: g,
                            distance: next_distance,
                            slot: order.len(),
                            ascent: ascend.then_some(next_distance),
                            descent: descend.then_some(next_distance),
                        },
                    );
                    order.push(i);
                    if ascend || descend {
                        queue.push_back((i, next_distance));
                    }
                }
            }
        }
    }

    // Complete couples after laying out the requested branches. Newly added
    // partners can have other unions, but do not open their own branches.
    let mut partner_unions = HashSet::new();
    let mut index = 0;
    while let Some(&p) = order.get(index) {
        index += 1;
        let Placement {
            generation,
            distance,
            ..
        } = placements[&p];
        for &f in &tree.people[p].unions {
            let family = &tree.families[f];
            if family.adults.len() < 2 || !partner_unions.insert(f) {
                continue;
            }
            if !owners.contains_key(&f) {
                shown.push(f);
            }
            for &adult in &family.adults {
                if placements.contains_key(&adult) {
                    continue;
                }
                if order.len() == MAX_NODES {
                    truncated = true;
                    break;
                }
                placements.insert(
                    adult,
                    Placement {
                        generation,
                        distance,
                        slot: order.len(),
                        ascent: None,
                        descent: None,
                    },
                );
                order.push(adult);
            }
        }
    }

    let unions: Vec<_> = shown
        .iter()
        .filter_map(|&f| {
            let family = &tree.families[f];
            let collect = |members: &[usize]| {
                members
                    .iter()
                    .filter_map(|p| placements.get(p).map(|p| p.slot))
                    .collect::<Vec<_>>()
            };
            let adults = collect(&family.adults);
            let children = if owners.contains_key(&f) {
                collect(&family.children)
            } else {
                Vec::new()
            };
            if adults.len() + children.len() < 2 {
                return None;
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
            Some(Union {
                id: &family.id,
                adults,
                children,
                married: marriage.is_some(),
                marriage_date: marriage
                    .map(|event| event.date.as_str())
                    .filter(|date| !date.is_empty()),
                marriage_place: marriage
                    .map(|event| event.place.as_str())
                    .filter(|place| !place.is_empty()),
            })
        })
        .collect();
    let generations: Vec<_> = order.iter().map(|p| placements[p].generation).collect();
    let x = arrangement::positions(&generations, &unions, up && !siblings);
    let offset = x[0];
    let nodes = order
        .iter()
        .map(|&i| {
            let p = &tree.people[i];
            let at = &placements[&i];
            let event = |kind| p.events.iter().find(|event| event.kind == kind);
            let birth = event("BIRT");
            let death = event("DEAT");
            let occupation = p
                .events
                .iter()
                .find(|event| event.kind == "OCCU" && !event.value.is_empty());
            let branch = |direction: Direction, enabled: bool, families: &[usize]| {
                if !enabled {
                    return (false, Vec::new());
                }
                let toggled = collapsed
                    .get(&p.id)
                    .is_some_and(|flags| flags.contains_key(direction.key()));
                let mut open = Vec::new();
                let mut available = toggled;
                for &f in families {
                    if direction == Direction::Down && tree.families[f].children.is_empty() {
                        continue;
                    }
                    match owners.get(&f) {
                        Some(&owner) if owner == (i, direction) => {
                            open.push(tree.families[f].id.as_str())
                        }
                        Some(&(_, Direction::Up))
                            if direct_only && direction == Direction::Down =>
                        {
                            available = true;
                        }
                        None if !suppressed.contains(tree.families[f].id.as_str()) => {
                            available = true;
                        }
                        _ => {}
                    }
                }
                (available || !open.is_empty(), open)
            };
            let (can_up, up_families) = branch(Direction::Up, at.ascent.is_some(), &p.parents);
            let (can_down, down_families) =
                branch(Direction::Down, at.descent.is_some(), &p.unions);
            Node {
                id: &p.id,
                name: &p.name,
                nicknames: &p.nicknames,
                alternate_names: &p.alternate_names,
                sex: &p.sex,
                birth: birth.map_or("", |event| event.date.as_str()),
                birth_place: birth.map_or("", |event| event.place.as_str()),
                death: death.map_or("", |event| event.date.as_str()),
                death_place: death.map_or("", |event| event.place.as_str()),
                occupation: occupation.map_or("", |event| event.value.as_str()),
                portraits: tree.portraits(p),
                generation: at.generation,
                x: x[at.slot] - offset,
                y: ROW * at.generation as f32,
                can_up,
                can_down,
                up_families,
                down_families,
                distance: at.distance,
            }
        })
        .collect();
    Ok(serde_json::to_string(&Layout {
        nodes,
        unions,
        truncated,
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
    relation: &'static str,
}

pub(crate) fn kinship(tree: &Tree, from: usize, to: usize) -> String {
    let mut queue = VecDeque::from([from]);
    let mut previous = vec![None; tree.people.len()];
    let mut visited = HashSet::new();
    previous[from] = Some((from, "Inicio"));
    while let Some(p) = queue.pop_front() {
        if p == to {
            break;
        }
        let person = &tree.people[p];
        for (as_adult, links) in [(false, &person.parents), (true, &person.unions)] {
            for &f in links {
                if !visited.insert((f, as_adult)) {
                    continue;
                }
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
