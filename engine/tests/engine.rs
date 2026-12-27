use linaje_engine::Tree;
use serde_json::{Value, from_str};

const DEMO: &[u8] = include_bytes!("../../public/demo.ged");

fn json(value: &str) -> Value {
    from_str(value).unwrap()
}

fn ids(value: &Value) -> Vec<&str> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["id"].as_str().unwrap())
        .collect()
}

#[test]
fn opens_local_documents_named_in_source_notes() {
    let input = r#"0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Alonso /de Requena/
1 SOUR @S1@
1 SOUR @S2@
1 SOUR @S3@
1 SOUR @S4@
0 @S1@ SOUR
1 TITL Matrimonio de Juan Martí y Ursola de Requena (Caudete, 7 MAY 1612)
1 NOTE Referencia de la partida.
2 CONT Documento local: certificados-matrimonio/matrimonio-juan_marti-ursola_de_requena-1612.jpg.
1 WWW https://www.example.org/partida
0 @S2@ SOUR
1 TITL Copias de la partida
1 NOTE Documentos locales:
2 CONT sumarios/Copia (Sig. 10).pdf y sumarios/segunda.jpg.pdf; sumarios/tercera.JPG. Consultadas.
2 CONT Documento local: sumarios/tercera.JPG.
0 @S3@ SOUR
1 TITL Adjunto explícito
1 NOTE Documento local: sumarios/copia-antigua.pdf.
1 OBJE @M1@
0 @M1@ OBJE
1 FILE sumarios/copia-adjunta.pdf
0 @S4@ SOUR
1 TITL Referencia sin archivo local
1 NOTE Documento local: ../../fuera.pdf.
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).unwrap();
    let details = json(&tree.details("@I1@").unwrap());
    let paths = |index: usize| {
        details["sources"][index]["media"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["path"].as_str().unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        paths(0),
        ["certificados-matrimonio/matrimonio-juan_marti-ursola_de_requena-1612.jpg"]
    );
    assert_eq!(
        paths(1),
        [
            "sumarios/Copia (Sig. 10).pdf",
            "sumarios/segunda.jpg.pdf",
            "sumarios/tercera.JPG",
        ]
    );
    assert_eq!(paths(2), ["sumarios/copia-adjunta.pdf"]);
    assert!(paths(3).is_empty());
}

#[test]
fn finds_links_and_research_files_in_sources() {
    let input = r#"0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Person /Example/
1 SOUR @S1@
1 SOUR @S2@
0 @S1@ SOUR
1 TITL Index
1 WWW https://example.org/index?q=2
1 WWW javascript:alert(1)
1 NOTE Copia textual local: docs/investigaciones/indice.md.
2 CONT Transcripción en (docs/investigaciones/indice.md).
2 CONT Catálogo: https://example.org/catalogo. Índice: https://example.org/index?q=2
2 CONT Ver docs/investigaciones/../../secreto.md.
0 @S2@ SOUR
1 TITL Online only
1 WWW https://example.org/online
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).unwrap();
    let details = json(&tree.details("@I1@").unwrap());
    let sources = &details["sources"];
    assert_eq!(
        sources[0]["links"],
        serde_json::json!([
            "https://example.org/index?q=2",
            "https://example.org/catalogo"
        ])
    );
    assert_eq!(
        sources[0]["media"],
        serde_json::json!([{"path": "docs/investigaciones/indice.md", "title": ""}])
    );
    assert_eq!(
        sources[1]["links"],
        serde_json::json!(["https://example.org/online"])
    );
    assert_eq!(sources[1]["media"], serde_json::json!([]));
}

#[test]
fn preserves_events_and_resolves_individual_and_family_evidence() {
    let input = r#"0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I-R1@ INDI
1 NAME Èlia /García/
1 NAME Èlia /Vidal/
1 BIRT
2 DATE BET 1902 AND 1904
2 PLAC Altea, España
2 SOUR @S1@
1 DEAT
2 DATE BEF 1980
2 PLAC Dénia, España
1 OCCU Bibliotecaria
2 CONT Investigadora
1 FAMC @F1@
1 NOTE @N1@
0 @I-2@ INDI
1 NAME Àngel /García/
0 @N1@ NOTE Primera línea
1 CONT Segunda línea
1 CONC .
0 @S1@ SOUR
1 TITL Libro parroquial
1 OBJE @O1@
0 @O1@ OBJE
1 FILE certificados-nacimiento/fuente.pdf
2 TITL Documento original
0 @F1@ FAM
1 HUSB @I-2@
1 MARR
2 DATE 1900
2 SOUR @S1@
1 NOTE Una nota de la familia
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    assert_eq!(ids(&json(&tree.search("elia vidal", 10))), ["@I-R1@"]);
    assert_eq!(ids(&json(&tree.search("@I-2@", 10))), ["@I-2@"]);
    let details = json(&tree.details("@I-R1@").unwrap());
    assert_eq!(details["events"][0]["date"], "BET 1902 AND 1904");
    assert_eq!(details["events"][0]["place"], "Altea, España");
    assert_eq!(details["notes"][0], "Primera línea\nSegunda línea.");
    assert_eq!(
        details["sources"][0]["media"][0]["path"],
        "certificados-nacimiento/fuente.pdf"
    );
    assert_eq!(ids(&details["families"][0]["adults"]), ["@I-2@"]);
    assert_eq!(details["families"][0]["notes"][0], "Una nota de la familia");
    assert_eq!(
        details["families"][0]["sources"][0]["media"][0]["title"],
        "Documento original"
    );
    let layout = json(&tree.layout("@I-R1@", "relatives", 2, "{}", true).unwrap());
    let person = &layout["nodes"][0];
    assert_eq!(person["birth"], "BET 1902 AND 1904");
    assert_eq!(person["birthPlace"], "Altea, España");
    assert_eq!(person["death"], "BEF 1980");
    assert_eq!(person["deathPlace"], "Dénia, España");
    assert_eq!(person["occupation"], "Bibliotecaria\nInvestigadora");
    assert_eq!(json(&tree.stats())["warningCount"], 0);
}

#[test]
fn preserves_structured_nicknames_in_every_person_projection_and_search() {
    let input = r#"0 HEAD
0 @I1@ INDI
1 NAME Manuel /Serra Latorre/
2 NICK El Cacho
2 NICK El Cacho
2 NICK
1 NAME Manuel /Serra/
2 NICK Càtxo
3 CONT de Benissa
1 NICK Manolo
1 NOTE Conocido como un mote escrito solo en una nota.
0 @I2@ INDI
1 NAME María /Sarrió/
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    let expected = json(r#"["El Cacho","Càtxo de Benissa","Manolo"]"#);
    for query in ["cacho", "catxo", "MANOLO", "manuel serra"] {
        let results = json(&tree.search(query, 10));
        assert_eq!(ids(&results), ["@I1@"]);
        assert_eq!(results[0]["name"], "Manuel Serra Latorre");
        assert_eq!(results[0]["nicknames"], expected);
    }
    assert!(ids(&json(&tree.search("escrito solo", 10))).is_empty());
    let details = json(&tree.details("@I1@").unwrap());
    assert_eq!(details["name"], "Manuel Serra Latorre");
    assert_eq!(details["nicknames"], expected);
    let spouse = json(&tree.details("@I2@").unwrap());
    assert!(spouse.get("nicknames").is_none());
    assert_eq!(spouse["families"][0]["adults"][0]["nicknames"], expected);
    let layout = json(&tree.layout("@I1@", "relatives", 0, "{}", false).unwrap());
    assert_eq!(layout["nodes"][0]["nicknames"], expected);
    assert!(layout["nodes"][1].get("nicknames").is_none());
    let path = json(&tree.kinship("@I2@", "@I1@").unwrap());
    assert_eq!(path[1]["nicknames"], expected);
}

#[test]
fn preserves_secondary_names_without_inferring_missing_surnames() {
    let input = r#"0 HEAD
0 @I1@ INDI
1 NAME Maximina /Cerdà Bernabé/
1 NAME Máxima //
2 GIVN Máxima
1 NAME   Máxima   //
1 NAME Maximina /Cerdà Bernabé/
1 NAME //
1 NAME Maximina /Cerdá Bernabé/
2 NICK Mina
0 @I2@ INDI
1 NAME Antonio /Vidal/
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I1@
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    let expected = json(r#"["Máxima","Maximina Cerdá Bernabé"]"#);
    let details = json(&tree.details("@I1@").unwrap());
    assert_eq!(details["name"], "Maximina Cerdà Bernabé");
    assert_eq!(details["alternateNames"], expected);
    assert_eq!(details["nicknames"], json(r#"["Mina"]"#));
    let other = json(&tree.details("@I2@").unwrap());
    assert!(other.get("alternateNames").is_none());
    assert_eq!(
        other["families"][0]["adults"][0]["alternateNames"],
        expected
    );
    for query in ["maxima", "MAXIMINA cerda", "mina"] {
        let result = json(&tree.search(query, 10));
        assert_eq!(ids(&result), ["@I1@"]);
        assert_eq!(result[0]["alternateNames"], expected);
    }
    let layout = json(&tree.layout("@I1@", "relatives", 0, "{}", false).unwrap());
    assert_eq!(layout["nodes"][0]["alternateNames"], expected);
    assert!(layout["nodes"][1].get("alternateNames").is_none());
    let kinship = json(&tree.kinship("@I2@", "@I1@").unwrap());
    assert_eq!(kinship[1]["alternateNames"], expected);
}

#[test]
fn handles_bad_references_duplicates_and_utf16() {
    assert!(Tree::parse(b"").is_err());
    assert!(Tree::parse(b"0 NOTGEDCOM\n0 @I1@ INDI\n0 TRLR").is_err());
    let input = "0 HEAD\r\n0 @I1@ INDI\r\n1 NAME persona\r\n1 FAMC @F-unknown@\r\n0 @F1@ FAM\r\n1 CHIL @I-missing@\r\n0 @F1@ FAM\r\n1 CHIL @I1@\r\n0 TRLR";
    let mut bytes = vec![0xff, 0xfe];
    bytes.extend(input.encode_utf16().flat_map(u16::to_le_bytes));
    let tree = Tree::parse(&bytes).ok().unwrap();
    let stats = json(&tree.stats());
    assert_eq!(stats["warningCount"], 4);
    assert_eq!(stats["families"], 1);
    assert!(tree.details("@I-missing@").is_err());
}

#[test]
fn lays_out_ancestors_descendants_and_multiple_unions() {
    let tree = Tree::parse(DEMO).ok().unwrap();
    let get = |id, mode, depth, flags| json(&tree.layout(id, mode, depth, flags, true).unwrap());
    let ancestors = get("@I1@", "ancestors", 2, "{}");
    assert_eq!(ancestors["nodes"].as_array().unwrap().len(), 9);
    assert!(
        ancestors["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|node| node["generation"].as_i64().unwrap() <= 0)
    );
    let descendants = get("@I2@", "descendants", 2, "{}");
    let unions = descendants["unions"].as_array().unwrap();
    assert_eq!(unions.len(), 3);
    assert!(
        unions
            .iter()
            .any(|f| f["id"] == "@F6@" && f["adults"].as_array().unwrap().len() == 2)
    );
    let collapsed = get("@I1@", "relatives", 2, r#"{"@I1@":{"up":["@F1@"]}}"#);
    assert!(!ids(&collapsed["nodes"]).contains(&"@I3@"));
    let from_elena = get("@I1@", "descendants", 64, "{}");
    assert!(ids(&from_elena["nodes"]).contains(&"@I2@"));
    assert!(!ids(&from_elena["nodes"]).contains(&"@I15@"));
    let all = get("@I1@", "relatives", 64, "{}");
    assert_eq!(ids(&all["nodes"]).len(), 14);
    assert!(!ids(&all["nodes"]).contains(&"@I15@"));
    let ancestor = all["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|node| node["id"] == "@I4@")
        .unwrap();
    assert_eq!(ancestor["canDown"], false);

    let parent = json(&tree.kinship("@I1@", "@I3@").unwrap());
    assert_eq!(parent[1]["relation"], "Progenitor/a");
    let partner = json(&tree.kinship("@I1@", "@I2@").unwrap());
    assert_eq!(partner[1]["relation"], "Pareja");
    let sibling = json(&tree.kinship("@I1@", "@I5@").unwrap());
    assert_eq!(sibling[1]["relation"], "Hermano/a");
}

#[test]
fn layout_and_kinship_terminate_on_cycles_and_keep_disconnected_people_searchable() {
    let input = b"0 HEAD\n0 @I1@ INDI\n1 NAME A\n0 @I2@ INDI\n1 NAME B\n0 @I3@ INDI\n1 NAME C\n0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 @F2@ FAM\n1 WIFE @I2@\n1 CHIL @I1@\n0 TRLR";
    let tree = Tree::parse(input).ok().unwrap();
    for (mode, siblings) in [
        ("ancestors", false),
        ("relatives", false),
        ("relatives", true),
    ] {
        let layout = json(&tree.layout("@I1@", mode, 0, "{}", siblings).unwrap());
        assert_eq!(ids(&layout["nodes"]).len(), 2);
        assert_eq!(layout["truncated"], false);
    }
    assert_eq!(ids(&json(&tree.search("C", 10))), ["@I3@"]);
    assert_eq!(json(&tree.kinship("@I1@", "@I3@").unwrap()), json("[]"));
}

#[test]
fn all_generations_go_beyond_the_previous_depth_limit() {
    let mut gedcom = String::from("0 HEAD\n");
    for i in 0..=70 {
        gedcom.push_str(&format!("0 @I{i}@ INDI\n1 NAME Persona {i}\n"));
    }
    for i in 0..70 {
        let parent = i + 1;
        gedcom.push_str(&format!(
            "0 @F{i}@ FAM\n1 HUSB @I{parent}@\n1 CHIL @I{i}@\n"
        ));
    }
    gedcom.push_str("0 TRLR\n");
    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();
    let layout = |depth, collapsed| {
        json(
            &tree
                .layout("@I0@", "ancestors", depth, collapsed, false)
                .unwrap(),
        )
    };

    let all = layout(0, "{}");
    assert_eq!(ids(&all["nodes"]).len(), 71);
    assert_eq!(all["nodes"][70]["generation"], -70);
    assert_eq!(all["truncated"], false);
    assert_eq!(ids(&layout(2, "{}")["nodes"]), ["@I0@", "@I1@", "@I2@"]);
    assert_eq!(
        ids(&layout(0, r#"{"@I1@":{"up":["@F1@"]}}"#)["nodes"]),
        ["@I0@", "@I1@"]
    );
}

#[test]
fn deep_view_keeps_households_together_without_overlapping_cards() {
    let tree = Tree::parse(DEMO).ok().unwrap();
    let view = json(&tree.layout("@I1@", "relatives", 10, "{}", true).unwrap());
    let nodes = view["nodes"].as_array().unwrap();
    let unions = view["unions"].as_array().unwrap();
    let find_union = |id| unions.iter().find(|family| family["id"] == id).unwrap();
    let x = |node: &Value| node["x"].as_f64().unwrap();

    // The two unions share an adult. An unrelated sibling used to split the
    // first pair even though all three partners fit in consecutive slots.
    for id in ["@F2@", "@F6@"] {
        let adults = find_union(id)["adults"].as_array().unwrap();
        let adult = |i: usize| &nodes[adults[i].as_u64().unwrap() as usize];
        assert!((x(adult(0)) - x(adult(1))).abs() < 301.0, "{id}");
    }

    let mut positions: Vec<_> = nodes
        .iter()
        .map(|node| (node["generation"].as_i64().unwrap(), x(node)))
        .collect();
    positions.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.total_cmp(&b.1)));
    for pair in positions.windows(2) {
        if pair[0].0 == pair[1].0 {
            assert!(pair[1].1 - pair[0].1 >= 259.99);
        }
    }
    let grandparents: Vec<_> = positions
        .iter()
        .filter(|p| p.0 == -2)
        .map(|p| p.1)
        .collect();
    assert_eq!(grandparents.len(), 4);
    assert!((grandparents[1] - grandparents[0] - 300.0).abs() < 0.01);
    assert!((grandparents[3] - grandparents[2] - 300.0).abs() < 0.01);
    assert!(grandparents[2] - grandparents[1] >= 355.99);
    assert_eq!(x(&nodes[0]), 0.0);
}

#[test]
fn a_focal_person_with_two_partners_sits_between_them() {
    let tree = Tree::parse(DEMO).ok().unwrap();
    for mode in ["ancestors", "relatives", "descendants"] {
        let view = json(&tree.layout("@I2@", mode, 10, "{}", true).unwrap());
        let nodes = view["nodes"].as_array().unwrap();
        let x = |id: &str| {
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        assert_eq!(x("@I2@"), 0.0);
        assert!((x("@I1@").abs() - 260.0).abs() < 0.01);
        assert!((x("@I14@").abs() - 300.0).abs() < 0.01);
        assert!(x("@I1@") * x("@I14@") < 0.0);
    }
}

#[test]
fn dense_ancestry_keeps_each_pair_of_parents_close_to_their_child() {
    let mut gedcom = String::from("0 HEAD\n");
    for i in 0..31 {
        gedcom.push_str(&format!("0 @I{i}@ INDI\n1 NAME Persona {i}\n"));
    }
    for child in 0..15 {
        let father = child * 2 + 1;
        let mother = father + 1;
        gedcom.push_str(&format!(
            "0 @F{child}@ FAM\n1 HUSB @I{father}@\n1 WIFE @I{mother}@\n1 CHIL @I{child}@\n"
        ));
    }
    gedcom.push_str("0 TRLR\n");
    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();

    for mode in ["ancestors", "relatives"] {
        let view = json(&tree.layout("@I0@", mode, 0, "{}", false).unwrap());
        let nodes = view["nodes"].as_array().unwrap();
        let x = |person: usize| {
            let id = format!("@I{person}@");
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        let mut oldest = Vec::new();
        for child in 7..15 {
            let father = x(child * 2 + 1);
            let mother = x(child * 2 + 2);
            let parent_midpoint = (father + mother) / 2.0;
            assert!(
                (parent_midpoint - x(child)).abs() < 180.0,
                "{mode}, @I{child}@"
            );
            oldest.extend([father, mother]);
        }
        oldest.sort_by(f64::total_cmp);
        assert!(oldest.windows(2).all(|pair| pair[1] - pair[0] >= 299.99));
    }
}

#[test]
fn parents_follow_the_left_to_right_order_of_their_children_in_a_couple() {
    // An uneven pedigree with remarriages can pull both parental households toward
    // one side and invert the two households if only connector length matters.
    let families = [
        (1, 2, Some(0)),
        (3, 4, Some(1)),
        (5, 6, Some(2)),
        (7, 8, Some(3)),
        (9, 10, Some(4)),
        (11, 12, Some(5)),
        (13, 14, Some(6)),
        (15, 16, Some(9)),
        (17, 18, Some(10)),
        (19, 20, Some(12)),
        (21, 22, Some(13)),
        (23, 24, Some(14)),
        (25, 26, Some(23)),
        (27, 28, Some(24)),
        (29, 30, Some(26)),
        (31, 32, Some(27)),
        (33, 34, Some(28)),
        (35, 36, Some(29)),
        (37, 38, Some(30)),
        (39, 40, Some(31)),
        (41, 42, Some(32)),
        (43, 44, Some(33)),
        (45, 46, Some(34)),
        (11, 47, None),
        (19, 48, None),
    ];
    let mut gedcom = String::from("0 HEAD\n");
    for i in 0..=48 {
        gedcom.push_str(&format!("0 @I{i}@ INDI\n1 NAME Persona {i}\n"));
    }
    for (i, (a, b, child)) in families.into_iter().enumerate() {
        gedcom.push_str(&format!("0 @F{i}@ FAM\n1 HUSB @I{a}@\n1 WIFE @I{b}@\n"));
        if let Some(child) = child {
            gedcom.push_str(&format!("1 CHIL @I{child}@\n"));
        }
    }
    gedcom.push_str("0 TRLR\n");
    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();

    for mode in ["ancestors", "relatives"] {
        let view = json(&tree.layout("@I0@", mode, 0, "{}", false).unwrap());
        let nodes = view["nodes"].as_array().unwrap();
        let x = |id: &str| {
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        assert!(x("@I3@") < x("@I4@"), "{mode}");
        let left_parents = x("@I7@").max(x("@I8@"));
        let right_parents = x("@I9@").min(x("@I10@"));
        assert!(left_parents < right_parents, "{mode}");
    }
}

#[test]
fn a_marriage_record_marks_the_union_even_without_a_date() {
    let input = b"0 HEAD\n0 @I1@ INDI\n1 NAME A\n0 @I2@ INDI\n1 NAME B\n0 @I3@ INDI\n1 NAME C\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR Y\n0 @F2@ FAM\n1 HUSB @I1@\n1 WIFE @I3@\n0 TRLR";
    let tree = Tree::parse(input).ok().unwrap();
    let view = json(&tree.layout("@I1@", "relatives", 2, "{}", true).unwrap());
    let unions = view["unions"].as_array().unwrap();
    assert_eq!(unions[0]["married"], true);
    assert_eq!(unions[1]["married"], false);
    for union in unions {
        assert!(union.get("marriageDate").is_none());
        assert!(union.get("marriagePlace").is_none());
    }
}

#[test]
fn projects_marriage_date_and_place_from_one_event() {
    let input = b"0 HEAD\n0 @I1@ INDI\n1 NAME A\n0 @I2@ INDI\n1 NAME B\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 DATE 1900\n1 MARR\n2 DATE ABT 1901\n2 PLAC Altea, Alicante, Espana\n1 MARR\n2 DATE 1902\n2 PLAC Denia\n0 @F2@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 PLAC Valencia\n0 @F3@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 DATE BEF 1930\n0 TRLR";
    let tree = Tree::parse(input).ok().unwrap();
    for mode in ["ancestors", "relatives", "descendants"] {
        let view = json(&tree.layout("@I1@", mode, 0, "{}", false).unwrap());
        let unions = view["unions"].as_array().unwrap();
        let family = |id| unions.iter().find(|union| union["id"] == id).unwrap();
        assert_eq!(family("@F1@")["marriageDate"], "ABT 1901");
        assert_eq!(family("@F1@")["marriagePlace"], "Altea, Alicante, Espana");
        assert!(family("@F2@").get("marriageDate").is_none());
        assert_eq!(family("@F2@")["marriagePlace"], "Valencia");
        assert_eq!(family("@F3@")["marriageDate"], "BEF 1930");
        assert!(family("@F3@").get("marriagePlace").is_none());
    }
}

#[test]
fn partners_remain_visible_at_the_depth_limit_and_when_children_are_collapsed() {
    let tree = Tree::parse(DEMO).ok().unwrap();
    let view = |mode, depth, flags| json(&tree.layout("@I1@", mode, depth, flags, false).unwrap());
    for mode in ["ancestors", "descendants", "relatives"] {
        let layout = view(mode, 1, "{}");
        let people = ids(&layout["nodes"]);
        assert!(people.contains(&"@I2@"), "{mode}");
        assert!(!people.contains(&"@I13@"), "{mode}");
        if mode != "ancestors" {
            assert!(people.contains(&"@I12@"), "{mode}");
        }
    }

    let layout = view("descendants", 0, r#"{"@I1@":{"down":["@F2@"]}}"#);
    assert_eq!(ids(&layout["nodes"]), ["@I1@", "@I2@", "@I14@"]);
    let couple = layout["unions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|family| family["id"] == "@F2@")
        .unwrap();
    let adults = couple["adults"].as_array().unwrap();
    assert_eq!(adults.len(), 2);
    assert!(adults.contains(&json("0")) && adults.contains(&json("1")));
    assert_eq!(couple["children"], json("[]"));
    assert_eq!(layout["nodes"][0]["canDown"], true);
    assert_eq!(layout["nodes"][0]["downFamilies"], json("[]"));
}

#[test]
fn projects_direct_portraits_in_priority_order() {
    let input = r#"0 HEAD
0 @I1@ INDI
1 NAME Persona /Ejemplo/
1 BIRT
2 OBJE @M1@
3 _PRIM Y
1 OBJE @M1@
1 OBJE @M2@
2 _PRIM Y
1 OBJE
2 FILE retratos/inline.png
1 OBJE @M3@
1 SOUR @S1@
0 @I2@ INDI
1 NAME Solo /Fuentes/
1 BIRT
2 OBJE @M4@
1 SOUR @S1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
0 @M1@ OBJE
1 FILE retratos/primera.JPG
0 @M2@ OBJE
1 FILE https://example.test/segunda.webp?width=100
0 @M3@ OBJE
1 FILE documentos/acta.pdf
0 @M4@ OBJE
1 FILE documentos/acta.jpg
0 @S1@ SOUR
1 TITL Documento
1 OBJE @M4@
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    let view = json(&tree.layout("@I1@", "relatives", 2, "{}", true).unwrap());
    assert_eq!(
        view["nodes"][0]["portraits"],
        json(
            r#"["https://example.test/segunda.webp?width=100","retratos/primera.JPG","retratos/inline.png"]"#
        )
    );
    assert!(view["nodes"][1].get("portraits").is_none());

    let details = json(&tree.details("@I2@").unwrap());
    assert_eq!(details["media"][0]["path"], "documentos/acta.jpg");
    assert_eq!(
        details["sources"][0]["media"][0]["path"],
        "documentos/acta.jpg"
    );
}

#[test]
fn sibling_filter_hides_collateral_branches_but_keeps_children_and_partners() {
    let input = r#"0 HEAD
0 @I1@ INDI
1 NAME Persona central
0 @I2@ INDI
1 NAME Hermana
0 @I3@ INDI
1 NAME Medio hermano
0 @I4@ INDI
1 NAME Padre
0 @I5@ INDI
1 NAME Madre
0 @I6@ INDI
1 NAME Otra pareja del padre
0 @I7@ INDI
1 NAME Pareja
0 @I8@ INDI
1 NAME Primera hija
0 @I9@ INDI
1 NAME Segundo hijo
0 @I10@ INDI
1 NAME Sobrina
0 @F1@ FAM
1 HUSB @I4@
1 WIFE @I5@
1 CHIL @I1@
1 CHIL @I2@
0 @F2@ FAM
1 HUSB @I4@
1 WIFE @I6@
1 CHIL @I3@
0 @F3@ FAM
1 HUSB @I1@
1 WIFE @I7@
1 CHIL @I8@
1 CHIL @I9@
0 @F4@ FAM
1 WIFE @I2@
1 CHIL @I10@
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    let compact = json(&tree.layout("@I1@", "relatives", 10, "{}", false).unwrap());
    let people = ids(&compact["nodes"]);
    assert_eq!(people.len(), 7);
    for visible in ["@I1@", "@I4@", "@I5@", "@I6@", "@I7@", "@I8@", "@I9@"] {
        assert!(people.contains(&visible));
    }
    let father = compact["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|node| node["id"] == "@I4@")
        .unwrap();
    assert_eq!(father["canDown"], false);

    let full = json(&tree.layout("@I1@", "relatives", 10, "{}", true).unwrap());
    assert_eq!(ids(&full["nodes"]).len(), 10);
}

#[test]
fn family_views_keep_descendants_partners_ancestry_outside_the_focal_branch() {
    let people = [
        "focus",
        "father",
        "mother",
        "grandfather",
        "grandmother",
        "sibling",
        "sibling_partner",
        "niece",
        "partner",
        "partner_father",
        "partner_mother",
        "child",
        "child_partner",
        "child_partner_father",
        "child_partner_mother",
        "grandchild",
        "other_partner",
        "father_other_partner",
        "unrelated_child",
        "half_sibling",
    ];
    let families = [
        ("parents", "father", "mother", vec!["focus", "sibling"]),
        ("grandparents", "grandfather", "grandmother", vec!["father"]),
        ("siblings", "sibling", "sibling_partner", vec!["niece"]),
        ("focus_union", "focus", "partner", vec!["child"]),
        (
            "partner_parents",
            "partner_father",
            "partner_mother",
            vec!["partner"],
        ),
        ("child_union", "child", "child_partner", vec!["grandchild"]),
        (
            "child_partner_parents",
            "child_partner_father",
            "child_partner_mother",
            vec!["child_partner"],
        ),
        (
            "child_partner_other_union",
            "child_partner",
            "other_partner",
            vec!["unrelated_child"],
        ),
        (
            "father_other_union",
            "father",
            "father_other_partner",
            vec!["half_sibling"],
        ),
    ];
    let mut gedcom = String::from("0 HEAD\n");
    for person in people {
        gedcom.push_str(&format!("0 @{person}@ INDI\n1 NAME {person}\n"));
    }
    for (id, a, b, children) in families {
        gedcom.push_str(&format!("0 @{id}@ FAM\n1 HUSB @{a}@\n1 WIFE @{b}@\n"));
        for child in children {
            gedcom.push_str(&format!("1 CHIL @{child}@\n"));
        }
    }
    gedcom.push_str("0 TRLR\n");
    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();

    for (mode, siblings) in [
        ("ancestors", false),
        ("descendants", false),
        ("relatives", false),
        ("relatives", true),
    ] {
        let view = json(&tree.layout("@focus@", mode, 0, "{}", siblings).unwrap());
        let visible = ids(&view["nodes"]);
        let contains = |person: &str| visible.contains(&person);
        assert!(
            contains("@focus@") && contains("@partner@"),
            "{mode}, siblings={siblings}"
        );
        for excluded in [
            "@child_partner_father@",
            "@child_partner_mother@",
            "@unrelated_child@",
        ] {
            assert!(
                !contains(excluded),
                "{excluded} in {mode}, siblings={siblings}"
            );
        }
        for in_law in ["@partner_father@", "@partner_mother@"] {
            assert_eq!(contains(in_law), mode == "relatives", "{in_law} in {mode}");
        }
        for ancestor in ["@father@", "@mother@", "@grandfather@", "@grandmother@"] {
            assert_eq!(
                contains(ancestor),
                mode != "descendants",
                "{ancestor} in {mode}"
            );
        }
        for descendant in ["@child@", "@child_partner@", "@grandchild@"] {
            assert_eq!(
                contains(descendant),
                mode != "ancestors",
                "{descendant} in {mode}"
            );
        }
        for collateral in [
            "@sibling@",
            "@sibling_partner@",
            "@niece@",
            "@half_sibling@",
        ] {
            assert_eq!(
                contains(collateral),
                siblings,
                "{collateral} in {mode}, siblings={siblings}"
            );
        }
        for spouse in ["@partner@", "@child_partner@"] {
            if let Some(node) = view["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .find(|node| node["id"] == spouse)
            {
                assert_eq!(
                    node["canUp"],
                    spouse == "@partner@" && mode == "relatives",
                    "{spouse} in {mode}"
                );
                assert_eq!(node["canDown"], false, "{spouse} in {mode}");
            }
        }
    }
}

fn shared_ancestry(right_parent: &str) -> Tree {
    let mut input = String::from("0 HEAD\n");
    for person in [
        "focus",
        "left",
        "right",
        "jose",
        "juan",
        "extra",
        "father",
        "mother",
        "grandfather",
        "sibling",
    ] {
        input.push_str(&format!("0 @{person}@ INDI\n1 NAME {person}\n"));
    }
    input.push_str(&format!(
        "0 @parents@ FAM\n1 HUSB @left@\n1 WIFE @right@\n1 CHIL @focus@\n\
         0 @left_branch@ FAM\n1 HUSB @jose@\n1 CHIL @left@\n\
         0 @right_branch@ FAM\n1 HUSB @{right_parent}@\n1 CHIL @right@\n\
         0 @extra_branch@ FAM\n1 HUSB @juan@\n1 CHIL @extra@\n\
         0 @shared@ FAM\n1 HUSB @father@\n1 WIFE @mother@\n1 CHIL @jose@\n1 CHIL @juan@\n1 CHIL @sibling@\n1 MARR\n2 DATE 1850\n\
         0 @older@ FAM\n1 HUSB @grandfather@\n1 CHIL @father@\n0 TRLR\n"
    ));
    Tree::parse(input.as_bytes()).ok().unwrap()
}

#[test]
fn repeats_the_shared_household_and_its_ancestors_once_per_branch() {
    let tree = shared_ancestry("juan");
    for (mode, siblings) in [
        ("ancestors", false),
        ("relatives", false),
        ("relatives", true),
    ] {
        let get = |flags: &str| json(&tree.layout("@focus@", mode, 0, flags, siblings).unwrap());
        let view = get("{}");
        let nodes = view["nodes"].as_array().unwrap();
        let unions = view["unions"].as_array().unwrap();
        let node_at = |slot: &Value| &nodes[slot.as_u64().unwrap() as usize];
        let shared: Vec<_> = unions.iter().filter(|f| f["id"] == "@shared@").collect();
        assert_eq!(shared.len(), 2);
        let mut fathers = Vec::new();
        for (union, child, other_child) in [
            (shared[0], "@jose@", "@juan@"),
            (shared[1], "@juan@", "@jose@"),
        ] {
            let children: Vec<_> = union["children"]
                .as_array()
                .unwrap()
                .iter()
                .map(node_at)
                .collect();
            assert!(children.iter().any(|node| node["id"] == child));
            assert!(children.iter().all(|node| node["id"] != other_child));
            assert_eq!(union["marriageDate"], "1850");
            let adults = union["adults"].as_array().unwrap();
            assert_eq!(adults.len(), 2);
            assert_eq!(node_at(&adults[0])["id"], "@father@");
            assert_eq!(node_at(&adults[1])["id"], "@mother@");
            fathers.push(node_at(&adults[0]));
            let older = unions
                .iter()
                .find(|f| f["id"] == "@older@" && f["children"][0] == adults[0])
                .unwrap();
            assert_eq!(node_at(&older["adults"][0])["id"], "@grandfather@");
        }
        assert_ne!(fathers[0]["key"], fathers[1]["key"]);
        assert!(
            (fathers[0]["x"].as_f64().unwrap() - fathers[1]["x"].as_f64().unwrap()).abs() >= 300.0
        );
        let keys: std::collections::HashSet<_> = nodes
            .iter()
            .map(|node| node["key"].as_str().unwrap())
            .collect();
        assert_eq!(keys.len(), nodes.len());
        assert_eq!(
            nodes.iter().filter(|n| n["id"] == "@sibling@").count(),
            usize::from(siblings)
        );

        let key = fathers[0]["key"].as_str().unwrap();
        let flags = serde_json::json!({ (key): { "up": ["@older@"] } });
        let folded = get(&flags.to_string());
        let folded_nodes = folded["nodes"].as_array().unwrap();
        assert_eq!(
            folded_nodes
                .iter()
                .filter(|n| n["id"] == "@grandfather@")
                .count(),
            1
        );
        assert_eq!(
            folded_nodes.iter().find(|n| n["key"] == key).unwrap()["upFamilies"],
            json("[]")
        );
        assert!(folded_nodes.iter().any(|n| n["key"] == fathers[1]["key"]));
        assert_eq!(get("{}"), view);
    }
}

#[test]
fn shared_ancestors_can_appear_at_different_generations() {
    let tree = shared_ancestry("extra");
    let get = |depth| {
        json(
            &tree
                .layout("@focus@", "ancestors", depth, "{}", false)
                .unwrap(),
        )
    };
    let generations = |view: Value, id: &str| {
        view["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|n| n["id"] == id)
            .map(|n| n["generation"].as_i64().unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(generations(get(0), "@father@"), [-3, -4]);
    assert_eq!(generations(get(0), "@grandfather@"), [-4, -5]);
    assert_eq!(generations(get(3), "@father@"), [-3]);
}

#[test]
fn descendant_links_keep_children_reached_at_different_depths() {
    let mut input = String::from("0 HEAD\n");
    for person in ["root", "left", "right", "parent", "child"] {
        input.push_str(&format!("0 @{person}@ INDI\n1 NAME {person}\n"));
    }
    input.push_str(
        "0 @siblings@ FAM\n1 HUSB @root@\n1 CHIL @left@\n1 CHIL @right@\n\
         0 @short@ FAM\n1 HUSB @left@\n1 CHIL @child@\n\
         0 @middle@ FAM\n1 HUSB @right@\n1 CHIL @parent@\n\
         0 @long@ FAM\n1 HUSB @parent@\n1 CHIL @child@\n0 TRLR\n",
    );
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    let view = json(
        &tree
            .layout("@root@", "descendants", 0, "{}", false)
            .unwrap(),
    );
    let unions = view["unions"].as_array().unwrap();
    let short = unions.iter().find(|f| f["id"] == "@short@").unwrap();
    let long = unions.iter().find(|f| f["id"] == "@long@").unwrap();
    let child = short["children"][0].as_u64().unwrap() as usize;
    assert_eq!(view["nodes"][child]["id"], "@child@");
    assert_eq!(short["children"], long["children"]);
}

#[test]
fn adjacent_married_cards_share_a_narrow_gap_in_every_view() {
    let gedcom = b"0 HEAD\n0 @child@ INDI\n1 NAME Child\n1 FAMC @parents@\n0 @a@ INDI\n1 NAME A\n1 FAMS @parents@\n1 FAMS @other@\n0 @b@ INDI\n1 NAME B\n1 FAMS @parents@\n0 @c@ INDI\n1 NAME C\n1 FAMS @other@\n0 @parents@ FAM\n1 HUSB @a@\n1 WIFE @b@\n1 MARR Y\n1 CHIL @child@\n0 @other@ FAM\n1 HUSB @a@\n1 WIFE @c@\n0 TRLR";
    let tree = Tree::parse(gedcom).ok().unwrap();
    for (root, mode) in [
        ("@child@", "ancestors"),
        ("@child@", "relatives"),
        ("@a@", "descendants"),
    ] {
        let layout = json(&tree.layout(root, mode, 10, "{}", true).unwrap());
        let nodes = layout["nodes"].as_array().unwrap();
        let x = |id: &str| {
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        assert_eq!((x("@a@") - x("@b@")).abs(), 260.0, "{mode}");
        if nodes.iter().any(|node| node["id"] == "@c@") {
            assert_eq!((x("@a@") - x("@c@")).abs(), 300.0, "{mode}");
        }
        for (i, a) in nodes.iter().enumerate() {
            for b in &nodes[i + 1..] {
                if a["generation"] == b["generation"] {
                    assert!((a["x"].as_f64().unwrap() - b["x"].as_f64().unwrap()).abs() >= 258.0);
                }
            }
        }
    }
}

#[test]
fn siblings_follow_birth_order_even_with_their_own_households() {
    let mut input = String::from("0 HEAD\n");
    for (person, birth) in [
        ("younger", "19 MAR 1970"),
        ("father", ""),
        ("youngest", "ABT 1972"),
        ("unknown_a", ""),
        ("mother", ""),
        ("middle", "2 MAR 1970"),
        ("oldest", "JAN 1970"),
        ("unknown_b", ""),
        ("partner_one", ""),
        ("partner_two", ""),
        ("older_branch_first", "2005"),
        ("older_branch_second", "2010"),
        ("younger_branch_first", "1995"),
        ("younger_branch_second", "2000"),
    ] {
        input.push_str(&format!("0 @{person}@ INDI\n1 NAME {person}\n"));
        if !birth.is_empty() {
            input.push_str(&format!("1 BIRT\n2 DATE {birth}\n"));
        }
    }
    input.push_str(
        "0 @siblings@ FAM\n1 HUSB @father@\n1 WIFE @mother@\n1 MARR Y\n\
         1 CHIL @unknown_b@\n1 CHIL @younger@\n1 CHIL @youngest@\n1 CHIL @middle@\n\
         1 CHIL @oldest@\n1 CHIL @unknown_a@\n\
         0 @first@ FAM\n1 HUSB @oldest@\n1 WIFE @partner_one@\n1 MARR Y\n\
         1 CHIL @older_branch_second@\n1 CHIL @older_branch_first@\n\
         0 @second@ FAM\n1 HUSB @younger@\n1 WIFE @partner_two@\n1 MARR Y\n\
         1 CHIL @younger_branch_second@\n1 CHIL @younger_branch_first@\n\
         0 TRLR\n",
    );
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    for (root, mode) in [
        ("@father@", "descendants"),
        ("@father@", "relatives"),
        ("@middle@", "relatives"),
        ("@unknown_a@", "relatives"),
    ] {
        let layout = json(&tree.layout(root, mode, 0, "{}", true).unwrap());
        let nodes = layout["nodes"].as_array().unwrap();
        let x = |id: &str| {
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        let expected = [
            "@oldest@",
            "@middle@",
            "@younger@",
            "@youngest@",
            "@unknown_b@",
            "@unknown_a@",
        ];
        assert!(
            expected.windows(2).all(|pair| x(pair[0]) < x(pair[1])),
            "{root} in {mode}: {:?}",
            expected.map(x)
        );
        assert!(((x("@oldest@") - x("@partner_one@")).abs() - 260.0).abs() < 0.01);
        assert!(((x("@younger@") - x("@partner_two@")).abs() - 260.0).abs() < 0.01);
        let grandchildren = [
            "@older_branch_first@",
            "@older_branch_second@",
            "@younger_branch_first@",
            "@younger_branch_second@",
        ];
        assert!(
            grandchildren.windows(2).all(|pair| x(pair[0]) < x(pair[1])),
            "{root} in {mode}: {:?}",
            grandchildren.map(x)
        );
        for (parents, children) in [
            (
                ["@oldest@", "@partner_one@"],
                ["@older_branch_first@", "@older_branch_second@"],
            ),
            (
                ["@younger@", "@partner_two@"],
                ["@younger_branch_first@", "@younger_branch_second@"],
            ),
        ] {
            let parent_center = (x(parents[0]) + x(parents[1])) / 2.0;
            assert!(
                (x(children[0])..=x(children[1])).contains(&parent_center),
                "{root} in {mode}: {parents:?} centered at {parent_center}, {children:?} at {:?}",
                children.map(x)
            );
        }
    }
}

#[test]
fn wide_asymmetric_ancestry_centers_every_couple_between_husband_and_wife_branches() {
    // Build a deep, wide paternal side (6 full generations = 63 people) alongside
    // a smaller maternal branch with a couple (husband, wife) whose own parents
    // must remain centered: husband's parents on the left, wife's on the right.
    let mut gedcom = String::from("0 HEAD\n");
    let mut add_person = |id: &str| {
        gedcom.push_str(&format!("0 @{id}@ INDI\n1 NAME {id}\n"));
    };

    add_person("focus");
    for i in 1..63 {
        add_person(&format!("p{i}"));
    }
    add_person("maternal_parent");
    add_person("maternal_gf");
    add_person("maternal_gm");
    add_person("luis");
    add_person("victoriana");
    add_person("luis_father");
    add_person("luis_mother");
    add_person("vict_father");
    add_person("vict_mother");

    let mut next_family = 0usize;
    let mut add_family = |husb: &str, wife: &str, child: &str| {
        let fam = next_family;
        next_family += 1;
        gedcom.push_str(&format!(
            "0 @F{fam}@ FAM\n1 HUSB @{husb}@\n1 WIFE @{wife}@\n1 MARR Y\n1 CHIL @{child}@\n"
        ));
    };

    add_family("p1", "maternal_parent", "focus");
    for child in 1..31 {
        add_family(
            &format!("p{}", child * 2),
            &format!("p{}", child * 2 + 1),
            &format!("p{child}"),
        );
    }
    add_family("maternal_gf", "maternal_gm", "maternal_parent");
    add_family("luis", "victoriana", "maternal_gm");
    add_family("luis_father", "luis_mother", "luis");
    add_family("vict_father", "vict_mother", "victoriana");
    gedcom.push_str("0 TRLR\n");

    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();
    for mode in ["ancestors", "relatives"] {
        let layout = json(&tree.layout("@focus@", mode, 0, "{}", false).unwrap());
        let nodes = layout["nodes"].as_array().unwrap();
        let x = |id: &str| {
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        let luis = x("@luis@");
        let victoriana = x("@victoriana@");
        let couple_center = (luis + victoriana) / 2.0;
        let luis_parents = (x("@luis_father@") + x("@luis_mother@")) / 2.0;
        let vict_parents = (x("@vict_father@") + x("@vict_mother@")) / 2.0;
        assert!(
            luis_parents < luis && victoriana < vict_parents,
            "{mode}: luis_parents={luis_parents}, luis={luis}, victoriana={victoriana}, vict_parents={vict_parents}"
        );
        assert!(
            ((luis_parents + vict_parents) / 2.0 - couple_center).abs() < 0.01,
            "{mode}: couple_center={couple_center}, parents_mid={}",
            (luis_parents + vict_parents) / 2.0
        );
    }
}

#[test]
fn descendant_branches_center_parents_over_their_children() {
    let gedcom = "\
0 HEAD
0 @root@ INDI
1 NAME Root
0 @spouse@ INDI
1 NAME Spouse
0 @older@ INDI
1 NAME Older
1 BIRT
2 DATE 1970
0 @older_partner@ INDI
1 NAME Older Partner
0 @younger@ INDI
1 NAME Younger
1 BIRT
2 DATE 1975
0 @younger_partner@ INDI
1 NAME Younger Partner
0 @a1@ INDI
1 NAME A1
1 BIRT
2 DATE 1995
0 @a2@ INDI
1 NAME A2
1 BIRT
2 DATE 1997
0 @a3@ INDI
1 NAME A3
1 BIRT
2 DATE 1999
0 @a4@ INDI
1 NAME A4
1 BIRT
2 DATE 2001
0 @b1@ INDI
1 NAME B1
1 BIRT
2 DATE 2000
0 @f0@ FAM
1 HUSB @root@
1 WIFE @spouse@
1 MARR Y
1 CHIL @older@
1 CHIL @younger@
0 @f1@ FAM
1 HUSB @older@
1 WIFE @older_partner@
1 MARR Y
1 CHIL @a1@
1 CHIL @a2@
1 CHIL @a3@
1 CHIL @a4@
0 @f2@ FAM
1 HUSB @younger@
1 WIFE @younger_partner@
1 MARR Y
1 CHIL @b1@
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();
    for mode in ["descendants", "relatives"] {
        let layout = json(&tree.layout("@root@", mode, 0, "{}", false).unwrap());
        let nodes = layout["nodes"].as_array().unwrap();
        let x = |id: &str| {
            nodes.iter().find(|node| node["id"] == id).unwrap()["x"]
                .as_f64()
                .unwrap()
        };
        let older_couple = (x("@older@") + x("@older_partner@")) / 2.0;
        let older_children_mid = (x("@a1@") + x("@a4@")) / 2.0;
        assert!(
            (older_couple - older_children_mid).abs() < 0.01,
            "{mode}: older_couple={older_couple}, older_children_mid={older_children_mid}"
        );
        let younger_couple = (x("@younger@") + x("@younger_partner@")) / 2.0;
        assert!(
            (younger_couple - x("@b1@")).abs() < 0.01,
            "{mode}: younger_couple={younger_couple}, b1={}",
            x("@b1@")
        );
        let root_couple = (x("@root@") + x("@spouse@")) / 2.0;
        let root_children_mid = (x("@older@") + x("@younger@")) / 2.0;
        assert!(
            (root_couple - root_children_mid).abs() < 0.01,
            "{mode}: root_couple={root_couple}, root_children_mid={root_children_mid}"
        );
    }
}

#[test]
fn generational_offset_places_children_below_parents_while_keeping_anchored_spouse() {
    // Common ancestor @root@ has two branches of unequal depth:
    // - Short branch: @root@ -> @gil@ (1) -> @josef@ (2)
    // - Long branch:  @root@ -> @manuel@ (1) -> @rosa@ (2) -> @gracia@ (should be 3, not 2!)
    // @josef@ marries @gracia@; they have child @juan@ (should be 4) married to @joaquina@ (4).
    let mut input = String::from("0 HEAD\n");
    for person in [
        "root", "gil", "manuel", "josef", "rosa", "joseph", "gracia", "juan", "joaquina",
    ] {
        input.push_str(&format!("0 @{person}@ INDI\n1 NAME {person}\n"));
    }
    input.push_str(
        "0 @f_root@ FAM\n1 HUSB @root@\n1 CHIL @gil@\n1 CHIL @manuel@\n\
         0 @f_gil@ FAM\n1 HUSB @gil@\n1 CHIL @josef@\n\
         0 @f_manuel@ FAM\n1 HUSB @manuel@\n1 CHIL @rosa@\n\
         0 @f_rosa@ FAM\n1 WIFE @rosa@\n1 HUSB @joseph@\n1 MARR Y\n1 CHIL @gracia@\n\
         0 @f_couple@ FAM\n1 HUSB @josef@\n1 WIFE @gracia@\n1 MARR Y\n1 CHIL @juan@\n\
         0 @f_juan@ FAM\n1 HUSB @juan@\n1 WIFE @joaquina@\n1 MARR Y\n0 TRLR\n",
    );
    let tree = Tree::parse(input.as_bytes()).ok().unwrap();
    let view = json(
        &tree
            .layout("@root@", "descendants", 0, "{}", false)
            .unwrap(),
    );
    let nodes = view["nodes"].as_array().unwrap();
    let generation_of = |id: &str| {
        nodes.iter().find(|n| n["id"] == id).unwrap()["generation"]
            .as_i64()
            .unwrap()
    };
    assert_eq!(generation_of("@root@"), 0);
    assert_eq!(generation_of("@josef@"), 2);
    assert_eq!(generation_of("@rosa@"), 2);
    assert_eq!(generation_of("@gracia@"), 3);
    assert_eq!(generation_of("@juan@"), 4);
    assert_eq!(generation_of("@joaquina@"), 4);
    for union in view["unions"].as_array().unwrap() {
        let max_adult = union["adults"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| nodes[i.as_u64().unwrap() as usize]["generation"].as_i64().unwrap())
            .max();
        if let Some(max_adult) = max_adult {
            for child in union["children"].as_array().unwrap() {
                let child_gen = nodes[child.as_u64().unwrap() as usize]["generation"]
                    .as_i64()
                    .unwrap();
                assert!(child_gen > max_adult, "child_gen={child_gen} <= max_adult={max_adult}");
            }
        }
    }
}

#[test]
fn ancestor_locations_collects_places_coordinates_and_excludes_descendants() {
    let gedcom = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Elena /Romero/
1 SEX F
1 BIRT
2 DATE 1958
2 PLAC Valencia, España
3 MAP
4 LATI N39.4699
4 LONG W0.3763
0 @I2@ INDI
1 NAME Julián /Romero/
1 SEX M
1 BIRT
2 DATE 1929
2 PLAC Caudete, Albacete, España
0 @I3@ INDI
1 NAME Inés /Vidal/
1 SEX F
1 DEAT
2 DATE 2018
2 PLAC Alicante, España
0 @I4@ INDI
1 NAME Arturo /Romero/
1 SEX M
0 @I5@ INDI
1 NAME Mateo /Navarro/
1 SEX M
1 BIRT
2 DATE 1985
2 PLAC Madrid, España
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I3@
1 CHIL @I1@
1 MARR
2 DATE 1955
2 PLAC Caudete, Albacete, España
0 @F2@ FAM
1 HUSB @I4@
1 CHIL @I2@
0 @F3@ FAM
1 WIFE @I1@
1 CHIL @I5@
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).ok().unwrap();
    let result = json(&tree.ancestor_locations("@I1@").unwrap());
    assert_eq!(result["root"]["id"], "@I1@");
    assert_eq!(result["totalAncestors"], 3);
    let people = result["people"].as_array().unwrap();
    let ids: Vec<_> = people.iter().map(|p| p["id"].as_str().unwrap()).collect();
    // Includes central person + parents with places; excludes @I4@ (no places) and @I5@ (descendant)
    assert_eq!(ids, vec!["@I1@", "@I2@", "@I3@"]);

    let elena = &people[0];
    assert_eq!(elena["generation"], 0);
    let elena_birt = &elena["places"][0];
    assert_eq!(elena_birt["place"], "Valencia, España");
    assert!((elena_birt["lat"].as_f64().unwrap() - 39.4699).abs() < 1e-4);
    assert!((elena_birt["lng"].as_f64().unwrap() - (-0.3763)).abs() < 1e-4);

    let julian = &people[1];
    assert_eq!(julian["generation"], 1);
    assert_eq!(julian["places"].as_array().unwrap().len(), 2); // BIRT + MARR
}

#[test]
fn card_summary_includes_hidden_children_and_personal_evidence() {
    let input = r#"0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Luz /Ríos/
1 BIRT
2 DATE 1950
1 OCCU Profesora
1 RESI
2 PLAC Lugo
2 DATE 1978
1 SOUR @S1@
1 NOTE Testimonio familiar
0 @I2@ INDI
1 NAME Julia /Ríos/
0 @F1@ FAM
1 WIFE @I1@
1 CHIL @I2@
0 @S1@ SOUR
1 TITL Padrón
0 TRLR
"#;
    let tree = Tree::parse(input.as_bytes()).unwrap();
    let layout = json(&tree.layout("@I1@", "ancestors", 1, "{}", false).unwrap());
    assert_eq!(layout["nodes"].as_array().unwrap().len(), 1);
    let card = &layout["nodes"][0];
    assert_eq!(card["childCount"], 1);
    assert_eq!(card["sourceCount"], 1);
    assert_eq!(card["noteCount"], 1);
    assert_eq!(card["milestone"]["kind"], "RESI");
    assert_eq!(card["milestone"]["place"], "Lugo");
}

#[test]
fn insights_computes_demographics_completeness_timeline_and_audit_issues() {
    let tree = Tree::parse(DEMO).unwrap();
    let report = json(&tree.insights("@I1@").unwrap());
    assert_eq!(report["root"]["id"], "@I1@");
    assert_eq!(report["summary"]["people"], 15);
    assert_eq!(report["summary"]["families"], 6);
    assert_eq!(report["summary"]["uniqueAncestors"], 6);
    assert_eq!(report["summary"]["maxAncestorGeneration"], 2);
    assert_eq!(report["completeness"][0]["known"], 2);
    assert_eq!(report["completeness"][0]["possible"], 2);
    assert_eq!(report["completeness"][1]["known"], 4);
    assert_eq!(report["completeness"][1]["possible"], 4);
    assert!(report["records"]["earliestPerson"]["person"]["id"].is_string());
    assert!(report["records"]["longestLived"]["person"]["id"].is_string());
    assert!(report["centuries"].as_array().unwrap().len() >= 2);
    assert!(!report["timeline"].as_array().unwrap().is_empty());
    assert!(!report["brickWalls"].as_array().unwrap().is_empty());

    // Audit detection on synthetic anomalies + pedigree collapse
    let anomalies = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Hijo /Prueba/
1 SEX M
1 BIRT
2 DATE 1900
1 DEAT
2 DATE 1890
0 @I2@ INDI
1 NAME Padre /Prueba/
1 SEX M
1 BIRT
2 DATE 1920
0 @I3@ INDI
1 NAME Padre /Prueba/
1 SEX M
1 BIRT
2 DATE 1920
0 @I4@ INDI
1 NAME Aislado /Solo/
1 SEX M
0 @F1@ FAM
1 HUSB @I2@
1 CHIL @I1@
0 TRLR
";
    let bad = Tree::parse(anomalies.as_bytes()).unwrap();
    let audit = json(&bad.insights("@I1@").unwrap());
    let codes: Vec<_> = audit["issues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|issue| issue["code"].as_str().unwrap())
        .collect();
    assert!(codes.contains(&"death_before_birth"));
    assert!(codes.contains(&"child_before_parent"));
    assert!(codes.contains(&"possible_duplicate"));
    assert!(codes.contains(&"disconnected"));
    assert_eq!(audit["summary"]["disconnectedCount"], 2);
}

#[test]
fn search_ranks_exact_and_prefix_matches_first_with_life_metadata() {
    let gedcom = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME María /Elena Torres/
1 BIRT
2 DATE 1920
2 PLAC Alicante, España
0 @I2@ INDI
1 NAME Elena /Romero/
1 BIRT
2 DATE 1958
2 PLAC Valencia, España
1 DEAT
2 DATE 2020
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();
    let results = json(&tree.search("elena", 10));
    assert_eq!(ids(&results), ["@I2@", "@I1@"]);
    assert_eq!(results[0]["birth"], "1958");
    assert_eq!(results[0]["death"], "2020");
    assert_eq!(results[0]["birthPlace"], "Valencia, España");
}

#[test]
fn ancestor_locations_includes_parent_child_migration_links() {
    let gedcom = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Elena /Romero/
1 BIRT
2 PLAC Valencia, España
0 @I2@ INDI
1 NAME Julián /Romero/
1 BIRT
2 PLAC Alicante, España
0 @F1@ FAM
1 HUSB @I2@
1 CHIL @I1@
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();
    let result = json(&tree.ancestor_locations("@I1@").unwrap());
    assert_eq!(result["links"], serde_json::json!([["@I2@", "@I1@"]]));
}

#[test]
fn search_supports_places_occupations_dates_ranges_sources_prefixes_and_notes() {
    let gedcom = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Manuel /Serra Latorre/
2 NICK El Cacho
1 SEX M
1 BIRT
2 DATE 14 MAY 1904
2 PLAC Benissa, Alicante, España
1 OCCU Carpintero ebanista
1 SOUR @S1@
1 NOTE Emigró a Argelia en su juventud.
0 @I2@ INDI
1 NAME María /Vidal Torres/
1 SEX F
1 BIRT
2 DATE 3 FEB 1908
2 PLAC Altea, Alicante, España
1 OCCU Maestra nacional
0 @I3@ INDI
1 NAME Vicente /Serra Vidal/
1 SEX M
1 BIRT
2 DATE 1935
2 PLAC Dénia, Alicante, España
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 MARR
2 DATE 12 OCT 1930
2 PLAC Calpe, Alicante, España
0 @S1@ SOUR
1 TITL Padrón municipal de Benissa
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();

    // Place search (birth place + marriage place)
    let benissa = json(&tree.search_scoped("benissa", "place", 20));
    assert_eq!(benissa["total"], 1);
    assert_eq!(ids(&benissa["results"]), ["@I1@"]);
    assert_eq!(benissa["results"][0]["matchField"], "place");

    let calpe = json(&tree.search_scoped("calpe", "all", 20));
    assert_eq!(ids(&calpe["results"]), ["@I1@", "@I2@"]);
    assert_eq!(calpe["results"][0]["matchField"], "place");

    // Occupation search
    let prof = json(&tree.search_scoped("ebanista", "all", 20));
    assert_eq!(ids(&prof["results"]), ["@I1@"]);
    assert_eq!(prof["results"][0]["matchField"], "occupation");

    // Year range & Spanish month search
    let range = json(&tree.search_scoped("1900-1910", "all", 20));
    assert_eq!(ids(&range["results"]), ["@I1@", "@I2@"]);
    assert_eq!(range["results"][0]["matchField"], "date");

    let mayo = json(&tree.search_scoped("mayo 1904", "date", 20));
    assert_eq!(ids(&mayo["results"]), ["@I1@"]);

    // Source title search
    let src = json(&tree.search_scoped("padron", "source", 20));
    assert_eq!(ids(&src["results"]), ["@I1@"]);
    assert_eq!(src["results"][0]["matchField"], "source");

    // Combined multi-field query + inline prefixes
    let combo = json(&tree.search_scoped("serra lugar:denia 1935", "all", 20));
    assert_eq!(ids(&combo["results"]), ["@I3@"]);

    let nick_prefix = json(&tree.search_scoped("mote:cacho sexo:m", "all", 20));
    assert_eq!(ids(&nick_prefix["results"]), ["@I1@"]);
    assert_eq!(nick_prefix["results"][0]["matchField"], "nickname");

    // Notes: excluded from default "all", included with scope "notes" or "nota:" prefix
    assert!(ids(&json(&tree.search("argelia", 10))).is_empty());
    let note_scoped = json(&tree.search_scoped("argelia", "notes", 20));
    assert_eq!(ids(&note_scoped["results"]), ["@I1@"]);
    assert_eq!(note_scoped["results"][0]["matchField"], "note");
    let note_prefix = json(&tree.search_scoped("nota:argelia", "all", 20));
    assert_eq!(ids(&note_prefix["results"]), ["@I1@"]);
}

#[test]
fn imports_windows_1252_and_latin1_gedcom_files() {
    let mut cp1252 = Vec::new();
    cp1252.extend_from_slice(b"0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR ANSI\n");
    cp1252.extend_from_slice(b"0 @I1@ INDI\n1 NAME Mar");
    cp1252.push(0xed); // í
    cp1252.extend_from_slice(b"a /Pe");
    cp1252.push(0xf1); // ñ
    cp1252.extend_from_slice(b"a/\n1 BIRT\n2 DATE 1900\n2 PLAC Espa");
    cp1252.push(0xf1);
    cp1252.extend_from_slice(b"a\n1 NOTE Precio 100");
    cp1252.push(0x80); // €
    cp1252.extend_from_slice(b" ");
    cp1252.push(0x93); // “
    cp1252.extend_from_slice(b"cita");
    cp1252.push(0x94); // ”
    cp1252.extend_from_slice(b"\n0 TRLR\n");
    let tree = Tree::parse(&cp1252).unwrap();
    let details = json(&tree.details("@I1@").unwrap());
    assert_eq!(details["name"], "María Peña");
    assert_eq!(details["events"][0]["place"], "España");
    assert_eq!(details["notes"][0], "Precio 100€ “cita”");
    assert_eq!(ids(&json(&tree.search("maria pena", 10))), ["@I1@"]);
    assert_eq!(json(&tree.stats())["warningCount"], 0);

    let mut latin1 = Vec::new();
    latin1.extend_from_slice(b"0 HEAD\n1 CHAR LATIN1\n0 @I1@ INDI\n1 NAME Jos");
    latin1.push(0xe9);
    latin1.extend_from_slice(b" /Mu");
    latin1.push(0xf1);
    latin1.extend_from_slice(b"oz/\n1 BIRT\n2 PLAC C");
    latin1.push(0xe1);
    latin1.extend_from_slice(b"diz\n0 TRLR\n");
    let latin_tree = Tree::parse(&latin1).unwrap();
    let latin_details = json(&latin_tree.details("@I1@").unwrap());
    assert_eq!(latin_details["name"], "José Muñoz");
    assert_eq!(latin_details["events"][0]["place"], "Cádiz");
    assert_eq!(json(&latin_tree.stats())["warningCount"], 0);

    let mut fallback = Vec::new();
    fallback.extend_from_slice(b"0 HEAD\n0 @I1@ INDI\n1 NAME Pe");
    fallback.push(0xf1);
    fallback.extend_from_slice(b"a\n0 TRLR\n");
    let fallback_tree = Tree::parse(&fallback).unwrap();
    let fallback_details = json(&fallback_tree.details("@I1@").unwrap());
    assert_eq!(fallback_details["name"], "Peña");
    assert_eq!(json(&fallback_tree.stats())["warningCount"], 1);
}

#[test]
fn imports_ansel_spanish_diacritics_and_special_letters() {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR ANSEL\n0 @I1@ INDI\n1 NAME Mar");
    bytes.extend_from_slice(&[0xe2, b'i']); // í
    bytes.extend_from_slice(b"a /Pe");
    bytes.extend_from_slice(&[0xe4, b'n']); // ñ
    bytes.extend_from_slice(b"a/\n1 BIRT\n2 DATE 1900\n2 PLAC ");
    bytes.extend_from_slice(&[0xe2, b'A']); // Á
    bytes.extend_from_slice(b"vila\n1 NOTE ");
    bytes.push(0xc5); // ¿
    bytes.extend_from_slice(b"Qu");
    bytes.extend_from_slice(&[0xe2, b'e']); // é
    bytes.extend_from_slice(b"? ");
    bytes.push(0xc6); // ¡
    bytes.extend_from_slice(b"S");
    bytes.extend_from_slice(&[0xe2, b'i']); // í
    bytes.extend_from_slice(b"! Stra");
    bytes.push(0xc7); // ß
    bytes.extend_from_slice(b"e\n0 @I2@ INDI\n1 NAME ");
    bytes.push(0xa1); // Ł
    bytes.extend_from_slice(b"ukasz /");
    bytes.push(0xa2); // Ø
    bytes.extend_from_slice(b"stergaard/\n0 TRLR\n");
    let tree = Tree::parse(&bytes).unwrap();
    let first = json(&tree.details("@I1@").unwrap());
    assert_eq!(first["name"], "María Peña");
    assert_eq!(first["events"][0]["place"], "Ávila");
    assert_eq!(first["notes"][0], "¿Qué? ¡Sí! Straße");
    let second = json(&tree.details("@I2@").unwrap());
    assert_eq!(second["name"], "Łukasz Østergaard");
    assert_eq!(ids(&json(&tree.search("maria pena", 10))), ["@I1@"]);
    assert_eq!(json(&tree.stats())["warningCount"], 0);
}

#[test]
fn supports_gedcom7_part_fact_and_occupation_scope_accuracy() {
    let input = "\
0 HEAD
1 GEDC
2 VERS 7.0
0 @I1@ INDI
1 NAME Juan /Pérez/
1 FACT Carpintero
2 DATE 1920
0 @I2@ INDI
1 NAME Ana /López/
1 FACT Profesora
2 TYPE Occupation
0 @I3@ INDI
1 NAME Bebé /Pérez/
1 BIRT Nacimiento
2 DATE 1925
1 DEAT Accidente
1 FACT 1943
2 TYPE Military Service
0 @F1@ FAM
1 PART @I1@
1 PART @I2@
1 CHIL @I3@
1 MARR
2 DATE 1919
0 TRLR
";
    let tree = Tree::parse(input.as_bytes()).unwrap();
    let juan = json(&tree.details("@I1@").unwrap());
    assert_eq!(juan["events"][0]["kind"], "FACT");
    assert_eq!(juan["events"][0]["value"], "Carpintero");
    assert_eq!(juan["events"][0]["date"], "1920");
    let ana = json(&tree.details("@I2@").unwrap());
    assert_eq!(ana["events"][0]["kind"], "Occupation");
    assert_eq!(ana["events"][0]["value"], "Profesora");
    let bebe = json(&tree.details("@I3@").unwrap());
    assert_eq!(bebe["events"][0]["kind"], "BIRT");
    assert_eq!(bebe["events"][0]["value"], "Nacimiento");
    assert_eq!(bebe["events"][2]["kind"], "Military Service");
    assert_eq!(juan["families"][0]["adults"][0]["id"], "@I2@");
    assert_eq!(juan["families"][0]["children"][0]["id"], "@I3@");
    assert_eq!(ana["families"][0]["adults"][0]["id"], "@I1@");

    let carpenter = json(&tree.search_scoped("carpintero", "occupation", 20));
    assert_eq!(ids(&carpenter["results"]), ["@I1@"]);
    assert_eq!(carpenter["results"][0]["matchField"], "occupation");
    assert_eq!(carpenter["results"][0]["matchText"], "Carpintero");
    let teacher = json(&tree.search_scoped("profesora", "occupation", 20));
    assert_eq!(ids(&teacher["results"]), ["@I2@"]);
    assert_eq!(teacher["results"][0]["matchField"], "occupation");
    assert!(
        ids(&json(&tree.search_scoped("nacimiento", "occupation", 20))["results"]).is_empty()
    );
    assert!(ids(&json(&tree.search_scoped("accidente", "occupation", 20))["results"]).is_empty());
    assert!(ids(&json(&tree.search_scoped("military", "occupation", 20))["results"]).is_empty());
}

#[test]
fn falls_back_to_given_and_surname_subtags_when_name_is_missing_or_unslashed() {
    let input = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME
2 GIVN Juan
2 SURN Pérez
0 @I2@ INDI
1 NAME María
2 GIVN María
2 SURN Gómez
0 @I3@ INDI
1 NAME //
2 GIVN Ana
2 SURN Ruiz
0 @I4@ INDI
1 NAME Pedro /Sánchez/
2 GIVN Pedro
2 SURN Sánchez
0 TRLR
";
    let tree = Tree::parse(input.as_bytes()).unwrap();
    assert_eq!(json(&tree.details("@I1@").unwrap())["name"], "Juan Pérez");
    assert_eq!(json(&tree.details("@I2@").unwrap())["name"], "María Gómez");
    assert_eq!(json(&tree.details("@I3@").unwrap())["name"], "Ana Ruiz");
    let pedro = json(&tree.details("@I4@").unwrap());
    assert_eq!(pedro["name"], "Pedro Sánchez");
    assert!(pedro.get("alternateNames").is_none());
    assert_eq!(ids(&json(&tree.search("juan perez", 10))), ["@I1@"]);
    assert_eq!(ids(&json(&tree.search("maria gomez", 10))), ["@I2@"]);
}

#[test]
fn parses_double_year_and_julian_dates_for_timeline_and_search() {
    let input = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Antiguo /Uno/
1 BIRT
2 DATE @#DJULIAN@ 12 FEB 1720/21
0 @I2@ INDI
1 NAME Antiguo /Dos/
1 BIRT
2 DATE 1720/1721
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE @#DJULIAN@ 1720/21
0 TRLR
";
    let tree = Tree::parse(input.as_bytes()).unwrap();
    let report = json(&tree.insights("@I1@").unwrap());
    let timeline = report["timeline"].as_array().unwrap();
    assert_eq!(timeline.len(), 3);
    assert!(timeline.iter().all(|item| item["year"] == 1720));
    assert!(
        timeline
            .iter()
            .any(|item| item["date"] == "@#DJULIAN@ 12 FEB 1720/21" && item["month"] == 2 && item["day"] == 12)
    );
    let found = json(&tree.search_scoped("1720-1720", "date", 20));
    assert_eq!(ids(&found["results"]), ["@I1@", "@I2@"]);
}

#[test]
fn insights_skip_quality_warnings_for_bounded_and_wide_range_dates() {
    let input = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Hijo /Límite/
1 SEX M
1 BIRT
2 DATE BEF 1800
1 DEAT
2 DATE BEF 1830
0 @I2@ INDI
1 NAME Padre /Límite/
1 SEX M
1 BIRT
2 DATE BEF 1800
1 DEAT
2 DATE BEF 1950
0 @F1@ FAM
1 HUSB @I2@
1 CHIL @I1@
0 @I3@ INDI
1 NAME Madre /Póstuma/
1 SEX F
1 DEAT
2 DATE BEF 1850
0 @I4@ INDI
1 NAME Hija /Póstuma/
1 SEX F
1 BIRT
2 DATE BEF 1900
0 @F2@ FAM
1 WIFE @I3@
1 CHIL @I4@
0 @I5@ INDI
1 NAME Progenitor /Rango/
1 SEX M
1 BIRT
2 DATE BET 1800 AND 1830
0 @I6@ INDI
1 NAME Hijo /Rango/
1 SEX M
1 BIRT
2 DATE BET 1800 AND 1810
0 @F3@ FAM
1 HUSB @I5@
1 CHIL @I6@
0 TRLR
";
    let tree = Tree::parse(input.as_bytes()).unwrap();
    let report = json(&tree.insights("@I1@").unwrap());
    let codes: Vec<_> = report["issues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|issue| issue["code"].as_str().unwrap())
        .collect();
    for forbidden in [
        "death_before_birth",
        "implausible_age",
        "child_before_parent",
        "young_parent",
        "older_mother",
        "birth_after_parent_death",
    ] {
        assert!(!codes.contains(&forbidden), "{forbidden}: {codes:?}");
    }

    let exact = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Hijo /Exacto/
1 SEX M
1 BIRT
2 DATE 1900
1 DEAT
2 DATE 1890
0 @I2@ INDI
1 NAME Padre /Exacto/
1 SEX M
1 BIRT
2 DATE 1920
0 @F1@ FAM
1 HUSB @I2@
1 CHIL @I1@
0 TRLR
";
    let exact_tree = Tree::parse(exact.as_bytes()).unwrap();
    let exact_report = json(&exact_tree.insights("@I1@").unwrap());
    let exact_codes: Vec<_> = exact_report["issues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|issue| issue["code"].as_str().unwrap())
        .collect();
    assert!(exact_codes.contains(&"death_before_birth"));
    assert!(exact_codes.contains(&"child_before_parent"));
}

#[test]
fn insights_caps_large_timeline_to_500_sorted_events() {
    let mut gedcom = String::from("0 HEAD\n1 CHAR UTF-8\n");
    for index in 0..520 {
        gedcom.push_str(&format!(
            "0 @I{index}@ INDI\n1 NAME Persona {index}\n1 BIRT\n2 DATE {}\n",
            1700 + index % 250
        ));
    }
    gedcom.push_str("0 TRLR\n");
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();
    let report = json(&tree.insights("@I0@").unwrap());
    let timeline = report["timeline"].as_array().unwrap();
    assert_eq!(timeline.len(), 500);
    assert!(timeline.windows(2).all(|pair| {
        let first = (
            pair[0]["year"].as_i64().unwrap(),
            pair[0]["month"].as_i64().unwrap(),
            pair[0]["day"].as_i64().unwrap(),
            pair[0]["kind"].as_str().unwrap(),
        );
        let second = (
            pair[1]["year"].as_i64().unwrap(),
            pair[1]["month"].as_i64().unwrap(),
            pair[1]["day"].as_i64().unwrap(),
            pair[1]["kind"].as_str().unwrap(),
        );
        first <= second
    }));
}

#[test]
fn parses_gedcom7_crop_and_legacy_position_per_person_for_group_photos() {
    let gedcom = "\
0 HEAD
1 CHAR UTF-8
0 @M1@ OBJE
1 FILE fotos/familia-1920.jpg
2 TITL Foto familiar
0 @I1@ INDI
1 NAME Juan /Vidal/
1 OBJE @M1@
2 _PRIM Y
2 CROP
3 LEFT 120
3 TOP 45
3 WIDTH 210
3 HEIGHT 220
0 @I2@ INDI
1 NAME Maria /Ivars/
1 OBJE @M1@
2 _PRIM Y
2 _POSITION 0.55 0.12 0.85 0.52
0 @I3@ INDI
1 NAME Pedro /Vidal/
1 OBJE
2 FILE fotos/pedro.jpg
2 _POSITION 40,20,240,260
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();
    let layout = json(&tree.layout("@I1@", "relatives", 0, "{}", false).unwrap());
    let nodes = layout["nodes"].as_array().unwrap();
    let crop_of = |id: &str, path: &str| {
        nodes.iter().find(|n| n["id"] == id).unwrap()["portraitCrops"][path].clone()
    };

    let juan_crop = crop_of("@I1@", "fotos/familia-1920.jpg");
    assert_eq!(juan_crop["x"].as_f64().unwrap(), 120.0);
    assert_eq!(juan_crop["y"].as_f64().unwrap(), 45.0);
    assert_eq!(juan_crop["width"].as_f64().unwrap(), 210.0);
    assert_eq!(juan_crop["height"].as_f64().unwrap(), 220.0);
    assert!(juan_crop.get("normalized").is_none());

    let maria_crop = crop_of("@I2@", "fotos/familia-1920.jpg");
    assert!((maria_crop["x"].as_f64().unwrap() - 0.55).abs() < 1e-4);
    assert!((maria_crop["y"].as_f64().unwrap() - 0.12).abs() < 1e-4);
    assert!((maria_crop["width"].as_f64().unwrap() - 0.30).abs() < 1e-4);
    assert!((maria_crop["height"].as_f64().unwrap() - 0.40).abs() < 1e-4);
    assert_eq!(maria_crop["normalized"].as_bool(), Some(true));

    let pedro_details = json(&tree.details("@I3@").unwrap());
    let pedro_media = &pedro_details["media"][0];
    assert_eq!(pedro_media["crop"]["x"].as_f64().unwrap(), 40.0);
    assert_eq!(pedro_media["crop"]["y"].as_f64().unwrap(), 20.0);
    assert_eq!(pedro_media["crop"]["width"].as_f64().unwrap(), 200.0);
    assert_eq!(pedro_media["crop"]["height"].as_f64().unwrap(), 240.0);
}

#[test]
fn details_builds_chronological_life_timeline_with_ages_and_family_events() {
    let gedcom = "\
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Elena /Romero Vidal/
1 SEX F
1 DEAT
2 DATE 10 MAY 2020
2 PLAC Valencia, España
1 BURI
2 DATE 12 MAY 2020
2 PLAC Cementerio General, Valencia
1 OCCU Profesora
1 BIRT
2 DATE 12 MAY 1958
2 PLAC Valencia, España
1 BAPM
2 DATE 20 MAY 1958
1 RESI
2 DATE 1975
2 PLAC Madrid, España
0 @I2@ INDI
1 NAME Gabriel /Navarro/
1 SEX M
0 @I3@ INDI
1 NAME Mateo /Navarro Romero/
1 SEX M
1 BIRT
2 DATE 15 JUN 1985
2 PLAC Valencia, España
0 @I4@ INDI
1 NAME Hijo SinFecha /Navarro/
1 BIRT
2 DATE (desconocida)
0 @I5@ INDI
1 NAME Hijo Postumo /Navarro Romero/
1 BIRT
2 DATE 20 AUG 2020
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I1@
1 CHIL @I3@
1 CHIL @I4@
1 CHIL @I5@
1 MARR
2 DATE 14 MAY 1982
2 PLAC Alacant, España
1 DIV
2 DATE ABT 1991
0 TRLR
";
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();
    let details = json(&tree.details("@I1@").unwrap());
    let timeline = details["timeline"].as_array().unwrap();

    let kinds: Vec<_> = timeline
        .iter()
        .map(|ev| ev["kind"].as_str().unwrap())
        .collect();
    assert_eq!(
        kinds,
        [
            "BIRT",
            "BAPM",
            "RESI",
            "MARR",
            "CHIL_BIRT",
            "DIV",
            "DEAT",
            "BURI",
            "CHIL_BIRT",
            "OCCU"
        ]
    );

    // BIRT has no age pill
    assert!(timeline[0].get("ageYears").is_none());
    assert_eq!(timeline[0]["year"], 1958);

    // BAPM 8 days after birth -> exact 0 years (< 1 año)
    assert_eq!(timeline[1]["ageYears"], 0);
    assert!(timeline[1].get("ageApprox").is_none());

    // RESI with year-only date -> approximate age 17
    assert_eq!(timeline[2]["ageYears"], 17);
    assert_eq!(timeline[2]["ageApprox"], true);

    // MARR on 14 MAY 1982 (2 days after 24th birthday) -> exact 24, includes partner
    assert_eq!(timeline[3]["ageYears"], 24);
    assert!(timeline[3].get("ageApprox").is_none());
    assert_eq!(timeline[3]["related"][0]["id"], "@I2@");

    // CHIL_BIRT on 15 JUN 1985 -> exact 27, includes child
    assert_eq!(timeline[4]["ageYears"], 27);
    assert!(timeline[4].get("ageApprox").is_none());
    assert_eq!(timeline[4]["related"][0]["id"], "@I3@");

    // DIV ABT 1991 -> approximate age 33
    assert_eq!(timeline[5]["ageYears"], 33);
    assert_eq!(timeline[5]["ageApprox"], true);

    // DEAT on 10 MAY 2020 (2 days before 62nd birthday) -> exact 61
    assert_eq!(timeline[6]["ageYears"], 61);
    assert!(timeline[6].get("ageApprox").is_none());

    // Post-mortem BURI omits age
    assert!(timeline[7].get("ageYears").is_none());

    // Same-year posthumous child birth (Aug 2020 after May 2020 death) omits age
    assert_eq!(timeline[8]["related"][0]["id"], "@I5@");
    assert!(timeline[8].get("ageYears").is_none());

    // Undated OCCU sorts after dated events with no year or age (unparseable child birth excluded)
    assert!(timeline[9].get("year").is_none());
    assert!(timeline[9].get("ageYears").is_none());
    assert_eq!(timeline[9]["value"], "Profesora");
}

#[test]
fn directory_indexes_all_surnames_and_places_with_particles_and_chronology() {
    let mut gedcom = String::from("0 HEAD\n1 CHAR UTF-8\n");
    // 14 distinct surnames (> insights top-12 cap) plus compound particle & accent variants
    for i in 1..=14 {
        gedcom.push_str(&format!(
            "0 @I{i}@ INDI\n1 NAME Persona{i} /Apellido{i:02}/\n1 BIRT\n2 DATE {}\n2 PLAC Pueblo{i:02}, España\n",
            1800 + i * 5
        ));
    }
    gedcom.push_str(
        "0 @I20@ INDI\n1 NAME Alonso /de Requena/\n1 BIRT\n2 DATE 1750\n2 PLAC Parroquia de San Juan, València, Valencia, España\n\
         0 @I21@ INDI\n1 NAME Juana /de Requena Gómez/\n1 BIRT\n2 DATE 1720\n2 PLAC Valencia, España\n\
         0 @I22@ INDI\n1 NAME Pedro /García/\n1 BIRT\n2 DATE 1890\n\
         0 @I23@ INDI\n1 NAME María /Garcia/\n1 BIRT\n2 DATE 1885\n\
         0 @F1@ FAM\n1 HUSB @I22@\n1 WIFE @I23@\n1 MARR\n2 DATE 1912\n2 PLAC Benissa, Alicante, España\n\
         0 TRLR\n",
    );
    let tree = Tree::parse(gedcom.as_bytes()).unwrap();
    let dir = json(&tree.directory());

    assert_eq!(dir["totalPeople"], 18);
    let surnames = dir["surnames"].as_array().unwrap();
    let places = dir["places"].as_array().unwrap();

    // Contains ALL 16 distinct surnames (14 + de Requena + García), not capped at 12
    assert_eq!(surnames.len(), 16);
    // Contains ALL 16 distinct localities (14 + València/Valencia + Benissa from MARR)
    assert_eq!(places.len(), 16);

    let requena = surnames
        .iter()
        .find(|entry| entry["normalized"] == "de requena")
        .expect("compound surname particle preserved");
    assert_eq!(requena["count"], 2);
    assert_eq!(requena["earliestYear"], 1720);
    assert_eq!(requena["latestYear"], 1750);
    // Chronologically sorted by birth year: Juana (1720) before Alonso (1750)
    assert_eq!(ids(&requena["people"]), ["@I21@", "@I20@"]);

    let garcia = surnames
        .iter()
        .find(|entry| entry["normalized"] == "garcia")
        .expect("accented and unaccented surname merged");
    assert_eq!(garcia["count"], 2);
    assert_eq!(ids(&garcia["people"]), ["@I23@", "@I22@"]);

    let valencia = places
        .iter()
        .find(|entry| entry["normalized"] == "valencia")
        .expect("accented València and Valencia merged");
    assert_eq!(valencia["count"], 2);

    let benissa = places
        .iter()
        .find(|entry| entry["normalized"] == "benissa")
        .expect("marriage place indexed for both spouses");
    assert_eq!(benissa["count"], 2);
    assert_eq!(benissa["earliestYear"], 1912);
}
