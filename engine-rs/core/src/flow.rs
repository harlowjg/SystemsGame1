//! Bulk material: sources, smelters, tanks, pipe splitters and mergers, pipes.
use crate::catalog::LinkKind;
use crate::ids::{LinkId, NodeId};
use crate::world::{Node, PortRef, World};
use std::collections::BTreeMap;

pub const PIPE_KG_MIN: f64 = 60.0;
const SPLIT_BUF_KG: f64 = 5.0;

fn total(m: Option<&BTreeMap<String, f64>>) -> f64 {
    m.map(|m| m.values().sum()).unwrap_or(0.0)
}

/// Production multiplier: power knob × speed × supplied power share × wear efficiency.
pub fn factor(world: &World, n: &Node) -> f64 {
    if n.st.held {
        return 0.0;
    }
    let k = |id: &str| n.knobs.get(id).copied().unwrap_or(1.0);
    k("power") * k("speed") * n.st.power_r * crate::machine::node_efficiency(world, n)
}

/// How many kg the receiving end of `r` can take now.
pub fn room(world: &World, r: &PortRef) -> f64 {
    let n = &world.nodes[&r.node];
    let def = world.catalog.get(&n.kind).unwrap();
    match n.kind.as_str() {
        // Relief and Open take everything; vent_tanks spills what is over the cap.
        "tank-fe" | "tank-o" if vent_mode(n) >= 1.0 => f64::INFINITY,
        "tank-fe" | "tank-o" => def.param("cap_kg") - total(n.st.outbuf.get("out")),
        // A drain takes up to its rate each (fixed) tick and keeps nothing.
        "drain" => crate::world::sink_rate(world, n, "rate") * crate::time::GAME_S_PER_TICK / 60.0,
        "pipe-split" | "pipe-merge" | "valve" => SPLIT_BUF_KG - total(n.st.inbuf.get(&r.port)),
        _ => match def.params.get("buf_kg") {
            Some(cap) => cap - total(n.st.inbuf.get(&r.port)),
            None => 0.0,
        },
    }
    .max(0.0)
}

/// A tank's vent knob: 0 Closed, 1 Relief, 2 Open (saves from before venting read Closed).
fn vent_mode(n: &crate::world::Node) -> f64 {
    n.knobs.get("vent").copied().unwrap_or(0.0)
}

/// Tanks on Relief spill what is above `cap_kg`; on Open they also drain `vent_kg_min`.
/// Runs after `move_pipes`; `venting` is set on a tick a tank let anything go.
pub fn vent_tanks(world: &mut World, dt: f64) {
    let ids: Vec<NodeId> = world.nodes.values().filter(|n| n.kind.starts_with("tank-")).map(|n| n.id).collect();
    for id in ids {
        let def = world.kind_of(id).unwrap();
        let (cap, rate) = (def.param("cap_kg"), def.params.get("vent_kg_min").copied().unwrap_or(0.0));
        let n = world.nodes.get_mut(&id).unwrap();
        let mode = vent_mode(n);
        let stock = n.st.outbuf.entry("out".into()).or_default();
        let have: f64 = stock.values().sum();
        let mut spill = if mode >= 1.0 { (have - cap).max(0.0) } else { 0.0 };
        if mode >= 2.0 {
            spill = (spill + rate * dt / 60.0).min(have);
        }
        n.st.venting = spill > 1e-12;
        if !n.st.venting {
            continue;
        }
        // Each material gives up its share of the stock.
        for (mat, kg) in stock.iter_mut() {
            let out = spill * *kg / have;
            *kg = (*kg - out).max(0.0);
            *n.st.vented_kg.entry(mat.clone()).or_default() += out;
        }
    }
}

fn deposit(world: &mut World, r: &PortRef, mat: &str, kg: f64) {
    let n = world.nodes.get_mut(&r.node).unwrap();
    if n.kind == "drain" {
        n.st.taken += kg;
        return;
    }
    let buf = if n.kind.starts_with("tank-") { n.st.outbuf.entry("out".into()) } else { n.st.inbuf.entry(r.port.clone()) };
    *buf.or_default().entry(mat.to_string()).or_default() += kg;
}

fn out_link(world: &World, id: NodeId, port: &str) -> Option<LinkId> {
    world.link_at(&PortRef { node: id, port: port.into() }).map(|l| l.id)
}

/// Sources and smelters make material; splitters and mergers pass it on.
pub fn produce_flows(world: &mut World, dt: f64) {
    let ids: Vec<NodeId> = world.nodes.keys().copied().collect();
    for id in ids {
        match world.nodes[&id].kind.as_str() {
            "hematite-source" => source(world, id, dt),
            "smelter" => smelter(world, id, dt),
            "pipe-split" => split(world, id),
            "pipe-merge" => merge(world, id),
            "valve" => valve(world, id),
            _ => {}
        }
    }
}

fn source(world: &mut World, id: NodeId, dt: f64) {
    let f = factor(world, &world.nodes[&id]);
    let def = world.kind_of(id).unwrap().clone();
    let n = world.nodes.get_mut(&id).unwrap();
    let have = total(n.st.outbuf.get("out"));
    let room = def.param("buf_kg") - have;
    let want = def.param("kg_min") * dt / 60.0 * f;
    // From the buffer alone: a held machine (f = 0) must still read as blocked.
    n.st.blocked = room <= 1e-12;
    let made = want.min(room.max(0.0));
    n.st.made_kg += made;
    *n.st.outbuf.entry("out".into()).or_default().entry("hematite".into()).or_default() += made;
}

fn smelter(world: &mut World, id: NodeId, dt: f64) {
    let f = factor(world, &world.nodes[&id]);
    let def = world.kind_of(id).unwrap().clone();
    let (cap, eff) = (def.param("buf_kg"), def.param("eff"));
    let outs = [("out_fe", "Fe", 0.7), ("out_o", "O", 0.3)];
    let connected: Vec<bool> = outs.iter().map(|(p, _, _)| out_link(world, id, p).is_some()).collect();
    let n = world.nodes.get_mut(&id).unwrap();
    let have = n.st.inbuf.get("in").and_then(|m| m.get("hematite")).copied().unwrap_or(0.0);
    let blocked = outs
        .iter()
        .zip(&connected)
        .any(|((p, _, _), &c)| c && total(n.st.outbuf.get(*p)) >= cap - 1e-12);
    n.st.blocked = blocked;
    n.st.venting = connected.iter().any(|c| !c);
    let want = def.param("kg_min") * dt / 60.0 * f;
    n.st.starved = f > 0.0 && !blocked && have < want - 1e-12;
    if blocked || f <= 0.0 {
        return;
    }
    let used = want.min(have);
    n.st.inbuf.entry("in".into()).or_default().insert("hematite".into(), have - used);
    for ((port, mat, share), &c) in outs.iter().zip(&connected) {
        if c {
            *n.st.outbuf.entry((*port).into()).or_default().entry((*mat).into()).or_default() += used * share * eff;
        } else {
            // An unconnected output discards what it makes: that is waste.
            *n.st.vented_kg.entry((*mat).into()).or_default() += used * share * eff;
        }
        if *mat == "Fe" {
            n.st.made_kg += used * share * eff;
        }
    }
}

/// Move the splitter's input to out_a / out_b, never more than the receiver behind each can take.
fn split(world: &mut World, id: NodeId) {
    let n = &world.nodes[&id];
    let ratio = n.knobs["ratio"];
    let overflow = n.knobs["overflow"] >= 0.5;
    let pending = |p: &str| total(n.st.outbuf.get(p));
    let cap_for = |p: &str| -> f64 {
        match world.link_at(&PortRef { node: id, port: p.into() }) {
            Some(l) => (room(world, &l.to) - pending(p)).min(SPLIT_BUF_KG - pending(p)).max(0.0),
            None => 0.0,
        }
    };
    let (ca, cb) = (cap_for("out_a"), cap_for("out_b"));
    let input: BTreeMap<String, f64> = n.st.inbuf.get("in").cloned().unwrap_or_default();
    let amount: f64 = input.values().sum();
    if amount <= 0.0 {
        return;
    }
    let (to_a, to_b) = if overflow {
        let a = amount.min(ca);
        (a, (amount - a).min(cb))
    } else {
        let a = (amount * ratio).min(ca);
        (a, (amount - amount * ratio).min(cb))
    };
    let moved = to_a + to_b;
    let n = world.nodes.get_mut(&id).unwrap();
    for (mat, kg) in &input {
        let share = kg / amount;
        *n.st.outbuf.entry("out_a".into()).or_default().entry(mat.clone()).or_default() += to_a * share;
        *n.st.outbuf.entry("out_b".into()).or_default().entry(mat.clone()).or_default() += to_b * share;
        *n.st.inbuf.get_mut("in").unwrap().get_mut(mat).unwrap() -= moved * share;
    }
}

/// An open valve passes its input buffer on (up to the buffer size); a closed one passes nothing.
fn valve(world: &mut World, id: NodeId) {
    let n = &world.nodes[&id];
    if n.knobs.get("open").copied().unwrap_or(1.0) < 0.5 || !crate::world::run_ok(world, n) {
        return;
    }
    let n = world.nodes.get_mut(&id).unwrap();
    let mut left = (SPLIT_BUF_KG - total(n.st.outbuf.get("out"))).max(0.0);
    let Some(src) = n.st.inbuf.get_mut("in") else { return };
    let mut moved: Vec<(String, f64)> = vec![];
    for (mat, kg) in src.iter_mut() {
        let m = kg.min(left);
        *kg -= m;
        left -= m;
        moved.push((mat.clone(), m));
    }
    for (mat, m) in moved {
        *n.st.outbuf.entry("out".into()).or_default().entry(mat).or_default() += m;
    }
}

/// Take from in_a and in_b on alternate ticks.
fn merge(world: &mut World, id: NodeId) {
    let n = world.nodes.get_mut(&id).unwrap();
    let port = if n.st.acc < 0.5 { "in_a" } else { "in_b" };
    n.st.acc = 1.0 - n.st.acc;
    let room = SPLIT_BUF_KG - total(n.st.outbuf.get("out"));
    let Some(src) = n.st.inbuf.get_mut(port) else { return };
    let mut left = room.max(0.0);
    let mut moved: Vec<(String, f64)> = vec![];
    for (mat, kg) in src.iter_mut() {
        let m = kg.min(left);
        *kg -= m;
        left -= m;
        moved.push((mat.clone(), m));
    }
    for (mat, m) in moved {
        *n.st.outbuf.entry("out".into()).or_default().entry(mat).or_default() += m;
    }
}

/// Each pipe moves min(sender's buffer, 60 kg/min, receiver's room).
pub fn move_pipes(world: &mut World, dt: f64) {
    let pipes: Vec<LinkId> = world.links.values().filter(|l| l.kind == LinkKind::Pipe).map(|l| l.id).collect();
    for lid in pipes {
        let (from, to) = (world.links[&lid].from.clone(), world.links[&lid].to.clone());
        let mut budget = (world.tuning.pipe_kg_min * dt / 60.0).min(room(world, &to));
        // An empty list takes anything (splitters, mergers); otherwise the rest waits upstream.
        let accepts: Vec<String> = world
            .kind_of(to.node)
            .ok()
            .and_then(|k| k.port(&to.port))
            .map(|p| p.accepts.clone())
            .unwrap_or_default();
        let stock: Vec<(String, f64)> = world.nodes[&from.node]
            .st
            .outbuf
            .get(&from.port)
            .map(|m| m.iter().map(|(k, v)| (k.clone(), *v)).collect())
            .unwrap_or_default();
        let (mut moved, mut element) = (0.0, String::new());
        for (mat, have) in stock {
            if !accepts.is_empty() && !accepts.contains(&mat) {
                continue;
            }
            let m = have.min(budget);
            if m <= 0.0 {
                continue;
            }
            budget -= m;
            moved += m;
            element = mat.clone();
            *world.nodes.get_mut(&from.node).unwrap().st.outbuf.get_mut(&from.port).unwrap().get_mut(&mat).unwrap() -= m;
            deposit(world, &to, &mat, m);
        }
        let l = world.links.get_mut(&lid).unwrap();
        l.rate_kg_min = moved / dt * 60.0;
        if !element.is_empty() {
            l.element = element;
        }
    }
}
