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
