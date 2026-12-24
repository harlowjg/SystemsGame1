mod common;
use common::*;
use sg_core::history::{HISTORY_CAP, SAMPLE_TICKS};
use sg_core::world::World;

fn run(w: &mut World, n: u64) {
    for _ in 0..n {
        w.step();
    }
}

fn line_world() -> (World, Line) {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let l = slice_line(&mut w);
    (w, l)
}

#[test]
fn one_sample_per_200_ticks() {
    let (mut w, _) = line_world();
    run(&mut w, 1000);
    let s = w.history.samples();
    assert_eq!(s.len(), 5);
    assert_eq!(SAMPLE_TICKS, 200);
    for pair in s.iter().collect::<Vec<_>>().windows(2) {
        assert!((pair[1].t - pair[0].t - 600.0).abs() < 1e-9);
    }
}

#[test]
fn cap_432() {
    let mut w = World::new_scenario("sandbox", 1).unwrap();
    run(&mut w, 432 * 200 + 400);
    let s = w.history.samples();
    assert_eq!(s.len(), HISTORY_CAP);
    assert_eq!(HISTORY_CAP, 432);
    // The first kept sample is the third one recorded (two were dropped).
    assert!((s[0].t - s[1].t + 600.0).abs() < 1e-9);
    assert!((s[0].t - (6.0 * 3600.0 + 3.0 * 600.0)).abs() < 1e-6, "{}", s[0].t);
}

#[test]
fn shares_sum_to_one() {
    let (mut w, l) = line_world();
    run(&mut w, 800);
    let last = w.history.samples().back().unwrap();
    assert!(last.machines.contains_key(&l.press));
    for (id, m) in &last.machines {
        let sum: f64 = m.share.values().sum();
        assert!((sum - 1.0).abs() < 1e-9, "{id}: {sum}");
        for (k, v) in &m.share {
            assert_eq!(m.share_pct[k], v * 100.0);
        }
    }
    assert!(!last.nets.is_empty());
    assert!(last.goal.is_some() && last.goal_per_h.is_some());
}

#[test]
fn made_counts_units() {
    let (mut w, l) = line_world();
    run(&mut w, 2400);
    let total: f64 = w.history.samples().iter().map(|s| s.machines[&l.press].made).sum();
    assert_eq!(total, w.nodes[&l.press].st.made as f64);
}

#[test]
fn rewire_mid_window() {
    let (mut w, l) = line_world();
    run(&mut w, 300);
    w.remove(l.press).unwrap();
    let cable = *w.links.values().find(|k| k.kind == sg_core::catalog::LinkKind::Cable).map(|k| &k.id).unwrap();
    w.disconnect(cable).unwrap();
    run(&mut w, 200);
    let last = w.history.samples().back().unwrap();
    assert!(!last.machines.contains_key(&l.press));
    for m in last.machines.keys() {
        assert!(w.nodes.contains_key(m));
    }
    let live: Vec<u32> = w.nets.iter().map(|n| n.id).collect();
    for n in &last.nets {
        assert!(live.contains(&n.id), "net {} gone", n.id);
    }
}

#[test]
fn history_not_saved() {
    let (mut w, _) = line_world();
    run(&mut w, 400);
    assert!(!w.history.samples().is_empty());
    let b = World::load_json(&w.save_json()).unwrap();
    assert!(b.history.samples().is_empty());
}
