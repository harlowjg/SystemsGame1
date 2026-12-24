use sg_core::catalog::{Catalog, Dir, LinkKind, Side};
use sg_core::ids::NodeId;

const SLICE_KINDS: [&str; 18] = [
    "solar", "wind", "conv-12-48", "conv-24-48", "battery", "hematite-source", "smelter",
    "tank-fe", "tank-o", "press", "assembler", "crate", "belt-split", "pipe-split",
    "belt-merge", "pipe-merge", "readout", "switch",
];

#[test]
fn catalog_has_all_slice_kinds() {
    let c = Catalog::builtin();
    for k in SLICE_KINDS {
        assert!(c.get(k).is_some(), "missing kind {k}");
    }
}

#[test]
fn ports_follow_side_rule() {
    let c = Catalog::builtin();
    for (kind, def) in &c.kinds {
        for p in &def.ports {
            let want = match (p.kind, p.dir) {
                (LinkKind::Data, Dir::In) => Side::Top,
                (LinkKind::Data, Dir::Out) => Side::Bottom,
                (_, Dir::In) => Side::Left,
                (_, Dir::Out) => Side::Right,
            };
            assert_eq!(p.side, want, "{kind}.{} on wrong side", p.id);
        }
    }
}

#[test]
fn cable_ports_have_volts_others_dont() {
    let c = Catalog::builtin();
    for (kind, def) in &c.kinds {
        for p in &def.ports {
            assert_eq!(p.kind == LinkKind::Cable, p.volts.is_some(), "{kind}.{}", p.id);
        }
    }
}

#[test]
fn press_ports() {
    let c = Catalog::builtin();
    let press = c.get("press").unwrap();
    let inp = press.ports.iter().find(|p| p.id == "in").unwrap();
    assert_eq!(inp.accepts, vec!["Fe".to_string()]);
    let out = press.ports.iter().find(|p| p.id == "out").unwrap();
    assert_eq!(out.kind, LinkKind::Belt);
}

#[test]
fn ids_serialize() {
    let s = serde_json::to_string(&NodeId(7)).unwrap();
    assert_eq!(s, "\"n7\"");
    let back: NodeId = serde_json::from_str(&s).unwrap();
    assert_eq!(back, NodeId(7));
}

#[test]
fn every_kind_has_a_known_category() {
    let c = Catalog::builtin();
    for k in c.kinds.values() {
        assert!(["power", "ore", "manufacturing", "storage", "logistics", "control", "test"].contains(&k.category.as_str()), "{}", k.kind);
    }
    assert_eq!(c.get("smelter").unwrap().category, "ore");
    assert_eq!(c.get("bus-48").unwrap().category, "power");
}

#[test]
fn order_follows_the_file() {
    let c = Catalog::builtin();
    assert!(c.get("solar").unwrap().order < c.get("smelter").unwrap().order);
    assert!(c.get("smelter").unwrap().order < c.get("bus-12").unwrap().order);
}

#[test]
fn unknown_category_refused() {
    let t = "[[kind]]\nkind = \"x\"\nname = \"X\"\ncategory = \"food\"\nw = 10\nh = 10\nports = []\n";
    assert!(Catalog::from_toml(t).is_err());
}
