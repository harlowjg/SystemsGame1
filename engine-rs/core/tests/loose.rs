mod common;
use common::*;
use sg_core::ids::{LinkId, NodeId};
use sg_core::items::BeltItem;
use sg_core::loose::{End, EndName};
use sg_core::world::World;

/// battery → smelter (48 V cable).
fn cable(w: &mut World) -> (NodeId, NodeId, LinkId) {
    let (b, sm) = (at(w, "battery"), at(w, "smelter"));
    let l = wire(w, b, "pout", sm, "pin");
    (b, sm, l)
}

#[test]
fn unplug_sets_line_aside() {
    let mut w = world();
    let (b, sm, l) = cable(&mut w);
    w.unplug(l, EndName::To, [500.0, 300.0]).unwrap();
    assert!(!w.links.contains_key(&l));
    assert_eq!(w.loose[&l].to, End::At([500.0, 300.0]));
    let nets = w.cable_nets();
    assert_ne!(nets.net_of[&(b, "pout".to_string())], nets.net_of[&(sm, "pin".to_string())]);
}

#[test]
fn set_aside_line_holds_its_port() {
    let mut w = world();
    let (b, _, l) = cable(&mut w);
    w.unplug(l, EndName::To, [500.0, 300.0]).unwrap();
    let other = at(&mut w, "smelter");
    let e = w.connect(pr(b, "pout"), pr(other, "pin")).unwrap_err();
    assert!(e.message.contains("already connected"), "{}", e.message);
}

#[test]
fn plug_back_keeps_id_and_bends() {
    let mut w = world();
    let (_, sm, l) = cable(&mut w);
    w.set_route(l, vec![[150.0, 300.0]]).unwrap();
    w.unplug(l, EndName::To, [500.0, 300.0]).unwrap();
    let other = at(&mut w, "smelter");
    w.plug(l, EndName::To, pr(other, "pin")).unwrap();
    assert_eq!(w.links[&l].via, vec![[150.0, 300.0]]);
    assert_eq!(w.links[&l].to, pr(other, "pin"));
    assert!(w.loose.is_empty());
    assert!(!w.port_taken(&pr(sm, "pin")));
}

#[test]
fn replug_belt_keeps_items() {
    let mut w = world();
    let (p, a1) = (w.place("press", 0.0, 0.0).unwrap(), w.place("assembler", 800.0, 0.0).unwrap());
    let l = wire(&mut w, p, "out", a1, "in");
    let len = w.links[&l].length;
    w.links.get_mut(&l).unwrap().items = (0..3).map(|i| BeltItem { pos: len - 20.0 * i as f64, ty: "plate".into() }).collect();
    let a2 = w.place("assembler", 300.0, 0.0).unwrap();
    w.unplug(l, EndName::To, [400.0, 200.0]).unwrap();
    w.plug(l, EndName::To, pr(a2, "in")).unwrap();
    let k = &w.links[&l];
    assert_eq!(k.items.len(), 3);
    assert!(k.items.iter().all(|i| i.pos <= k.length + 1e-9), "{:?} over {}", k.items, k.length);
}

#[test]
fn plug_refused_changes_nothing() {
    let mut w = world();
    let (_, _, l) = cable(&mut w);
    w.unplug(l, EndName::To, [500.0, 300.0]).unwrap();
    let c = at(&mut w, "conv-12-48");
    let before = w.save_json();
    let e = w.plug(l, EndName::To, pr(c, "pin")).unwrap_err();
    assert!(e.message.contains("voltage"), "{}", e.message);
    assert_eq!(w.save_json(), before);
}

#[test]
fn plug_to_end_on_output_reverses() {
    let mut w = world();
    let (_, _, l) = cable(&mut w);
    w.unplug(l, EndName::From, [50.0, 400.0]).unwrap();
    let (b2, sm2) = (at(&mut w, "battery"), at(&mut w, "smelter"));
    // The plugged end moves from the smelter's input onto a battery's output: it becomes the line's start.
    w.plug(l, EndName::To, pr(b2, "pout")).unwrap();
    assert_eq!(w.loose[&l].from, End::Port(pr(b2, "pout")));
    assert_eq!(w.loose[&l].to, End::At([50.0, 400.0]));
    w.plug(l, EndName::To, pr(sm2, "pin")).unwrap();
    assert_eq!((w.links[&l].from.clone(), w.links[&l].to.clone()), (pr(b2, "pout"), pr(sm2, "pin")));
}

#[test]
fn loose_belt_items_freeze() {
    let mut w = world();
    let (p, a) = (w.place("press", 0.0, 0.0).unwrap(), w.place("assembler", 800.0, 0.0).unwrap());
    let l = wire(&mut w, p, "out", a, "in");
    w.links.get_mut(&l).unwrap().items = vec![BeltItem { pos: 10.0, ty: "plate".into() }, BeltItem { pos: 40.0, ty: "plate".into() }];
    w.unplug(l, EndName::To, [400.0, 300.0]).unwrap();
    let before: Vec<f64> = w.loose[&l].items.iter().map(|i| i.pos).collect();
    for _ in 0..10 {
        w.step();
    }
    assert_eq!(w.loose[&l].items.iter().map(|i| i.pos).collect::<Vec<_>>(), before);
}

#[test]
fn both_ends_free_then_plug() {
    let mut w = world();
    let (_, _, l) = cable(&mut w);
    w.unplug(l, EndName::From, [0.0, 400.0]).unwrap();
    w.unplug(l, EndName::To, [300.0, 400.0]).unwrap();
    assert!(matches!(w.loose[&l].from, End::At(_)) && matches!(w.loose[&l].to, End::At(_)));
    let (b2, sm2) = (at(&mut w, "battery"), at(&mut w, "smelter"));
    w.plug(l, EndName::From, pr(b2, "pout")).unwrap();
    w.plug(l, EndName::To, pr(sm2, "pin")).unwrap();
    assert_eq!((w.links[&l].from.clone(), w.links[&l].to.clone()), (pr(b2, "pout"), pr(sm2, "pin")));
}

#[test]
fn splice_on_loose_line_refused() {
    let mut w = world();
    let (_, _, l) = cable(&mut w);
    w.unplug(l, EndName::To, [500.0, 300.0]).unwrap();
    let before = w.save_json();
    assert!(w.splice("breaker-48", l, 300.0, 100.0).is_err());
    assert_eq!(w.save_json(), before);
}

#[test]
fn disconnect_removes_loose_line() {
    let mut w = world();
    let (b, _, l) = cable(&mut w);
    w.unplug(l, EndName::To, [500.0, 300.0]).unwrap();
    w.disconnect(l).unwrap();
    assert!(w.loose.is_empty());
    let other = at(&mut w, "smelter");
    w.connect(pr(b, "pout"), pr(other, "pin")).unwrap();
}

#[test]
fn move_and_remove_with_loose_line() {
    let mut w = world();
    let (_, sm, l) = cable(&mut w);
    w.unplug(l, EndName::From, [0.0, 500.0]).unwrap();
    w.move_node(sm, 700.0, 400.0).unwrap();
    let path = &w.loose[&l].path;
    let (ex, ey) = (path[path.len() - 2], path[path.len() - 1]);
    assert_eq!((ex, ey), w.port_pos(&pr(sm, "pin")));
    w.remove(sm).unwrap();
    assert!(w.loose.is_empty());
}
