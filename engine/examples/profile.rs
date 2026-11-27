use linaje_engine::Tree;
use serde::{Deserialize, de::IgnoredAny};
use std::{
    env,
    fmt::Write,
    fs,
    hint::black_box,
    io::{self, Read},
    time::Instant,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stats {
    people: usize,
    families: usize,
    warning_count: usize,
    root: String,
}

#[derive(Deserialize)]
struct View {
    nodes: Vec<IgnoredAny>,
}

fn synthetic(people: usize) -> Vec<u8> {
    let mut gedcom = String::from("0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n");
    for id in 1..=people {
        writeln!(
            gedcom,
            "0 @I{id}@ INDI\n1 NAME Persona /Ejemplo {id}/\n1 BIRT\n2 DATE ABT 1980"
        )
        .unwrap();
    }
    for parent in 1..=people / 2 {
        writeln!(
            gedcom,
            "0 @F{parent}@ FAM\n1 HUSB @I{parent}@\n1 CHIL @I{}@",
            parent * 2
        )
        .unwrap();
        if parent * 2 < people {
            writeln!(gedcom, "1 CHIL @I{}@", parent * 2 + 1).unwrap();
        }
    }
    gedcom.push_str("0 TRLR\n");
    gedcom.into_bytes()
}

fn main() {
    let input = match env::args().nth(1) {
        Some(arg) if arg == "-" => {
            let mut bytes = Vec::new();
            io::stdin()
                .read_to_end(&mut bytes)
                .expect("No se pudo leer el GEDCOM");
            bytes
        }
        Some(arg) => match arg.parse::<usize>() {
            Ok(count) => synthetic(count),
            Err(_) => fs::read(arg).expect("No se pudo leer el GEDCOM"),
        },
        None => synthetic(50_000),
    };
    let start = Instant::now();
    let tree = Tree::parse(&input).unwrap_or_else(|error| panic!("{error}"));
    let import = start.elapsed();
    let stats: Stats = serde_json::from_str(&tree.stats()).unwrap();
    let start = Instant::now();
    let result = tree
        .layout(&stats.root, "relatives", 64, "{}", true)
        .unwrap();
    let layout = start.elapsed();
    let graph: View = serde_json::from_str(&result).unwrap();
    let start = Instant::now();
    for _ in 0..40 {
        black_box(tree.search("xyzxyz", 20));
    }
    println!(
        "{} personas, {} familias, {} avisos, {} nodos en vista, {} bytes JSON. Importación {:.2?}; distribución {:.2?}; búsqueda fallida media {:.2?}.",
        stats.people,
        stats.families,
        stats.warning_count,
        graph.nodes.len(),
        result.len(),
        import,
        layout,
        start.elapsed() / 40,
    );
}
