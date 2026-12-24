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

/// Review finding 3: a save that parses but names unknown kinds, dangling links
/// or stale id counters is a bad request, never a panic later.
#[test]
fn load_rejects_bad_content() {
    let mut w = world();
    let line = slice_line(&mut w);
    let _ = line;
    let good: serde_json::Value = serde_json::from_str(&w.save_json()).unwrap();
    let n0 = good["nodes"].as_object().unwrap().keys().next().unwrap().clone();
    let l0 = good["links"].as_object().unwrap().keys().next().unwrap().clone();
    let cases: Vec<(&str, Box<dyn Fn(&mut serde_json::Value)>)> = vec![
        ("unknown kind", Box::new(|v| v["nodes"][&n0]["kind"] = "bogus".into())),
        ("dangling link", Box::new(|v| v["links"][&l0]["to"]["node"] = "n999".into())),
        ("unknown port", Box::new(|v| v["links"][&l0]["from"]["port"] = "nope".into())),
        ("stale next_node", Box::new(|v| v["next_node"] = 0.into())),
        ("stale next_link", Box::new(|v| v["next_link"] = 0.into())),
    ];
    for (name, damage) in cases {
        let mut v = good.clone();
        damage(&mut v);
        let r = World::load_json(&v.to_string());
        assert_eq!(r.err().map(|e| e.code), Some(ErrorCode::BadRequest), "{name}");
    }
    assert!(World::load_json(&good.to_string()).is_ok());
}

#[test]
fn bus_reports_net_use() {
    let mut w = world();
    slice_line(&mut w);
    run(&mut w, 400);
    let bus = w.nodes.values().find(|n| n.kind == "bus-48").unwrap().id;
    let nets = w.cable_nets();
    let net = nets.net_of[&(bus, "in1".to_string())] as u32;
    let use_w = w.nets.iter().find(|n| n.id == net).unwrap().w_use;
    assert!(use_w > 0.0);
    let r = sg_core::control::readouts(&w, bus);
    assert_eq!(r.get("w").copied(), Some(use_w));
}

#[test]
fn frame_has_percent_fields() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    slice_line(&mut w);
    w.set_env_override(0.5415, 0.2);
    run(&mut w, 50);
    let v = serde_json::to_value(w.frame(1)).unwrap();
    assert_eq!(v["sun_pct"].as_f64(), Some(w.env.sun * 100.0));
    assert_eq!(v["wind_pct"].as_f64(), Some(w.env.wind * 100.0));
    for n in v["nets"].as_array().unwrap() {
        assert_eq!(n["r_pct"].as_f64(), Some(n["r"].as_f64().unwrap() * 100.0));
    }
    assert!(!v["nets"].as_array().unwrap().is_empty());
}

#[test]
fn refresh_after_load_shows_nets() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    let line = slice_line(&mut w);
    run(&mut w, 50);
    let mut b = World::load_json(&w.save_json()).unwrap();
    assert!(b.frame(1).nets.is_empty(), "nets are not saved");
    let (wh, t) = (b.nodes[&line.battery].st.batt_wh, b.clock.game_s);
    b.refresh_nets();
    assert!(!b.frame(1).nets.is_empty());
    assert_eq!(b.nodes[&line.battery].st.batt_wh, wh);
    assert_eq!(b.clock.game_s, t);
}

#[test]
fn sandbox_has_no_goal() {
    let w = World::new_scenario("sandbox", 1).unwrap();
    assert!(w.goals.is_empty());
}

// A converter's `a` is its output side; the cable into it carries the input-side current,
// which the frame gives as `a_in` (the hover label on that cable uses it).
#[test]
fn converter_reports_input_current() {
    let mut w = World::new_scenario("slice", 1).unwrap();
    slice_line(&mut w);
    w.set_env_override(0.9, 0.5);
    run(&mut w, 50);
    let v = serde_json::to_value(w.frame(1)).unwrap();
    let c12 = w.nodes.values().find(|n| n.kind == "conv-12-48").unwrap().id;
    let node = v["nodes"].as_array().unwrap().iter().find(|n| n["id"] == serde_json::to_value(c12).unwrap()).unwrap().clone();
    let net_in = w.cable_nets().net_of[&(c12, "pin".to_string())] as u32;
    let v_in = w.nets.iter().find(|n| n.id == net_in).unwrap().v;
    let eff = w.catalog.get("conv-12-48").unwrap().param("eff");
    let a_in = node["a_in"].as_f64().expect("converter has a_in");
    let w_out = node["w"].as_f64().unwrap();
    assert!(w_out > 0.0);
    assert!((a_in * v_in - w_out / eff).abs() < 1e-6, "a_in {a_in} × {v_in} V vs {w_out} W / {eff}");
    // Machines carry no a_in.
    let press = v["nodes"].as_array().unwrap().iter().find(|n| n["state"].is_string()).unwrap();
    assert!(press.get("a_in").is_none());
}

#[test]
fn save_round_trip_keeps_new_state() {
    let mut w = world();
    let bus = at(&mut w, "bus-48");
    w.set_taps(bus, sg_core::catalog::Dir::In, 8, false).unwrap();
    w.set_taps(bus, sg_core::catalog::Dir::Out, 3, false).unwrap();
    let sm = at(&mut w, "smelter");
    let l = wire(&mut w, bus, "out1", sm, "pin");
    w.set_route(l, vec![[150.0, 300.0]]).unwrap();
    w.unplug(l, sg_core::loose::EndName::To, [400.0, 420.0]).unwrap();
    let o = at(&mut w, "tank-o");
    w.set_knob(o, "vent", 1.0).unwrap();
    let c = at(&mut w, "crate");
    let st = &mut w.nodes.get_mut(&c).unwrap().st;
    st.fifo = vec!["plate".into(), "frame".into()];
    st.counts = [("plate".to_string(), 1), ("frame".to_string(), 1)].into_iter().collect();
    run(&mut w, 3);
    let saved = w.save_json();
    let back = World::load_json(&saved).unwrap();
    assert_eq!(back.loose, w.loose);
    assert_eq!(back.taps_of(bus), Some(sg_core::world::Taps { inputs: 8, outputs: 3 }));
    assert_eq!(back.nodes[&o].knobs["vent"], 1.0);
    assert_eq!(back.nodes[&c].st.fifo, vec!["plate", "frame"]);
    assert_eq!(back.save_json(), saved);
}
