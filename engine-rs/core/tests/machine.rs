mod common;
use common::*;
use sg_core::error::ErrorCode;
use sg_core::machine::{efficiency, update_states_and_wear, MState, WEAR_PER_HOUR};
use sg_core::world::World;

const DT: f64 = 3.0;

fn hour(w: &mut World) {
    for _ in 0..1200 {
        update_states_and_wear(w, DT);
    }
}

fn machine(w: &mut World) -> sg_core::ids::NodeId {
    let m = at(w, "smelter");
    power_on(w, m);
    m
}

#[test]
fn wear_base_rate() {
    let mut w = world();
    let m = machine(&mut w);
    assert_eq!(w.nodes[&m].st.dur, 1.0);
    hour(&mut w);
    assert!((w.nodes[&m].st.dur - (1.0 - WEAR_PER_HOUR)).abs() < 1e-9);
    assert_eq!(w.nodes[&m].st.state, MState::Running);
}

#[test]
fn wear_blocked_double() {
    let mut w = world();
    let m = machine(&mut w);
    w.nodes.get_mut(&m).unwrap().st.blocked = true;
    hour(&mut w);
    assert!((w.nodes[&m].st.dur - (1.0 - 2.0 * WEAR_PER_HOUR)).abs() < 1e-9);
    assert_eq!(w.nodes[&m].st.state, MState::Blocked);
}

#[test]
fn wear_blocked_lowpower_triple() {
    let mut w = world();
    let m = machine(&mut w);
    let st = &mut w.nodes.get_mut(&m).unwrap().st;
    st.blocked = true;
    st.power_r = 0.5;
    hour(&mut w);
    assert!((w.nodes[&m].st.dur - (1.0 - 3.0 * WEAR_PER_HOUR)).abs() < 1e-9);
    assert_eq!(w.nodes[&m].st.state, MState::LowPower);
}

#[test]
fn off_no_wear() {
    let mut w = world();
    let m = machine(&mut w);
    w.set_knob(m, "power", 0.0).unwrap();
    hour(&mut w);
    assert_eq!(w.nodes[&m].st.dur, 1.0);
    assert_eq!(w.nodes[&m].st.state, MState::Off);
}

#[test]
fn broken_stops_at_zero() {
    let mut w = world();
    let m = machine(&mut w);
    w.nodes.get_mut(&m).unwrap().st.dur = 0.0001;
    hour(&mut w);
    hour(&mut w);
    assert_eq!(w.nodes[&m].st.dur, 0.0);
    assert_eq!(w.nodes[&m].st.state, MState::Broken);
    assert_eq!(sg_core::flow::factor(&w, &w.nodes[&m]), 0.0);
}

#[test]
fn repair_takes_5kg() {
    let mut w = world();
    let m = machine(&mut w);
    let t = at(&mut w, "tank-fe");
    set_out(&mut w, t, "out", "Fe", 10.0);
    w.nodes.get_mut(&m).unwrap().st.dur = 0.3;
    w.repair(m).unwrap();
    assert_eq!(w.nodes[&m].st.dur, 1.0);
    assert!((kg(&w, t, "out", "Fe") - 5.0).abs() < 1e-9);
}

#[test]
fn repair_refused_without_fe() {
    let mut w = world();
    let m = machine(&mut w);
    let e = w.repair(m).unwrap_err();
    assert_eq!(e.code, ErrorCode::Refused);
    assert!(e.message.contains("5 kg Fe"));
}

#[test]
fn efficiency_curve() {
    assert_eq!(efficiency(1.0), 1.0);
    assert_eq!(efficiency(0.5), 0.75);
    assert_eq!(efficiency(0.0), 0.0);
}

#[test]
fn no_wear_without_power() {
    let mut w = world();
    let m = at(&mut w, "press");
    w.nodes.get_mut(&m).unwrap().st.power_r = 0.0;
    hour(&mut w);
    assert_eq!(w.nodes[&m].st.dur, 1.0);
    assert_eq!(w.nodes[&m].st.state, MState::LowPower);
}
