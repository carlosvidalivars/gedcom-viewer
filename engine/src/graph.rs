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
    sex: &'a str,
    birth: &'a str,
    birth_place: &'a str,
    death: &'a str,
    death_place: &'a str,
    occupation: &'a str,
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
struct Union<'a> {
    id: &'a str,
    adults: Vec<usize>,
    children: Vec<usize>,
    marriage: &'a str,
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
    expandable: bool,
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
) -> Result<String, String> {
    let (up, down, siblings) = match mode {
        "ancestors" => (true, false, false),
        "descendants" => (false, true, false),
        "relatives" => (true, true, true),
        _ => return Err("Vista genealógica desconocida.".into()),
    };
    let mut placements = HashMap::from([(
        root,
        Placement {
            generation: 0,
            distance: 0,
            slot: 0,
            expandable: true,
        },
    )]);
    let suppressed: HashSet<_> = collapsed
        .values()
        .flat_map(|directions| directions.values().flatten().map(String::as_str))
        .collect();
    let mut order = vec![root];
    let mut queue = VecDeque::from([root]);
    let mut owners = HashMap::new();
    let mut shown = Vec::new();
    let mut truncated = false;
    while let Some(p) = queue.pop_front() {
        let person = &tree.people[p];
        let Placement {
            generation,
            distance,
            ..
        } = placements[&p];
        if distance >= depth {
            continue;
        }
        let links = [
            (up, Direction::Up, &person.parents),
            (down, Direction::Down, &person.unions),
        ];
        for (enabled, direction, families) in links {
            if !enabled {
                continue;
            }
            for &f in families {
                let family = &tree.families[f];
                if owners.contains_key(&f) || suppressed.contains(family.id.as_str()) {
                    continue;
                }
                owners.insert(f, (p, direction));
                shown.push(f);
                let parent_gen = if direction == Direction::Up {
                    generation - 1
                } else {
                    generation
                };
                let adults = family
                    .adults
                    .iter()
                    .map(|&i| (i, parent_gen, mode != "descendants"));
                let children = family
                    .children
                    .iter()
                    .filter(|_| siblings || direction == Direction::Down)
                    .map(|&i| (i, parent_gen + 1, true));
                for (i, g, expandable) in adults.chain(children) {
                    if let Some(existing) = placements.get_mut(&i) {
                        if expandable && !existing.expandable {
                            existing.expandable = true;
                            existing.distance = distance + 1;
                            queue.push_back(i);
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
                            distance: distance + 1,
                            slot: order.len(),
                            expandable,
                        },
                    );
                    order.push(i);
                    if expandable {
                        queue.push_back(i);
                    }
                }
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
            let children = collect(&family.children);
            if adults.len() + children.len() < 2 {
                return None;
            }
            Some(Union {
                id: &family.id,
                adults,
                children,
                marriage: family
                    .events
                    .iter()
                    .find(|e| e.kind == "MARR")
                    .map_or("", |e| e.date.as_str()),
            })
        })
        .collect();
    let generations: Vec<_> = order.iter().map(|p| placements[p].generation).collect();
    let x = arrangement::positions(&generations, &unions);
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
                if !enabled || !at.expandable {
                    return (false, Vec::new());
                }
                let toggled = collapsed
                    .get(&p.id)
                    .is_some_and(|flags| flags.contains_key(direction.key()));
                let mut open = Vec::new();
                let mut available = toggled;
                for &f in families {
                    match owners.get(&f) {
                        Some(&owner) if owner == (i, direction) => {
                            open.push(tree.families[f].id.as_str())
                        }
                        None if !suppressed.contains(tree.families[f].id.as_str()) => {
                            available = true
                        }
                        _ => {}
                    }
                }
                (available || !open.is_empty(), open)
            };
            let (can_up, up_families) = branch(Direction::Up, up, &p.parents);
            let (can_down, down_families) = branch(Direction::Down, down, &p.unions);
            Node {
                id: &p.id,
                name: &p.name,
                sex: &p.sex,
                birth: birth.map_or("", |event| event.date.as_str()),
                birth_place: birth.map_or("", |event| event.place.as_str()),
                death: death.map_or("", |event| event.date.as_str()),
                death_place: death.map_or("", |event| event.place.as_str()),
                occupation: occupation.map_or("", |event| event.value.as_str()),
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
struct Step<'a> {
    id: &'a str,
    name: &'a str,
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
