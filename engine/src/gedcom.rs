use crate::{
    Attachment, Event, Evidence, Family, Media, MediaTarget, Person, PortraitCrop, Source, Tree,
};
use std::{borrow::Cow, collections::HashMap};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

const EVENTS: &[&str] = &[
    "BIRT", "DEAT", "BAPM", "CHR", "BURI", "CREM", "OCCU", "RESI", "MARR", "DIV", "ADOP", "EMIG",
    "IMMI", "CENS", "EVEN", "FACT", "EDUC", "RETI", "NATU", "PROB", "WILL", "ENGA",
];

pub(crate) const RICH_PLACES: &str = "\u{1e}PLACES\u{1e}";
pub(crate) const RICH_VALUES: &str = "\u{1e}VALUES\u{1e}";
pub(crate) const RICH_OCCUPATIONS: &str = "\u{1e}OCCUPATIONS\u{1e}";
pub(crate) const RICH_DATES: &str = "\u{1e}DATES\u{1e}";
pub(crate) const RICH_SOURCES: &str = "\u{1e}SOURCES\u{1e}";
pub(crate) const RICH_NICKNAMES: &str = "\u{1e}NICKNAMES\u{1e}";
pub(crate) const RICH_NOTES: &str = "\u{1e}NOTES\u{1e}";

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

fn parse_position(raw: &str) -> Option<PortraitCrop> {
    let nums: Vec<f32> = raw
        .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
        .filter(|part| !part.is_empty())
        .filter_map(|part| part.parse::<f32>().ok())
        .filter(|value| value.is_finite())
        .collect();
    if nums.len() < 4 {
        return None;
    }
    let (x1, y1, x2, y2) = (nums[0], nums[1], nums[2], nums[3]);
    let width = x2 - x1;
    let height = y2 - y1;
    if x1 < 0.0 || y1 < 0.0 || width <= 0.0 || height <= 0.0 {
        return None;
    }
    let normalized = x2 <= 1.0 && y2 <= 1.0;
    Some(PortraitCrop {
        x: x1,
        y: y1,
        width,
        height,
        normalized,
    })
}

fn parse_crop(lines: &[Line<'_>], level: usize) -> Option<PortraitCrop> {
    for (line, children) in sections(lines, level) {
        if line.tag == "CROP" {
            let left = field(children, level + 1, "LEFT")
                .parse::<f32>()
                .ok()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .unwrap_or(0.0);
            let top = field(children, level + 1, "TOP")
                .parse::<f32>()
                .ok()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .unwrap_or(0.0);
            let width = field(children, level + 1, "WIDTH")
                .parse::<f32>()
                .ok()
                .filter(|v| v.is_finite() && *v > 0.0);
            let height = field(children, level + 1, "HEIGHT")
                .parse::<f32>()
                .ok()
                .filter(|v| v.is_finite() && *v > 0.0);
            let (width, height) = match (width, height) {
                (Some(w), Some(h)) => (w, h),
                (Some(w), None) => (w, w),
                (None, Some(h)) => (h, h),
                (None, None) => continue,
            };
            return Some(PortraitCrop {
                x: left,
                y: top,
                width,
                height,
                normalized: false,
            });
        }
        if line.tag == "_POSITION" {
            if let Some(crop) = parse_position(line.value) {
                return Some(crop);
            }
        }
    }
    None
}

fn media(lines: &[Line<'_>], level: usize) -> Vec<Media> {
    let title = field(lines, level, "TITL");
    let shared_crop = parse_crop(lines, level);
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
                crop: parse_crop(children, level + 1).or(shared_crop),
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
            crop: None,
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
    let crop = parse_crop(children, line.level + 1);
    if line.value.starts_with('@') {
        if let Some(existing) = links
            .iter_mut()
            .find(|item| matches!(&item.target, MediaTarget::Reference(id) if id == line.value))
        {
            existing.portrait |= portrait;
            existing.primary |= portrait && primary;
            if existing.crop.is_none() || (portrait && primary && crop.is_some()) {
                existing.crop = crop.or(existing.crop);
            }
        } else {
            links.push(Attachment {
                target: MediaTarget::Reference(line.value.to_owned()),
                portrait,
                primary: portrait && primary,
                crop,
            });
        }
    } else {
        links.extend(
            media(children, line.level + 1)
                .into_iter()
                .map(|item| {
                    let item_crop = crop.or(item.crop);
                    Attachment {
                        target: MediaTarget::Inline(item),
                        portrait,
                        primary: portrait && primary,
                        crop: item_crop,
                    }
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
        kind: if matches!(line.tag, "EVEN" | "FACT") && !kind.is_empty() {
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
                        let given = continued(field(children, 2, "GIVN"), children, 3)
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ");
                        let child_surname = continued(field(children, 2, "SURN"), children, 3)
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ");
                        let slash_surname = raw_name
                            .split_once('/')
                            .and_then(|(_, after)| after.split_once('/'))
                            .map(|(surname, _)| surname)
                            .map(|surname| {
                                surname.split_whitespace().collect::<Vec<_>>().join(" ")
                            })
                            .filter(|surname| !surname.is_empty());
                        if person.surname.is_empty() {
                            if let Some(surname) = slash_surname
                                .as_deref()
                                .filter(|surname| !surname.is_empty())
                                .or_else(|| {
                                    (!child_surname.is_empty()).then_some(child_surname.as_str())
                                })
                            {
                                person.surname = surname.to_owned();
                            }
                        }
                        let raw_display = raw_name.replace('/', " ");
                        let raw_display = raw_display
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ");
                        let has_slash = raw_name.contains('/');
                        let display =
                            if (raw_display.is_empty() || !has_slash)
                                && (!given.is_empty() || !child_surname.is_empty())
                            {
                                let given_part = if given.is_empty() {
                                    raw_display.as_str()
                                } else {
                                    given.as_str()
                                };
                                let surname_part = if child_surname.is_empty() {
                                    slash_surname.as_deref().unwrap_or("")
                                } else {
                                    child_surname.as_str()
                                };
                                match (given_part.is_empty(), surname_part.is_empty()) {
                                    (false, false) => {
                                        format!("{given_part} {surname_part}")
                                    }
                                    (false, true) => given_part.to_owned(),
                                    (true, false) => surname_part.to_owned(),
                                    (true, true) => String::new(),
                                }
                            } else {
                                raw_display
                            };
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
                    "HUSB" | "WIFE" | "PART" => links.unions.push(line.value),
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

#[derive(Clone, Copy)]
enum Decoding {
    Ansel,
    Windows1252,
    Cp437,
}

fn declared_charset(bytes: &[u8]) -> Option<String> {
    let bytes = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    let head = &bytes[..bytes.len().min(8192)];
    for raw in head.split(|&byte| byte == b'\n' || byte == b'\r') {
        if raw.is_empty() {
            continue;
        }
        let line = String::from_utf8_lossy(raw);
        let mut parts = line.split_whitespace();
        let Some(level) = parts.next() else { continue };
        if !level.bytes().all(|byte| byte.is_ascii_digit()) {
            continue;
        }
        let Some(tag) = parts.next() else { continue };
        if tag.eq_ignore_ascii_case("CHAR") {
            if let Some(value) = parts.next() {
                return Some(value.to_ascii_uppercase());
            }
        }
    }
    None
}

fn decode_windows_1252(bytes: &[u8]) -> String {
    const HIGH: [char; 32] = [
        '\u{20ac}', '\u{0081}', '\u{201a}', '\u{0192}', '\u{201e}', '\u{2026}', '\u{2020}',
        '\u{2021}', '\u{02c6}', '\u{2030}', '\u{0160}', '\u{2039}', '\u{0152}', '\u{008d}',
        '\u{017d}', '\u{008f}', '\u{0090}', '\u{2018}', '\u{2019}', '\u{201c}', '\u{201d}',
        '\u{2022}', '\u{2013}', '\u{2014}', '\u{02dc}', '\u{2122}', '\u{0161}', '\u{203a}',
        '\u{0153}', '\u{009d}', '\u{017e}', '\u{0178}',
    ];
    bytes
        .iter()
        .map(|&byte| match byte {
            0x80..=0x9f => HIGH[usize::from(byte - 0x80)],
            _ => char::from(byte),
        })
        .collect()
}

fn decode_cp437(bytes: &[u8]) -> String {
    const HIGH: [char; 128] = [
        '\u{00c7}', '\u{00fc}', '\u{00e9}', '\u{00e2}', '\u{00e4}', '\u{00e0}', '\u{00e5}',
        '\u{00e7}', '\u{00ea}', '\u{00eb}', '\u{00e8}', '\u{00ef}', '\u{00ee}', '\u{00ec}',
        '\u{00c4}', '\u{00c5}', '\u{00c9}', '\u{00e6}', '\u{00c6}', '\u{00f4}', '\u{00f6}',
        '\u{00f2}', '\u{00fb}', '\u{00f9}', '\u{00ff}', '\u{00d6}', '\u{00dc}', '\u{00a2}',
        '\u{00a3}', '\u{00a5}', '\u{20a7}', '\u{0192}', '\u{00e1}', '\u{00ed}', '\u{00f3}',
        '\u{00fa}', '\u{00f1}', '\u{00d1}', '\u{00aa}', '\u{00ba}', '\u{00bf}', '\u{2310}',
        '\u{00ac}', '\u{00bd}', '\u{00bc}', '\u{00a1}', '\u{00ab}', '\u{00bb}', '\u{2591}',
        '\u{2592}', '\u{2593}', '\u{2502}', '\u{2524}', '\u{2561}', '\u{2562}', '\u{2556}',
        '\u{2555}', '\u{2563}', '\u{2551}', '\u{2557}', '\u{255d}', '\u{255c}', '\u{255b}',
        '\u{2510}', '\u{2514}', '\u{2534}', '\u{252c}', '\u{251c}', '\u{2500}', '\u{253c}',
        '\u{255e}', '\u{255f}', '\u{255a}', '\u{2554}', '\u{2569}', '\u{2566}', '\u{2560}',
        '\u{2550}', '\u{256c}', '\u{2567}', '\u{2568}', '\u{2564}', '\u{2565}', '\u{2559}',
        '\u{2558}', '\u{2552}', '\u{2553}', '\u{256b}', '\u{256a}', '\u{2518}', '\u{250c}',
        '\u{2588}', '\u{2584}', '\u{258c}', '\u{2590}', '\u{2580}', '\u{03b1}', '\u{00df}',
        '\u{0393}', '\u{03c0}', '\u{03a3}', '\u{03c3}', '\u{00b5}', '\u{03c4}', '\u{03a6}',
        '\u{0398}', '\u{03a9}', '\u{03b4}', '\u{221e}', '\u{03c6}', '\u{03b5}', '\u{2229}',
        '\u{2261}', '\u{00b1}', '\u{2265}', '\u{2264}', '\u{2320}', '\u{2321}', '\u{00f7}',
        '\u{2248}', '\u{00b0}', '\u{2219}', '\u{00b7}', '\u{221a}', '\u{207f}', '\u{00b2}',
        '\u{25a0}', '\u{00a0}',
    ];
    bytes
        .iter()
        .map(|&byte| match byte {
            0x80..=0xff => HIGH[usize::from(byte - 0x80)],
            _ => char::from(byte),
        })
        .collect()
}

fn ansel_combining(byte: u8) -> Option<char> {
    Some(match byte {
        0xe0 => '\u{0309}',
        0xe1 => '\u{0300}',
        0xe2 => '\u{0301}',
        0xe3 => '\u{0302}',
        0xe4 => '\u{0303}',
        0xe5 => '\u{0304}',
        0xe6 => '\u{0306}',
        0xe7 => '\u{0307}',
        0xe8 => '\u{0308}',
        0xe9 => '\u{030c}',
        0xea => '\u{030a}',
        0xeb => '\u{fe20}',
        0xec => '\u{fe21}',
        0xed => '\u{0315}',
        0xee => '\u{030b}',
        0xef => '\u{0310}',
        0xf0 => '\u{0327}',
        0xf1 => '\u{0328}',
        0xf2 => '\u{0323}',
        0xf3 => '\u{0324}',
        0xf4 => '\u{0325}',
        0xf5 => '\u{0333}',
        0xf6 => '\u{0332}',
        0xf7 => '\u{0326}',
        0xf8 => '\u{031c}',
        0xf9 => '\u{032e}',
        0xfa => '\u{fe22}',
        0xfb => '\u{fe23}',
        0xfc => '\u{0338}',
        0xfe => '\u{0313}',
        _ => return None,
    })
}

fn ansel_character(byte: u8) -> Option<char> {
    Some(match byte {
        0xa0 => '\u{00a0}',
        0xa1 => '\u{0141}',
        0xa2 => '\u{00d8}',
        0xa3 => '\u{0110}',
        0xa4 => '\u{00de}',
        0xa5 => '\u{00c6}',
        0xa6 => '\u{0152}',
        0xa7 => '\u{02b9}',
        0xa8 => '\u{00b7}',
        0xa9 => '\u{266d}',
        0xaa => '\u{00ae}',
        0xab => '\u{00b1}',
        0xac => '\u{01a0}',
        0xad => '\u{01af}',
        0xae => '\u{02bc}',
        0xb0 => '\u{02bb}',
        0xb1 => '\u{0142}',
        0xb2 => '\u{00f8}',
        0xb3 => '\u{0111}',
        0xb4 => '\u{00fe}',
        0xb5 => '\u{00e6}',
        0xb6 => '\u{0153}',
        0xb7 => '\u{02ba}',
        0xb8 => '\u{0131}',
        0xb9 => '\u{00a3}',
        0xba => '\u{00f0}',
        0xbc => '\u{01a1}',
        0xbd => '\u{01b0}',
        0xbe => '\u{25a1}',
        0xbf => '\u{25a0}',
        0xc0 => '\u{00b0}',
        0xc1 => '\u{2113}',
        0xc2 => '\u{2117}',
        0xc3 => '\u{00a9}',
        0xc4 => '\u{266f}',
        0xc5 => '\u{00bf}',
        0xc6 => '\u{00a1}',
        0xc7 => '\u{00df}',
        0xc8 => '\u{20ac}',
        0xcd => '\u{0065}',
        0xce => '\u{006f}',
        0xcf => '\u{00df}',
        _ => return None,
    })
}

fn decode_ansel(bytes: &[u8]) -> String {
    // Combining marks precede their base character in ANSEL; emit base first,
    // then compose with NFC where a precomposed character exists.
    let mut raw = String::with_capacity(bytes.len() + bytes.len() / 4);
    let mut pending: Vec<char> = Vec::new();
    for &byte in bytes {
        if byte == 0x8d || byte == 0x8e {
            raw.extend(pending.drain(..));
            raw.push(if byte == 0x8d { '\u{200d}' } else { '\u{200c}' });
            continue;
        }
        if let Some(mark) = ansel_combining(byte) {
            pending.push(mark);
            continue;
        }
        let base = if byte < 0x80 {
            Some(char::from(byte))
        } else {
            ansel_character(byte)
        };
        if let Some(base) = base {
            raw.push(base);
            raw.extend(pending.drain(..));
        } else {
            raw.extend(pending.drain(..));
            raw.push('\u{fffd}');
        }
    }
    raw.extend(pending);
    raw.nfc().collect()
}

fn decode(bytes: &[u8]) -> Result<(Cow<'_, str>, Vec<String>), String> {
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
            .map(|text| (Cow::Owned(text), Vec::new()))
            .map_err(|_| "Fichero UTF-16 inválido.".into());
    }
    let without_bom = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    if let Ok(text) = std::str::from_utf8(without_bom) {
        return Ok((Cow::Borrowed(text), Vec::new()));
    }
    let declared = declared_charset(bytes);
    let mut warnings = Vec::new();
    let decoding = match declared.as_deref() {
        Some("ANSEL") => Decoding::Ansel,
        Some(
            "ANSI" | "WINDOWS-1252" | "CP1252" | "MS-ANSI" | "WIN-1252" | "1252" | "LATIN1"
            | "LATIN-1" | "ISO-8859-1" | "ISO8859-1" | "ISO_8859-1" | "8859-1" | "LATIN",
        ) => Decoding::Windows1252,
        Some("IBMPC" | "IBM-PC" | "CP437" | "IBM437" | "OEM") => Decoding::Cp437,
        Some("ASCII" | "USASCII" | "US-ASCII" | "ANSI_X3.4-1968") => Decoding::Windows1252,
        Some("UTF-8" | "UTF8") => {
            warnings.push("El archivo no es UTF-8 válido; se interpretó como Windows-1252.".into());
            Decoding::Windows1252
        }
        Some(other) => {
            warnings.push(format!(
                "Codificación GEDCOM no reconocida ({other}); se interpretó como Windows-1252."
            ));
            Decoding::Windows1252
        }
        None => {
            warnings.push(
                "No se declaró la codificación del GEDCOM; se interpretó como Windows-1252."
                    .into(),
            );
            Decoding::Windows1252
        }
    };
    let text = match decoding {
        Decoding::Ansel => decode_ansel(without_bom),
        Decoding::Windows1252 => decode_windows_1252(without_bom),
        Decoding::Cp437 => decode_cp437(without_bom),
    };
    Ok((Cow::Owned(text), warnings))
}

pub(crate) fn parse(bytes: &[u8]) -> Result<Tree, String> {
    let (content, decode_warnings) = decode(bytes)?;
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
    for warning in decode_warnings {
        tree.warn(warning);
    }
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

pub(crate) fn is_occupation_event(event: &Event) -> bool {
    if event.value.trim().is_empty() {
        return false;
    }
    if event.kind.eq_ignore_ascii_case("OCCU")
        || event.kind.eq_ignore_ascii_case("OCCUPATION")
        || event.kind.eq_ignore_ascii_case("PROFESSION")
        || event.kind.eq_ignore_ascii_case("PROFESIÓN")
        || event.kind.eq_ignore_ascii_case("PROFESION")
        || event.kind.eq_ignore_ascii_case("OCUPACIÓN")
        || event.kind.eq_ignore_ascii_case("OCUPACION")
        || event.kind.eq_ignore_ascii_case("OFICIO")
    {
        return true;
    }
    event.kind == "FACT"
        && event
            .value
            .chars()
            .any(|character| character.is_alphabetic())
}

fn push_event_search(
    event: &Event,
    places: &mut String,
    values: &mut String,
    occupations: &mut String,
    dates: &mut String,
    include_occupation: bool,
) {
    push_normalized(places, &event.place);
    push_normalized(values, &event.value);
    if include_occupation && is_occupation_event(event) {
        push_normalized(occupations, &event.value);
    }
    push_normalized(dates, &event.date);
}

fn push_note_search(notes: &mut String, tree_notes: &HashMap<String, String>, note: &str) {
    let resolved = tree_notes.get(note).map_or(note, String::as_str);
    push_normalized(notes, resolved);
}

fn build_rich_search(tree: &mut Tree) {
    let families = &tree.families;
    let sources = &tree.sources;
    let tree_notes = &tree.notes;
    for person in &mut tree.people {
        let mut places = String::new();
        let mut values = String::new();
        let mut occupations = String::new();
        let mut dates = String::new();
        let mut source_titles = String::new();
        let mut nicknames = String::new();
        let mut notes = String::new();
        for nick in &person.nicknames {
            push_normalized(&mut nicknames, nick);
        }
        for event in &person.events {
            push_event_search(
                event,
                &mut places,
                &mut values,
                &mut occupations,
                &mut dates,
                true,
            );
        }
        for id in &person.evidence.source_ids {
            if let Some(src) = sources.get(id) {
                push_normalized(&mut source_titles, &src.title);
            }
        }
        for note in &person.evidence.notes {
            push_note_search(&mut notes, tree_notes, note);
        }
        for &f in &person.unions {
            let fam = &families[f];
            for event in &fam.events {
                push_event_search(
                    event,
                    &mut places,
                    &mut values,
                    &mut occupations,
                    &mut dates,
                    false,
                );
            }
            for id in &fam.evidence.source_ids {
                if let Some(src) = sources.get(id) {
                    push_normalized(&mut source_titles, &src.title);
                }
            }
            for note in &fam.evidence.notes {
                push_note_search(&mut notes, tree_notes, note);
            }
        }
        let mut buf = String::with_capacity(
            places.len()
                + values.len()
                + occupations.len()
                + dates.len()
                + source_titles.len()
                + nicknames.len()
                + notes.len()
                + 160,
        );
        buf.push_str(RICH_PLACES);
        buf.push_str(&places);
        buf.push_str(RICH_VALUES);
        buf.push_str(&values);
        buf.push_str(RICH_OCCUPATIONS);
        buf.push_str(&occupations);
        buf.push_str(RICH_DATES);
        buf.push_str(&dates);
        buf.push_str(RICH_SOURCES);
        buf.push_str(&source_titles);
        buf.push_str(RICH_NICKNAMES);
        buf.push_str(&nicknames);
        buf.push_str(RICH_NOTES);
        buf.push_str(&notes);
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
