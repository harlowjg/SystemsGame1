//! Rolling history for balancing: one sample every 10 game minutes, kept for
//! three game days. Not saved; it restarts on load or new.
use crate::ids::NodeId;
use crate::machine::is_machine;
use crate::world::World;
use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};

pub const SAMPLE_TICKS: u32 = 200;
pub const HISTORY_CAP: usize = 432;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NetSample {
    pub id: u32,
    pub v_nom: u32,
    pub w_gen: f64,
    pub w_use: f64,
    pub batt_pct: Option<f64>,
    pub r_pct: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MachineSample {
    pub kind: String,
    /// Share of the window spent in each state (state names as in frames); sums to 1.
    pub share: BTreeMap<String, f64>,
    /// The same shares in percent, so the app shows them without arithmetic.
    pub share_pct: BTreeMap<String, f64>,
    /// Units made in the window: parts for the press and assembler, kg for the
    /// hematite source (ore) and the smelter (Fe).
    pub made: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Sample {
    pub t: f64,
    pub day: u32,
    pub clock: String,
    pub nets: Vec<NetSample>,
    pub goal: Option<f64>,
    /// The goal's rise over the window, per game hour.
    pub goal_per_h: Option<f64>,
    pub machines: BTreeMap<NodeId, MachineSample>,
    /// Waste so far by material: kg vented by tanks and by smelters with an output unconnected
    /// (what test sinks take is not waste).
    pub waste_kg: BTreeMap<String, f64>,
    /// The rise in `waste_kg` over this sample's window.
    pub waste_window_kg: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, Default, PartialEq)]
struct NetAcc {
    v_nom: u32,
    ticks: u32,
    w_gen: f64,
    w_use: f64,
    r: f64,
    batt: f64,
    batt_n: u32,
}

#[derive(Clone, Debug, Default, PartialEq)]
struct MachAcc {
    kind: String,
    ticks: u32,
    states: BTreeMap<String, u32>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct History {
    samples: VecDeque<Sample>,
    ticks: u32,
    /// Keyed by the history's own net id (see `series_ids`), not the frame's position.
    nets: BTreeMap<u32, NetAcc>,
    /// A network's identity is its lowest (node, port) terminal; each identity gets a number
    /// that stays put while frame net numbers shift as parts come and go.
    net_ids: BTreeMap<(NodeId, String), u32>,
    next_net: u32,
    machines: BTreeMap<NodeId, MachAcc>,
    goal_start: Option<f64>,
    /// What each machine had made at the end of the last sample.
    last_made: BTreeMap<NodeId, f64>,
    /// Waste by material at the end of the last sample.
    last_waste: BTreeMap<String, f64>,
}

/// What a machine has made so far (parts, or kg for bulk machines).
pub fn made_so_far(world: &World, id: NodeId) -> f64 {
    let st = &world.nodes[&id].st;
    st.made as f64 + st.made_kg
}

fn goal_value(world: &World) -> Option<f64> {
    world.goals.iter().find(|g| g.id == "frames").map(|g| g.value)
}

impl History {
    pub fn samples(&self) -> &VecDeque<Sample> {
        &self.samples
    }

    /// Add this tick to the window; emit a sample every SAMPLE_TICKS ticks.
    pub fn record(world: &mut World) {
        let mut h = std::mem::take(&mut world.history);
        if h.ticks == 0 {
            h.goal_start = goal_value(world);
        }
        h.ticks += 1;
        let series = h.series_ids(world);
        for n in &world.nets {
            let Some(&sid) = series.get(&n.id) else { continue };
            let a = h.nets.entry(sid).or_default();
            a.v_nom = n.v_nom;
            a.ticks += 1;
            a.w_gen += n.w_gen;
            a.w_use += n.w_use;
            a.r += n.r_pct;
            if let Some(b) = n.batt_pct {
                a.batt += b;
                a.batt_n += 1;
            }
        }
        for n in world.nodes.values().filter(|n| is_machine(&n.kind)) {
            h.last_made.entry(n.id).or_insert_with(|| made_so_far(world, n.id));
            let a = h.machines.entry(n.id).or_insert_with(|| MachAcc { kind: n.kind.clone(), ..MachAcc::default() });
            a.ticks += 1;
            *a.states.entry(n.st.state.name().to_string()).or_default() += 1;
        }
        if h.ticks >= SAMPLE_TICKS {
            let s = h.emit(world);
            h.samples.push_back(s);
            while h.samples.len() > HISTORY_CAP {
                h.samples.pop_front();
            }
        }
        world.history = h;
    }

    /// Frame net number → history series id, numbering identities not seen before.
    fn series_ids(&mut self, world: &World) -> BTreeMap<u32, u32> {
        let mut lowest: BTreeMap<usize, &(NodeId, String)> = BTreeMap::new();
        let cn = world.cable_nets();
        for (term, &net) in &cn.net_of {
            lowest.entry(net).or_insert(term); // net_of is sorted, so the first is the lowest
        }
        let mut out = BTreeMap::new();
        for (net, term) in lowest {
            let id = match self.net_ids.get(term) {
                Some(&id) => id,
                None => {
                    let id = self.next_net;
                    self.next_net += 1;
                    self.net_ids.insert(term.clone(), id);
                    id
                }
            };
            out.insert(net as u32, id);
        }
        out
    }

    fn emit(&mut self, world: &World) -> Sample {
        let current = self.series_ids(world);
        let live: Vec<u32> = current.values().copied().collect();
        self.net_ids.retain(|_, id| live.contains(id));
        let nets = std::mem::take(&mut self.nets)
            .into_iter()
            .filter(|(id, _)| live.contains(id))
            .map(|(id, a)| {
                let n = a.ticks.max(1) as f64;
                NetSample {
                    id,
                    v_nom: a.v_nom,
                    w_gen: a.w_gen / n,
                    w_use: a.w_use / n,
                    batt_pct: (a.batt_n > 0).then(|| a.batt / a.batt_n as f64),
                    r_pct: a.r / n,
                }
            })
            .collect();
        self.last_made.retain(|id, _| world.nodes.contains_key(id));
        let mut machines = BTreeMap::new();
        for (id, a) in std::mem::take(&mut self.machines) {
            if !world.nodes.contains_key(&id) {
                continue;
            }
            let n = a.ticks.max(1) as f64;
            let share: BTreeMap<String, f64> = a.states.into_iter().map(|(k, c)| (k, c as f64 / n)).collect();
            let share_pct = share.iter().map(|(k, v)| (k.clone(), v * 100.0)).collect();
            let now = made_so_far(world, id);
            let before = self.last_made.insert(id, now).unwrap_or(now);
            machines.insert(id, MachineSample { kind: a.kind, share, share_pct, made: now - before });
        }
        let goal = goal_value(world);
        let window_h = self.ticks as f64 * crate::time::GAME_S_PER_TICK / 3600.0;
        let goal_per_h = match (goal, self.goal_start) {
            (Some(g), Some(g0)) => Some((g - g0) / window_h),
            _ => None,
        };
        self.ticks = 0;
        let mut waste_kg: BTreeMap<String, f64> = BTreeMap::new();
        for n in world.nodes.values() {
            for (m, kg) in &n.st.vented_kg {
                *waste_kg.entry(m.clone()).or_default() += kg;
            }
        }
        let waste_window_kg =
            waste_kg.iter().map(|(m, kg)| (m.clone(), (kg - self.last_waste.get(m).copied().unwrap_or(0.0)).max(0.0))).collect();
        self.last_waste = waste_kg.clone();
        let (hh, mm) = world.clock.hhmm();
        Sample {
            t: world.clock.game_s,
            day: world.clock.day(),
            clock: format!("{hh:02}:{mm:02}"),
            nets,
            goal,
            goal_per_h,
            machines,
            waste_kg,
            waste_window_kg,
        }
    }
}
