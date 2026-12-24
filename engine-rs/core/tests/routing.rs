mod common;
use common::*;
use sg_core::catalog::LinkKind;
use sg_core::error::ErrorCode;
use sg_core::ids::LinkId;
use sg_core::world::World;

fn pts(path: &[f64]) -> Vec<(f64, f64)> {
    path.chunks(2).map(|c| (c[0], c[1])).collect()
}

fn assert_orthogonal(path: &[f64]) {
    for w in pts(path).windows(2) {
        assert!(w[0].0 == w[1].0 || w[0].1 == w[1].1, "diagonal segment {:?} → {:?} in {:?}", w[0], w[1], path);
    }
}

fn press_feed() -> (World, LinkId) {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let src = w.place("tank-fe", 0.0, 0.0).unwrap();
    let press = w.place("press", 400.0, 200.0).unwrap();
    let l = wire(&mut w, src, "out", press, "in");
    (w, l)
}

#[test]
fn route_passes_through_via() {
    let (mut w, l) = press_feed();
    let via = vec![[200.0, -100.0], [300.0, 400.0]];
    w.set_route(l, via.clone()).unwrap();
    let link = &w.links[&l];
    let p = pts(&link.path);
    for v in &via {
        assert!(p.contains(&(v[0], v[1])), "{v:?} not on {p:?}");
    }
    assert_orthogonal(&link.path);
    assert_eq!(p[0], w.port_pos(&link.from));
    assert_eq!(*p.last().unwrap(), w.port_pos(&link.to));
    assert_eq!(link.via, via);
    let i0 = p.iter().position(|q| *q == (200.0, -100.0)).unwrap();
    let i1 = p.iter().position(|q| *q == (300.0, 400.0)).unwrap();
    assert!(i0 < i1, "bend points out of order");
}

#[test]
fn via_survives_move() {
    let (mut w, l) = press_feed();
    w.set_route(l, vec![[200.0, -100.0]]).unwrap();
    let press = w.links[&l].to.node;
    w.move_node(press, 600.0, 500.0).unwrap();
    let link = &w.links[&l];
    assert_eq!(link.via, vec![[200.0, -100.0]]);
    assert!(pts(&link.path).contains(&(200.0, -100.0)));
    assert_eq!(*pts(&link.path).last().unwrap(), w.port_pos(&link.to));
    assert_orthogonal(&link.path);
}

#[test]
fn empty_via_is_auto_route() {
    let (mut w, l) = press_feed();
    let auto = w.links[&l].path.clone();
    w.set_route(l, vec![[200.0, -100.0]]).unwrap();
    w.set_route(l, vec![]).unwrap();
    assert_eq!(w.links[&l].path, auto);
}

#[test]
fn route_rejects_bad_via() {
    let (mut w, l) = press_feed();
    w.set_route(l, vec![[200.0, -100.0]]).unwrap();
    let before = w.links[&l].clone();
    let many: Vec<[f64; 2]> = (0..17).map(|i| [i as f64 * 10.0, 0.0]).collect();
    for bad in [many, vec![[f64::NAN, 0.0]], vec![[0.0, 1e9]]] {
        assert_eq!(w.set_route(l, bad).unwrap_err().code, ErrorCode::BadRequest);
        assert_eq!(w.links[&l], before);
    }
    assert_eq!(w.set_route(LinkId(999), vec![]).unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn old_save_without_via_loads() {
    let (w, l) = press_feed();
    let s = w.save_json();
    assert!(!s.contains("\"via\""), "an empty via is not written");
    let b = World::load_json(&s).unwrap();
    assert_eq!(b.links[&l].path, w.links[&l].path);
    assert!(b.links[&l].via.is_empty());
}

#[test]
fn belt_shortened_with_items_is_safe() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    slice_line(&mut w);
    let belt = w.links.values().find(|k| k.kind == LinkKind::Belt).unwrap().id;
    let (a, b) = (w.port_pos(&w.links[&belt].from), w.port_pos(&w.links[&belt].to));
    w.set_route(belt, vec![[a.0 + 20.0, a.1 + 900.0], [b.0 - 20.0, b.1 + 900.0]]).unwrap();
    for _ in 0..2000 {
        w.step();
    }
    assert!(!w.links[&belt].items.is_empty(), "items on the long belt");
    w.set_route(belt, vec![]).unwrap();
    for _ in 0..5 {
        w.step();
    }
    let l = &w.links[&belt];
    assert!(l.items.iter().all(|i| i.pos <= l.length + 1e-9), "items past the end");
}

#[test]
fn parallel_bus_cables_dont_overlap() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let bus = w.place("bus-48", 0.0, 0.0).unwrap();
    let mut links = vec![];
    for i in 0..6 {
        let m = w.place("press", 300.0, 300.0 + 120.0 * i as f64).unwrap();
        links.push(wire(&mut w, bus, &format!("out{}", i + 1), m, "pin"));
    }
    let mut xs: Vec<f64> = links
        .iter()
        .map(|l| {
            let p = pts(&w.links[l].path);
            assert_orthogonal(&w.links[l].path);
            // The first vertical leg after the stub.
            p.windows(2).find(|s| s[0].0 == s[1].0 && s[0].1 != s[1].1).unwrap()[0].0
        })
        .collect();
    xs.sort_by(f64::total_cmp);
    xs.dedup();
    assert_eq!(xs.len(), 6, "vertical legs share an x: {xs:?}");
}
