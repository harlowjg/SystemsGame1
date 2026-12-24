mod common;
use common::*;
use sg_core::ids::{LinkId, NodeId};
use sg_core::items::{move_belts, run_machines, BeltItem, SPACING};
use sg_core::world::World;

const DT: f64 = 3.0;

fn tick(w: &mut World) {
    run_machines(w, DT);
    move_belts(w, DT);
}

fn press_fed(w: &mut World) -> NodeId {
    let p = at(w, "press");
    power_on(w, p);
    set_in(w, p, "in", "Fe", 20.0);
    p
}

fn refill(w: &mut World, p: NodeId) {
    set_in(w, p, "in", "Fe", 20.0);
}

fn belt(w: &mut World, a: NodeId, ap: &str, b: NodeId, bp: &str, len: f64) -> LinkId {
    let l = wire(w, a, ap, b, bp);
    w.links.get_mut(&l).unwrap().length = len;
    l
}

fn count(w: &World, c: NodeId, ty: &str) -> u64 {
    w.nodes[&c].st.counts.get(ty).copied().unwrap_or(0)
}

#[test]
fn press_makes_plate_every_30s() {
    let mut w = world();
    let p = press_fed(&mut w);
    let c = at(&mut w, "crate");
    let l = belt(&mut w, p, "out", c, "in", 48.0);
    for _ in 0..200 {
        refill(&mut w, p);
        tick(&mut w);
    }
    let made = w.nodes[&p].st.made;
    assert_eq!(made, 20);
    let on_belt = w.links[&l].items.len() as u64;
    assert_eq!(count(&w, c, "plate"), made - on_belt);
    assert!(count(&w, c, "plate") >= 18);
}

#[test]
fn items_never_closer_than_24() {
    let mut w = world();
    let p = press_fed(&mut w);
    let a = at(&mut w, "assembler");
    power_on(&mut w, a);
    w.set_knob(a, "speed", 0.25).unwrap();
    let l = belt(&mut w, p, "out", a, "in", 200.0);
    for _ in 0..2000 {
        refill(&mut w, p);
        tick(&mut w);
        let items = &w.links[&l].items;
        for pair in items.windows(2) {
            assert!(pair[0].pos - pair[1].pos >= SPACING - 1e-9, "gap {}", pair[0].pos - pair[1].pos);
        }
    }
}

#[test]
fn full_belt_stops_and_blocks_press() {
    let mut w = world();
    let p = press_fed(&mut w);
    let a = at(&mut w, "assembler");
    w.set_knob(a, "power", 0.0).unwrap();
    let l = belt(&mut w, p, "out", a, "in", 120.0);
    for _ in 0..3000 {
        refill(&mut w, p);
        tick(&mut w);
    }
    let link = &w.links[&l];
    assert_eq!(link.items.len(), (120.0f64 / SPACING).floor() as usize + 1);
    assert!(link.blocked);
    assert!(w.nodes[&p].st.blocked);
    assert!(w.nodes[&p].st.cycle >= 1.0 - 1e-9);
    let held = w.nodes[&p].st.outq.get("out").map_or(0, |q| q.len()) as u64
        + w.nodes[&a].st.inq.get("in").map_or(0, |q| q.len()) as u64;
    assert_eq!(w.nodes[&p].st.made, link.items.len() as u64 + held);
}

#[test]
fn assembler_two_plates_one_frame() {
    let mut w = world();
    let a = at(&mut w, "assembler");
    power_on(&mut w, a);
    w.nodes.get_mut(&a).unwrap().st.inq.insert("in".into(), vec!["plate".into(), "plate".into()]);
    for _ in 0..30 {
        tick(&mut w);
    }
    assert_eq!(w.nodes[&a].st.outq["out"], vec!["frame".to_string()]);
    assert!(w.nodes[&a].st.inq["in"].is_empty());
}

#[test]
fn belt_split_overflow() {
    let mut w = world();
    let p = press_fed(&mut w);
    let (sp, a, c) = (at(&mut w, "belt-split"), at(&mut w, "assembler"), at(&mut w, "crate"));
    w.set_knob(sp, "overflow", 1.0).unwrap();
    w.set_knob(a, "power", 0.0).unwrap();
    belt(&mut w, p, "out", sp, "in", 48.0);
    belt(&mut w, sp, "out_a", a, "in", 48.0);
    belt(&mut w, sp, "out_b", c, "in", 48.0);
    for _ in 0..1000 {
        refill(&mut w, p);
        tick(&mut w);
    }
    assert!(count(&w, c, "plate") > 50);
}

#[test]
fn belt_split_filter() {
    let mut w = world();
    let p = press_fed(&mut w);
    let a = at(&mut w, "assembler");
    power_on(&mut w, a);
    let (m, sp, ca, cb) = (at(&mut w, "belt-merge"), at(&mut w, "belt-split"), at(&mut w, "crate"), at(&mut w, "crate"));
    w.set_knob(sp, "filter", 2.0).unwrap();
    belt(&mut w, p, "out", m, "in_a", 48.0);
    belt(&mut w, a, "out", m, "in_b", 48.0);
    belt(&mut w, m, "out", sp, "in", 48.0);
    belt(&mut w, sp, "out_a", ca, "in", 48.0);
    belt(&mut w, sp, "out_b", cb, "in", 48.0);
    for _ in 0..2000 {
        refill(&mut w, p);
        w.nodes.get_mut(&a).unwrap().st.inq.insert("in".into(), vec!["plate".into(); 4]);
        tick(&mut w);
    }
    assert!(count(&w, ca, "frame") > 0);
    assert_eq!(count(&w, ca, "plate"), 0);
    assert!(count(&w, cb, "plate") > 0);
    assert_eq!(count(&w, cb, "frame"), 0);
}

#[test]
fn remove_belt_drops_items_no_panic() {
    let mut w = world();
    let p = press_fed(&mut w);
    let c = at(&mut w, "crate");
    let l = belt(&mut w, p, "out", c, "in", 200.0);
    for _ in 0..100 {
        refill(&mut w, p);
        tick(&mut w);
    }
    assert!(!w.links[&l].items.is_empty());
    w.disconnect(l).unwrap();
    for _ in 0..30 {
        refill(&mut w, p);
        tick(&mut w);
    }
    assert!(w.nodes[&p].st.blocked);
}

/// An unpowered press belted into crate A (items laid on the belt, head first), A's output belted
/// into crate B.
fn crate_chain(w: &mut World, items: &[&str]) -> (NodeId, NodeId) {
    let p = at(w, "press");
    let (a, b) = (at(w, "crate"), at(w, "crate"));
    let l = belt(w, p, "out", a, "in", 200.0);
    w.links.get_mut(&l).unwrap().items =
        items.iter().enumerate().map(|(i, t)| BeltItem { pos: 200.0 - SPACING * i as f64, ty: t.to_string() }).collect();
    belt(w, a, "out", b, "in", 48.0);
    (a, b)
}

#[test]
fn crate_passes_oldest_first() {
    let mut w = world();
    let (a, b) = crate_chain(&mut w, &["plate", "frame", "plate"]);
    for _ in 0..200 {
        tick(&mut w);
    }
    assert_eq!(w.nodes[&b].st.fifo, vec!["plate", "frame", "plate"]);
    assert!(w.nodes[&a].st.fifo.is_empty());
    assert!(w.nodes[&a].st.counts.values().all(|&c| c == 0));
    assert_eq!(count(&w, b, "plate"), 2);
}

#[test]
fn crate_without_output_is_a_sink() {
    let mut w = world();
    let p = at(&mut w, "press");
    let c = at(&mut w, "crate");
    let l = belt(&mut w, p, "out", c, "in", 100.0);
    w.links.get_mut(&l).unwrap().items = vec![BeltItem { pos: 100.0, ty: "frame".into() }, BeltItem { pos: 76.0, ty: "frame".into() }];
    for _ in 0..30 {
        tick(&mut w);
    }
    assert_eq!(count(&w, c, "frame"), 2);
    assert_eq!(w.nodes[&c].st.fifo.len(), 2);
    assert_eq!(sg_core::control::readouts(&w, c)["count"], 2.0);
}

#[test]
fn goal_counts_each_frame_once() {
    let mut w = world();
    w.goals.push(sg_core::snapshot::Goal { id: "frames".into(), label: "x".into(), value: 0.0, target: 3.0, done: false });
    let (a, b) = crate_chain(&mut w, &["frame", "frame", "frame"]);
    let mut seen_done = false;
    for _ in 0..200 {
        tick(&mut w);
        w.update_goals();
        let held = count(&w, a, "frame") + count(&w, b, "frame");
        assert_eq!(w.goals[0].value, held as f64);
        seen_done |= w.goals[0].done;
        assert!(!seen_done || w.goals[0].done, "done must stay latched");
    }
    assert!(seen_done);
    assert_eq!(count(&w, b, "frame"), 3);
}

#[test]
fn old_save_crate_rebuilds_queue() {
    let mut w = world();
    let c = at(&mut w, "crate");
    w.nodes.get_mut(&c).unwrap().st.counts = [("frame".to_string(), 2), ("plate".to_string(), 1)].into_iter().collect();
    let mut v: serde_json::Value = serde_json::from_str(&w.save_json()).unwrap();
    for n in v["nodes"].as_object_mut().unwrap().values_mut() {
        n["st"].as_object_mut().unwrap().remove("fifo");
    }
    let w2 = World::load_json(&v.to_string()).unwrap();
    assert_eq!(w2.nodes[&c].st.fifo, vec!["frame", "frame", "plate"]);
}

#[test]
fn crate_counts_offered_item_until_belt_takes_it() {
    let mut w = world();
    let (a, b) = (at(&mut w, "crate"), at(&mut w, "crate"));
    let st = &mut w.nodes.get_mut(&a).unwrap().st;
    st.fifo = vec!["frame".into(); 3];
    st.counts.insert("frame".into(), 3);
    let l = belt(&mut w, a, "out", b, "in", 200.0);
    // An item at the belt's start keeps the next one waiting in the crate.
    w.links.get_mut(&l).unwrap().items = vec![BeltItem { pos: 0.0, ty: "plate".into() }];
    tick(&mut w);
    assert_eq!(w.nodes[&a].st.outq["out"].len(), 1);
    assert_eq!(count(&w, a, "frame"), 3, "the offered frame is still held");
    for _ in 0..8 {
        tick(&mut w);
    }
    assert_eq!(w.links[&l].items.len(), 2);
    assert_eq!(count(&w, a, "frame"), 2);
}
