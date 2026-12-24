#![allow(dead_code)]
use sg_core::ids::{LinkId, NodeId};
use sg_core::world::{PortRef, World};

pub fn world() -> World {
    World::new(1)
}

/// Place `kind` at the next free grid spot (6 per row, 200 × 150 px).
pub fn at(w: &mut World, kind: &str) -> NodeId {
    let n = w.nodes.len() as f64;
    let (x, y) = ((n % 6.0) * 200.0, (n / 6.0).floor() * 150.0);
    w.place(kind, x, y).unwrap()
}

pub fn pr(node: NodeId, port: &str) -> PortRef {
    PortRef { node, port: port.to_string() }
}

pub fn wire(w: &mut World, a: NodeId, ap: &str, b: NodeId, bp: &str) -> LinkId {
    w.connect(pr(a, ap), pr(b, bp)).unwrap()
}

fn bus_for(w: &World, a: NodeId, ap: &str) -> String {
    let v = w.kind_of(a).unwrap().port(ap).unwrap().volts.unwrap();
    format!("bus-{v}")
}

/// Several power outputs into one input through a bus bar (chained past 4 sources).
pub fn gather(w: &mut World, sources: &[(NodeId, &str)], b: NodeId, bp: &str) -> NodeId {
    let bus = at(w, &bus_for(w, b, bp));
    wire(w, bus, "out1", b, bp);
    if sources.len() <= 4 {
        for (i, (s, sp)) in sources.iter().enumerate() {
            wire(w, *s, sp, bus, &format!("in{}", i + 1));
        }
    } else {
        for (i, (s, sp)) in sources[..3].iter().enumerate() {
            wire(w, *s, sp, bus, &format!("in{}", i + 1));
        }
        gather(w, &sources[3..], bus, "in4");
    }
    bus
}

/// One power output out to several inputs through a bus bar (chained past 6 targets).
pub fn fan_out(w: &mut World, a: NodeId, ap: &str, targets: &[(NodeId, &str)]) -> NodeId {
    let bus = at(w, &bus_for(w, a, ap));
    wire(w, a, ap, bus, "in1");
    if targets.len() <= 6 {
        for (i, (t, tp)) in targets.iter().enumerate() {
            wire(w, bus, &format!("out{}", i + 1), *t, tp);
        }
    } else {
        for (i, (t, tp)) in targets[..5].iter().enumerate() {
            wire(w, bus, &format!("out{}", i + 1), *t, tp);
        }
        fan_out(w, bus, "out6", &targets[5..]);
    }
    bus
}

/// Mark a node as fully powered without solving the grid (flow/item unit tests).
pub fn power_on(w: &mut World, id: NodeId) {
    w.nodes.get_mut(&id).unwrap().st.power_r = 1.0;
}

pub fn kg(w: &World, id: NodeId, port: &str, mat: &str) -> f64 {
    w.nodes[&id].st.outbuf.get(port).and_then(|m| m.get(mat)).copied().unwrap_or(0.0)
}

pub fn set_in(w: &mut World, id: NodeId, port: &str, mat: &str, v: f64) {
    w.nodes.get_mut(&id).unwrap().st.inbuf.entry(port.into()).or_default().insert(mat.into(), v);
}

pub fn set_out(w: &mut World, id: NodeId, port: &str, mat: &str, v: f64) {
    w.nodes.get_mut(&id).unwrap().st.outbuf.entry(port.into()).or_default().insert(mat.into(), v);
}

pub struct Line {
    pub battery: NodeId,
    pub source: NodeId,
    pub smelter: NodeId,
    pub tank_fe: NodeId,
    pub press: NodeId,
    pub assembler: NodeId,
    pub crate_: NodeId,
    pub readout: NodeId,
}

/// The whole slice line: 4 solar → 12→48 V, 2 wind → 24→48 V, battery bus feeding
/// source → smelter → Fe tank → press → assembler → crate, O to a tank, battery % on a readout,
/// line controllers with "hold when full" on the press and the assembler.
pub fn slice_line(w: &mut World) -> Line {
    let (c12, c24, battery) = (at(w, "conv-12-48"), at(w, "conv-24-48"), at(w, "battery"));
    let solar: Vec<NodeId> = (0..4).map(|_| at(w, "solar")).collect();
    let wind: Vec<NodeId> = (0..2).map(|_| at(w, "wind")).collect();
    gather(w, &solar.iter().map(|&s| (s, "pout")).collect::<Vec<_>>(), c12, "pin");
    gather(w, &wind.iter().map(|&t| (t, "pout")).collect::<Vec<_>>(), c24, "pin");
    gather(w, &[(c12, "pout"), (c24, "pout")], battery, "pin");
    let (source, smelter, tank_fe, tank_o) = (at(w, "hematite-source"), at(w, "smelter"), at(w, "tank-fe"), at(w, "tank-o"));
    let (press, assembler, crate_, readout) = (at(w, "press"), at(w, "assembler"), at(w, "crate"), at(w, "readout"));
    fan_out(w, battery, "pout", &[source, smelter, press, assembler, readout].map(|m| (m, "pin")));
    wire(w, source, "out", smelter, "in");
    wire(w, smelter, "out_fe", tank_fe, "in");
    wire(w, smelter, "out_o", tank_o, "in");
    wire(w, tank_fe, "out", press, "in");
    wire(w, press, "out", assembler, "in");
    wire(w, assembler, "out", crate_, "in");
    wire(w, battery, "d", readout, "din");
    for m in [press, assembler] {
        w.clip(m, "line-controller").unwrap();
        w.set_module_knob(m, "hold_full", 1.0).unwrap();
    }
    Line { battery, source, smelter, tank_fe, press, assembler, crate_, readout }
}
