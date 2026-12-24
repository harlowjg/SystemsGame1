mod common;
use common::*;
use sg_core::catalog::Dir;
use sg_core::error::ErrorCode;
use sg_core::ids::{LinkId, NodeId};
use sg_core::loose::End;
use sg_core::world::{Taps, World};

/// A 48 V bus bar with a smelter cabled to each named output tap.
fn bus_with(w: &mut World, outs: &[&str]) -> (NodeId, Vec<(LinkId, NodeId)>) {
    let bus = at(w, "bus-48");
    let lines = outs
        .iter()
        .map(|o| {
            let s = at(w, "smelter");
            (wire(w, bus, o, s, "pin"), s)
        })
        .collect();
    (bus, lines)
}

#[test]
fn new_bus_has_default_taps() {
    let mut w = world();
    let bus = at(&mut w, "bus-48");
    assert_eq!(w.taps_of(bus), Some(Taps { inputs: 4, outputs: 6 }));
    assert_eq!(w.node_h(bus), 160.0);
    assert!(w.port_active(&pr(bus, "in4")));
    assert!(!w.port_active(&pr(bus, "in5")));
    let b = at(&mut w, "battery");
    assert!(w.connect(pr(b, "pout"), pr(bus, "in5")).is_err());
    let sm = at(&mut w, "smelter");
    assert_eq!(w.taps_of(sm), None);
    assert_eq!(w.node_h(sm), 90.0);
}

#[test]
fn grow_taps() {
    let mut w = world();
    let bus = at(&mut w, "bus-48");
    assert_eq!(w.set_taps(bus, Dir::In, 8, false).unwrap(), vec![]);
    assert_eq!(w.node_h(bus), 200.0);
    assert!(w.port_active(&pr(bus, "in8")));
    let b = at(&mut w, "battery");
    w.connect(pr(b, "pout"), pr(bus, "in8")).unwrap();
    // in8 of 8 sits at 8/9 of the new height.
    let (_, y) = w.port_pos(&pr(bus, "in8"));
    assert!((y - (w.nodes[&bus].y + 200.0 * 8.0 / 9.0)).abs() < 1e-9);
}

#[test]
fn shrink_repacks_cables() {
    let mut w = world();
    let (bus, lines) = bus_with(&mut w, &["out2", "out5"]);
    assert_eq!(w.set_taps(bus, Dir::Out, 3, false).unwrap(), vec![]);
    // Only the cable above the new count moves, onto the lowest free tap.
    assert_eq!(w.links[&lines[0].0].from, pr(bus, "out2"));
    assert_eq!(w.links[&lines[1].0].from, pr(bus, "out1"));
    let l = &w.links[&lines[1].0];
    assert_eq!((l.path[0], l.path[1]), w.port_pos(&pr(bus, "out1")));
    let b = at(&mut w, "battery");
    wire(&mut w, b, "pout", bus, "in1");
    let nets = w.cable_nets();
    let net = |n: NodeId, p: &str| nets.net_of[&(n, p.to_string())];
    assert_eq!(net(b, "pout"), net(lines[0].1, "pin"));
    assert_eq!(net(b, "pout"), net(lines[1].1, "pin"));
}

#[test]
fn moved_cables_keep_their_order() {
    let mut w = world();
    let (bus, lines) = bus_with(&mut w, &["out1", "out5", "out6"]);
    w.set_taps(bus, Dir::Out, 3, false).unwrap();
    assert_eq!(w.links[&lines[1].0].from, pr(bus, "out2"));
    assert_eq!(w.links[&lines[2].0].from, pr(bus, "out3"));
}

#[test]
fn shrink_keeps_low_cables_in_place() {
    let mut w = world();
    let (bus, lines) = bus_with(&mut w, &["out1", "out2"]);
    w.set_taps(bus, Dir::Out, 2, false).unwrap();
    w.set_taps(bus, Dir::Out, 6, false).unwrap();
    assert_eq!(w.links[&lines[0].0].from, pr(bus, "out1"));
    assert_eq!(w.links[&lines[1].0].from, pr(bus, "out2"));
    assert!(w.loose.is_empty());
}

#[test]
fn shrink_below_cables_needs_confirm() {
    let mut w = world();
    let (bus, lines) = bus_with(&mut w, &["out1", "out3", "out5"]);
    let before = w.save_json();
    let e = w.set_taps(bus, Dir::Out, 1, false).unwrap_err();
    assert_eq!(e.code, ErrorCode::NeedsConfirm);
    assert_eq!(e.links, vec![lines[1].0, lines[2].0]);
    assert_eq!(w.save_json(), before);
}

#[test]
fn forced_shrink_sets_cables_aside() {
    let mut w = world();
    let (bus, lines) = bus_with(&mut w, &["out1", "out3", "out5"]);
    let (p3, p5) = (w.port_pos(&pr(bus, "out3")), w.port_pos(&pr(bus, "out5")));
    assert_eq!(w.set_taps(bus, Dir::Out, 1, true).unwrap(), vec![lines[1].0, lines[2].0]);
    // Free ends lie a stub's length out from where their taps were, clear of the taps that remain.
    assert_eq!(w.loose[&lines[1].0].from, End::At([p3.0 + 20.0, p3.1]));
    assert_eq!(w.loose[&lines[2].0].from, End::At([p5.0 + 20.0, p5.1]));
    assert_eq!(w.links[&lines[0].0].from, pr(bus, "out1"));
    assert_eq!(w.node_h(bus), 120.0);
}

#[test]
fn shrink_counts_set_aside_lines_on_the_bus() {
    let mut w = world();
    let (bus, lines) = bus_with(&mut w, &["out1", "out2"]);
    w.unplug(lines[1].0, sg_core::loose::EndName::To, [900.0, 900.0]).unwrap();
    // The set-aside line still holds out2, so shrinking to 1 would unplug it.
    let e = w.set_taps(bus, Dir::Out, 1, false).unwrap_err();
    assert_eq!(e.links, vec![lines[1].0]);
}

#[test]
fn old_save_bus_reads_default_taps() {
    let mut w = world();
    let bus = at(&mut w, "bus-48");
    let mut v: serde_json::Value = serde_json::from_str(&w.save_json()).unwrap();
    for n in v["nodes"].as_object_mut().unwrap().values_mut() {
        n.as_object_mut().unwrap().remove("taps");
    }
    let w2 = World::load_json(&v.to_string()).unwrap();
    assert_eq!(w2.taps_of(bus), Some(Taps { inputs: 4, outputs: 6 }));
}

#[test]
fn taps_out_of_range_refused() {
    let mut w = world();
    let bus = at(&mut w, "bus-48");
    assert!(w.set_taps(bus, Dir::In, 0, false).is_err());
    assert!(w.set_taps(bus, Dir::In, 13, false).is_err());
    let sm = at(&mut w, "smelter");
    assert!(w.set_taps(sm, Dir::In, 4, false).is_err());
}

#[test]
fn forced_shrink_free_ends_clear_of_live_taps() {
    let mut w = world();
    let (bus, _) = bus_with(&mut w, &["out1", "out2", "out3", "out4", "out5", "out6"]);
    w.set_taps(bus, Dir::Out, 3, true).unwrap();
    for l in w.loose.values() {
        let End::At(p) = l.from else { panic!("bus end should be free") };
        for k in 1..=3 {
            let (x, y) = w.port_pos(&pr(bus, &format!("out{k}")));
            assert!((p[0] - x).hypot(p[1] - y) > 8.0, "{} free end at {p:?} sits on out{k}", l.id);
        }
    }
}
