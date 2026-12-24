mod common;
use common::*;
use sg_core::flow::{move_pipes, produce_flows};
use sg_core::world::World;

const DT: f64 = 3.0;

fn tick(w: &mut World, n: usize) {
    for _ in 0..n {
        produce_flows(w, DT);
        move_pipes(w, DT);
    }
}

#[test]
fn source_makes_10kg_per_min() {
    let mut w = world();
    let s = at(&mut w, "hematite-source");
    power_on(&mut w, s);
    tick(&mut w, 20);
    assert!((kg(&w, s, "out", "hematite") - 10.0).abs() < 1e-9);
    tick(&mut w, 40);
    assert!((kg(&w, s, "out", "hematite") - 20.0).abs() < 1e-9);
}

fn smelter_line(w: &mut World) -> (sg_core::ids::NodeId, sg_core::ids::NodeId, sg_core::ids::NodeId) {
    let (sm, fe, o) = (at(w, "smelter"), at(w, "tank-fe"), at(w, "tank-o"));
    power_on(w, sm);
    set_in(w, sm, "in", "hematite", 100.0);
    wire(w, sm, "out_fe", fe, "in");
    wire(w, sm, "out_o", o, "in");
    (sm, fe, o)
}

#[test]
fn smelter_one_minute_outputs() {
    let mut w = world();
    let (_, fe, o) = smelter_line(&mut w);
    tick(&mut w, 20);
    assert!((kg(&w, fe, "out", "Fe") - 4.9).abs() < 1e-6);
    assert!((kg(&w, o, "out", "O") - 2.1).abs() < 1e-6);
}

#[test]
fn smelter_vents_unconnected_o() {
    let mut w = world();
    let (sm, fe) = (at(&mut w, "smelter"), at(&mut w, "tank-fe"));
    power_on(&mut w, sm);
    set_in(&mut w, sm, "in", "hematite", 100.0);
    wire(&mut w, sm, "out_fe", fe, "in");
    tick(&mut w, 20);
    assert!(w.nodes[&sm].st.venting);
    assert!((kg(&w, fe, "out", "Fe") - 4.9).abs() < 1e-6);
}

#[test]
fn smelter_blocked_when_fe_tank_full() {
    let mut w = world();
    let (sm, fe, _) = smelter_line(&mut w);
    set_out(&mut w, fe, "out", "Fe", 1000.0);
    set_out(&mut w, sm, "out_fe", "Fe", 20.0);
    tick(&mut w, 20);
    assert!(w.nodes[&sm].st.blocked);
    assert!((w.nodes[&sm].st.inbuf["in"]["hematite"] - 100.0).abs() < 1e-9);
}

#[test]
fn pipe_rate_capped_60() {
    let mut w = world();
    let (a, b) = (at(&mut w, "tank-fe"), at(&mut w, "tank-fe"));
    set_out(&mut w, a, "out", "Fe", 100.0);
    let l = wire(&mut w, a, "out", b, "in");
    tick(&mut w, 1);
    assert!((kg(&w, b, "out", "Fe") - 3.0).abs() < 1e-9);
    assert!((w.links[&l].rate_kg_min - 60.0).abs() < 1e-9);
}

#[test]
fn half_speed_half_output() {
    let mut w = world();
    let (sm, fe, _) = smelter_line(&mut w);
    w.set_knob(sm, "speed", 0.5).unwrap();
    tick(&mut w, 20);
    assert!((kg(&w, fe, "out", "Fe") - 2.45).abs() < 1e-6);
}

#[test]
fn pipe_split_ratio() {
    let mut w = world();
    let (src, sp, a, b) = (at(&mut w, "tank-fe"), at(&mut w, "pipe-split"), at(&mut w, "tank-fe"), at(&mut w, "tank-fe"));
    set_out(&mut w, src, "out", "Fe", 40.0);
    w.set_knob(sp, "ratio", 0.25).unwrap();
    wire(&mut w, src, "out", sp, "in");
    wire(&mut w, sp, "out_a", a, "in");
    wire(&mut w, sp, "out_b", b, "in");
    tick(&mut w, 60);
    assert!((kg(&w, a, "out", "Fe") - 10.0).abs() < 1e-6, "a = {}", kg(&w, a, "out", "Fe"));
    assert!((kg(&w, b, "out", "Fe") - 30.0).abs() < 1e-6);
}

#[test]
fn pipe_split_overflow() {
    let mut w = world();
    let (src, sp, a, b) = (at(&mut w, "tank-fe"), at(&mut w, "pipe-split"), at(&mut w, "tank-fe"), at(&mut w, "tank-fe"));
    set_out(&mut w, src, "out", "Fe", 40.0);
    set_out(&mut w, a, "out", "Fe", 1000.0);
    w.set_knob(sp, "overflow", 1.0).unwrap();
    wire(&mut w, src, "out", sp, "in");
    wire(&mut w, sp, "out_a", a, "in");
    wire(&mut w, sp, "out_b", b, "in");
    tick(&mut w, 60);
    assert!((kg(&w, b, "out", "Fe") - 40.0).abs() < 1e-6);
}

/// Review finding 2: a pipe delivers only what the receiving port accepts.
#[test]
fn pipe_respects_receiver_accepts() {
    let mut w = world();
    let (m, p, t) = (at(&mut w, "pipe-merge"), at(&mut w, "press"), at(&mut w, "tank-fe"));
    wire(&mut w, m, "out", p, "in");
    set_out(&mut w, m, "out", "O", 10.0);
    set_out(&mut w, m, "out", "Fe", 1.0);
    move_pipes(&mut w, 3.0);
    let inkg = |w: &World, mat: &str| w.nodes[&p].st.inbuf.get("in").and_then(|m| m.get(mat)).copied().unwrap_or(0.0);
    assert_eq!(inkg(&w, "O"), 0.0, "press took O");
    assert!((inkg(&w, "Fe") - 1.0).abs() < 1e-9, "Fe still flows");
    let m2 = at(&mut w, "pipe-merge");
    wire(&mut w, m2, "out", t, "in");
    set_out(&mut w, m2, "out", "O", 10.0);
    move_pipes(&mut w, 3.0);
    assert_eq!(kg(&w, t, "out", "O"), 0.0, "Fe tank took O");
}
