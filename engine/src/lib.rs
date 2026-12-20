mod gedcom;
mod graph;
mod insights;

use serde::Serialize;
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

#[derive(Default, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Event {
    kind: String,
    date: String,
    place: String,
    value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    lat: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lng: Option<f64>,
}

#[derive(Default)]
struct Person {
    id: String,
    name: String,
    surname: String,
    nicknames: Vec<String>,
    alternate_names: Vec<String>,
    search: String,
    sex: String,
    events: Vec<Event>,
    evidence: Evidence,
    parents: Vec<usize>,
    uncertain_parents: Vec<usize>,
    unions: Vec<usize>,
}

#[derive(Default)]
struct Family {
    id: String,
    adults: Vec<usize>,
    children: Vec<usize>,
    events: Vec<Event>,
    evidence: Evidence,
}

#[derive(Default)]
struct Evidence {
    notes: Vec<String>,
    source_ids: Vec<String>,
    media: Vec<Attachment>,
    max_quay: Option<u8>,
}

#[derive(Default, Clone, Serialize)]
struct Media {
    path: String,
    title: String,
}

enum MediaTarget {
    Reference(String),
    Inline(Media),
}

struct Attachment {
    target: MediaTarget,
    portrait: bool,
    primary: bool,
}

#[derive(Default)]
struct Source {
    title: String,
    media: Vec<Attachment>,
    note_media: Vec<Media>,
    links: Vec<String>,
}

#[derive(Default)]
#[wasm_bindgen]
pub struct Tree {
    people: Vec<Person>,
    families: Vec<Family>,
    person_index: HashMap<String, usize>,
    media: HashMap<String, Vec<Media>>,
    sources: HashMap<String, Source>,
    notes: HashMap<String, String>,
    warnings: Vec<String>,
    warning_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PersonLabel<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alternate_names: &'a Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchResult<'a> {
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
    #[serde(skip_serializing_if = "str::is_empty")]
    birth_place: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Stats<'a> {
    people: usize,
    families: usize,
    root: &'a str,
    warnings: &'a [String],
    warning_count: usize,
}

#[derive(Serialize)]
struct FamilyDetails<'a> {
    id: &'a str,
    role: &'static str,
    adults: Vec<PersonLabel<'a>>,
    children: Vec<PersonLabel<'a>>,
    events: &'a [Event],
    #[serde(flatten)]
    evidence: EvidenceDetails<'a>,
}

#[derive(Serialize)]
struct SourceDetails<'a> {
    id: &'a str,
    title: &'a str,
    media: Vec<&'a Media>,
    links: &'a [String],
}

#[derive(Serialize)]
struct EvidenceDetails<'a> {
    notes: Vec<&'a str>,
    sources: Vec<SourceDetails<'a>>,
    media: Vec<&'a Media>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Details<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    nicknames: &'a Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    alternate_names: &'a Vec<String>,
    sex: &'a str,
    events: &'a [Event],
    #[serde(flatten)]
    evidence: EvidenceDetails<'a>,
    families: Vec<FamilyDetails<'a>>,
}

impl Tree {
    pub(crate) fn label(&self, i: usize) -> PersonLabel<'_> {
        let person = &self.people[i];
        PersonLabel {
            id: &person.id,
            name: &person.name,
            nicknames: &person.nicknames,
            alternate_names: &person.alternate_names,
        }
    }

    fn lookup(&self, id: &str) -> Result<usize, String> {
        self.person_index
            .get(id)
            .copied()
            .ok_or_else(|| "La persona no figura en el árbol.".into())
    }

    fn attached<'a>(&'a self, attachment: &'a Attachment) -> &'a [Media] {
        match &attachment.target {
            MediaTarget::Reference(id) => self.media.get(id).map_or(&[], Vec::as_slice),
            MediaTarget::Inline(media) => std::slice::from_ref(media),
        }
    }

    fn attachments<'a>(&'a self, links: &'a [Attachment]) -> Vec<&'a Media> {
        links
            .iter()
            .flat_map(|attachment| self.attached(attachment))
            .collect()
    }

    pub(crate) fn portraits<'a>(&'a self, person: &'a Person) -> Vec<&'a str> {
        let links = &person.evidence.media;
        if links.is_empty() {
            return Vec::new();
        }
        let mut paths = Vec::new();
        for primary in [true, false] {
            for attachment in links
                .iter()
                .filter(|link| link.portrait && link.primary == primary)
            {
                for media in self.attached(attachment) {
                    let path = media.path.as_str();
                    let supported = path
                        .split(['?', '#'])
                        .next()
                        .and_then(|name| name.rsplit_once('.'))
                        .is_some_and(|(_, ext)| {
                            ["jpg", "jpeg", "png", "gif", "webp", "avif"]
                                .iter()
                                .any(|allowed| ext.eq_ignore_ascii_case(allowed))
                        });
                    if supported && !paths.contains(&path) {
                        paths.push(path);
                    }
                }
            }
        }
        paths
    }

    pub(crate) fn is_uncertain(evidence: &Evidence) -> bool {
        evidence.max_quay.is_some_and(|quay| quay <= 1)
    }

    fn evidence_details<'a>(&'a self, evidence: &'a Evidence) -> EvidenceDetails<'a> {
        let sources = evidence
            .source_ids
            .iter()
            .map(|id| {
                let source = self.sources.get(id);
                SourceDetails {
                    id,
                    title: source.map_or(id, |s| s.title.as_str()),
                    links: source.map_or(&[], |s| s.links.as_slice()),
                    media: source.map_or_else(Vec::new, |source| {
                        let media = self.attachments(&source.media);
                        if media.is_empty() {
                            source.note_media.iter().collect()
                        } else {
                            media
                        }
                    }),
                }
            })
            .collect();
        EvidenceDetails {
            notes: evidence
                .notes
                .iter()
                .map(|note| self.notes.get(note).map_or(note.as_str(), String::as_str))
                .collect(),
            sources,
            media: self.attachments(&evidence.media),
        }
    }

    fn warn(&mut self, text: String) {
        self.warning_count += 1;
        if self.warnings.len() < 50 {
            self.warnings.push(text);
        }
    }
}

#[wasm_bindgen]
impl Tree {
    pub fn parse(bytes: &[u8]) -> Result<Tree, String> {
        gedcom::parse(bytes)
    }

    pub fn stats(&self) -> String {
        let root = &self.people[0].id;
        serde_json::to_string(&Stats {
            people: self.people.len(),
            families: self.families.len(),
            root,
            warnings: &self.warnings,
            warning_count: self.warning_count,
        })
        .unwrap()
    }

    pub fn search(&self, query: &str, limit: usize) -> String {
        let normalized = gedcom::normalize(query);
        let terms: Vec<_> = normalized.split_whitespace().collect();
        let cap = limit.min(100);
        if terms.is_empty() || cap == 0 {
            return "[]".into();
        }
        let mut matches: Vec<(u8, usize)> = Vec::new();
        for (index, person) in self.people.iter().enumerate() {
            if !terms.iter().all(|term| person.search.contains(term)) {
                continue;
            }
            let tier = if person.id.eq_ignore_ascii_case(query.trim()) {
                0
            } else {
                let first = terms[0];
                // person.search starts with "{id} {name}..."
                let after_id = person
                    .search
                    .split_once(' ')
                    .map_or(person.search.as_str(), |(_, rest)| rest);
                if after_id.starts_with(first) {
                    1
                } else if terms.iter().all(|term| {
                    person.search.starts_with(term)
                        || person
                            .search
                            .match_indices(term)
                            .any(|(pos, _)| pos == 0 || person.search.as_bytes()[pos - 1] == b' ')
                }) {
                    2
                } else {
                    3
                }
            };
            matches.push((tier, index));
        }
        if matches.len() > cap {
            matches.select_nth_unstable_by_key(cap, |&(tier, idx)| (tier, idx));
            matches.truncate(cap);
        }
        matches.sort_unstable_by_key(|&(tier, idx)| (tier, idx));
        let results: Vec<_> = matches
            .into_iter()
            .map(|(_, index)| {
                let person = &self.people[index];
                let birth = person.events.iter().find(|e| e.kind == "BIRT");
                let death = person.events.iter().find(|e| e.kind == "DEAT");
                SearchResult {
                    id: &person.id,
                    name: &person.name,
                    nicknames: &person.nicknames,
                    alternate_names: &person.alternate_names,
                    birth: birth.map_or("", |e| e.date.as_str()),
                    death: death.map_or("", |e| e.date.as_str()),
                    birth_place: birth.map_or("", |e| e.place.as_str()),
                }
            })
            .collect();
        serde_json::to_string(&results).unwrap()
    }

    pub fn details(&self, id: &str) -> Result<String, String> {
        let i = self.lookup(id)?;
        let person = &self.people[i];
        let families = person
            .parents
            .iter()
            .map(|index| (index, "child"))
            .chain(person.unions.iter().map(|index| (index, "adult")))
            .map(|(index, role)| {
                let family = &self.families[*index];
                FamilyDetails {
                    id: &family.id,
                    role,
                    adults: family
                        .adults
                        .iter()
                        .filter(|&&x| x != i)
                        .map(|&x| self.label(x))
                        .collect(),
                    children: family
                        .children
                        .iter()
                        .filter(|&&x| x != i)
                        .map(|&x| self.label(x))
                        .collect(),
                    events: &family.events,
                    evidence: self.evidence_details(&family.evidence),
                }
            })
            .collect();
        Ok(serde_json::to_string(&Details {
            id,
            name: &person.name,
            nicknames: &person.nicknames,
            alternate_names: &person.alternate_names,
            sex: &person.sex,
            events: &person.events,
            evidence: self.evidence_details(&person.evidence),
            families,
        })
        .unwrap())
    }

    /// A depth of zero visits all generations within the view's node budget.
    pub fn layout(
        &self,
        id: &str,
        mode: &str,
        depth: usize,
        collapsed: &str,
        show_siblings: bool,
    ) -> Result<String, String> {
        let collapsed = serde_json::from_str(collapsed).map_err(|_| "Estado de ramas inválido.")?;
        graph::layout(
            self,
            self.lookup(id)?,
            mode,
            depth,
            collapsed,
            show_siblings,
        )
    }

    pub fn kinship(&self, from: &str, to: &str) -> Result<String, String> {
        Ok(graph::kinship(self, self.lookup(from)?, self.lookup(to)?))
    }

    pub fn ancestor_locations(&self, id: &str) -> Result<String, String> {
        Ok(graph::ancestor_locations(self, self.lookup(id)?))
    }

    pub fn insights(&self, id: &str) -> Result<String, String> {
        Ok(insights::compute(self, self.lookup(id)?))
    }
}
