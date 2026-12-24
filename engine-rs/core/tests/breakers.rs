mod common;
use common::*;
use sg_core::catalog::{Catalog, BUILTIN_TOML};
use sg_core::control::{readouts, update_data};
use sg_core::error::ErrorCode;
use sg_core::world::{breaker_closed, World};

const DT: f64 = 3.0;

fn inbuf(w: &World, id: sg_core::ids::NodeId, port: &str, mat: &str) -> f64 {
    w.nodes[&id].st.inbuf.get(port).and_then(|m| m.get(mat)).copied().unwrap_or(0.0)
}

/// battery → breaker-48 → smelter.
fn breaker_line(w: &mut World) -> (sg_core::ids::NodeId, sg_core::ids::NodeId) {
    let (b, br, sm) = (at(w, "battery"), at(w, "breaker-48"), at(w, "smelter"));
    wire(w, b, "pout", br, "pin");
    wire(w, br, "pout", sm, "pin");
    (br, sm)
}

#[test]
fn closed_breaker_joins_power() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (_, sm) = breaker_line(&mut w);
    sg_core::power::solve(&mut w, DT);
    assert!((w.nodes[&sm].st.watts - 250.0).abs() < 1e-9, "{}", w.nodes[&sm].st.watts);
}

#[test]
fn open_breaker_cuts_power() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (br, sm) = breaker_line(&mut w);
    w.set_knob(br, "on", 0.0).unwrap();
    sg_core::power::solve(&mut w, DT);
    assert_eq!(w.nodes[&sm].st.watts, 0.0);
}

#[test]
fn unconnected_run_is_ignored() {
    let mut w = world();
    let br = at(&mut w, "breaker-48");
    update_data(&mut w);
    assert!(breaker_closed(&w, &w.nodes[&br]));
}

#[test]
fn run_low_opens_breaker() {
    let mut w = world();
    let (br, sw) = (at(&mut w, "breaker-48"), at(&mut w, "switch"));
    wire(&mut w, sw, "d", br, "run");
    update_data(&mut w);
    assert!(!breaker_closed(&w, &w.nodes[&br]));
    w.set_knob(sw, "on", 1.0).unwrap();
    update_data(&mut w);
    assert!(breaker_closed(&w, &w.nodes[&br]));
}

#[test]
fn breaker_loop_check_assumes_closed() {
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
    let (b1, c1, b2, c2, br) =
        (at(&mut w, "battery"), at(&mut w, "conv-48-48"), at(&mut w, "battery"), at(&mut w, "conv-48-48"), at(&mut w, "breaker-48"));
    w.set_knob(br, "on", 0.0).unwrap();
    wire(&mut w, b1, "pout", c1, "pin");
    wire(&mut w, c1, "pout", b2, "pin");
    wire(&mut w, b2, "pout", c2, "pin");
    wire(&mut w, c2, "pout", br, "pin");
    let e = w.connect(pr(br, "pout"), pr(b1, "pin")).unwrap_err();
    assert_eq!(e.code, ErrorCode::Refused);
    assert!(e.message.contains("loop"), "{}", e.message);
}

#[test]
fn breaker_reads_power_through() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (br, sm) = breaker_line(&mut w);
    w.nets = sg_core::power::solve(&mut w, DT);
    let r = readouts(&w, br);
    assert!((r["w"] - w.nodes[&sm].st.watts).abs() < 1e-9, "through {} vs {}", r["w"], w.nodes[&sm].st.watts);
    assert_eq!(r["state"], 1.0);
    w.set_knob(br, "on", 0.0).unwrap();
    w.nets = sg_core::power::solve(&mut w, DT);
    assert_eq!(readouts(&w, br)["w"], 0.0);
    assert_eq!(readouts(&w, br)["state"], 0.0);
}

#[test]
fn closed_valve_blocks_upstream() {
    let mut w = world();
    let (t, v, p) = (at(&mut w, "tank-fe"), at(&mut w, "valve"), at(&mut w, "press"));
    set_out(&mut w, t, "out", "Fe", 1000.0);
    wire(&mut w, t, "out", v, "in");
    wire(&mut w, v, "out", p, "in");
    w.set_knob(v, "open", 0.0).unwrap();
    for _ in 0..20 {
        w.step();
    }
    assert_eq!(inbuf(&w, p, "in", "Fe"), 0.0);
    assert!(inbuf(&w, v, "in", "Fe") <= 5.0 + 1e-9);
    w.set_knob(v, "open", 1.0).unwrap();
    for _ in 0..5 {
        w.step();
    }
    assert!(inbuf(&w, p, "in", "Fe") > 0.0);
    assert!(readouts(&w, v)["flow"] > 0.0);
}

/// battery at (0,0), its pout at (120,40); smelter at (600,200), its pin at (600,230);
/// the cable runs through bend points (300,40) and (300,230).
fn bent_cable(w: &mut World) -> (sg_core::ids::NodeId, sg_core::ids::NodeId, sg_core::ids::LinkId) {
    let b = w.place("battery", 0.0, 0.0).unwrap();
    let sm = w.place("smelter", 600.0, 200.0).unwrap();
    let l = wire(w, b, "pout", sm, "pin");
    w.set_route(l, vec![[300.0, 40.0], [300.0, 230.0]]).unwrap();
    (b, sm, l)
}

#[test]
fn splice_breaker_into_cable() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (b, sm, l) = bent_cable(&mut w);
    let br = w.splice("breaker-48", l, 300.0, 135.0).unwrap();
    assert_eq!((w.nodes[&br].x, w.nodes[&br].y), (270.0, 115.0));
    assert!(!w.links.contains_key(&l));
    let first = w.links.values().find(|k| k.from == pr(b, "pout")).expect("battery → breaker");
    assert_eq!(first.to, pr(br, "pin"));
    assert_eq!(first.via, vec![[300.0, 40.0]]);
    let second = w.links.values().find(|k| k.to == pr(sm, "pin")).expect("breaker → smelter");
    assert_eq!(second.from, pr(br, "pout"));
    assert_eq!(second.via, vec![[300.0, 230.0]]);
    sg_core::power::solve(&mut w, DT);
    assert!((w.nodes[&sm].st.watts - 250.0).abs() < 1e-9);
}

#[test]
fn splice_refusals_change_nothing() {
    let mut w = world();
    let (_, _, cable) = bent_cable(&mut w);
    let (t, p) = (at(&mut w, "tank-fe"), at(&mut w, "press"));
    let pipe = wire(&mut w, t, "out", p, "in");
    let (pr_, asm) = (at(&mut w, "press"), at(&mut w, "assembler"));
    let belt = wire(&mut w, pr_, "out", asm, "in");
    let before = w.save_json();
    for (kind, link) in [("breaker-12", cable), ("valve", cable), ("breaker-48", pipe), ("valve", belt)] {
        assert!(w.splice(kind, link, 300.0, 135.0).is_err(), "{kind} on {link}");
        assert_eq!(w.save_json(), before, "{kind} on {link} changed the world");
    }
    assert!(w.splice("valve", sg_core::ids::LinkId(999), 0.0, 0.0).is_err());
    assert_eq!(w.save_json(), before);
}
