mod common;
use common::*;
use sg_core::power::NetState;
use sg_core::world::World;

fn net_of<'a>(nets: &'a [NetState], w: &World, node: sg_core::ids::NodeId) -> &'a NetState {
    let id = w.cable_nets().net_of[&(node, w.kind_of(node).unwrap().ports.iter().find(|p| p.volts.is_some()).unwrap().id.clone())];
    nets.iter().find(|n| n.id == id as u32).unwrap()
}

const DT: f64 = 3.0;

#[test]
fn balanced_net_full_voltage() {
    let mut w = world();
    w.set_env_override(0.0, 0.25);
    let (wt, c, r, src) = (at(&mut w, "wind"), at(&mut w, "conv-24-48"), at(&mut w, "readout"), at(&mut w, "hematite-source"));
    wire(&mut w, wt, "pout", c, "pin");
    fan_out(&mut w, c, "pout", &[(r, "pin"), (src, "pin")]);
    let nets = sg_core::power::solve(&mut w, DT);
    let n = net_of(&nets, &w, src);
    assert_eq!(n.r, 1.0);
    assert_eq!(n.v, 48.0);
    assert!((w.nodes[&src].st.watts - 50.0).abs() < 1e-9);
    assert!((w.nodes[&src].st.amps - 50.0 / 48.0).abs() < 1e-9);
    assert!((w.nodes[&wt].st.watts - 210.0).abs() < 1e-9);
}

#[test]
fn brownout_shared_evenly() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (wt, c, sm, src) = (at(&mut w, "wind"), at(&mut w, "conv-24-48"), at(&mut w, "smelter"), at(&mut w, "hematite-source"));
    wire(&mut w, wt, "pout", c, "pin");
    fan_out(&mut w, c, "pout", &[(sm, "pin"), (src, "pin")]);
    let nets = sg_core::power::solve(&mut w, DT);
    let n = net_of(&nets, &w, sm);
    assert!((n.r - 0.38).abs() < 1e-6, "r = {}", n.r);
    assert!((n.v - 43.536).abs() < 1e-6, "v = {}", n.v);
    assert!((w.nodes[&sm].st.watts - 95.0).abs() < 1e-6);
    assert!((w.nodes[&sm].st.power_r - 0.38).abs() < 1e-6);
}

#[test]
fn battery_covers_night() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (b, sm) = (at(&mut w, "battery"), at(&mut w, "smelter"));
    wire(&mut w, b, "pout", sm, "pin");
    assert!((w.nodes[&b].st.batt_wh - 1200.0).abs() < 1e-9);
    let mut last = vec![];
    for _ in 0..20 {
        last = sg_core::power::solve(&mut w, DT);
    }
    assert_eq!(net_of(&last, &w, sm).r, 1.0);
    assert!((w.nodes[&b].st.batt_wh - (1200.0 - 250.0 / 60.0)).abs() < 1e-6);
}

#[test]
fn battery_empty_stops_everything() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let (b, sm) = (at(&mut w, "battery"), at(&mut w, "smelter"));
    wire(&mut w, b, "pout", sm, "pin");
    w.nodes.get_mut(&b).unwrap().st.batt_wh = 0.0;
    let nets = sg_core::power::solve(&mut w, DT);
    let n = net_of(&nets, &w, sm);
    assert_eq!(n.r, 0.0);
    assert!((n.v - 40.8).abs() < 1e-9);
    assert_eq!(w.nodes[&sm].st.watts, 0.0);
    let (s1, s2, c) = (at(&mut w, "solar"), at(&mut w, "solar"), at(&mut w, "conv-12-48"));
    gather(&mut w, &[(s1, "pout"), (s2, "pout")], c, "pin");
    wire(&mut w, c, "pout", b, "pin");
    w.set_env_override(1.0, 0.0);
    let nets = sg_core::power::solve(&mut w, DT);
    assert!(net_of(&nets, &w, sm).r > 0.0);
}

#[test]
fn surplus_charges_battery_capped() {
    let mut w = world();
    w.set_env_override(0.0, 1.0);
    let b = at(&mut w, "battery");
    let (c1, c2) = (at(&mut w, "conv-24-48"), at(&mut w, "conv-24-48"));
    let winds: Vec<_> = (0..7).map(|_| (at(&mut w, "wind"), "pout")).collect();
    gather(&mut w, &winds[..4], c1, "pin");
    gather(&mut w, &winds[4..], c2, "pin");
    gather(&mut w, &[(c1, "pout"), (c2, "pout")], b, "pin");
    sg_core::power::solve(&mut w, DT);
    let gained = w.nodes[&b].st.batt_wh - 1200.0;
    assert!((gained - 1000.0 * DT / 3600.0).abs() < 1e-9, "gained {gained}");
}

#[test]
fn converter_capped_at_1kw() {
    let mut w = world();
    w.set_env_override(0.0, 1.0);
    let c = at(&mut w, "conv-24-48");
    let winds: Vec<_> = (0..5).map(|_| (at(&mut w, "wind"), "pout")).collect();
    gather(&mut w, &winds, c, "pin");
    let sm: Vec<_> = (0..8).map(|_| at(&mut w, "smelter")).collect();
    fan_out(&mut w, c, "pout", &sm.iter().map(|&s| (s, "pin")).collect::<Vec<_>>());
    let nets = sg_core::power::solve(&mut w, DT);
    let n = net_of(&nets, &w, sm[0]);
    assert!(n.w_gen <= 1000.0 + 1e-9);
    assert!((n.r - 0.5).abs() < 1e-9);
}

#[test]
fn isolated_consumer_unpowered() {
    let mut w = world();
    let sm = at(&mut w, "smelter");
    let nets = sg_core::power::solve(&mut w, DT);
    let n = net_of(&nets, &w, sm);
    assert_eq!(n.r, 0.0);
    assert_eq!(n.v_nom, 48);
    assert_eq!(n.w_gen, 0.0);
}

/// Three batteries on one bus bar, fed by two wind turbines through a converter.
fn parallel_batteries(w: &mut World) -> Vec<sg_core::ids::NodeId> {
    let bs: Vec<_> = (0..3).map(|_| at(w, "battery")).collect();
    let c = at(w, "conv-24-48");
    let winds: Vec<_> = (0..2).map(|_| (at(w, "wind"), "pout")).collect();
    gather(w, &winds, c, "pin");
    let targets: Vec<_> = bs.iter().map(|&b| (b, "pin")).collect();
    fan_out(w, c, "pout", &targets);
    bs
}

#[test]
fn parallel_batteries_share_charge_evenly() {
    let mut w = world();
    w.set_env_override(0.0, 1.0);
    let bs = parallel_batteries(&mut w);
    sg_core::power::solve(&mut w, DT);
    let gains: Vec<f64> = bs.iter().map(|b| w.nodes[b].st.batt_wh - 1200.0).collect();
    assert!(gains[0] > 0.0, "gains {gains:?}");
    for g in &gains[1..] {
        assert!((g - gains[0]).abs() < 1e-9, "gains {gains:?}");
    }
}

#[test]
fn emptier_battery_takes_more_charge() {
    let mut w = world();
    w.set_env_override(0.0, 1.0);
    let bs = parallel_batteries(&mut w);
    w.nodes.get_mut(&bs[0]).unwrap().st.batt_wh = 2000.0;
    sg_core::power::solve(&mut w, DT);
    let full = w.nodes[&bs[0]].st.batt_wh - 2000.0;
    let empty = w.nodes[&bs[1]].st.batt_wh - 1200.0;
    assert!(full > 0.0 && empty > full, "fuller gained {full}, emptier gained {empty}");
}

#[test]
fn parallel_batteries_share_discharge_evenly() {
    let mut w = world();
    w.set_env_override(0.0, 0.0);
    let bs: Vec<_> = (0..3).map(|_| at(&mut w, "battery")).collect();
    let sm = at(&mut w, "smelter");
    let sources: Vec<_> = bs.iter().map(|&b| (b, "pout")).collect();
    gather(&mut w, &sources, sm, "pin");
    let nets = sg_core::power::solve(&mut w, DT);
    assert_eq!(net_of(&nets, &w, sm).r, 1.0);
    let used: Vec<f64> = bs.iter().map(|b| 1200.0 - w.nodes[b].st.batt_wh).collect();
    assert!((used.iter().sum::<f64>() - 250.0 * DT / 3600.0).abs() < 1e-9, "used {used:?}");
    for u in &used[1..] {
        assert!((u - used[0]).abs() < 1e-9, "used {used:?}");
    }
}
