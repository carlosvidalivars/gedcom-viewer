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
    let layout = json(&tree.layout("@I-R1@", "relatives", 2, "{}").unwrap());
    let person = &layout["nodes"][0];
    assert_eq!(person["birth"], "BET 1902 AND 1904");
    assert_eq!(person["birthPlace"], "Altea, España");
    assert_eq!(person["death"], "BEF 1980");
    assert_eq!(person["deathPlace"], "Dénia, España");
    assert_eq!(person["occupation"], "Bibliotecaria\nInvestigadora");
    assert_eq!(json(&tree.stats())["warningCount"], 0);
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
    let get = |id, mode, depth, flags| json(&tree.layout(id, mode, depth, flags).unwrap());
    let ancestors = get("@I1@", "ancestors", 2, "{}");
    assert_eq!(ancestors["nodes"].as_array().unwrap().len(), 7);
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
    assert_eq!(ids(&all["nodes"]).len(), 15);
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
    let layout = json(&tree.layout("@I1@", "relatives", 64, "{}").unwrap());
    assert_eq!(ids(&layout["nodes"]).len(), 2);
    assert_eq!(ids(&json(&tree.search("C", 10))), ["@I3@"]);
    assert_eq!(json(&tree.kinship("@I1@", "@I3@").unwrap()), json("[]"));
}

#[test]
fn deep_view_keeps_households_together_without_overlapping_cards() {
    let tree = Tree::parse(DEMO).ok().unwrap();
    let view = json(&tree.layout("@I1@", "relatives", 10, "{}").unwrap());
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
            assert!(pair[1].1 - pair[0].1 >= 299.99);
        }
    }
    assert_eq!(x(&nodes[0]), 0.0);
}
