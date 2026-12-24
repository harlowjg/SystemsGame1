//! Clip-on line controllers, neighbour talk, data ports and readouts.
use crate::catalog::{KnobDef, LinkKind};
use crate::error::SimError;
use crate::ids::NodeId;
use crate::machine::{is_machine, MState};
use crate::world::{PortRef, World};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const CONTROLLER_W: f64 = 3.0;
pub const MODULE: &str = "line-controller";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Controller {
    pub wait_input: bool,
    pub hold_full: bool,
    /// 0 = off, else hold while the supplied power share is below this (0.5–1).
    pub power_saver: f64,
    pub run_enable: bool,
    /// Wait until this many inputs are buffered (1 = no batching).
    pub batch: u32,
    /// Input fill at which this machine tells its upstream neighbour "has enough".
    pub high_water: f64,
    pub status: MState,
    pub pull_enough: bool,
}

impl Default for Controller {
    fn default() -> Self {
        Controller {
            wait_input: false,
            hold_full: false,
            power_saver: 0.0,
            run_enable: false,
            batch: 1,
            high_water: 0.75,
            status: MState::Running,
            pull_enough: false,
        }
    }
}

impl Controller {
    /// Current knob values, keyed like controller_knobs().
    pub fn knob_values(&self) -> BTreeMap<String, f64> {
        let b = |v: bool| if v { 1.0 } else { 0.0 };
        [
            ("wait_input", b(self.wait_input)),
            ("hold_full", b(self.hold_full)),
            ("power_saver", self.power_saver),
            ("run_enable", b(self.run_enable)),
            ("batch", self.batch as f64),
            ("high_water", self.high_water),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v))
        .collect()
    }
}

fn knob(id: &str, label: &str, min: f64, max: f64, step: f64, default: f64) -> KnobDef {
    KnobDef { id: id.into(), label: label.into(), min, max, step, default }
}

/// Knobs of the line controller, for the app's panel.
pub fn controller_knobs() -> Vec<KnobDef> {
    vec![
        knob("wait_input", "Wait for input", 0.0, 1.0, 1.0, 0.0),
        knob("hold_full", "Hold when full", 0.0, 1.0, 1.0, 0.0),
        knob("power_saver", "Power saver (0 off, else min power share)", 0.0, 1.0, 0.05, 0.0),
        knob("run_enable", "Obey run input", 0.0, 1.0, 1.0, 0.0),
        knob("batch", "Batch size", 1.0, 5.0, 1.0, 1.0),
        knob("high_water", "Say 'enough' at input fill", 0.05, 1.0, 0.05, 0.75),
    ]
}

impl World {
    pub fn clip(&mut self, id: NodeId, module: &str) -> Result<(), SimError> {
        let n = self.nodes.get_mut(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?;
        if module != MODULE {
            return Err(SimError::not_found(format!("unknown module {module}")));
        }
        if !is_machine(&n.kind) {
            return Err(SimError::refused("a line controller clips onto a machine"));
        }
        if n.module.is_some() {
            return Err(SimError::refused("this machine already has a controller"));
        }
        n.module = Some(Controller::default());
        Ok(())
    }

    pub fn unclip(&mut self, id: NodeId) -> Result<(), SimError> {
        let n = self.nodes.get_mut(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?;
        n.module.take().ok_or_else(|| SimError::not_found("no controller to unclip"))?;
        n.st.held = false;
        Ok(())
    }

    pub fn set_module_knob(&mut self, id: NodeId, knob: &str, value: f64) -> Result<(), SimError> {
        let n = self.nodes.get_mut(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?;
        let c = n.module.as_mut().ok_or_else(|| SimError::not_found("no controller on this machine"))?;
        let on = value >= 0.5;
        match knob {
            "wait_input" => c.wait_input = on,
            "hold_full" => c.hold_full = on,
            "power_saver" => c.power_saver = if value <= 0.0 { 0.0 } else { value.clamp(0.5, 1.0) },
            "run_enable" => c.run_enable = on,
            "batch" => c.batch = value.round().clamp(1.0, 5.0) as u32,
            "high_water" => c.high_water = value.clamp(0.05, 1.0),
            _ => return Err(SimError::not_found(format!("controller has no knob {knob}"))),
        }
        Ok(())
    }
}

fn total(m: Option<&BTreeMap<String, f64>>) -> f64 {
    m.map(|m| m.values().sum()).unwrap_or(0.0)
}

/// (inputs buffered in whole units, units per cycle, buffer capacity in units) for a machine.
fn input_units(world: &World, id: NodeId) -> Option<(f64, f64, f64)> {
    let n = &world.nodes[&id];
    let def = world.catalog.get(&n.kind).unwrap();
    match n.kind.as_str() {
        "smelter" => Some((total(n.st.inbuf.get("in")), def.param("kg_min") / 20.0, def.param("buf_kg"))),
        "press" => {
            let per = def.param("kg_per");
            Some((total(n.st.inbuf.get("in")) / per, 1.0, def.param("buf_kg") / per))
        }
        "assembler" => {
            Some((n.st.inq.get("in").map_or(0, |q| q.len()) as f64, def.param("need"), def.param("buf_items")))
        }
        _ => None, // the source has no input
    }
}

/// Machines directly downstream along belts and pipes (not through tanks, splits or merges).
fn downstream(world: &World, id: NodeId) -> Vec<NodeId> {
    world
        .links
        .values()
        .filter(|l| l.from.node == id && matches!(l.kind, LinkKind::Belt | LinkKind::Pipe))
        .map(|l| l.to.node)
        .filter(|n| is_machine(&world.nodes[n].kind))
        .collect()
}

/// Decide which controlled machines are held this tick, from last tick's neighbour statuses.
pub fn apply_controllers(world: &mut World) {
    let ids: Vec<NodeId> = world.nodes.keys().copied().collect();
    let mut held: BTreeMap<NodeId, bool> = BTreeMap::new();
    for &id in &ids {
        let n = &world.nodes[&id];
        let Some(c) = &n.module else { continue };
        let units = input_units(world, id);
        let short = units.map_or(false, |(have, per, _)| have + 1e-9 < per) && !n.st.busy;
        let mut h = false;
        h |= c.wait_input && short;
        h |= c.hold_full
            && (n.st.blocked
                || downstream(world, id).iter().any(|d| world.nodes[d].module.as_ref().map_or(false, |m| m.pull_enough)));
        h |= c.power_saver > 0.0 && n.st.power_r < c.power_saver;
        h |= c.run_enable && n.st.data_in.get("run").copied().unwrap_or(0.0) <= 0.0;
        if c.batch > 1 && !n.st.busy {
            if let Some((have, _, cap)) = units {
                h |= have + 1e-9 < (c.batch as f64).min(cap.floor());
            }
        }
        held.insert(id, h);
    }
    for &id in &ids {
        let fill = input_units(world, id).map(|(have, _, cap)| have / cap);
        let n = world.nodes.get_mut(&id).unwrap();
        n.st.held = held.get(&id).copied().unwrap_or(false);
        let state = n.st.state;
        if let Some(c) = n.module.as_mut() {
            c.status = state;
            c.pull_enough = fill.map_or(false, |f| f >= c.high_water - 1e-9);
        }
    }
}

/// Every readout of a node, in display units (the frame's `readouts` map).
pub fn readouts(world: &World, id: NodeId) -> BTreeMap<String, f64> {
    let n = &world.nodes[&id];
    let def = world.catalog.get(&n.kind).unwrap();
    let st = &n.st;
    let mut r = BTreeMap::new();
    match n.kind.as_str() {
        "battery" => {
            r.insert("pct".into(), 100.0 * st.batt_wh / def.param("wh"));
            r.insert("w".into(), st.watts);
        }
        "tank-fe" | "tank-o" => {
            r.insert("kg".into(), total(st.outbuf.get("out")));
            r.insert("vented".into(), st.vented_kg.values().sum());
        }
        "crate" => {
            r.insert("count".into(), st.counts.values().sum::<u64>() as f64);
        }
        k if k.starts_with("load-") => {
            r.insert("w".into(), st.watts);
            r.insert("wh".into(), st.wh);
        }
        "drain" => {
            let inp = world.link_at(&PortRef { node: id, port: "in".into() });
            r.insert("rate".into(), inp.map_or(0.0, |l| l.rate_kg_min));
            r.insert("taken".into(), st.taken);
        }
        "item-sink" => {
            // Items taken over the last game minute.
            r.insert("rate".into(), st.taken_at.len() as f64);
            r.insert("taken".into(), st.taken);
        }
        "readout" => {
            r.insert("value".into(), st.data_in.get("din").copied().unwrap_or(0.0));
        }
        "switch" => {
            r.insert("on".into(), n.knobs["on"]);
        }
        k if crate::world::is_breaker(k) => {
            r.insert("state".into(), if crate::world::breaker_closed(world, n) { 1.0 } else { 0.0 });
            r.insert("w".into(), crate::power::through_breaker(world, id));
        }
        "valve" => {
            let out = world.link_at(&PortRef { node: id, port: "out".into() });
            r.insert("flow".into(), out.map_or(0.0, |l| l.rate_kg_min));
        }
        k if k.starts_with("bus-") => {
            // Power passing through: the bar's network's use this tick, battery charging included.
            let nets = world.cable_nets();
            let net = nets.net_of.get(&(id, "in1".to_string())).copied();
            let used = net.and_then(|i| world.nets.iter().find(|s| s.id == i as u32)).map_or(0.0, |s| s.w_use);
            let charging: f64 = world
                .nodes
                .values()
                .filter(|b| b.kind == "battery" && net.is_some() && nets.net_of.get(&(b.id, "pin".to_string())).copied() == net)
                .map(|b| b.st.watts.max(0.0))
                .sum();
            r.insert("w".into(), used + charging);
        }
        k if is_machine(k) => {
            r.insert("state".into(), st.state.code());
            r.insert("w".into(), st.watts);
            r.insert("dur".into(), 100.0 * st.dur);
            let buf = match k {
                "hematite-source" => total(st.outbuf.get("out")),
                "assembler" => st.inq.get("in").map_or(0, |q| q.len()) as f64,
                _ => total(st.inbuf.get("in")),
            };
            r.insert("buf".into(), buf);
        }
        _ => {
            r.insert("w".into(), st.watts);
            r.insert("a".into(), st.amps);
        }
    }
    r
}

/// The value on a node's data output: the readout its channel knob picks.
pub fn data_value(world: &World, id: NodeId) -> f64 {
    let n = &world.nodes[&id];
    let def = world.catalog.get(&n.kind).unwrap();
    let ch = n.knobs.get("channel").copied().unwrap_or(0.0) as usize;
    let Some(rd) = def.readouts.get(ch) else { return 0.0 };
    readouts(world, id).get(&rd.id).copied().unwrap_or(0.0)
}

/// Copy each data wire's value to the input it feeds.
pub fn update_data(world: &mut World) {
    let wires: Vec<(NodeId, PortRef)> =
        world.links.values().filter(|l| l.kind == LinkKind::Data).map(|l| (l.from.node, l.to.clone())).collect();
    let mut values: BTreeMap<(NodeId, String), f64> = BTreeMap::new();
    for (from, to) in &wires {
        values.insert((to.node, to.port.clone()), data_value(world, *from));
    }
    for n in world.nodes.values_mut() {
        n.st.data_in.clear();
    }
    for ((node, port), v) in values {
        world.nodes.get_mut(&node).unwrap().st.data_in.insert(port, v);
    }
}
