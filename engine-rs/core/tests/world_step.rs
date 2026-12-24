mod common;
use common::*;
use sg_core::error::ErrorCode;
use sg_core::world::World;

fn run(w: &mut World, n: usize) {
    for _ in 0..n {
        w.step();
    }
}

#[test]
fn same_seed_same_world() {
    let build = || {
        let mut w = World::new_scenario("slice", 1).unwrap();
        slice_line(&mut w);
        run(&mut w, 2000);
        w.save_json()
    };
    assert_eq!(build(), build());
}

#[test]
fn line_makes_frames() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let l = slice_line(&mut w);
    run(&mut w, 1200 * 3);
    assert!(w.nodes[&l.crate_].st.counts.get("frame").copied().unwrap_or(0) > 10);
}

#[test]
fn save_load_roundtrip_continues_identically() {
    let mut a = World::new_scenario("slice", 1).unwrap();
    slice_line(&mut a);
    run(&mut a, 500);
    let mut b = World::load_json(&a.save_json()).unwrap();
    run(&mut a, 500);
    run(&mut b, 500);
    assert_eq!(a.save_json(), b.save_json());
}

#[test]
fn load_garbage_bad_request() {
    assert_eq!(World::load_json("{").unwrap_err().code, ErrorCode::BadRequest);
    assert_eq!(World::load_json(r#"{"format":99}"#).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn frame_matches_spec_fields() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    slice_line(&mut w);
    run(&mut w, 50);
    let v = serde_json::to_value(w.frame(7)).unwrap();
    for k in ["seq", "t", "day", "clock", "speed", "sun", "wind", "nets", "nodes", "belts", "pipes", "goals"] {
        assert!(v.get(k).is_some(), "frame lacks {k}");
    }
    assert_eq!(v["seq"], 7);
    assert_eq!(v["clock"], "06:02");
    let lay = serde_json::to_value(w.layout(8)).unwrap();
    for k in ["seq", "nodes", "links"] {
        assert!(lay.get(k).is_some(), "layout lacks {k}");
    }
}

#[test]
fn goal_counts_frames() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let c = at(&mut w, "crate");
    let st = &mut w.nodes.get_mut(&c).unwrap().st;
    st.counts.insert("plate".into(), 9);
    st.counts.insert("frame".into(), 4);
    w.step();
    let g = &w.frame(1).goals[0];
    assert_eq!(g.id, "frames");
    assert_eq!(g.value, 4.0);
    assert!(!g.done);
}

#[test]
fn unknown_scenario_not_found() {
    assert_eq!(World::new_scenario("moon", 1).unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn frame_carries_knob_values() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let p = at(&mut w, "press");
    w.set_knob(p, "speed", 0.5).unwrap();
    w.clip(p, "line-controller").unwrap();
    w.set_module_knob(p, "hold_full", 1.0).unwrap();
    let v = serde_json::to_value(w.frame(1)).unwrap();
    let n = &v["nodes"][0];
    assert_eq!(n["knobs"]["speed"], 0.5);
    assert_eq!(n["ctl"]["knobs"]["hold_full"], 1.0);
    assert_eq!(n["ctl"]["knobs"]["high_water"], 0.75);
}
