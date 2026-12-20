use super::{Collapsed, MAX_NODES};
use crate::Tree;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet, VecDeque};
use std::hash::{DefaultHasher, Hash, Hasher};

pub(super) struct Placement {
    pub person: usize,
    pub key: String,
    pub generation: i32,
    pub distance: usize,
    pub can_up: bool,
    pub can_down: bool,
    pub up_families: Vec<usize>,
    pub down_families: Vec<usize>,
    // The adults of each ancestral family share a household. Other partners
    // of those adults are placed in that same household.
    household: usize,
    younger: Option<usize>,
}

pub(super) struct FamilyPlacement {
    pub family: usize,
    pub adults: Vec<usize>,
    pub children: Vec<usize>,
}

pub(super) struct Branches<'a> {
    pub nodes: Vec<Placement>,
    pub unions: Vec<FamilyPlacement>,
    pub truncated: bool,
    tree: &'a Tree,
    collapsed: &'a Collapsed,
    depth: usize,
    primary: HashMap<usize, usize>,
    household_members: HashMap<(usize, usize), usize>,
    adult_unions: HashSet<(usize, usize)>,
}

impl<'a> Branches<'a> {
    pub(super) fn build(
        tree: &'a Tree,
        root: usize,
        up: bool,
        down: bool,
        siblings: bool,
        depth: usize,
        collapsed: &'a Collapsed,
    ) -> Self {
        let mut view = Self {
            nodes: Vec::new(),
            unions: Vec::new(),
            truncated: false,
            tree,
            collapsed,
            depth,
            primary: HashMap::new(),
            household_members: HashMap::new(),
            adult_unions: HashSet::new(),
        };
        view.place(root, 0, 0, 0, None, tree.people[root].id.clone());
        let mut ascent = VecDeque::new();
        if up {
            ascent.push_back(0);
        }
        let suppressed: HashSet<_> = collapsed
            .values()
            .filter_map(|directions| directions.get("down"))
            .flatten()
            .map(String::as_str)
            .collect();
        if up && down && view.within_depth(0) {
            for &f in &tree.people[root].unions {
                if suppressed.contains(tree.families[f].id.as_str()) {
                    continue;
                }
                for &adult in &tree.families[f].adults {
                    if view.primary.contains_key(&adult) {
                        continue;
                    }
                    if let Some(slot) = view.partner(0, adult, 1) {
                        ascent.push_back(slot);
                    }
                }
            }
        }

        let mut ancestral_unions = Vec::new();
        let mut ancestral_children = HashSet::new();
        while let Some(child) = ascent.pop_front() {
            let person = view.nodes[child].person;
            let generation = view.nodes[child].generation;
            let distance = view.nodes[child].distance;
            view.nodes[child].can_up = view.branch_flags(child, "up").is_some();
            for &f in &tree.people[person].parents {
                ancestral_children.insert((f, person));
                let family = &tree.families[f];
                if view
                    .branch_flags(child, "up")
                    .is_some_and(|flags| flags.contains(&family.id))
                {
                    continue;
                }
                let show_siblings_without_parents =
                    siblings && family.adults.is_empty() && family.children.len() > 1;
                let parents: Vec<_> = family
                    .adults
                    .iter()
                    .copied()
                    .filter(|&adult| !view.on_ancestral_path(child, adult))
                    .collect();
                if parents.is_empty() && !show_siblings_without_parents {
                    continue;
                }
                view.nodes[child].can_up = true;
                if !view.within_depth(distance) {
                    continue;
                }
                let household = view.nodes.len() + 1;
                let mut adults = Vec::new();
                for adult in parents {
                    let key = branch_key((&view.nodes[child].key, f, adult));
                    if let Some(slot) = view.place(
                        adult,
                        generation - 1,
                        distance + 1,
                        household,
                        Some(child),
                        key,
                    ) {
                        adults.push(slot);
                        ascent.push_back(slot);
                    }
                }
                if adults.is_empty() && !show_siblings_without_parents {
                    continue;
                }
                view.nodes[child].up_families.push(f);
                let union = view.add_union(f, adults, vec![child]);
                ancestral_unions.push(union);
            }
        }

        if down {
            let mut descent = BinaryHeap::from([Reverse((0, 0))]);
            let mut visited_families = vec![false; tree.families.len()];
            if siblings {
                // Add collateral children only once for each GEDCOM family.
                // A child with its own ancestral link already has a household.
                for union in ancestral_unions {
                    let placement = &view.unions[union];
                    let f = placement.family;
                    let child = &view.nodes[placement.children[0]];
                    let distance = child.distance + 1;
                    let generation = child.generation;
                    descent.extend(
                        placement
                            .adults
                            .iter()
                            .map(|&slot| Reverse((distance, slot))),
                    );
                    if !visited_families[f] {
                        visited_families[f] = true;
                        let children = view.children(
                            f,
                            generation,
                            distance,
                            &ancestral_children,
                            &mut descent,
                        );
                        view.unions[union].children.extend(children);
                    }
                }
            }
            let mut visited_people = vec![false; view.nodes.len()];
            while let Some(Reverse((distance, adult))) = descent.pop() {
                if adult >= visited_people.len() {
                    visited_people.resize(adult + 1, false);
                }
                if visited_people[adult] {
                    continue;
                }
                visited_people[adult] = true;
                let person = view.nodes[adult].person;
                view.nodes[adult].can_down = view.branch_flags(adult, "down").is_some();
                for &f in &tree.people[person].unions {
                    let family = &tree.families[f];
                    if visited_families[f] || suppressed.contains(family.id.as_str()) {
                        continue;
                    }
                    view.nodes[adult].can_down |= !family.children.is_empty();
                    if !view.within_depth(distance) {
                        continue;
                    }
                    visited_families[f] = true;
                    let adults = view.partners(adult, f, distance + 1);
                    let children = view.children(
                        f,
                        view.nodes[adult].generation + 1,
                        distance + 1,
                        &ancestral_children,
                        &mut descent,
                    );
                    if !family.children.is_empty() {
                        view.nodes[adult].down_families.push(f);
                    }
                    view.add_union(f, adults, children);
                }
            }
        }

        // Partners remain visible after folding a branch or reaching the depth limit.
        let mut slot = 0;
        while slot < view.nodes.len() {
            let node = &view.nodes[slot];
            let distance = node.distance;
            for &f in &tree.people[node.person].unions {
                if tree.families[f].adults.len() > 1 && !view.adult_unions.contains(&(slot, f)) {
                    let adults = view.partners(slot, f, distance);
                    view.add_union(f, adults, Vec::new());
                }
            }
            slot += 1;
        }
        view.relax_generations();
        view
    }

    fn relax_generations(&mut self) {
        let count = self.nodes.len();
        if count <= 1 {
            return;
        }
        let mut has_parent = vec![false; count];
        for union in &self.unions {
            for &child in &union.children {
                has_parent[child] = true;
            }
        }
        // Married-in partners with no parents of their own follow a shifted spouse
        // so descendant couples stay on the same row, while partners anchored to
        // their own parents remain on their parent-determined row.
        let is_free_partner: Vec<bool> = (0..count)
            .map(|slot| slot != 0 && !has_parent[slot] && self.nodes[slot].generation >= 0)
            .collect();

        let initial: Vec<i32> = self.nodes.iter().map(|node| node.generation).collect();
        let max_passes = count.min(64);
        for _ in 0..max_passes {
            let mut changed = false;
            for union in &self.unions {
                if let Some(max_parent) = union
                    .adults
                    .iter()
                    .map(|&adult| self.nodes[adult].generation)
                    .max()
                {
                    let min_child = max_parent + 1;
                    for &child in &union.children {
                        if self.nodes[child].generation < min_child {
                            self.nodes[child].generation = min_child;
                            changed = true;
                        }
                    }
                }
                if union.adults.len() > 1 {
                    let shifted_max = union
                        .adults
                        .iter()
                        .filter(|&&adult| self.nodes[adult].generation > initial[adult])
                        .map(|&adult| self.nodes[adult].generation)
                        .max();
                    if let Some(target) = shifted_max {
                        for &adult in &union.adults {
                            if is_free_partner[adult] && self.nodes[adult].generation < target {
                                self.nodes[adult].generation = target;
                                changed = true;
                            }
                        }
                    }
                }
            }
            if !changed {
                break;
            }
        }

        let root_shift = self.nodes[0].generation;
        if root_shift != 0 {
            for node in &mut self.nodes {
                node.generation -= root_shift;
            }
        }
    }

    fn within_depth(&self, distance: usize) -> bool {
        self.depth == 0 || distance < self.depth
    }

    fn branch_flags(&self, slot: usize, direction: &str) -> Option<&[String]> {
        let node = &self.nodes[slot];
        self.collapsed
            .get(&node.key)
            .or_else(|| {
                self.collapsed
                    .get(self.tree.people[node.person].id.as_str())
            })
            .and_then(|flags| flags.get(direction).map(Vec::as_slice))
    }

    fn on_ancestral_path(&self, mut slot: usize, person: usize) -> bool {
        if !self.primary.contains_key(&person) {
            return false;
        }
        loop {
            let node = &self.nodes[slot];
            if node.person == person {
                return true;
            }
            let Some(younger) = node.younger else {
                return false;
            };
            slot = younger;
        }
    }

    fn place(
        &mut self,
        person: usize,
        generation: i32,
        distance: usize,
        household: usize,
        younger: Option<usize>,
        key: String,
    ) -> Option<usize> {
        let slot = self.nodes.len();
        if slot == MAX_NODES {
            self.truncated = true;
            return None;
        }
        self.nodes.push(Placement {
            person,
            key,
            generation,
            distance,
            household,
            younger,
            can_up: false,
            can_down: false,
            up_families: Vec::new(),
            down_families: Vec::new(),
        });
        self.primary.entry(person).or_insert(slot);
        self.household_members.insert((household, person), slot);
        Some(slot)
    }

    fn partner(&mut self, slot: usize, person: usize, distance: usize) -> Option<usize> {
        let node = &self.nodes[slot];
        let household = node.household;
        if let Some(&other) = self.household_members.get(&(household, person)) {
            return Some(other);
        }
        let key = if household == 0 {
            self.tree.people[person].id.clone()
        } else {
            branch_key((&self.nodes[household - 1].key, "partner", person))
        };
        self.place(person, node.generation, distance, household, None, key)
    }

    fn partners(&mut self, slot: usize, f: usize, distance: usize) -> Vec<usize> {
        self.tree.families[f]
            .adults
            .iter()
            .filter_map(|&person| self.partner(slot, person, distance))
            .collect()
    }

    fn children(
        &mut self,
        f: usize,
        generation: i32,
        distance: usize,
        ancestral_children: &HashSet<(usize, usize)>,
        descent: &mut BinaryHeap<Reverse<(usize, usize)>>,
    ) -> Vec<usize> {
        let mut children = Vec::new();
        for &child in &self.tree.families[f].children {
            if ancestral_children.contains(&(f, child)) {
                continue;
            }
            let slot = match self.primary.get(&child) {
                Some(&slot) => Some(slot),
                None => self.place(
                    child,
                    generation,
                    distance,
                    0,
                    None,
                    self.tree.people[child].id.clone(),
                ),
            };
            if let Some(slot) = slot {
                children.push(slot);
                descent.push(Reverse((distance, slot)));
            }
        }
        children
    }

    fn add_union(&mut self, family: usize, adults: Vec<usize>, children: Vec<usize>) -> usize {
        let index = self.unions.len();
        for &adult in &adults {
            self.adult_unions.insert((adult, family));
        }
        self.unions.push(FamilyPlacement {
            family,
            adults,
            children,
        });
        index
    }
}

// A bounded key depends on the route, so folding a different route cannot
// change this occurrence's identity and deep pedigrees don't store long paths.
fn branch_key(path: impl Hash) -> String {
    let mut hasher = DefaultHasher::new();
    path.hash(&mut hasher);
    format!("branch:{:016x}", hasher.finish())
}
