mod gedcom;
mod graph;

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
}

#[derive(Default)]
struct Person {
    id: String,
    name: String,
    search: String,
    sex: String,
    events: Vec<Event>,
    evidence: Evidence,
    parents: Vec<usize>,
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
    media_ids: Vec<String>,
    inline_media: Vec<Media>,
}

#[derive(Default, Clone, Serialize)]
struct Media {
    path: String,
    title: String,
}

#[derive(Default)]
struct Source {
    title: String,
    media: Vec<String>,
    inline_media: Vec<Media>,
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
struct PersonLabel<'a> {
    id: &'a str,
    name: &'a str,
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
}

#[derive(Serialize)]
struct EvidenceDetails<'a> {
    notes: Vec<&'a str>,
    sources: Vec<SourceDetails<'a>>,
    media: Vec<&'a Media>,
}

#[derive(Serialize)]
struct Details<'a> {
    id: &'a str,
    name: &'a str,
    sex: &'a str,
    events: &'a [Event],
    #[serde(flatten)]
    evidence: EvidenceDetails<'a>,
    families: Vec<FamilyDetails<'a>>,
}

impl Tree {
    fn label(&self, i: usize) -> PersonLabel<'_> {
        let person = &self.people[i];
        PersonLabel {
            id: &person.id,
            name: &person.name,
        }
    }

    fn lookup(&self, id: &str) -> Result<usize, String> {
        self.person_index
            .get(id)
            .copied()
            .ok_or_else(|| "La persona no figura en el árbol.".into())
    }

    fn attachments<'a>(&'a self, ids: &[String], inline: &'a [Media]) -> Vec<&'a Media> {
        inline
            .iter()
            .chain(ids.iter().filter_map(|id| self.media.get(id)).flatten())
            .collect()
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
                    media: source
                        .map_or_else(Vec::new, |s| self.attachments(&s.media, &s.inline_media)),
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
            media: self.attachments(&evidence.media_ids, &evidence.inline_media),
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
        let results: Vec<_> = self
            .people
            .iter()
            .enumerate()
            .filter(|(_, person)| terms.iter().all(|term| person.search.contains(term)))
            .take(limit.min(100))
            .map(|(index, _)| self.label(index))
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
            sex: &person.sex,
            events: &person.events,
            evidence: self.evidence_details(&person.evidence),
            families,
        })
        .unwrap())
    }

    pub fn layout(
        &self,
        id: &str,
        mode: &str,
        depth: usize,
        collapsed: &str,
    ) -> Result<String, String> {
        let collapsed = serde_json::from_str(collapsed).map_err(|_| "Estado de ramas inválido.")?;
        graph::layout(self, self.lookup(id)?, mode, depth.clamp(1, 64), collapsed)
    }

    pub fn kinship(&self, from: &str, to: &str) -> Result<String, String> {
        Ok(graph::kinship(self, self.lookup(from)?, self.lookup(to)?))
    }
}
