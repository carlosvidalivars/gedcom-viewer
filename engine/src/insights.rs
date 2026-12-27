use crate::{Person, PersonLabel, Tree, graph::birth_order};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InsightsSummary {
    people: usize,
    families: usize,
    male: usize,
    female: usize,
    unknown_sex: usize,
    with_birth_date: usize,
    with_death_date: usize,
    with_places: usize,
    with_sources: usize,
    with_notes: usize,
    with_portraits: usize,
    earliest_year: Option<i32>,
    latest_year: Option<i32>,
    average_lifespan: Option<f64>,
    lifespan_sample: usize,
    max_ancestor_generation: usize,
    unique_ancestors: usize,
    ancestor_slots_filled: usize,
    pedigree_collapse_pct: f64,
    descendant_count: usize,
    connected_component_size: usize,
    disconnected_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PersonHighlight<'a> {
    person: PersonLabel<'a>,
    detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    year: Option<i32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FamilyHighlight<'a> {
    id: &'a str,
    adults: Vec<PersonLabel<'a>>,
    children_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InsightsRecords<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    earliest_person: Option<PersonHighlight<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    longest_lived: Option<PersonHighlight<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    largest_family: Option<FamilyHighlight<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    most_documented: Option<PersonHighlight<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CenturyBucket {
    label: String,
    start_year: i32,
    count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RankedGroup<'a> {
    label: String,
    count: usize,
    people: Vec<PersonLabel<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GenerationCoverage {
    generation: usize,
    known: usize,
    possible: usize,
    unique: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BrickWall<'a> {
    person: PersonLabel<'a>,
    sex: &'a str,
    generation: usize,
    birth: &'a str,
    birth_place: &'a str,
    missing_parents: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TimelineItem<'a> {
    year: i32,
    month: u8,
    day: u8,
    kind: &'a str,
    date: &'a str,
    place: &'a str,
    person: PersonLabel<'a>,
    in_lineage: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QualityIssue<'a> {
    severity: &'static str,
    code: &'static str,
    message: String,
    people: Vec<PersonLabel<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TreeInsights<'a> {
    root: PersonLabel<'a>,
    summary: InsightsSummary,
    records: InsightsRecords<'a>,
    centuries: Vec<CenturyBucket>,
    surnames: Vec<RankedGroup<'a>>,
    places: Vec<RankedGroup<'a>>,
    completeness: Vec<GenerationCoverage>,
    brick_walls: Vec<BrickWall<'a>>,
    timeline: Vec<TimelineItem<'a>>,
    issues: Vec<QualityIssue<'a>>,
}

fn first_event_date(person: &Person, kind: &str) -> Option<((i32, u8, u8), bool)> {
    person
        .events
        .iter()
        .filter(|e| e.kind == kind)
        .find_map(|e| {
            birth_order::parse(&e.date).map(|date| (date, birth_order::is_exact(&e.date)))
        })
}

pub(crate) fn age_years(birth: (i32, u8, u8), death: (i32, u8, u8)) -> i32 {
    let mut years = death.0 - birth.0;
    if birth.1 > 0 && death.1 > 0 && (death.1 < birth.1 || (death.1 == birth.1 && death.2 < birth.2))
    {
        years -= 1;
    }
    years
}

pub(crate) fn short_locality(place: &str) -> Option<String> {
    let parts: Vec<&str> = place
        .split(',')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect();
    if parts.is_empty() {
        return None;
    }
    let last = parts.last().unwrap();
    let candidate = if parts.len() > 3
        && (last.eq_ignore_ascii_case("españa")
            || last.eq_ignore_ascii_case("spain")
            || last.eq_ignore_ascii_case("espanya"))
    {
        parts[parts.len() - 3]
    } else if parts.len() >= 2 {
        let lower = parts[0].to_ascii_lowercase();
        if [
            "parroquia",
            "iglesia",
            "capilla",
            "catedral",
            "ermita",
            "basílica",
            "basilica",
            "registro civil",
            "juzgado",
            "ayuntamiento",
            "hospital",
            "cementerio",
            "calle",
            "c/",
        ]
        .iter()
        .any(|prefix| lower.starts_with(prefix))
        {
            parts[1]
        } else {
            parts[0]
        }
    } else {
        parts[0]
    };
    let trimmed = candidate.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

fn is_surname_particle(word: &str) -> bool {
    matches!(
        word.to_ascii_lowercase().as_str(),
        "de" | "del"
            | "la"
            | "las"
            | "los"
            | "da"
            | "do"
            | "dos"
            | "das"
            | "di"
            | "du"
            | "van"
            | "von"
            | "san"
            | "santa"
    )
}

pub(crate) fn primary_surname(person: &Person) -> Option<&str> {
    if !person.surname.is_empty() {
        let s = person.surname.trim();
        let mut end = 0usize;
        let mut iter = s.split_whitespace().peekable();
        while let Some(word) = iter.next() {
            let offset = word.as_ptr() as usize - s.as_ptr() as usize;
            end = offset + word.len();
            if !is_surname_particle(word) || iter.peek().is_none() {
                break;
            }
        }
        return (end > 0).then(|| &s[..end]);
    }
    let parts: Vec<&str> = person.name.split_whitespace().collect();
    if parts.len() >= 2 && person.name != "Nombre desconocido" {
        return parts.last().copied();
    }
    None
}

pub(crate) fn compute(tree: &Tree, root: usize) -> String {
    let count = tree.people.len();

    // Precompute birth and death dates once per person.
    let mut births: Vec<Option<(i32, u8, u8)>> = Vec::with_capacity(count);
    let mut deaths: Vec<Option<(i32, u8, u8)>> = Vec::with_capacity(count);
    let mut birth_exact: Vec<bool> = Vec::with_capacity(count);
    let mut death_exact: Vec<bool> = Vec::with_capacity(count);

    let mut male = 0usize;
    let mut female = 0usize;
    let mut unknown_sex = 0usize;
    let mut with_birth_date = 0usize;
    let mut with_death_date = 0usize;
    let mut with_places = 0usize;
    let mut with_sources = 0usize;
    let mut with_notes = 0usize;
    let mut with_portraits = 0usize;

    let mut earliest_year: Option<i32> = None;
    let mut latest_year: Option<i32> = None;
    let mut earliest_person: Option<(i32, usize, &str)> = None;
    let mut longest_lived: Option<(i32, usize, i32, i32)> = None;
    let mut most_documented: Option<(usize, usize)> = None;
    let mut lifespan_sum: i64 = 0;
    let mut lifespan_sample = 0usize;

    let mut century_counts: BTreeMap<i32, usize> = BTreeMap::new();
    let mut surname_map: HashMap<String, (String, Vec<usize>)> = HashMap::new();
    let mut place_map: HashMap<String, (String, Vec<usize>)> = HashMap::new();
    let mut duplicate_buckets: HashMap<(String, i32), Vec<usize>> = HashMap::new();

    for (idx, person) in tree.people.iter().enumerate() {
        match person.sex.as_str() {
            "M" => male += 1,
            "F" => female += 1,
            _ => unknown_sex += 1,
        }
        let birth_info = first_event_date(person, "BIRT");
        let death_info = first_event_date(person, "DEAT");
        let birth = birth_info.map(|(date, _)| date);
        let death = death_info.map(|(date, _)| date);
        let is_birth_exact = birth_info.is_some_and(|(_, exact)| exact);
        let is_death_exact = death_info.is_some_and(|(_, exact)| exact);
        births.push(birth);
        deaths.push(death);
        birth_exact.push(is_birth_exact);
        death_exact.push(is_death_exact);

        if let Some(b) = birth {
            with_birth_date += 1;
            let century = b.0.div_euclid(100) * 100;
            *century_counts.entry(century).or_insert(0) += 1;
            earliest_year = Some(earliest_year.map_or(b.0, |y| y.min(b.0)));
            latest_year = Some(latest_year.map_or(b.0, |y| y.max(b.0)));
            let birth_str = person
                .events
                .iter()
                .find(|e| e.kind == "BIRT")
                .map_or("", |e| e.date.as_str());
            if earliest_person.is_none_or(|(y, _, _)| b.0 < y) {
                earliest_person = Some((b.0, idx, birth_str));
            }
            if person.name != "Nombre desconocido" && is_birth_exact {
                let norm_name = crate::gedcom::normalize(&person.name);
                duplicate_buckets
                    .entry((norm_name, b.0))
                    .or_default()
                    .push(idx);
            }
        }
        if let Some(d) = death {
            with_death_date += 1;
            earliest_year = Some(earliest_year.map_or(d.0, |y| y.min(d.0)));
            latest_year = Some(latest_year.map_or(d.0, |y| y.max(d.0)));
        }
        if let (Some(b), Some(d)) = (birth, death)
            && is_birth_exact
            && is_death_exact
        {
            let age = age_years(b, d);
            if (0..=115).contains(&age) {
                lifespan_sum += i64::from(age);
                lifespan_sample += 1;
                if longest_lived.is_none_or(|(best, _, _, _)| age > best) {
                    longest_lived = Some((age, idx, b.0, d.0));
                }
            }
        }
        if !person.evidence.source_ids.is_empty() {
            with_sources += 1;
            let sc = person.evidence.source_ids.len();
            if most_documented.is_none_or(|(best, _)| sc > best) {
                most_documented = Some((sc, idx));
            }
        }
        if !person.evidence.notes.is_empty() {
            with_notes += 1;
        }
        if !tree.portraits(person).is_empty() {
            with_portraits += 1;
        }

        let mut person_has_place = false;
        let mut person_seen_places: Vec<String> = Vec::new();
        for event in &person.events {
            if let Some(date) = birth_order::parse(&event.date) {
                earliest_year = Some(earliest_year.map_or(date.0, |y| y.min(date.0)));
                latest_year = Some(latest_year.map_or(date.0, |y| y.max(date.0)));
            }
            if !event.place.trim().is_empty() {
                person_has_place = true;
                if let Some(loc) = short_locality(&event.place) {
                    let norm = crate::gedcom::normalize(&loc);
                    if !person_seen_places.contains(&norm) {
                        person_seen_places.push(norm.clone());
                        place_map
                            .entry(norm)
                            .or_insert_with(|| (loc, Vec::new()))
                            .1
                            .push(idx);
                    }
                }
            }
        }
        if person_has_place {
            with_places += 1;
        }

        if let Some(sur) = primary_surname(person) {
            let norm = crate::gedcom::normalize(sur);
            if norm.len() >= 2 {
                surname_map
                    .entry(norm)
                    .or_insert_with(|| (sur.to_owned(), Vec::new()))
                    .1
                    .push(idx);
            }
        }
    }

    // Largest family
    let largest_family = tree
        .families
        .iter()
        .filter(|f| !f.children.is_empty())
        .max_by_key(|f| f.children.len())
        .map(|f| FamilyHighlight {
            id: &f.id,
            adults: f.adults.iter().map(|&a| tree.label(a)).collect(),
            children_count: f.children.len(),
        });

    // Ancestor traversal (Ahnentafel slots + unique ancestors + brick walls).
    let mut ancestor_visited = vec![false; count];
    let mut in_lineage = vec![false; count];
    ancestor_visited[root] = true;
    in_lineage[root] = true;

    // Track per-generation unique ancestors and pedigree slots (up to gen 12 to avoid overflow/blowup)
    let mut gen_unique: BTreeMap<usize, HashSet<usize>> = BTreeMap::new();
    let mut gen_slots: BTreeMap<usize, usize> = BTreeMap::new();
    let mut max_ancestor_generation = 0usize;
    let mut slot_queue: VecDeque<(usize, usize)> = VecDeque::from([(root, 0)]);
    let mut slot_budget = 0usize;
    const MAX_SLOTS: usize = 32_768;

    while let Some((idx, generation)) = slot_queue.pop_front() {
        if generation > 0 {
            max_ancestor_generation = max_ancestor_generation.max(generation);
            gen_unique.entry(generation).or_default().insert(idx);
            *gen_slots.entry(generation).or_insert(0) += 1;
        }
        if generation >= 14 || slot_budget >= MAX_SLOTS {
            continue;
        }
        // Only follow the first parent family for Ahnentafel pedigree slot counting,
        // and visit all parent families for unique ancestor discovery.
        let mut counted_parents = 0usize;
        for &f in &tree.people[idx].parents {
            for &parent in &tree.families[f].adults {
                if !ancestor_visited[parent] {
                    ancestor_visited[parent] = true;
                    in_lineage[parent] = true;
                }
                if counted_parents < 2 && slot_budget < MAX_SLOTS {
                    counted_parents += 1;
                    slot_budget += 1;
                    slot_queue.push_back((parent, generation + 1));
                }
            }
        }
    }

    // Complete BFS for unique ancestors beyond depth 14 if any
    let mut bfs_anc: VecDeque<(usize, usize)> = VecDeque::from([(root, 0)]);
    let mut bfs_seen = vec![false; count];
    bfs_seen[root] = true;
    let mut unique_ancestors = 0usize;
    let mut brick_walls: Vec<BrickWall<'_>> = Vec::new();
    while let Some((idx, generation)) = bfs_anc.pop_front() {
        if generation > 0 {
            unique_ancestors += 1;
            max_ancestor_generation = max_ancestor_generation.max(generation);
            in_lineage[idx] = true;
        }
        let mut parent_count = 0usize;
        for &f in &tree.people[idx].parents {
            for &parent in &tree.families[f].adults {
                parent_count += 1;
                if !bfs_seen[parent] {
                    bfs_seen[parent] = true;
                    bfs_anc.push_back((parent, generation + 1));
                }
            }
        }
        if parent_count < 2 && brick_walls.len() < 40 {
            let p = &tree.people[idx];
            let birth_ev = p.events.iter().find(|e| e.kind == "BIRT");
            brick_walls.push(BrickWall {
                person: tree.label(idx),
                sex: &p.sex,
                generation,
                birth: birth_ev.map_or("", |e| e.date.as_str()),
                birth_place: birth_ev.map_or("", |e| e.place.as_str()),
                missing_parents: 2 - parent_count,
            });
        }
    }

    let ancestor_slots_filled: usize = gen_slots.values().sum();
    let unique_in_slots: usize = {
        let mut all = HashSet::new();
        for set in gen_unique.values() {
            all.extend(set.iter().copied());
        }
        all.len()
    };
    let pedigree_collapse_pct = if ancestor_slots_filled > 0 && ancestor_slots_filled > unique_in_slots
    {
        ((ancestor_slots_filled - unique_in_slots) as f64 / ancestor_slots_filled as f64) * 100.0
    } else {
        0.0
    };

    let completeness: Vec<GenerationCoverage> = (1..=max_ancestor_generation.min(8))
        .map(|generation| {
            let known = gen_slots.get(&generation).copied().unwrap_or(0);
            let unique = gen_unique.get(&generation).map_or(0, HashSet::len);
            let possible = 1usize << generation;
            GenerationCoverage {
                generation,
                known: known.min(possible),
                possible,
                unique,
            }
        })
        .collect();

    // Descendant count from root
    let mut desc_seen = vec![false; count];
    desc_seen[root] = true;
    let mut desc_queue = VecDeque::from([root]);
    let mut descendant_count = 0usize;
    while let Some(idx) = desc_queue.pop_front() {
        for &f in &tree.people[idx].unions {
            for &child in &tree.families[f].children {
                if !desc_seen[child] {
                    desc_seen[child] = true;
                    in_lineage[child] = true;
                    descendant_count += 1;
                    desc_queue.push_back(child);
                }
            }
        }
    }

    // Connected component size from root (undirected over families)
    let mut comp_seen = vec![false; count];
    comp_seen[root] = true;
    let mut comp_queue = VecDeque::from([root]);
    let mut connected_component_size = 0usize;
    while let Some(idx) = comp_queue.pop_front() {
        connected_component_size += 1;
        let person = &tree.people[idx];
        for &f in person.parents.iter().chain(&person.unions) {
            let fam = &tree.families[f];
            for &member in fam.adults.iter().chain(&fam.children) {
                if !comp_seen[member] {
                    comp_seen[member] = true;
                    comp_queue.push_back(member);
                }
            }
        }
    }
    let disconnected_count = count.saturating_sub(connected_component_size);

    // Data quality audit
    let mut issues: Vec<QualityIssue<'_>> = Vec::new();
    const MAX_ISSUES: usize = 120;

    for (idx, person) in tree.people.iter().enumerate() {
        if issues.len() >= MAX_ISSUES {
            break;
        }
        if birth_exact[idx]
            && death_exact[idx]
            && let (Some(b), Some(d)) = (births[idx], deaths[idx])
        {
            let age = age_years(b, d);
            if age < 0 {
                issues.push(QualityIssue {
                    severity: "error",
                    code: "death_before_birth",
                    message: format!("Fallecimiento ({}) anterior al nacimiento ({}).", d.0, b.0),
                    people: vec![tree.label(idx)],
                });
            } else if age > 115 {
                issues.push(QualityIssue {
                    severity: "warning",
                    code: "implausible_age",
                    message: format!("Edad registrada inusual: {age} años ({}–{}).", b.0, d.0),
                    people: vec![tree.label(idx)],
                });
            }
        }
        // Check parent-child chronology
        if let Some(child_b) = births[idx] {
            let child_exact = birth_exact[idx];
            for &f in &person.parents {
                for &parent_idx in &tree.families[f].adults {
                    if issues.len() >= MAX_ISSUES {
                        break;
                    }
                    if child_exact
                        && birth_exact[parent_idx]
                        && let Some(parent_b) = births[parent_idx]
                    {
                        let parent_age = child_b.0 - parent_b.0;
                        if parent_age <= 0 {
                            issues.push(QualityIssue {
                                severity: "error",
                                code: "child_before_parent",
                                message: format!(
                                    "Nacimiento ({}) igual o anterior al de su progenitor ({}).",
                                    child_b.0, parent_b.0
                                ),
                                people: vec![tree.label(idx), tree.label(parent_idx)],
                            });
                        } else if parent_age < 13 {
                            issues.push(QualityIssue {
                                severity: "warning",
                                code: "young_parent",
                                message: format!(
                                    "Progenitor tenía {parent_age} años al nacer su hijo/a ({}).",
                                    child_b.0
                                ),
                                people: vec![tree.label(parent_idx), tree.label(idx)],
                            });
                        } else if tree.people[parent_idx].sex == "F" && parent_age > 60 {
                            issues.push(QualityIssue {
                                severity: "warning",
                                code: "older_mother",
                                message: format!(
                                    "Madre con {parent_age} años al nacer su hijo/a ({}).",
                                    child_b.0
                                ),
                                people: vec![tree.label(parent_idx), tree.label(idx)],
                            });
                        }
                    }
                    if child_exact
                        && death_exact[parent_idx]
                        && let Some(parent_d) = deaths[parent_idx]
                    {
                        // Allow 1 year after father's death for posthumous children
                        let limit = if tree.people[parent_idx].sex == "M" {
                            parent_d.0 + 1
                        } else {
                            parent_d.0
                        };
                        if child_b.0 > limit {
                            issues.push(QualityIssue {
                                severity: "error",
                                code: "birth_after_parent_death",
                                message: format!(
                                    "Nacimiento ({}) posterior al fallecimiento del progenitor ({}).",
                                    child_b.0, parent_d.0
                                ),
                                people: vec![tree.label(idx), tree.label(parent_idx)],
                            });
                        }
                    }
                }
            }
        }
    }

    // Possible duplicates: same normalized name + same birth year
    let mut dup_groups: Vec<(i32, Vec<usize>)> = duplicate_buckets
        .into_iter()
        .filter(|(_, members)| members.len() > 1)
        .map(|((_, year), members)| (year, members))
        .collect();
    dup_groups.sort_by_key(|(year, _)| *year);
    for (year, members) in dup_groups {
        if issues.len() >= MAX_ISSUES {
            break;
        }
        issues.push(QualityIssue {
            severity: "info",
            code: "possible_duplicate",
            message: format!(
                "{} registros comparten nombre y año de nacimiento ({year}).",
                members.len()
            ),
            people: members.into_iter().take(4).map(|i| tree.label(i)).collect(),
        });
    }

    // Disconnected people notice
    if disconnected_count > 0 && issues.len() < MAX_ISSUES {
        let sample: Vec<PersonLabel<'_>> = (0..count)
            .filter(|&i| !comp_seen[i])
            .take(5)
            .map(|i| tree.label(i))
            .collect();
        issues.push(QualityIssue {
            severity: "info",
            code: "disconnected",
            message: format!(
                "{disconnected_count} {} sin vínculo conectado con {}.",
                if disconnected_count == 1 {
                    "persona"
                } else {
                    "personas"
                },
                tree.people[root].name
            ),
            people: sample,
        });
    }

    // Chronological timeline (BIRT, MARR, DEAT, EMIG, IMMI)
    let mut timeline: Vec<TimelineItem<'_>> = Vec::new();
    for (idx, person) in tree.people.iter().enumerate() {
        for event in &person.events {
            if !matches!(
                event.kind.as_str(),
                "BIRT" | "DEAT" | "BAPM" | "EMIG" | "IMMI"
            ) {
                continue;
            }
            if let Some((year, month, day)) = birth_order::parse(&event.date) {
                timeline.push(TimelineItem {
                    year,
                    month,
                    day,
                    kind: &event.kind,
                    date: &event.date,
                    place: &event.place,
                    person: tree.label(idx),
                    in_lineage: in_lineage[idx],
                });
            }
        }
    }
    for family in &tree.families {
        let Some(&adult) = family.adults.first() else {
            continue;
        };
        let fam_in_lineage = family.adults.iter().any(|&a| in_lineage[a]);
        for event in &family.events {
            if event.kind != "MARR" {
                continue;
            }
            if let Some((year, month, day)) = birth_order::parse(&event.date) {
                timeline.push(TimelineItem {
                    year,
                    month,
                    day,
                    kind: "MARR",
                    date: &event.date,
                    place: &event.place,
                    person: tree.label(adult),
                    in_lineage: fam_in_lineage,
                });
            }
        }
    }
    if timeline.len() > 500 {
        // Keep lineage events prioritized without fully sorting a huge event list.
        timeline.select_nth_unstable_by_key(500, |item| {
            (!item.in_lineage, item.year, item.month, item.day)
        });
        timeline.truncate(500);
    }
    timeline.sort_unstable_by_key(|item| (item.year, item.month, item.day, item.kind));

    // Centuries
    let centuries: Vec<CenturyBucket> = century_counts
        .into_iter()
        .map(|(start_year, count)| {
            let label = if start_year < 0 {
                format!("{} a.C.", -start_year)
            } else {
                format!("s. {}", roman_century(start_year / 100 + 1))
            };
            CenturyBucket {
                label,
                start_year,
                count,
            }
        })
        .collect();

    // Top surnames & places
    let rank_groups = |map: HashMap<String, (String, Vec<usize>)>| -> Vec<RankedGroup<'_>> {
        let mut groups: Vec<(String, Vec<usize>)> = map.into_values().collect();
        groups.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));
        groups
            .into_iter()
            .take(12)
            .map(|(label, ids)| RankedGroup {
                label,
                count: ids.len(),
                people: ids.into_iter().take(6).map(|i| tree.label(i)).collect(),
            })
            .collect()
    };

    let surnames = rank_groups(surname_map);
    let places = rank_groups(place_map);

    let records = InsightsRecords {
        earliest_person: earliest_person.map(|(year, idx, date)| PersonHighlight {
            person: tree.label(idx),
            detail: if date.is_empty() {
                year.to_string()
            } else {
                date.to_owned()
            },
            year: Some(year),
        }),
        longest_lived: longest_lived.map(|(age, idx, b, d)| PersonHighlight {
            person: tree.label(idx),
            detail: format!("{age} años ({b}–{d})"),
            year: Some(b),
        }),
        largest_family,
        most_documented: most_documented.map(|(sources, idx)| PersonHighlight {
            person: tree.label(idx),
            detail: format!(
                "{sources} {}",
                if sources == 1 { "fuente" } else { "fuentes" }
            ),
            year: None,
        }),
    };

    let average_lifespan = if lifespan_sample > 0 {
        Some((lifespan_sum as f64 / lifespan_sample as f64 * 10.0).round() / 10.0)
    } else {
        None
    };

    serde_json::to_string(&TreeInsights {
        root: tree.label(root),
        summary: InsightsSummary {
            people: count,
            families: tree.families.len(),
            male,
            female,
            unknown_sex,
            with_birth_date,
            with_death_date,
            with_places,
            with_sources,
            with_notes,
            with_portraits,
            earliest_year,
            latest_year,
            average_lifespan,
            lifespan_sample,
            max_ancestor_generation,
            unique_ancestors,
            ancestor_slots_filled,
            pedigree_collapse_pct: (pedigree_collapse_pct * 10.0).round() / 10.0,
            descendant_count,
            connected_component_size,
            disconnected_count,
        },
        records,
        centuries,
        surnames,
        places,
        completeness,
        brick_walls,
        timeline,
        issues,
    })
    .unwrap()
}

fn roman_century(n: i32) -> String {
    match n {
        1..=25 => {
            const SYMBOLS: &[(i32, &str)] = &[(10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")];
            let mut rem = n;
            let mut out = String::new();
            for &(val, sym) in SYMBOLS {
                while rem >= val {
                    out.push_str(sym);
                    rem -= val;
                }
            }
            out
        }
        _ => n.to_string(),
    }
}
