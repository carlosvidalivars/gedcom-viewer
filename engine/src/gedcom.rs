use crate::{Attachment, Event, Evidence, Family, Media, MediaTarget, Person, Source, Tree};
use std::{borrow::Cow, collections::HashMap};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

const EVENTS: &[&str] = &[
    "BIRT", "DEAT", "BAPM", "CHR", "BURI", "CREM", "OCCU", "RESI", "MARR", "DIV", "ADOP", "EMIG",
    "IMMI", "CENS", "EVEN", "EDUC", "RETI", "NATU", "PROB", "WILL", "ENGA",
];

#[derive(Clone, Copy)]
struct Line<'a> {
    level: usize,
    tag: &'a str,
    value: &'a str,
}

fn line(input: &str) -> Option<Line<'_>> {
    let (level, tail) = input.trim().split_once(char::is_whitespace)?;
    let tail = tail.trim_start();
    let (tag, value) = tail.split_once(char::is_whitespace).unwrap_or((tail, ""));
    (!tag.is_empty()).then_some(Line {
        level: level.parse().ok()?,
        tag,
        value: value.trim_start(),
    })
}

fn field<'a>(lines: &[Line<'a>], level: usize, tag: &str) -> &'a str {
    lines
        .iter()
        .find(|line| line.level == level && line.tag == tag)
        .map_or("", |line| line.value)
}

fn continued(first: &str, lines: &[Line<'_>], level: usize) -> String {
    let mut text = first.to_owned();
    for line in lines.iter().filter(|line| line.level == level) {
        match line.tag {
            "CONT" => {
                text.push('\n');
                text.push_str(line.value);
            }
            "CONC" => text.push_str(line.value),
            _ => {}
        }
    }
    text
}

fn sections<'a, 'b>(
    mut lines: &'b [Line<'a>],
    level: usize,
) -> impl Iterator<Item = (Line<'a>, &'b [Line<'a>])> {
    std::iter::from_fn(move || {
        let start = lines.iter().position(|line| line.level == level)?;
        let end = lines[start + 1..]
            .iter()
            .position(|line| line.level <= level)
            .map_or(lines.len(), |offset| start + 1 + offset);
        let section = (lines[start], &lines[start + 1..end]);
        lines = &lines[end..];
        Some(section)
    })
}

fn media(lines: &[Line<'_>], level: usize) -> Vec<Media> {
    let title = field(lines, level, "TITL");
    sections(lines, level)
        .filter(|(line, _)| line.tag == "FILE" && !line.value.is_empty())
        .map(|(line, children)| {
            let nested_title = field(children, level + 1, "TITL");
            Media {
                path: continued(line.value, children, level + 1),
                title: if nested_title.is_empty() {
                    title
                } else {
                    nested_title
                }
                .to_owned(),
            }
        })
        .collect()
}

fn note_document(value: &str) -> Option<(&str, &str)> {
    for (dot, _) in value.match_indices('.') {
        let extension = &value[dot + 1..];
        let end = extension
            .find(|c: char| !c.is_ascii_alphanumeric())
            .unwrap_or(extension.len());
        if !matches!(
            extension[..end].to_ascii_lowercase().as_str(),
            "pdf" | "jpg" | "jpeg" | "png" | "webp" | "avif" | "gif" | "xlsx" | "md"
        ) {
            continue;
        }
        let (path, rest) = value.split_at(dot + 1 + end);
        let sentence_end = rest
            .strip_prefix('.')
            .is_some_and(|tail| tail.is_empty() || tail.starts_with(char::is_whitespace));
        if !(rest.is_empty()
            || rest.starts_with(';')
            || rest.starts_with(char::is_whitespace)
            || sentence_end)
        {
            continue;
        }
        if path.contains([':', '\\']) || path.split('/').any(|part| matches!(part, "" | "." | ".."))
        {
            return None;
        }
        return Some((path, rest));
    }
    None
}

fn add_source_document(media: &mut Vec<Media>, path: &str) {
    if !media.iter().any(|item| item.path == path) {
        media.push(Media {
            path: path.to_owned(),
            title: String::new(),
        });
    }
}

fn source_text_references(text: &str, source: &mut Source) {
    for word in text.split_whitespace() {
        let value =
            word.trim_matches(['(', ')', '[', ']', '<', '>', '"', '\'', '`', '.', ',', ';']);
        if value.starts_with("https://") {
            push_unique(&mut source.links, value.to_owned());
        } else if value.starts_with("docs/investigaciones/")
            && value
                .rsplit_once('.')
                .is_some_and(|(_, ext)| matches!(ext, "md" | "json" | "xml"))
            && !value.contains([':', '\\'])
            && !value.split('/').any(|part| matches!(part, "" | "." | ".."))
        {
            add_source_document(&mut source.note_media, value);
        }
    }
}

fn source_note_documents(note: &str, media: &mut Vec<Media>) {
    for (start, _) in note.match_indices("Documento") {
        let marker = &note[start + "Documento".len()..];
        let Some(paths) = marker
            .strip_prefix(" local:")
            .or_else(|| marker.strip_prefix("s locales:"))
        else {
            continue;
        };
        let mut value = paths.trim_start().lines().next().unwrap_or_default();
        while let Some((path, rest)) = note_document(value) {
            add_source_document(media, path);
            let rest = rest.trim_start();
            let Some(next) = rest.strip_prefix(';').or_else(|| rest.strip_prefix("y ")) else {
                break;
            };
            value = next.trim_start();
        }
    }
}

fn push_unique<T: PartialEq>(values: &mut Vec<T>, value: T) {
    if !values.contains(&value) {
        values.push(value);
    }
}

fn nickname(first: &str, children: &[Line<'_>], level: usize, names: &mut Vec<String>) {
    let value = continued(first, children, level)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if !value.is_empty() {
        push_unique(names, value);
    }
}

fn attachment(line: Line<'_>, children: &[Line<'_>], links: &mut Vec<Attachment>, portrait: bool) {
    let primary = field(children, line.level + 1, "_PRIM").eq_ignore_ascii_case("Y");
    if line.value.starts_with('@') {
        if let Some(existing) = links
            .iter_mut()
            .find(|item| matches!(&item.target, MediaTarget::Reference(id) if id == line.value))
        {
            existing.portrait |= portrait;
            existing.primary |= portrait && primary;
        } else {
            links.push(Attachment {
                target: MediaTarget::Reference(line.value.to_owned()),
                portrait,
                primary: portrait && primary,
            });
        }
    } else {
        links.extend(
            media(children, line.level + 1)
                .into_iter()
                .map(|item| Attachment {
                    target: MediaTarget::Inline(item),
                    portrait,
                    primary: portrait && primary,
                }),
        );
    }
}

fn coordinate(raw: &str, positive: char, negative: char, max: f64) -> Option<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let first = trimmed.chars().next()?;
    let (sign, rest) = if first.eq_ignore_ascii_case(&positive) {
        (1.0, trimmed[first.len_utf8()..].trim())
    } else if first.eq_ignore_ascii_case(&negative) {
        (-1.0, trimmed[first.len_utf8()..].trim())
    } else {
        (1.0, trimmed)
    };
    let value: f64 = rest.parse().ok()?;
    let result = sign * value;
    (result.is_finite() && result.abs() <= max).then_some(result)
}

fn place_coords(children: &[Line<'_>]) -> (String, Option<f64>, Option<f64>) {
    for (line, nested) in sections(children, 2) {
        if line.tag != "PLAC" {
            continue;
        }
        let mut lat = None;
        let mut lng = None;
        for (sub, map_children) in sections(nested, 3) {
            if sub.tag == "MAP" {
                lat = coordinate(field(map_children, 4, "LATI"), 'N', 'S', 90.0);
                lng = coordinate(field(map_children, 4, "LONG"), 'E', 'W', 180.0);
                if lat.is_some() && lng.is_some() {
                    break;
                }
            }
        }
        let (lat, lng) = match (lat, lng) {
            (Some(la), Some(lo)) => (Some(la), Some(lo)),
            _ => (None, None),
        };
        return (line.value.to_owned(), lat, lng);
    }
    (String::new(), None, None)
}

fn event(line: Line<'_>, children: &[Line<'_>]) -> Event {
    let kind = field(children, 2, "TYPE");
    let (place, lat, lng) = place_coords(children);
    Event {
        kind: if line.tag == "EVEN" && !kind.is_empty() {
            kind
        } else {
            line.tag
        }
        .to_owned(),
        date: field(children, 2, "DATE").to_owned(),
        place,
        value: if line.value == "Y" {
            String::new()
        } else {
            continued(line.value, children, 2)
        },
        lat,
        lng,
    }
}

fn evidence(line: Line<'_>, children: &[Line<'_>], target: &mut Evidence) {
    match line.tag {
        "NOTE" | "_NOTE" | "SNOTE" => {
            let note = continued(line.value, children, line.level + 1);
            if !note.is_empty() {
                push_unique(&mut target.notes, note);
            }
            for (detail, nested) in sections(children, line.level + 1) {
                if detail.tag == "SOUR" {
                    evidence(detail, nested, target);
                }
            }
        }
        "SOUR" if !line.value.is_empty() => {
            push_unique(&mut target.source_ids, line.value.to_owned());
            if let Ok(quay) = field(children, line.level + 1, "QUAY").parse::<u8>() {
                target.max_quay = Some(target.max_quay.map_or(quay, |current| current.max(quay)));
            }
        }
        "OBJE" => attachment(line, children, &mut target.media, false),
        _ => {}
    }
}

fn event_evidence(
    line: Line<'_>,
    children: &[Line<'_>],
    events: &mut Vec<Event>,
    target: &mut Evidence,
) {
    events.push(event(line, children));
    for (detail, nested) in sections(children, 2) {
        evidence(detail, nested, target);
    }
}

pub(crate) fn normalize(value: &str) -> String {
    if value.is_ascii() {
        return value.to_ascii_lowercase();
    }
    let mut out = String::with_capacity(value.len());
    for c in value.nfd() {
        if !is_combining_mark(c) {
            out.extend(c.to_lowercase());
        }
    }
    out
}

fn push_normalized(out: &mut String, value: &str) {
    if value.is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push(' ');
    }
    if value.is_ascii() {
        out.extend(value.bytes().map(|b| (b as char).to_ascii_lowercase()));
    } else {
        for c in value.nfd() {
            if !is_combining_mark(c) {
                out.extend(c.to_lowercase());
            }
        }
    }
}

#[derive(Default)]
struct Links<'a> {
    parents: Vec<&'a str>,
    uncertain_parents: Vec<&'a str>,
    unions: Vec<&'a str>,
}

fn record<'a>(
    tree: &mut Tree,
    records: &[Line<'a>],
    people_links: &mut Vec<Links<'a>>,
    family_links: &mut Vec<Links<'a>>,
) {
    let Some((header, lines)) = records.split_first() else {
        return;
    };
    let (id, kind) = (header.tag, header.value);
    if !id.starts_with('@') || !id.ends_with('@') {
        return;
    }

    match kind {
        "INDI" => {
            if tree.person_index.contains_key(id) {
                tree.warn(format!("Identificador de persona duplicado: {id}."));
                return;
            }
            let mut person = Person {
                id: id.into(),
                ..Default::default()
            };
            let mut links = Links::default();
            for (line, children) in sections(lines, 1) {
                match line.tag {
                    "NAME" => {
                        let raw_name = continued(line.value, children, 2);
                        if person.surname.is_empty() {
                            if let Some((_, after)) = raw_name.split_once('/') {
                                if let Some((sur, _)) = after.split_once('/') {
                                    let cleaned =
                                        sur.split_whitespace().collect::<Vec<_>>().join(" ");
                                    if !cleaned.is_empty() {
                                        person.surname = cleaned;
                                    }
                                }
                            }
                        }
                        let display = raw_name.replace('/', " ");
                        let display = display.split_whitespace().collect::<Vec<_>>().join(" ");
                        if person.name.is_empty() {
                            person.name.clone_from(&display);
                        } else if !display.is_empty() && display != person.name {
                            push_unique(&mut person.alternate_names, display);
                        }
                        for (detail, nested) in sections(children, 2) {
                            if detail.tag == "NICK" {
                                nickname(detail.value, nested, 3, &mut person.nicknames);
                            } else {
                                evidence(detail, nested, &mut person.evidence);
                            }
                        }
                    }
                    "NICK" => nickname(line.value, children, 2, &mut person.nicknames),
                    "SEX" => person.sex = line.value.to_owned(),
                    "FAMC" => {
                        links.parents.push(line.value);
                        let stat = field(children, 2, "STAT");
                        let mut famc_evidence = Evidence::default();
                        for (detail, nested) in sections(children, 2) {
                            if detail.tag == "SOUR" {
                                evidence(detail, nested, &mut famc_evidence);
                            }
                        }
                        if stat.eq_ignore_ascii_case("challenged")
                            || stat.eq_ignore_ascii_case("disproven")
                            || Tree::is_uncertain(&famc_evidence)
                        {
                            push_unique(&mut links.uncertain_parents, line.value);
                        }
                    }
                    "FAMS" => links.unions.push(line.value),
                    "OBJE" => attachment(line, children, &mut person.evidence.media, true),
                    tag if EVENTS.contains(&tag) => {
                        event_evidence(line, children, &mut person.events, &mut person.evidence);
                    }
                    _ => evidence(line, children, &mut person.evidence),
                }
            }
            if person.name.is_empty() {
                person.name = "Nombre desconocido".into();
            }
            let mut search = String::with_capacity(id.len() + person.name.len() + 2);
            push_normalized(&mut search, id);
            push_normalized(&mut search, &person.name);
            for alt in &person.alternate_names {
                push_normalized(&mut search, alt);
            }
            for nick in &person.nicknames {
                push_normalized(&mut search, nick);
            }
            person.search = search;
            tree.person_index.insert(id.into(), tree.people.len());
            tree.people.push(person);
            people_links.push(links);
        }
        "FAM" => {
            let mut family = Family {
                id: id.into(),
                ..Default::default()
            };
            let mut links = Links::default();
            for (line, children) in sections(lines, 1) {
                match line.tag {
                    "HUSB" | "WIFE" => links.unions.push(line.value),
                    "CHIL" => links.parents.push(line.value),
                    tag if EVENTS.contains(&tag) => {
                        event_evidence(line, children, &mut family.events, &mut family.evidence);
                    }
                    _ => evidence(line, children, &mut family.evidence),
                }
            }
            tree.families.push(family);
            family_links.push(links);
        }
        "SOUR" => {
            let mut source = Source::default();
            for (line, children) in sections(lines, 1) {
                match line.tag {
                    "TITL" => source.title = continued(line.value, children, 2),
                    "OBJE" => attachment(line, children, &mut source.media, false),
                    "WWW" => {
                        let url = continued(line.value, children, 2);
                        if url.starts_with("https://") {
                            push_unique(&mut source.links, url);
                        }
                    }
                    "NOTE" | "TEXT" | "PUBL" => {
                        let text = continued(line.value, children, 2);
                        source_note_documents(&text, &mut source.note_media);
                        source_text_references(&text, &mut source);
                    }
                    _ => {}
                }
            }
            if source.title.is_empty() {
                source.title = id.into();
            }
            tree.sources.insert(id.into(), source);
        }
        "OBJE" => {
            tree.media.insert(id.into(), media(lines, 1));
        }
        "NOTE" | "SNOTE" => {
            tree.notes.insert(id.into(), continued("", lines, 1));
        }
        kind if kind.starts_with("NOTE ") || kind.starts_with("SNOTE ") => {
            let (_, value) = kind.split_once(char::is_whitespace).unwrap();
            tree.notes
                .insert(id.into(), continued(value.trim_start(), lines, 1));
        }
        _ => {}
    }
}

fn decode(bytes: &[u8]) -> Result<Cow<'_, str>, String> {
    if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        let little = bytes[0] == 0xff;
        let (units, remainder) = bytes[2..].as_chunks::<2>();
        if !remainder.is_empty() {
            return Err("Fichero UTF-16 incompleto.".into());
        }
        let units: Vec<_> = units
            .iter()
            .map(|&unit| {
                if little {
                    u16::from_le_bytes(unit)
                } else {
                    u16::from_be_bytes(unit)
                }
            })
            .collect();
        return String::from_utf16(&units)
            .map(Cow::Owned)
            .map_err(|_| "Fichero UTF-16 inválido.".into());
    }
    std::str::from_utf8(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes))
        .map(Cow::Borrowed)
        .map_err(|_| "Codificación no admitida. Exporta el GEDCOM como UTF-8.".into())
}

pub(crate) fn parse(bytes: &[u8]) -> Result<Tree, String> {
    let content = decode(bytes)?;
    if content.trim().is_empty() {
        return Err("El archivo está vacío.".into());
    }
    let est_people = (content.len() / 220).min(100_000);
    let mut tree = Tree {
        people: Vec::with_capacity(est_people),
        families: Vec::with_capacity(est_people / 2),
        person_index: HashMap::with_capacity(est_people),
        ..Default::default()
    };
    let mut people_links = Vec::with_capacity(est_people);
    let mut family_links = Vec::with_capacity(est_people / 2);
    let mut records = Vec::with_capacity(32);
    let mut header = false;
    let mut trailer = false;
    let mut previous_level = 0_usize;
    for (index, raw) in content
        .split_terminator('\n')
        .flat_map(|line| line.trim_end_matches('\r').split('\r'))
        .enumerate()
    {
        if raw.trim().is_empty() {
            continue;
        }
        let Some(line) = line(raw) else {
            tree.warn(format!("Línea {} con formato GEDCOM inválido.", index + 1));
            continue;
        };
        if line.level > previous_level.saturating_add(1) {
            tree.warn(format!("La línea {} salta un nivel GEDCOM.", index + 1));
        }
        previous_level = line.level;
        if line.level == 0 {
            header |= line.tag == "HEAD";
            trailer |= line.tag == "TRLR";
            record(&mut tree, &records, &mut people_links, &mut family_links);
            records.clear();
        }
        records.push(line);
    }
    record(&mut tree, &records, &mut people_links, &mut family_links);
    if !header || tree.people.is_empty() {
        return Err("El archivo no contiene una cabecera GEDCOM y registros INDI válidos.".into());
    }
    if !trailer {
        tree.warn("Falta el final de archivo TRLR.".into());
    }

    let mut family_index = HashMap::with_capacity(tree.families.len());
    let parsed_families = std::mem::take(&mut tree.families);
    tree.families.reserve(parsed_families.len());
    for (family, links) in parsed_families.into_iter().zip(family_links) {
        let i = tree.families.len();
        if family_index.contains_key(&family.id) {
            let dup = family.id;
            tree.warn(format!("Identificador de familia duplicado: {dup}."));
            continue;
        }
        family_index.insert(family.id.clone(), i);
        tree.families.push(family);
        for (ids, adult) in [(links.unions, true), (links.parents, false)] {
            for id in ids {
                if let Some(&p) = tree.person_index.get(id) {
                    link(&mut tree, i, p, adult);
                } else {
                    let family_id = tree.families[i].id.clone();
                    tree.warn(format!(
                        "{family_id} hace referencia a una persona desconocida: {id}."
                    ));
                }
            }
        }
    }
    for (p, links) in people_links.into_iter().enumerate() {
        for (ids, adult) in [(links.unions, true), (links.parents, false)] {
            for id in ids {
                if let Some(&f) = family_index.get(id) {
                    link(&mut tree, f, p, adult);
                } else {
                    let person_id = tree.people[p].id.clone();
                    tree.warn(format!(
                        "{person_id} hace referencia a una familia desconocida: {id}."
                    ));
                }
            }
        }
        for id in links.uncertain_parents {
            if let Some(&f) = family_index.get(id) {
                push_unique(&mut tree.people[p].uncertain_parents, f);
            }
        }
    }
    for i in 0..tree.families.len() {
        if tree.families[i].adults.is_empty() {
            tree.warn(format!(
                "{} carece de progenitores o parejas identificados.",
                tree.families[i].id
            ));
        }
    }
    build_rich_search(&mut tree);
    Ok(tree)
}

fn build_rich_search(tree: &mut Tree) {
    let families = &tree.families;
    let sources = &tree.sources;
    for person in &mut tree.people {
        let mut buf = String::new();
        for event in &person.events {
            push_normalized(&mut buf, &event.place);
            push_normalized(&mut buf, &event.date);
            push_normalized(&mut buf, &event.value);
        }
        for id in &person.evidence.source_ids {
            if let Some(src) = sources.get(id) {
                push_normalized(&mut buf, &src.title);
            }
        }
        for &f in &person.unions {
            let fam = &families[f];
            for event in &fam.events {
                push_normalized(&mut buf, &event.place);
                push_normalized(&mut buf, &event.date);
                push_normalized(&mut buf, &event.value);
            }
            for id in &fam.evidence.source_ids {
                if let Some(src) = sources.get(id) {
                    push_normalized(&mut buf, &src.title);
                }
            }
        }
        person.rich_search = buf;
    }
}

fn link(tree: &mut Tree, f: usize, p: usize, adult: bool) {
    let family = &mut tree.families[f];
    let person = &mut tree.people[p];
    if adult {
        if family.adults.contains(&p) {
            return;
        }
        family.adults.push(p);
        person.unions.push(f);
    } else {
        if family.children.contains(&p) {
            return;
        }
        family.children.push(p);
        person.parents.push(f);
    }
}
