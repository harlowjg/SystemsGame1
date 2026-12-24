mod common;
use common::*;
use sg_core::control::{apply_controllers, readouts, update_data};
use sg_core::error::ErrorCode;
use sg_core::items::{move_belts, run_machines};
use sg_core::machine::{update_states_and_wear, MState};
use sg_core::power::demand_w;
use sg_core::world::World;

const DT: f64 = 3.0;

/// One tick without the power solve (power_r is pinned by power_on).
fn tick(w: &mut World) {
    update_data(w);
    apply_controllers(w);
    run_machines(w, DT);
    move_belts(w, DT);
    update_states_and_wear(w, DT);
}

#[test]
fn clip_only_on_machines() {
    let mut w = world();
    let c = at(&mut w, "crate");
    assert_eq!(w.clip(c, "line-controller").unwrap_err().code, ErrorCode::Refused);
}

#[test]
fn clip_twice_refused() {
    let mut w = world();
    let p = at(&mut w, "press");
    w.clip(p, "line-controller").unwrap();
    assert_eq!(w.clip(p, "line-controller").unwrap_err().code, ErrorCode::Refused);
}

#[test]
fn hold_full_stops_blocked_press() {
    let mut w = world();
    let (p, a) = (at(&mut w, "press"), at(&mut w, "assembler"));
    power_on(&mut w, p);
    w.set_knob(a, "power", 0.0).unwrap();
    let l = wire(&mut w, p, "out", a, "in");
    w.links.get_mut(&l).unwrap().length = 72.0;
    w.clip(p, "line-controller").unwrap();
    w.set_module_knob(p, "hold_full", 1.0).unwrap();
    for _ in 0..1000 {
        set_in(&mut w, p, "in", "Fe", 20.0);
        tick(&mut w);
    }
    assert_eq!(w.nodes[&p].st.state, MState::Held);
    let dur = w.nodes[&p].st.dur;
    for _ in 0..1000 {
        tick(&mut w);
    }
    assert_eq!(w.nodes[&p].st.dur, dur);
    assert_eq!(demand_w(&w, p), 3.0);
}

#[test]
fn neighbour_pull_holds_upstream() {
    let mut w = world();
    let (p, a) = (at(&mut w, "press"), at(&mut w, "assembler"));
    power_on(&mut w, p);
    w.set_knob(a, "power", 0.0).unwrap();
    wire(&mut w, p, "out", a, "in");
    w.clip(p, "line-controller").unwrap();
    w.set_module_knob(p, "hold_full", 1.0).unwrap();
    w.clip(a, "line-controller").unwrap();
    w.set_module_knob(a, "high_water", 0.5).unwrap();
    set_in(&mut w, p, "in", "Fe", 20.0);
    tick(&mut w);
    w.nodes.get_mut(&a).unwrap().st.inq.insert("in".into(), vec!["plate".into(); 2]);
    tick(&mut w);
    assert!(!w.nodes[&p].st.held, "held on the same tick");
    tick(&mut w);
    assert!(w.nodes[&p].st.held, "not held on the next tick");
}

#[test]
fn power_saver_holds_below_threshold() {
    let mut w = world();
    let p = at(&mut w, "press");
    w.nodes.get_mut(&p).unwrap().st.power_r = 0.6;
    w.clip(p, "line-controller").unwrap();
    w.set_module_knob(p, "power_saver", 0.8).unwrap();
    tick(&mut w);
    assert_eq!(w.nodes[&p].st.state, MState::Held);
}

#[test]
fn run_enable_follows_switch() {
    let mut w = world();
    let (sw, p) = (at(&mut w, "switch"), at(&mut w, "press"));
    power_on(&mut w, p);
    wire(&mut w, sw, "d", p, "run");
    w.clip(p, "line-controller").unwrap();
    w.set_module_knob(p, "run_enable", 1.0).unwrap();
    set_in(&mut w, p, "in", "Fe", 20.0);
    tick(&mut w);
    assert_eq!(w.nodes[&p].st.state, MState::Held);
    w.set_knob(sw, "on", 1.0).unwrap();
    tick(&mut w);
    tick(&mut w);
    assert_eq!(w.nodes[&p].st.state, MState::Running);
}

#[test]
fn readout_shows_battery_pct() {
    let mut w = world();
    let (b, r) = (at(&mut w, "battery"), at(&mut w, "readout"));
    wire(&mut w, b, "d", r, "din");
    w.nodes.get_mut(&b).unwrap().st.batt_wh = 600.0;
    update_data(&mut w);
    assert!((readouts(&w, r)["value"] - 25.0).abs() < 1e-9);
    assert!((readouts(&w, b)["pct"] - 25.0).abs() < 1e-9);
}

#[test]
fn status_not_through_tank() {
    let mut w = world();
    let (sm, t, p) = (at(&mut w, "smelter"), at(&mut w, "tank-fe"), at(&mut w, "press"));
    power_on(&mut w, sm);
    wire(&mut w, sm, "out_fe", t, "in");
    wire(&mut w, t, "out", p, "in");
    w.clip(sm, "line-controller").unwrap();
    w.set_module_knob(sm, "hold_full", 1.0).unwrap();
    w.clip(p, "line-controller").unwrap();
    set_in(&mut w, p, "in", "Fe", 20.0);
    set_in(&mut w, sm, "in", "hematite", 20.0);
    for _ in 0..5 {
        tick(&mut w);
    }
    assert!(!w.nodes[&sm].st.held);
}

/// Review finding 1: a held pipe machine must stay held, not flicker held/blocked.
#[test]
fn hold_full_steady_on_pipe_machines() {
    use sg_core::flow::produce_flows;
    for kind in ["hematite-source", "smelter"] {
        let mut w = world();
        let m = at(&mut w, kind);
        power_on(&mut w, m);
        if kind == "smelter" {
            let t = at(&mut w, "tank-fe");
            wire(&mut w, m, "out_fe", t, "in");
            set_out(&mut w, m, "out_fe", "Fe", 1000.0);
        }
        w.clip(m, "line-controller").unwrap();
        w.set_module_knob(m, "hold_full", 1.0).unwrap();
        for _ in 0..400 {
            if kind == "smelter" {
                set_in(&mut w, m, "in", "hematite", 20.0);
            }
            update_data(&mut w);
            apply_controllers(&mut w);
            produce_flows(&mut w, DT);
            update_states_and_wear(&mut w, DT);
        }
        let dur = w.nodes[&m].st.dur;
        for i in 0..20 {
            update_data(&mut w);
            apply_controllers(&mut w);
            produce_flows(&mut w, DT);
            update_states_and_wear(&mut w, DT);
            assert_eq!(w.nodes[&m].st.state, MState::Held, "{kind} tick {i}");
        }
        assert_eq!(w.nodes[&m].st.dur, dur, "{kind} wore while held");
    }
}

#[test]
fn bus_through_counts_battery_charging() {
    let mut w = world();
    w.set_env_override(0.0, 1.0);
    let b = at(&mut w, "battery");
    let c = at(&mut w, "conv-24-48");
    let wd = at(&mut w, "wind");
    wire(&mut w, wd, "pout", c, "pin");
    let bus = fan_out(&mut w, c, "pout", &[(b, "pin")]);
    w.nets = sg_core::power::solve(&mut w, DT);
    let charging = w.nodes[&b].st.watts;
    assert!(charging > 0.0);
    assert!((readouts(&w, bus)["w"] - charging).abs() < 1e-9, "through {} vs charging {charging}", readouts(&w, bus)["w"]);
}
