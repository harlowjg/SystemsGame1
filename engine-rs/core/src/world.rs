//! The world: nodes, links and the layout commands that change them.
use crate::catalog::{Catalog, Dir, KindDef, LinkKind, PortDef, Side};
use crate::error::SimError;
use crate::ids::{LinkId, NodeId};
use crate::time::{Clock, Env};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct PortRef {
    pub node: NodeId,
    pub port: String,
}

/// Per-node runtime state; fields are added by the simulation modules.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct NodeState {
    /// Share of demanded power actually supplied (0..1).
    pub power_r: f64,
    /// Watts used (consumers) or supplied (generators, converters); battery: + charging, − discharging.
    pub watts: f64,
    pub amps: f64,
    /// Converters only: current on the input side (`amps` is the output side).
    #[serde(default)]
    pub amps_in: f64,
    /// Battery energy, Wh.
    pub batt_wh: f64,
    /// Material waiting at input ports: port → material → kg.
    pub inbuf: BTreeMap<String, BTreeMap<String, f64>>,
    /// Material waiting at output ports (a tank's stock is in "out"): port → material → kg.
    pub outbuf: BTreeMap<String, BTreeMap<String, f64>>,
    /// An unconnected byproduct output is discarding material.
    pub venting: bool,
    /// Running but an output is full.
    pub blocked: bool,
    /// Running but an input is short.
    pub starved: bool,
    /// Alternation state for mergers and ratio splitters.
    pub acc: f64,
    /// Items waiting at input / output ports: port → item types (head first).
    pub inq: BTreeMap<String, Vec<String>>,
    pub outq: BTreeMap<String, Vec<String>>,
    /// Item machines: a cycle is under way, and its progress 0..1.
    pub busy: bool,
    pub cycle: f64,
    /// Items this machine has made.
    pub made: u64,
    /// Bulk output so far in kg (ore from a source, Fe from a smelter).
    #[serde(default)]
    pub made_kg: f64,
    /// Tanks: kg vented so far, by material.
    #[serde(default)]
    pub vented_kg: BTreeMap<String, f64>,
    /// Crate: items held now, by type.
    pub counts: BTreeMap<String, u64>,
    /// Crate: the items held, oldest first (what `out` passes on next).
    #[serde(default)]
    pub fifo: Vec<String>,
    /// Machines: what the panel shows, durability 0..1, and whether a controller holds it.
    pub state: crate::machine::MState,
    pub dur: f64,
    pub held: bool,
    /// Test sinks: total taken (kg for a drain, items for an item sink).
    #[serde(default)]
    pub taken: f64,
    /// Load banks: energy drawn so far, Wh.
    #[serde(default)]
    pub wh: f64,
    /// Item sinks: game times (s) of the items taken in the last game minute.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub taken_at: Vec<f64>,
    /// Values arriving at data input ports (port → value); 0 when unconnected.
    pub data_in: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Node {
    pub id: NodeId,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub knobs: BTreeMap<String, f64>,
    /// A clipped-on controller module, if any.
    #[serde(default)]
    pub module: Option<crate::control::Controller>,
    /// Bus bars: active taps per side (absent in older saves: the defaults).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub taps: Option<Taps>,
    pub st: NodeState,
}

/// A bus bar's active taps: `in1..in{inputs}` and `out1..out{outputs}`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Taps {
    pub inputs: u32,
    pub outputs: u32,
}

pub const DEFAULT_TAPS: Taps = Taps { inputs: 4, outputs: 6 };
pub const MAX_TAPS: u32 = 12;

pub fn is_bus(kind: &str) -> bool {
    kind.starts_with("bus-")
}

/// A bus tap port's side and number: "in7" → (In, 7).
fn tap_of(port: &str) -> Option<(Dir, u32)> {
    if let Some(k) = port.strip_prefix("out") {
        k.parse().ok().map(|k| (Dir::Out, k))
    } else {
        port.strip_prefix("in").and_then(|k| k.parse().ok()).map(|k| (Dir::In, k))
    }
}

pub fn tap_active(t: Taps, port: &str) -> bool {
    match tap_of(port) {
        Some((Dir::In, k)) => k <= t.inputs,
        Some((Dir::Out, k)) => k <= t.outputs,
        None => true,
    }
}

/// A bus bar's height: 20 px per tap on its longer side, plus 40.
pub fn bus_h(t: Taps) -> f64 {
    20.0 * t.inputs.max(t.outputs) as f64 + 40.0
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Link {
    pub id: LinkId,
    pub kind: LinkKind,
    pub from: PortRef,
    pub to: PortRef,
    pub path: Vec<f64>,
    pub length: f64,
    /// User bend points, world px, in order from `from` to `to`; empty = automatic route.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<[f64; 2]>,
    /// Pipes: last tick's transfer rate and material.
    #[serde(default)]
    pub rate_kg_min: f64,
    #[serde(default)]
    pub element: String,
    /// Belts: items, head (largest pos) first; the head is waiting at the end.
    #[serde(default)]
    pub items: Vec<crate::items::BeltItem>,
    #[serde(default)]
    pub blocked: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct World {
    #[serde(skip, default = "Catalog::builtin")]
    pub catalog: Catalog,
    pub seed: u64,
    pub next_node: u32,
    pub next_link: u32,
    pub nodes: BTreeMap<NodeId, Node>,
    pub links: BTreeMap<LinkId, Link>,
    pub clock: Clock,
    pub env: Env,
    pub goals: Vec<crate::snapshot::Goal>,
    /// Balance overrides laid over the built-in catalog (saved).
    #[serde(default)]
    pub tuning: crate::tuning::Tuning,
    /// Rolling samples for balancing (not saved).
    #[serde(skip)]
    pub history: crate::history::History,
    /// Last tick's power networks (recomputed every tick, not saved).
    #[serde(skip)]
    pub nets: Vec<crate::power::NetState>,
    /// Set-aside lines (see `loose.rs`): saved, but outside `links` so they carry nothing.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub loose: BTreeMap<LinkId, crate::loose::LooseLine>,
}

/// Cable networks: each cable port ("terminal") belongs to one net.
/// Nets are numbered in order of their lowest (node id, port id) terminal.
#[derive(Clone, Debug, Default)]
pub struct CableNets {
    pub net_of: BTreeMap<(NodeId, String), usize>,
    pub count: usize,
}

const STUB: f64 = 20.0;
/// Extra stub length per port index along a side (cables and data only).
const STAGGER: f64 = 8.0;
pub const MAX_VIA: usize = 16;
pub const MAX_COORD: f64 = 100_000.0;

pub fn is_breaker(kind: &str) -> bool {
    kind.starts_with("breaker-")
}

/// A connected `run` input that reads 0 or less holds the part; an unconnected one is ignored.
pub fn run_ok(world: &World, n: &Node) -> bool {
    let linked = world.link_at(&PortRef { node: n.id, port: "run".into() }).is_some();
    !linked || n.st.data_in.get("run").copied().unwrap_or(0.0) > 0.0
}

/// A breaker passes power when switched on and its run input (if wired) is high.
pub fn breaker_closed(world: &World, n: &Node) -> bool {
    n.knobs.get("on").copied().unwrap_or(1.0) >= 0.5 && run_ok(world, n)
}

/// What a test sink is set to take (its `knob`: "watts" or "rate"): 0 when switched off or held
/// by `run`; otherwise the `set` input when wired (clamped to the knob's range), else the knob.
pub fn sink_rate(world: &World, n: &Node, knob: &str) -> f64 {
    if n.knobs.get("on").copied().unwrap_or(1.0) < 0.5 || !run_ok(world, n) {
        return 0.0;
    }
    let set_wired = world.link_at(&PortRef { node: n.id, port: "set".into() }).is_some();
    let value = n.knobs.get(knob).copied().unwrap_or(0.0);
    match world.catalog.get(&n.kind).and_then(|d| d.knob(knob)) {
        Some(k) if set_wired => n.st.data_in.get("set").copied().unwrap_or(0.0).clamp(k.min, k.max),
        _ => value,
    }
}

pub fn is_converter(kind: &str) -> bool {
    kind.starts_with("conv-")
}

impl World {
    pub fn new(seed: u64) -> World {
        World::with_catalog(seed, Catalog::builtin())
    }

    pub fn with_catalog(seed: u64, catalog: Catalog) -> World {
        World { catalog, seed, next_node: 1, next_link: 1, nodes: BTreeMap::new(), links: BTreeMap::new(), clock: Clock::default(), env: Env::default(), goals: vec![], tuning: crate::tuning::Tuning::default(), history: Default::default(), nets: vec![], loose: BTreeMap::new() }
    }

    /// Replace the balance overrides: rebuild the catalog from the built-in
    /// one and move the frames goal to the new target.
    pub fn set_tuning(&mut self, t: crate::tuning::Tuning) {
        self.catalog = t.apply(&Catalog::builtin());
        for g in self.goals.iter_mut().filter(|g| g.id == "frames") {
            g.target = t.goal_frames;
            g.done = g.value >= g.target;
        }
        self.tuning = t;
    }

    pub fn kind_of(&self, id: NodeId) -> Result<&KindDef, SimError> {
        let n = self.nodes.get(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?;
        Ok(self.catalog.get(&n.kind).expect("placed kinds exist"))
    }

    pub(crate) fn port_def(&self, r: &PortRef) -> Result<&PortDef, SimError> {
        self.kind_of(r.node)?
            .port(&r.port)
            .ok_or_else(|| SimError::not_found(format!("{} has no port {}", r.node, r.port)))
    }

    pub fn place(&mut self, kind: &str, x: f64, y: f64) -> Result<NodeId, SimError> {
        let def = self.catalog.get(kind).ok_or_else(|| SimError::not_found(format!("unknown kind {kind}")))?;
        let knobs = def.knobs.iter().map(|k| (k.id.clone(), k.default)).collect();
        let mut st = NodeState { dur: 1.0, ..NodeState::default() };
        if let (Some(wh), Some(pct)) = (def.params.get("wh"), def.params.get("start_pct")) {
            st.batt_wh = wh * pct / 100.0;
        }
        let id = NodeId(self.next_node);
        self.next_node += 1;
        let taps = is_bus(kind).then_some(DEFAULT_TAPS);
        self.nodes.insert(id, Node { id, kind: kind.to_string(), x, y, knobs, module: None, taps, st });
        Ok(id)
    }

    pub fn move_node(&mut self, id: NodeId, x: f64, y: f64) -> Result<(), SimError> {
        let n = self.nodes.get_mut(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?;
        n.x = x;
        n.y = y;
        let touching: Vec<LinkId> =
            self.links.values().filter(|l| l.from.node == id || l.to.node == id).map(|l| l.id).collect();
        for l in touching {
            self.reroute(l);
        }
        let loose: Vec<LinkId> = self.loose.values().filter(|l| l.touches(id)).map(|l| l.id).collect();
        for l in loose {
            let path = self.loose_path(&self.loose[&l]);
            self.loose.get_mut(&l).unwrap().path = path;
        }
        Ok(())
    }

    pub fn remove(&mut self, id: NodeId) -> Result<(), SimError> {
        self.nodes.remove(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?;
        self.links.retain(|_, l| l.from.node != id && l.to.node != id);
        self.loose.retain(|_, l| !l.touches(id));
        Ok(())
    }

    pub fn disconnect(&mut self, id: LinkId) -> Result<(), SimError> {
        if self.links.remove(&id).is_some() || self.loose.remove(&id).is_some() {
            Ok(())
        } else {
            Err(SimError::not_found(format!("no link {id}")))
        }
    }

    pub fn set_knob(&mut self, id: NodeId, knob: &str, value: f64) -> Result<(), SimError> {
        let def = self
            .kind_of(id)?
            .knob(knob)
            .ok_or_else(|| SimError::not_found(format!("{id} has no knob {knob}")))?
            .clone();
        let v = value.clamp(def.min, def.max);
        let v = if def.step > 0.0 { def.min + ((v - def.min) / def.step).round() * def.step } else { v };
        let v = v.clamp(def.min, def.max);
        self.nodes.get_mut(&id).unwrap().knobs.insert(knob.to_string(), v);
        Ok(())
    }

    /// The link attached to a port, if any (first one for fanned-out data ports).
    pub fn link_at(&self, r: &PortRef) -> Option<&Link> {
        self.links.values().find(|l| &l.from == r || &l.to == r)
    }

    pub fn connect(&mut self, from: PortRef, to: PortRef) -> Result<LinkId, SimError> {
        let fp = self.port_def(&from)?.clone();
        let tp = self.port_def(&to)?.clone();
        for r in [&from, &to] {
            if !self.port_active(r) {
                return Err(SimError::refused(format!("{}.{} is not an active tap (add taps on the bus bar)", r.node, r.port)));
            }
        }
        if fp.dir != Dir::Out || tp.dir != Dir::In {
            return Err(SimError::refused("connect an output port to an input port"));
        }
        if fp.kind != tp.kind {
            return Err(SimError::refused(format!("can't join a {:?} port to a {:?} port", fp.kind, tp.kind)));
        }
        if fp.kind == LinkKind::Cable && fp.volts != tp.volts {
            return Err(SimError::refused(format!(
                "voltage mismatch: {} V to {} V (use a converter)",
                fp.volts.unwrap_or(0),
                tp.volts.unwrap_or(0)
            )));
        }
        if !fp.accepts.is_empty() && !tp.accepts.is_empty() && !fp.accepts.iter().any(|m| tp.accepts.contains(m)) {
            return Err(SimError::refused(format!(
                "{} carries {} but {} takes {}",
                from.port,
                fp.accepts.join("/"),
                to.port,
                tp.accepts.join("/")
            )));
        }
        // One link per port (fan-in and fan-out of power go through a bus bar);
        // only data outputs fan out.
        if fp.kind != LinkKind::Data && self.port_taken(&from) {
            return Err(SimError::refused(format!("{}.{} is already connected", from.node, from.port)));
        }
        if self.port_taken(&to) {
            return Err(SimError::refused(format!("{}.{} is already connected", to.node, to.port)));
        }
        if fp.kind == LinkKind::Cable && self.converter_cycle_with(&from, &to) {
            return Err(SimError::refused("that cable would make a converter loop"));
        }
        let id = LinkId(self.next_link);
        self.next_link += 1;
        self.links.insert(id, Link { id, kind: fp.kind, from, to, path: vec![], length: 0.0, via: vec![], rate_kg_min: 0.0, element: String::new(), items: vec![], blocked: false });
        self.reroute(id);
        Ok(id)
    }

    /// Put a breaker or valve into an existing line at (x, y): the part is placed centred there and
    /// the line becomes two, from → part and part → to, sharing the bend points either side of
    /// the drop point. All or nothing: on any refusal the world is unchanged.
    pub fn splice(&mut self, kind: &str, link: LinkId, x: f64, y: f64) -> Result<NodeId, SimError> {
        let l = self.links.get(&link).ok_or_else(|| SimError::not_found(format!("no link {link}")))?.clone();
        let def = self.catalog.get(kind).ok_or_else(|| SimError::bad_request(format!("unknown kind {kind}")))?.clone();
        let port = |dir: Dir| def.ports.iter().find(|p| p.dir == dir && p.kind == l.kind && p.kind != LinkKind::Data).map(|p| p.id.clone());
        let (Some(pin), Some(pout)) = (port(Dir::In), port(Dir::Out)) else {
            return Err(SimError::refused(format!("a {} can't go into a {:?} line", def.name, l.kind).to_lowercase()));
        };
        let at = arc_of(&l.path, (x, y));
        let (before, after): (Vec<[f64; 2]>, Vec<[f64; 2]>) = l.via.iter().partition(|v| arc_of(&l.path, (v[0], v[1])) < at);
        let mut trial = self.clone();
        let id = trial.place(kind, x - def.w / 2.0, y - def.h / 2.0)?;
        trial.disconnect(link)?;
        let a = trial.connect(l.from.clone(), PortRef { node: id, port: pin })?;
        trial.set_route(a, before)?;
        let b = trial.connect(PortRef { node: id, port: pout }, l.to.clone())?;
        trial.set_route(b, after)?;
        *self = trial;
        Ok(id)
    }

    /// Position of a port: active ports spread evenly along their side.
    pub fn port_pos(&self, r: &PortRef) -> (f64, f64) {
        let n = &self.nodes[&r.node];
        port_pos_taps(self.catalog.get(&n.kind).unwrap(), n.x, n.y, self.taps_of(r.node), &r.port)
    }

    /// A bus bar's taps (defaults when unset); None for other parts.
    pub fn taps_of(&self, id: NodeId) -> Option<Taps> {
        self.nodes.get(&id).filter(|n| is_bus(&n.kind)).map(|n| n.taps.unwrap_or(DEFAULT_TAPS))
    }

    /// False only for a bus bar's ports above its tap counts.
    pub fn port_active(&self, r: &PortRef) -> bool {
        self.taps_of(r.node).map_or(true, |t| tap_active(t, &r.port))
    }

    /// A node's height: the catalog's, or a bus bar's from its taps.
    pub fn node_h(&self, id: NodeId) -> f64 {
        match self.taps_of(id) {
            Some(t) => bus_h(t),
            None => self.kind_of(id).map_or(0.0, |d| d.h),
        }
    }

    /// Set a bus bar's tap count on one side (1..=12). Growing always works. Shrinking moves cables
    /// above the new count down onto free lower taps (lowest first, in order); if that side has
    /// more lines than `n`, it is refused with `needs-confirm` naming the lines on the highest
    /// taps, unless `force`, which sets those aside with their bus end free where the tap was.
    /// Returns the lines set aside. All or nothing.
    pub fn set_taps(&mut self, id: NodeId, side: Dir, n: u32, force: bool) -> Result<Vec<LinkId>, SimError> {
        if !self.nodes.contains_key(&id) {
            return Err(SimError::not_found(format!("no node {id}")));
        }
        let cur = self.taps_of(id).ok_or_else(|| SimError::refused("only bus bars have taps"))?;
        if !(1..=MAX_TAPS).contains(&n) {
            return Err(SimError::bad_request(format!("taps must be 1 to {MAX_TAPS}")));
        }
        // Lines on this side, by tap number, set-aside lines' plugged ends included.
        let mut on: Vec<(u32, LinkId, bool)> = vec![];
        let mut note = |r: &PortRef, l: LinkId, from: bool| {
            if let Some((d, k)) = tap_of(&r.port).filter(|_| r.node == id) {
                if d == side {
                    on.push((k, l, from));
                }
            }
        };
        for l in self.links.values() {
            note(&l.from, l.id, true);
            note(&l.to, l.id, false);
        }
        for l in self.loose.values() {
            if let Some(r) = l.from.port() {
                note(r, l.id, true);
            }
            if let Some(r) = l.to.port() {
                note(r, l.id, false);
            }
        }
        on.sort();
        let prefix = if side == Dir::In { "in" } else { "out" };
        let tap = |k: u32| PortRef { node: id, port: format!("{prefix}{k}") };
        let mut trial = self.clone();
        let mut gone = vec![];
        if on.len() > n as usize {
            gone = on[n as usize..].iter().map(|x| x.1).collect::<Vec<_>>();
            if !force {
                let names = gone.iter().map(|l| l.to_string()).collect::<Vec<_>>().join(", ");
                return Err(SimError::needs_confirm(format!("shrinking to {n} taps unplugs {} cables: {names}", gone.len()), gone));
            }
            for &(k, l, from) in &on[n as usize..] {
                // A stub's length out from the old tap, so the plug doesn't sit on a tap that stays.
                let side = trial.port_def(&tap(k))?.side;
                let (x, y) = stub(trial.port_pos(&tap(k)), side);
                trial.unplug(l, if from { crate::loose::EndName::From } else { crate::loose::EndName::To }, [x, y])?;
            }
            on.truncate(n as usize);
        }
        let used: BTreeSet<u32> = on.iter().map(|x| x.0).filter(|&k| k <= n).collect();
        let mut free = (1..=n).filter(|k| !used.contains(k));
        for &(_, l, from) in on.iter().filter(|x| x.0 > n) {
            let new = tap(free.next().expect("at most n lines"));
            if let Some(link) = trial.links.get_mut(&l) {
                *(if from { &mut link.from } else { &mut link.to }) = new;
            } else if let Some(line) = trial.loose.get_mut(&l) {
                *(if from { &mut line.from } else { &mut line.to }) = crate::loose::End::Port(new);
            }
        }
        let t = if side == Dir::In { Taps { inputs: n, ..cur } } else { Taps { outputs: n, ..cur } };
        let node = trial.nodes.get_mut(&id).unwrap();
        node.taps = Some(t);
        let (x, y) = (node.x, node.y);
        trial.move_node(id, x, y)?;
        *self = trial;
        Ok(gone)
    }

    /// Sets a link's bend points (empty = automatic route) and routes it again.
    pub fn set_route(&mut self, id: LinkId, via: Vec<[f64; 2]>) -> Result<(), SimError> {
        if !self.links.contains_key(&id) {
            return Err(SimError::not_found(format!("no link {id}")));
        }
        if via.len() > MAX_VIA {
            return Err(SimError::bad_request(format!("at most {MAX_VIA} bend points")));
        }
        if via.iter().flatten().any(|v| !v.is_finite() || v.abs() > MAX_COORD) {
            return Err(SimError::bad_request(format!("bend points must be finite numbers within ±{MAX_COORD}")));
        }
        self.links.get_mut(&id).unwrap().via = via;
        self.reroute(id);
        Ok(())
    }

    fn reroute(&mut self, id: LinkId) {
        let l = &self.links[&id];
        let (p0, p1) = (self.port_pos(&l.from), self.port_pos(&l.to));
        let s0 = self.port_def(&l.from).unwrap().side;
        let s1 = self.port_def(&l.to).unwrap().side;
        // Cables and data lines leaving one side turn at different distances, so parallel
        // runs (a bus bar's taps) sit side by side. Belts and pipes keep the plain stub.
        let stub0 = if matches!(l.kind, LinkKind::Cable | LinkKind::Data) {
            let def = self.kind_of(l.from.node).unwrap();
            let k = def.ports.iter().filter(|p| p.side == s0).position(|p| p.id == l.from.port).unwrap_or(0);
            STUB + STAGGER * k as f64
        } else {
            STUB
        };
        let path = if l.via.is_empty() && stub0 == STUB {
            route(p0, s0, p1, s1)
        } else {
            route_via(p0, s0, p1, s1, stub0, &l.via)
        };
        let length = path_length(&path);
        let l = self.links.get_mut(&id).unwrap();
        l.path = path;
        l.length = length;
        for it in &mut l.items {
            it.pos = it.pos.min(length);
        }
    }

    /// Cable nets, optionally as if one more cable existed.
    pub fn cable_nets_with(&self, extra: Option<(&PortRef, &PortRef)>) -> CableNets {
        self.cable_nets_opts(extra, false)
    }

    /// As `cable_nets_with`; `all_breakers_closed` treats every breaker as closed (the loop check).
    pub fn cable_nets_opts(&self, extra: Option<(&PortRef, &PortRef)>, all_breakers_closed: bool) -> CableNets {
        self.cable_nets_impl(extra, all_breakers_closed, None)
    }

    /// Nets with breaker `open` forced open (to measure what passes through it).
    pub fn cable_nets_breaker_open(&self, open: NodeId) -> CableNets {
        self.cable_nets_impl(None, false, Some(open))
    }

    fn cable_nets_impl(&self, extra: Option<(&PortRef, &PortRef)>, all_breakers_closed: bool, force_open: Option<NodeId>) -> CableNets {
        let mut terms: Vec<(NodeId, String)> = vec![];
        for n in self.nodes.values() {
            let taps = self.taps_of(n.id);
            for p in &self.catalog.get(&n.kind).unwrap().ports {
                if p.kind == LinkKind::Cable && taps.map_or(true, |t| tap_active(t, &p.id)) {
                    terms.push((n.id, p.id.clone()));
                }
            }
        }
        terms.sort();
        let idx: BTreeMap<(NodeId, String), usize> = terms.iter().cloned().enumerate().map(|(i, t)| (t, i)).collect();
        let mut parent: Vec<usize> = (0..terms.len()).collect();
        fn find(p: &mut Vec<usize>, i: usize) -> usize {
            let mut r = i;
            while p[r] != r {
                r = p[r];
            }
            let mut i = i;
            while p[i] != r {
                let nx = p[i];
                p[i] = r;
                i = nx;
            }
            r
        }
        let join = |p: &mut Vec<usize>, a: usize, b: usize| {
            let (ra, rb) = (find(p, a), find(p, b));
            if ra != rb {
                let (lo, hi) = if ra < rb { (ra, rb) } else { (rb, ra) };
                p[hi] = lo;
            }
        };
        for n in self.nodes.values() {
            if is_converter(&n.kind) {
                continue;
            }
            if is_breaker(&n.kind) && (force_open == Some(n.id) || (!all_breakers_closed && !breaker_closed(self, n))) {
                continue;
            }
            let mine: Vec<usize> =
                terms.iter().enumerate().filter(|(_, t)| t.0 == n.id).map(|(i, _)| i).collect();
            for w in mine.windows(2) {
                join(&mut parent, w[0], w[1]);
            }
        }
        let cables = self.links.values().filter(|l| l.kind == LinkKind::Cable).map(|l| (&l.from, &l.to));
        for (a, b) in cables.chain(extra) {
            if let (Some(&ia), Some(&ib)) =
                (idx.get(&(a.node, a.port.clone())), idx.get(&(b.node, b.port.clone())))
            {
                join(&mut parent, ia, ib);
            }
        }
        let mut root_to_net: BTreeMap<usize, usize> = BTreeMap::new();
        let mut net_of = BTreeMap::new();
        for (i, t) in terms.iter().enumerate() {
            let r = find(&mut parent, i);
            let next = root_to_net.len();
            let net = *root_to_net.entry(r).or_insert(next);
            net_of.insert(t.clone(), net);
        }
        CableNets { count: root_to_net.len(), net_of }
    }

    pub fn cable_nets(&self) -> CableNets {
        self.cable_nets_with(None)
    }

    /// Converter edges (input net → output net) for a given set of nets.
    pub fn converter_edges(&self, nets: &CableNets) -> Vec<(NodeId, usize, usize)> {
        self.nodes
            .values()
            .filter(|n| is_converter(&n.kind))
            .map(|n| (n.id, nets.net_of[&(n.id, "pin".to_string())], nets.net_of[&(n.id, "pout".to_string())]))
            .collect()
    }

    fn converter_cycle_with(&self, from: &PortRef, to: &PortRef) -> bool {
        // Breakers count as closed: closing one later must not make a loop.
        let nets = self.cable_nets_opts(Some((from, to)), true);
        let edges = self.converter_edges(&nets);
        let mut adj: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();
        for (_, a, b) in &edges {
            if a == b {
                return true;
            }
            adj.entry(*a).or_default().insert(*b);
        }
        // Depth-first search for a back edge.
        let mut state = vec![0u8; nets.count]; // 0 new, 1 on stack, 2 done
        fn dfs(v: usize, adj: &BTreeMap<usize, BTreeSet<usize>>, st: &mut Vec<u8>) -> bool {
            st[v] = 1;
            for &w in adj.get(&v).into_iter().flatten() {
                if st[w] == 1 || (st[w] == 0 && dfs(w, adj, st)) {
                    return true;
                }
            }
            st[v] = 2;
            false
        }
        (0..nets.count).any(|v| state[v] == 0 && dfs(v, &adj, &mut state))
    }

    /// Pin sun and wind (0..1) for tests.
    pub fn set_env_override(&mut self, sun: f64, wind: f64) {
        self.env.override_ = Some((sun, wind));
        self.env.update(&self.clock, self.seed);
    }
}

/// A port's position on a part of kind `def` at (x, y), bus bars at their default taps.
pub fn port_pos_in(def: &KindDef, x: f64, y: f64, port: &str) -> (f64, f64) {
    port_pos_taps(def, x, y, is_bus(&def.kind).then_some(DEFAULT_TAPS), port)
}

/// A port's position: active ports spread evenly along their side; a bus bar's height follows its taps.
pub fn port_pos_taps(def: &KindDef, x: f64, y: f64, taps: Option<Taps>, port: &str) -> (f64, f64) {
    let p = def.port(port).expect("port exists");
    let h = taps.map_or(def.h, bus_h);
    let same: Vec<&PortDef> =
        def.ports.iter().filter(|q| q.side == p.side && (q.id == p.id || taps.map_or(true, |t| tap_active(t, &q.id)))).collect();
    let i = same.iter().position(|q| q.id == p.id).unwrap() as f64;
    let f = (i + 1.0) / (same.len() as f64 + 1.0);
    match p.side {
        Side::Left => (x, y + h * f),
        Side::Right => (x + def.w, y + h * f),
        Side::Top => (x + def.w * f, y),
        Side::Bottom => (x + def.w * f, y + h),
    }
}

pub(crate) fn stub(p: (f64, f64), s: Side) -> (f64, f64) {
    match s {
        Side::Left => (p.0 - STUB, p.1),
        Side::Right => (p.0 + STUB, p.1),
        Side::Top => (p.0, p.1 - STUB),
        Side::Bottom => (p.0, p.1 + STUB),
    }
}

/// Orthogonal route: port → stub → corner → stub → port, as flat x,y pairs.
pub fn route(p0: (f64, f64), s0: Side, p1: (f64, f64), s1: Side) -> Vec<f64> {
    let (a, b) = (stub(p0, s0), stub(p1, s1));
    let corner = match s0 {
        Side::Left | Side::Right => (a.0, b.1),
        Side::Top | Side::Bottom => (b.0, a.1),
    };
    [p0, a, corner, b, p1].iter().flat_map(|p| [p.0, p.1]).collect()
}

fn horizontal(s: Side) -> bool {
    matches!(s, Side::Left | Side::Right)
}

/// Right-angle route port → stub (length `stub0`) → each bend point → stub → port, as flat
/// x,y pairs. Between points that don't line up, the route turns across the previous leg first;
/// the last leg arrives along the target side's axis. Bend points always stay vertices.
pub fn route_via(p0: (f64, f64), s0: Side, p1: (f64, f64), s1: Side, stub0: f64, via: &[[f64; 2]]) -> Vec<f64> {
    let a = match s0 {
        Side::Left => (p0.0 - stub0, p0.1),
        Side::Right => (p0.0 + stub0, p0.1),
        Side::Top => (p0.0, p0.1 - stub0),
        Side::Bottom => (p0.0, p0.1 + stub0),
    };
    let b = stub(p1, s1);
    let mut pts: Vec<((f64, f64), bool)> = vec![(p0, true), (a, false)];
    let mut last_h = horizontal(s0);
    for v in via {
        let q = (v[0], v[1]);
        let p = pts.last().unwrap().0;
        if p.0 != q.0 && p.1 != q.1 {
            pts.push((if last_h { (p.0, q.1) } else { (q.0, p.1) }, false));
        } else if p != q {
            last_h = p.1 == q.1;
        }
        pts.push((q, true));
    }
    let p = pts.last().unwrap().0;
    if p.0 != b.0 && p.1 != b.1 {
        pts.push((if horizontal(s1) { (p.0, b.1) } else { (b.0, p.1) }, false));
    }
    pts.push((b, false));
    pts.push((p1, true));
    // Drop repeated points and corners that lie on a straight run (never a bend point or port).
    let mut out: Vec<((f64, f64), bool)> = vec![];
    for (q, keep) in pts {
        if let Some(last) = out.last_mut() {
            if last.0 == q {
                last.1 |= keep;
                continue;
            }
        }
        if out.len() >= 2 {
            let (m, mk) = out[out.len() - 1];
            let o = out[out.len() - 2].0;
            if !mk && ((o.0 == m.0 && m.0 == q.0) || (o.1 == m.1 && m.1 == q.1)) {
                out.pop();
            }
        }
        out.push((q, keep));
    }
    out.iter().flat_map(|(p, _)| [p.0, p.1]).collect()
}

/// Distance along `path` (flat x,y pairs) of the point on it nearest `p`.
pub fn arc_of(path: &[f64], p: (f64, f64)) -> f64 {
    let (mut best, mut best_arc, mut run) = (f64::INFINITY, 0.0, 0.0);
    for s in path.chunks_exact(2).collect::<Vec<_>>().windows(2) {
        let (a, b) = ((s[0][0], s[0][1]), (s[1][0], s[1][1]));
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let len2 = dx * dx + dy * dy;
        let t = if len2 > 0.0 { (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
        let (qx, qy) = (a.0 + t * dx, a.1 + t * dy);
        let d = (p.0 - qx).hypot(p.1 - qy);
        let len = len2.sqrt();
        if d < best {
            best = d;
            best_arc = run + t * len;
        }
        run += len;
    }
    best_arc
}

pub fn path_length(path: &[f64]) -> f64 {
    path.chunks(2)
        .collect::<Vec<_>>()
        .windows(2)
        .map(|w| ((w[1][0] - w[0][0]).powi(2) + (w[1][1] - w[0][1]).powi(2)).sqrt())
        .sum()
}
