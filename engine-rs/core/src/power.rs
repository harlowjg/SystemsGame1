//! Power networks: generation, converters, batteries, brownout.
//!
//! Each tick: nets are solved downstream-first to collect converter requests
//! (essential = cover a deficit, optional = charge batteries), then
//! upstream-first to settle supply, brownout ratio r, batteries and voltage.
use crate::ids::NodeId;
use crate::world::{is_converter, World};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct NetState {
    pub id: u32,
    pub v_nom: u32,
    pub v: f64,
    pub w_gen: f64,
    pub w_use: f64,
    pub r: f64,
    pub batt_pct: Option<f64>,
    /// `r` as a percentage, so the app does no arithmetic.
    #[serde(default)]
    pub r_pct: f64,
}

/// Watts a consumer asks for this tick (0 for non-consumers).
pub fn demand_w(world: &World, id: NodeId) -> f64 {
    let n = &world.nodes[&id];
    let def = world.catalog.get(&n.kind).unwrap();
    let Some(w) = def.params.get("watts") else { return 0.0 };
    if n.kind.starts_with("load-") {
        return crate::world::sink_rate(world, n, "watts");
    }
    let power = n.knobs.get("power").copied().unwrap_or(1.0);
    let speed = n.knobs.get("speed").copied().unwrap_or(1.0);
    let ctl = if n.module.is_some() { world.tuning.controller_w * power } else { 0.0 };
    // Held or broken machines draw only their controller's few watts.
    if n.st.held || (crate::machine::is_machine(&n.kind) && n.st.dur <= 0.0) {
        return ctl;
    }
    w * power * speed + ctl
}

fn generation_w(world: &World, id: NodeId) -> f64 {
    let n = &world.nodes[&id];
    let def = world.catalog.get(&n.kind).unwrap();
    match n.kind.as_str() {
        "solar" => def.param("peak_w") * world.env.sun,
        "wind" => def.param("min_w") + (def.param("max_w") - def.param("min_w")) * world.env.wind,
        _ => 0.0,
    }
}

#[derive(Default, Clone)]
struct Net {
    v_nom: u32,
    gen: f64,
    demand: f64,
    consumers: Vec<NodeId>,
    generators: Vec<NodeId>,
    batteries: Vec<NodeId>,
    imports: Vec<NodeId>, // converters feeding this net
    exports: Vec<NodeId>, // converters drawing from this net
}

#[derive(Default, Clone, Copy)]
struct Conv {
    max_w: f64,
    eff: f64,
    ess_req: f64, // output watts requested to cover a deficit
    opt_req: f64, // output watts requested to charge batteries
    delivered: f64,
}

/// Split `total` W between batteries in proportion to `weight`, none above its `cap`;
/// what a capped battery can't take goes to the others. Returns each share, in order.
fn share(total: f64, caps: &[f64], weight: &[f64]) -> Vec<f64> {
    let mut out = vec![0.0; caps.len()];
    let mut open: Vec<usize> = (0..caps.len()).filter(|&i| caps[i] > 0.0 && weight[i] > 0.0).collect();
    let mut left = total.max(0.0);
    while left > 1e-12 && !open.is_empty() {
        let sum: f64 = open.iter().map(|&i| weight[i]).sum();
        let capped: Vec<usize> = open.iter().copied().filter(|&i| left * weight[i] / sum >= caps[i]).collect();
        if capped.is_empty() {
            for &i in &open {
                out[i] = left * weight[i] / sum;
            }
            break;
        }
        for &i in &capped {
            out[i] = caps[i];
            left -= caps[i];
        }
        open.retain(|i| !capped.contains(i));
    }
    out
}

pub fn solve(world: &mut World, dt_game_s: f64) -> Vec<NetState> {
    let dt_h = dt_game_s / 3600.0;
    let nets_map = world.cable_nets();
    let mut nets: Vec<Net> = vec![Net::default(); nets_map.count];
    for ((node, port), &net) in &nets_map.net_of {
        let def = world.kind_of(*node).unwrap();
        nets[net].v_nom = def.port(port).unwrap().volts.unwrap_or(0);
    }
    let mut convs: BTreeMap<NodeId, Conv> = BTreeMap::new();
    let mut conv_nets: BTreeMap<NodeId, (usize, usize)> = BTreeMap::new();
    let ids: Vec<NodeId> = world.nodes.keys().copied().collect();
    let mut gen_w: BTreeMap<NodeId, f64> = BTreeMap::new();
    for &id in &ids {
        let kind = world.nodes[&id].kind.clone();
        let def = world.catalog.get(&kind).unwrap().clone();
        if is_converter(&kind) {
            let (a, b) = (nets_map.net_of[&(id, "pin".into())], nets_map.net_of[&(id, "pout".into())]);
            nets[a].exports.push(id);
            nets[b].imports.push(id);
            conv_nets.insert(id, (a, b));
            convs.insert(id, Conv { max_w: def.param("max_w"), eff: def.param("eff"), ..Default::default() });
            continue;
        }
        let Some(cable) = def.ports.iter().find(|p| p.volts.is_some()) else { continue };
        let net = nets_map.net_of[&(id, cable.id.clone())];
        if kind == "battery" {
            nets[net].batteries.push(id);
        } else if kind == "solar" || kind == "wind" {
            let g = generation_w(world, id);
            nets[net].gen += g;
            gen_w.insert(id, g);
            nets[net].generators.push(id);
        } else if def.params.contains_key("watts") {
            nets[net].demand += demand_w(world, id);
            nets[net].consumers.push(id);
        }
    }

    // Upstream-first order (a converter's input net before its output net).
    let mut indeg = vec![0usize; nets.len()];
    let mut succ: Vec<BTreeSet<usize>> = vec![BTreeSet::new(); nets.len()];
    for &(a, b) in conv_nets.values() {
        if succ[a].insert(b) {
            indeg[b] += 1;
        }
    }
    let mut queue: VecDeque<usize> = (0..nets.len()).filter(|&i| indeg[i] == 0).collect();
    let mut order = vec![];
    while let Some(v) = queue.pop_front() {
        order.push(v);
        for &w in &succ[v] {
            indeg[w] -= 1;
            if indeg[w] == 0 {
                queue.push_back(w);
            }
        }
    }

    let batt_def = world.catalog.get("battery").cloned();
    let charge_room = |world: &World, b: NodeId| -> f64 {
        let d = batt_def.as_ref().unwrap();
        ((d.param("wh") - world.nodes[&b].st.batt_wh) / dt_h).min(d.param("max_w")).max(0.0)
    };
    let discharge_room = |world: &World, b: NodeId| -> f64 {
        let d = batt_def.as_ref().unwrap();
        (world.nodes[&b].st.batt_wh / dt_h).min(d.param("max_w")).max(0.0)
    };

    // Pass A: downstream-first, collect requests.
    for &n in order.iter().rev() {
        let net = &nets[n];
        let export_ess: f64 = net.exports.iter().map(|c| convs[c].ess_req / convs[c].eff).sum();
        let export_opt: f64 = net.exports.iter().map(|c| convs[c].opt_req / convs[c].eff).sum();
        let mut ess = (net.demand + export_ess - net.gen).max(0.0);
        let mut opt = net.batteries.iter().map(|&b| charge_room(world, b)).sum::<f64>() + export_opt;
        for c in net.imports.clone() {
            let cv = convs.get_mut(&c).unwrap();
            cv.ess_req = ess.min(cv.max_w);
            ess -= cv.ess_req;
            cv.opt_req = opt.min(cv.max_w - cv.ess_req);
            opt -= cv.opt_req;
        }
    }

    // Pass B: upstream-first, settle.
    let mut out = vec![];
    for &n in &order {
        let net = nets[n].clone();
        let imported: f64 = net.imports.iter().map(|c| convs[c].delivered).sum();
        let supply = net.gen + imported;
        let export_ess: f64 = net.exports.iter().map(|c| convs[c].ess_req / convs[c].eff).sum();
        let ess_demand = net.demand + export_ess;
        let mut batt_flow: BTreeMap<NodeId, f64> = BTreeMap::new();
        let mut discharged = 0.0;
        let r;
        if supply >= ess_demand {
            r = 1.0;
            let mut surplus = supply - ess_demand;
            for c in &net.exports {
                let cv = convs.get_mut(c).unwrap();
                let draw = (cv.opt_req / cv.eff).min(surplus);
                surplus -= draw;
                cv.delivered = cv.ess_req + draw * cv.eff;
            }
            // Parallel batteries share: an emptier one takes more.
            let d = batt_def.as_ref();
            let caps: Vec<f64> = net.batteries.iter().map(|&b| charge_room(world, b)).collect();
            let room: Vec<f64> =
                net.batteries.iter().map(|b| d.map_or(0.0, |d| d.param("wh")) - world.nodes[b].st.batt_wh).collect();
            for (&b, w) in net.batteries.iter().zip(share(surplus, &caps, &room)) {
                batt_flow.insert(b, w);
            }
        } else {
            // Parallel batteries share the shortfall by stored energy.
            let caps: Vec<f64> = net.batteries.iter().map(|&b| discharge_room(world, b)).collect();
            let stored: Vec<f64> = net.batteries.iter().map(|b| world.nodes[b].st.batt_wh).collect();
            for (&b, w) in net.batteries.iter().zip(share(ess_demand - supply, &caps, &stored)) {
                discharged += w;
                batt_flow.insert(b, -w);
            }
            r = if ess_demand > 0.0 { ((supply + discharged) / ess_demand).min(1.0) } else { 1.0 };
            for c in &net.exports {
                let cv = convs.get_mut(c).unwrap();
                cv.delivered = cv.ess_req * r;
            }
        }
        let v = net.v_nom as f64 * (0.85 + 0.15 * r);
        let mut w_use = 0.0;
        for &c in &net.consumers {
            let w = demand_w(world, c) * r;
            w_use += w;
            let st = &mut world.nodes.get_mut(&c).unwrap().st;
            st.power_r = r;
            st.watts = w;
            st.wh += w * dt_h;
            st.amps = if v > 0.0 { w / v } else { 0.0 };
        }
        for c in &net.exports {
            let draw = convs[c].delivered / convs[c].eff;
            w_use += draw;
            world.nodes.get_mut(c).unwrap().st.amps_in = if v > 0.0 { draw / v } else { 0.0 };
        }
        for &g in &net.generators {
            let st = &mut world.nodes.get_mut(&g).unwrap().st;
            st.watts = gen_w[&g];
            st.amps = st.watts / v;
        }
        let (mut wh, mut cap) = (0.0, 0.0);
        for &b in &net.batteries {
            let f = batt_flow.get(&b).copied().unwrap_or(0.0);
            let d = batt_def.as_ref().unwrap();
            let st = &mut world.nodes.get_mut(&b).unwrap().st;
            st.batt_wh = (st.batt_wh + f * dt_h).clamp(0.0, d.param("wh"));
            st.watts = f;
            st.amps = f / v;
            st.power_r = 1.0;
            wh += st.batt_wh;
            cap += d.param("wh");
        }
        for c in &net.imports {
            let st = &mut world.nodes.get_mut(c).unwrap().st;
            st.watts = convs[c].delivered;
            st.amps = st.watts / v;
            st.power_r = 1.0;
        }
        out.push(NetState {
            id: n as u32,
            v_nom: net.v_nom,
            v,
            w_gen: supply + discharged,
            w_use,
            r,
            batt_pct: if net.batteries.is_empty() { None } else { Some(100.0 * wh / cap) },
            r_pct: r * 100.0,
        });
    }
    out.sort_by_key(|n| n.id);
    out
}

/// Signed watts passing a closed breaker from its in side to its out side: what the out side
/// uses (consumers, battery charging, converter inputs) less what it supplies (generators,
/// battery discharge, converter outputs). 0 for an open breaker.
pub fn through_breaker(world: &World, id: NodeId) -> f64 {
    let Some(n) = world.nodes.get(&id) else { return 0.0 };
    if !crate::world::breaker_closed(world, n) {
        return 0.0;
    }
    let nets = world.cable_nets_breaker_open(id);
    let Some(&side) = nets.net_of.get(&(id, "pout".to_string())) else { return 0.0 };
    let on_side = |node: NodeId, port: &str| nets.net_of.get(&(node, port.to_string())) == Some(&side);
    let mut w = 0.0;
    for m in world.nodes.values() {
        if m.id == id {
            continue;
        }
        let def = world.catalog.get(&m.kind).unwrap();
        if is_converter(&m.kind) {
            if on_side(m.id, "pin") {
                w += m.st.watts / def.param("eff");
            }
            if on_side(m.id, "pout") {
                w -= m.st.watts;
            }
            continue;
        }
        let Some(cable) = def.ports.iter().find(|p| p.volts.is_some()) else { continue };
        if !on_side(m.id, &cable.id) {
            continue;
        }
        if m.kind == "solar" || m.kind == "wind" {
            w -= m.st.watts;
        } else if m.kind == "battery" || def.params.contains_key("watts") {
            w += m.st.watts;
        }
    }
    w
}
