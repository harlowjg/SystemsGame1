mod common;
use common::*;
use sg_core::catalog::{Catalog, BUILTIN_TOML};
use sg_core::error::ErrorCode;
use sg_core::ids::NodeId;
use sg_core::world::World;

#[test]
fn place_returns_increasing_ids() {
    let mut w = world();
    assert_eq!(w.place("solar", 0.0, 0.0).unwrap(), NodeId(1));
    assert_eq!(w.place("solar", 0.0, 100.0).unwrap(), NodeId(2));
}

#[test]
fn place_unknown_kind_not_found() {
    let mut w = world();
    assert_eq!(w.place("warp-drive", 0.0, 0.0).unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn connect_solar_to_conv12() {
    let mut w = world();
    let (s, c) = (at(&mut w, "solar"), at(&mut w, "conv-12-48"));
    assert!(w.connect(pr(s, "pout"), pr(c, "pin")).is_ok());
}

#[test]
fn connect_solar_to_battery_refused_voltage() {
    let mut w = world();
    let (s, b) = (at(&mut w, "solar"), at(&mut w, "battery"));
    let e = w.connect(pr(s, "pout"), pr(b, "pin")).unwrap_err();
    assert_eq!(e.code, ErrorCode::Refused);
    assert!(e.message.contains("volt"), "{}", e.message);
}

#[test]
fn connect_in_to_in_refused() {
    let mut w = world();
    let (a, b) = (at(&mut w, "battery"), at(&mut w, "battery"));
    assert_eq!(w.connect(pr(a, "pin"), pr(b, "pin")).unwrap_err().code, ErrorCode::Refused);
}

#[test]
fn connect_twice_same_port_refused() {
    let mut w = world();
    let (s, t1, t2) = (at(&mut w, "smelter"), at(&mut w, "tank-fe"), at(&mut w, "tank-fe"));
    wire(&mut w, s, "out_fe", t1, "in");
    assert_eq!(w.connect(pr(s, "out_fe"), pr(t2, "in")).unwrap_err().code, ErrorCode::Refused);
}

#[test]
fn cable_port_takes_one_cable() {
    let mut w = world();
    let (s1, s2, c) = (at(&mut w, "solar"), at(&mut w, "solar"), at(&mut w, "conv-12-48"));
    wire(&mut w, s1, "pout", c, "pin");
    let e = w.connect(pr(s2, "pout"), pr(c, "pin")).unwrap_err();
    assert_eq!(e.code, ErrorCode::Refused);
    assert!(e.message.contains("already connected"), "{}", e.message);
}

#[test]
fn bus_bar_joins_taps() {
    let mut w = world();
    let bus = at(&mut w, "bus-12");
    let c = at(&mut w, "conv-12-48");
    let mut panels = vec![];
    for i in 1..=4 {
        let s = at(&mut w, "solar");
        wire(&mut w, s, "pout", bus, &format!("in{i}"));
        panels.push(s);
    }
    wire(&mut w, bus, "out1", c, "pin");
    let nets = w.cable_nets_with(None);
    let net = nets.net_of[&(c, "pin".to_string())];
    for s in panels {
        assert_eq!(nets.net_of[&(s, "pout".to_string())], net);
    }
}

#[test]
fn bus_bars_have_taps_and_voltage() {
    let w = world();
    for (kind, v) in [("bus-12", 12), ("bus-24", 24), ("bus-48", 48)] {
        let def = w.catalog.get(kind).unwrap();
        for i in 1..=4 {
            let p = def.port(&format!("in{i}")).unwrap();
            assert_eq!((p.volts, p.dir), (Some(v), sg_core::catalog::Dir::In));
        }
        for i in 1..=6 {
            let p = def.port(&format!("out{i}")).unwrap();
            assert_eq!((p.volts, p.dir), (Some(v), sg_core::catalog::Dir::Out));
        }
        assert!(def.params.get("watts").is_none());
    }
}

#[test]
fn bus_voltage_checked() {
    let mut w = world();
    let (bus, c) = (at(&mut w, "bus-12"), at(&mut w, "conv-24-48"));
    assert_eq!(w.connect(pr(bus, "out1"), pr(c, "pin")).unwrap_err().code, ErrorCode::Refused);
}

#[test]
fn old_multi_cable_save_still_runs() {
    let mut w = world();
    let (s1, s2, c) = (at(&mut w, "solar"), at(&mut w, "solar"), at(&mut w, "conv-12-48"));
    let l = wire(&mut w, s1, "pout", c, "pin");
    // A save from before one-cable-per-port: a second cable on the same port.
    let mut extra = w.links[&l].clone();
    extra.id = sg_core::ids::LinkId(w.next_link);
    extra.from = pr(s2, "pout");
    w.next_link += 1;
    w.links.insert(extra.id, extra);
    let mut b = World::load_json(&w.save_json()).unwrap();
    for _ in 0..200 {
        b.step();
    }
    let nets = b.cable_nets_with(None);
    assert_eq!(nets.net_of[&(s2, "pout".to_string())], nets.net_of[&(c, "pin".to_string())]);
}

#[test]
fn data_out_fans_out() {
    let mut w = world();
    let (sw, r1, r2) = (at(&mut w, "switch"), at(&mut w, "readout"), at(&mut w, "readout"));
    wire(&mut w, sw, "d", r1, "din");
    assert!(w.connect(pr(sw, "d"), pr(r2, "din")).is_ok());
}

#[test]
fn smelter_fe_to_press_ok() {
    let mut w = world();
    let (s, p) = (at(&mut w, "smelter"), at(&mut w, "press"));
    assert!(w.connect(pr(s, "out_fe"), pr(p, "in")).is_ok());
}

#[test]
fn smelter_o_to_press_refused() {
    let mut w = world();
    let (s, p) = (at(&mut w, "smelter"), at(&mut w, "press"));
    assert_eq!(w.connect(pr(s, "out_o"), pr(p, "in")).unwrap_err().code, ErrorCode::Refused);
}

/// Plan said assembler out → own in; that is refused by the material rule
/// (frame vs plate), so a belt splitter fed back into itself is used instead.
#[test]
fn belt_self_loop_allowed() {
    let mut w = world();
    let sp = at(&mut w, "belt-split");
    assert!(w.connect(pr(sp, "out_a"), pr(sp, "in")).is_ok());
    for _ in 0..100 {
        w.step();
    }
}

#[test]
fn converter_cycle_refused() {
    let extra = r#"
[[kind]]
kind = "conv-48-48"
name = "Test converter"
category = "power"
w = 120
h = 80
params = { max_w = 1000, eff = 0.95 }
ports = [
  { id = "pin", side = "left", dir = "in", kind = "cable", volts = 48 },
  { id = "pout", side = "right", dir = "out", kind = "cable", volts = 48 },
]
"#;
    let cat = Catalog::from_toml(&format!("{BUILTIN_TOML}\n{extra}")).unwrap();
    let mut w = World::with_catalog(1, cat);
    let (b1, c1, b2, c2) = (at(&mut w, "battery"), at(&mut w, "conv-48-48"), at(&mut w, "battery"), at(&mut w, "conv-48-48"));
    wire(&mut w, b1, "pout", c1, "pin");
    wire(&mut w, c1, "pout", b2, "pin");
    wire(&mut w, b2, "pout", c2, "pin");
    let e = w.connect(pr(c2, "pout"), pr(b1, "pin")).unwrap_err();
    assert_eq!(e.code, ErrorCode::Refused);
    assert!(e.message.contains("loop"), "{}", e.message);
}

#[test]
fn remove_node_removes_links() {
    let mut w = world();
    let (s, c, c2) = (at(&mut w, "solar"), at(&mut w, "conv-12-48"), at(&mut w, "conv-12-48"));
    wire(&mut w, s, "pout", c, "pin");
    assert_eq!(w.links.len(), 1);
    w.remove(c).unwrap();
    assert_eq!(w.links.len(), 0);
    assert!(w.connect(pr(s, "pout"), pr(c2, "pin")).is_ok());
}

#[test]
fn move_node_reroutes() {
    let mut w = world();
    let s = w.place("solar", 0.0, 0.0).unwrap();
    let c = w.place("conv-12-48", 300.0, 50.0).unwrap();
    let l = wire(&mut w, s, "pout", c, "pin");
    let before = w.links[&l].length;
    w.move_node(c, 400.0, 50.0).unwrap();
    assert!((w.links[&l].length - (before + 100.0)).abs() < 1e-9);
}

#[test]
fn set_knob_clamps_and_snaps() {
    let mut w = world();
    let p = at(&mut w, "press");
    w.set_knob(p, "speed", 0.6).unwrap();
    assert_eq!(w.nodes[&p].knobs["speed"], 0.5);
    w.set_knob(p, "speed", 7.0).unwrap();
    assert_eq!(w.nodes[&p].knobs["speed"], 1.0);
    assert_eq!(w.set_knob(p, "warp", 1.0).unwrap_err().code, ErrorCode::NotFound);
}

/// Shared with the app's geometry test (v3/fixtures/ports.json).
#[test]
fn port_positions_match_fixture() {
    let text = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/ports.json")).unwrap();
    let cases: Vec<serde_json::Value> = serde_json::from_str(&text).unwrap();
    let cat = Catalog::builtin();
    for c in cases {
        let def = cat.get(c["kind"].as_str().unwrap()).unwrap();
        let (x, y) = sg_core::world::port_pos_in(def, c["x"].as_f64().unwrap(), c["y"].as_f64().unwrap(), c["port"].as_str().unwrap());
        assert_eq!((x, y), (c["expect"][0].as_f64().unwrap(), c["expect"][1].as_f64().unwrap()), "{c}");
    }
}
