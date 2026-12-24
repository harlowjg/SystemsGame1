mod common;
use common::*;
use sg_core::control::readouts;
use sg_core::ids::NodeId;
use sg_core::items::{BeltItem, SPACING};
use sg_core::world::World;

fn battery_to(w: &mut World, load: NodeId) -> NodeId {
    let b = at(w, "battery");
    wire(w, b, "pout", load, "pin");
    b
}

#[test]
fn load_bank_draws_its_watts() {
    let mut w = world();
    let l = at(&mut w, "load-48");
    w.set_knob(l, "watts", 400.0).unwrap();
    let b = battery_to(&mut w, l);
    w.refresh_nets();
    assert_eq!(w.nodes[&l].st.watts, 400.0);
    assert_eq!(w.nodes[&b].st.watts, -400.0);
    for _ in 0..1200 {
        w.step();
    }
    assert!((readouts(&w, l)["wh"] - 400.0).abs() < 1e-6, "{}", readouts(&w, l)["wh"]);
    assert_eq!(readouts(&w, l)["w"], 400.0);
}

#[test]
fn load_bank_shares_a_short_network() {
    let mut w = world();
    let (l1, l2) = (at(&mut w, "load-48"), at(&mut w, "load-48"));
    for l in [l1, l2] {
        w.set_knob(l, "watts", 800.0).unwrap();
    }
    let b = at(&mut w, "battery");
    fan_out(&mut w, b, "pout", &[(l1, "pin"), (l2, "pin")]);
    w.step();
    for l in [l1, l2] {
        assert!((w.nodes[&l].st.power_r - 1000.0 / 1600.0).abs() < 1e-9, "{}", w.nodes[&l].st.power_r);
        assert!((w.nodes[&l].st.watts - 500.0).abs() < 1e-9);
    }
}

#[test]
fn load_bank_off_draws_nothing() {
    let mut w = world();
    let l = at(&mut w, "load-48");
    w.set_knob(l, "on", 0.0).unwrap();
    battery_to(&mut w, l);
    w.step();
    assert_eq!(w.nodes[&l].st.watts, 0.0);
}

fn tank_to_drain(w: &mut World, rate: f64) -> (NodeId, NodeId) {
    let (t, d) = (at(w, "tank-fe"), at(w, "drain"));
    set_out(w, t, "out", "Fe", 100.0);
    wire(w, t, "out", d, "in");
    w.set_knob(d, "rate", rate).unwrap();
    (t, d)
}

#[test]
fn drain_takes_at_its_rate() {
    let mut w = world();
    let (t, d) = tank_to_drain(&mut w, 30.0);
    w.step();
    assert!((kg(&w, t, "out", "Fe") - (100.0 - 30.0 * 3.0 / 60.0)).abs() < 1e-9);
    assert!((w.nodes[&d].st.taken - 1.5).abs() < 1e-9);
    assert!((readouts(&w, d)["rate"] - 30.0).abs() < 1e-9);
    assert!((readouts(&w, d)["taken"] - 1.5).abs() < 1e-9);
}

#[test]
fn item_sink_limits_rate() {
    let mut w = world();
    let (c, s) = (at(&mut w, "crate"), at(&mut w, "item-sink"));
    w.nodes.get_mut(&c).unwrap().st.fifo = vec!["plate".to_string(); 200];
    w.nodes.get_mut(&c).unwrap().st.counts.insert("plate".into(), 200);
    let l = wire(&mut w, c, "out", s, "in");
    // Belts carry at most 2.5 items a game minute (24 px apart at 1 px/s), so test below that.
    w.set_knob(s, "rate", 1.0).unwrap();
    for _ in 0..60 {
        w.step();
    }
    let t0 = w.nodes[&s].st.taken;
    let mut backed_up = false;
    for _ in 0..240 {
        w.step();
        backed_up |= w.links[&l].blocked;
    }
    // 12 game minutes at 1 a minute.
    let got = w.nodes[&s].st.taken - t0;
    assert!((11.0..=13.0).contains(&got), "{got}");
    assert!((1.0..=2.0).contains(&readouts(&w, s)["rate"]), "{}", readouts(&w, s)["rate"]);
    // What it can't take backs up; nothing vanishes.
    assert!(backed_up);
    let held = w.nodes[&c].st.fifo.len() + w.nodes[&c].st.outq.get("out").map_or(0, |q| q.len()) + w.links[&l].items.len();
    assert_eq!(held as f64 + w.nodes[&s].st.taken, 200.0);
}

#[test]
fn set_input_overrides_rate() {
    let mut w = world();
    let (_, d) = tank_to_drain(&mut w, 30.0);
    let sw = at(&mut w, "switch");
    w.set_knob(sw, "on", 1.0).unwrap();
    wire(&mut w, sw, "d", d, "set");
    w.step();
    w.step();
    assert!((readouts(&w, d)["rate"] - 1.0).abs() < 1e-9, "{}", readouts(&w, d)["rate"]);
}

#[test]
fn run_low_pauses_sink() {
    let mut w = world();
    let (t, d) = tank_to_drain(&mut w, 30.0);
    let sw = at(&mut w, "switch");
    wire(&mut w, sw, "d", d, "run");
    for _ in 0..5 {
        w.step();
    }
    assert_eq!(w.nodes[&d].st.taken, 0.0);
    assert_eq!(kg(&w, t, "out", "Fe"), 100.0);
}

#[test]
fn sinks_not_waste_nor_goal() {
    let mut w = world();
    w.goals.push(sg_core::snapshot::Goal { id: "frames".into(), label: "x".into(), value: 0.0, target: 3.0, done: false });
    let (a, s) = (at(&mut w, "assembler"), at(&mut w, "item-sink"));
    let l = wire(&mut w, a, "out", s, "in");
    let len = w.links[&l].length;
    w.links.get_mut(&l).unwrap().items = (0..3).map(|i| BeltItem { pos: len - SPACING * i as f64, ty: "frame".into() }).collect();
    w.set_knob(s, "rate", 60.0).unwrap();
    for _ in 0..100 {
        w.step();
    }
    assert_eq!(w.nodes[&s].st.taken, 3.0);
    assert_eq!(w.goals[0].value, 0.0);
    assert!(w.nodes.values().all(|n| n.st.vented_kg.is_empty()));
}
