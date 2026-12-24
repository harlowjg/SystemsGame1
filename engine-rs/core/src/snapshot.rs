//! What the app sees: `frame` (every visible value) and `layout` (geometry).
use crate::catalog::LinkKind;
use crate::control::readouts;
use crate::error::SimError;
use crate::ids::{LinkId, NodeId};
use crate::machine::{is_machine, MState};
use crate::power::NetState;
use crate::world::{PortRef, World};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Frames to ship in the slice (tuned in Task 11).
pub const SLICE_GOAL: f64 = 800.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Goal {
    pub id: String,
    pub label: String,
    pub value: f64,
    pub target: f64,
    pub done: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CtlFrame {
    pub status: MState,
    pub pull: bool,
    pub knobs: BTreeMap<String, f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NodeFrame {
    pub id: NodeId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<MState>,
    pub w: f64,
    pub a: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dur: Option<f64>,
    pub buf_in: f64,
    pub buf_out: f64,
    pub readouts: BTreeMap<String, f64>,
    pub knobs: BTreeMap<String, f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ctl: Option<CtlFrame>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub venting: bool,
    /// Crates only: items held now, by type.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub contents: BTreeMap<String, u64>,
    /// Converters only: input-side current (`a` is the output side).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub a_in: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BeltFrame {
    pub id: LinkId,
    pub items: Vec<(f64, String)>,
    pub blocked: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PipeFrame {
    pub id: LinkId,
    pub rate: f64,
    pub element: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Frame {
    pub seq: u64,
    pub t: f64,
    pub day: u32,
    pub clock: String,
    pub speed: f64,
    pub sun: f64,
    pub wind: f64,
    pub sun_pct: f64,
    pub wind_pct: f64,
    pub nets: Vec<NetState>,
    pub nodes: Vec<NodeFrame>,
    pub belts: Vec<BeltFrame>,
    pub pipes: Vec<PipeFrame>,
    pub goals: Vec<Goal>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LayoutNode {
    pub id: NodeId,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub module: Option<String>,
    /// Height in px (bus bars grow with their taps).
    pub h: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub taps: Option<crate::world::Taps>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LayoutLink {
    pub id: LinkId,
    pub kind: LinkKind,
    pub from: PortRef,
    pub to: PortRef,
    pub path: Vec<f64>,
    pub length: f64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<[f64; 2]>,
}

/// A set-aside line: each end a port (`{"port":{node, port}}`) or a free point (`{"at":[x, y]}`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LayoutLoose {
    pub id: LinkId,
    pub kind: LinkKind,
    pub from: crate::loose::End,
    pub to: crate::loose::End,
    pub path: Vec<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<[f64; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub volts: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Layout {
    pub seq: u64,
    pub nodes: Vec<LayoutNode>,
    pub links: Vec<LayoutLink>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub loose: Vec<LayoutLoose>,
}

fn total2(m: &BTreeMap<String, BTreeMap<String, f64>>) -> f64 {
    m.values().flat_map(|v| v.values()).sum()
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

impl World {
    pub fn new_scenario(name: &str, seed: u64) -> Result<World, SimError> {
        match name {
            "slice" => {
                let mut w = World::new(seed);
                w.goals.push(Goal {
                    id: "frames".into(),
                    label: "Ship frames to the crate".into(),
                    value: 0.0,
                    target: crate::tuning::Tuning::default().goal_frames,
                    done: false,
                });
                w.env.update(&w.clock, seed);
                Ok(w)
            }
            "sandbox" => {
                let mut w = World::new(seed);
                w.env.update(&w.clock, seed);
                Ok(w)
            }
            _ => Err(SimError::not_found(format!("unknown scenario {name}"))),
        }
    }

    pub fn update_goals(&mut self) {
        let frames: u64 = self
            .nodes
            .values()
            .filter(|n| n.kind == "crate")
            .map(|n| n.st.counts.get("frame").copied().unwrap_or(0))
            .sum();
        for g in &mut self.goals {
            if g.id == "frames" {
                g.value = frames as f64;
                g.done = g.done || g.value >= g.target;
            }
        }
    }

    pub fn frame(&self, seq: u64) -> Frame {
        let (h, m) = self.clock.hhmm();
        let nodes = self
            .nodes
            .values()
            .map(|n| {
                let machine = is_machine(&n.kind);
                NodeFrame {
                    id: n.id,
                    state: machine.then_some(n.st.state),
                    w: n.st.watts,
                    a: n.st.amps,
                    dur: machine.then_some(n.st.dur),
                    buf_in: total2(&n.st.inbuf) + n.st.inq.values().map(|q| q.len() as f64).sum::<f64>(),
                    buf_out: total2(&n.st.outbuf) + n.st.outq.values().map(|q| q.len() as f64).sum::<f64>(),
                    readouts: readouts(self, n.id),
                    knobs: n.knobs.clone(),
                    ctl: n.module.as_ref().map(|c| CtlFrame { status: c.status, pull: c.pull_enough, knobs: c.knob_values() }),
                    venting: n.st.venting,
                    contents: if n.kind == "crate" { n.st.counts.iter().filter(|(_, &c)| c > 0).map(|(t, &c)| (t.clone(), c)).collect() } else { BTreeMap::new() },
                    a_in: crate::world::is_converter(&n.kind).then_some(n.st.amps_in),
                }
            })
            .collect();
        let belts = self
            .links
            .values()
            .filter(|l| l.kind == LinkKind::Belt)
            .map(|l| BeltFrame {
                id: l.id,
                items: l.items.iter().map(|i| (round1(i.pos), i.ty.clone())).collect(),
                blocked: l.blocked,
            })
            .chain(self.loose.values().filter(|l| l.kind == LinkKind::Belt).map(|l| BeltFrame {
                id: l.id,
                items: l.items.iter().map(|i| (round1(i.pos), i.ty.clone())).collect(),
                blocked: false,
            }))
            .collect();
        let pipes = self
            .links
            .values()
            .filter(|l| l.kind == LinkKind::Pipe)
            .map(|l| PipeFrame { id: l.id, rate: l.rate_kg_min, element: l.element.clone() })
            .collect();
        Frame {
            seq,
            t: self.clock.game_s,
            day: self.clock.day(),
            clock: format!("{h:02}:{m:02}"),
            speed: 0.0,
            sun: self.env.sun,
            wind: self.env.wind,
            sun_pct: self.env.sun * 100.0,
            wind_pct: self.env.wind * 100.0,
            nets: self.nets.clone(),
            nodes,
            belts,
            pipes,
            goals: self.goals.clone(),
        }
    }

    pub fn layout(&self, seq: u64) -> Layout {
        Layout {
            seq,
            nodes: self
                .nodes
                .values()
                .map(|n| LayoutNode {
                    id: n.id,
                    kind: n.kind.clone(),
                    x: n.x,
                    y: n.y,
                    module: n.module.as_ref().map(|_| crate::control::MODULE.to_string()),
                    h: self.node_h(n.id),
                    taps: self.taps_of(n.id),
                })
                .collect(),
            links: self
                .links
                .values()
                .map(|l| LayoutLink {
                    id: l.id,
                    kind: l.kind,
                    from: l.from.clone(),
                    to: l.to.clone(),
                    path: l.path.clone(),
                    length: l.length,
                    via: l.via.clone(),
                })
                .collect(),
            loose: self
                .loose
                .values()
                .map(|l| LayoutLoose {
                    id: l.id,
                    kind: l.kind,
                    from: l.from.clone(),
                    to: l.to.clone(),
                    path: l.path.clone(),
                    via: l.via.clone(),
                    volts: l.volts,
                })
                .collect(),
        }
    }
}
