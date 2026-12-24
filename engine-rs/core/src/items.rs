//! Countable items: plate press, assembler, crate, belt splitters and mergers, belts.
use crate::catalog::LinkKind;
use crate::flow::factor;
use crate::ids::{LinkId, NodeId};
use crate::world::{PortRef, World};
use serde::{Deserialize, Serialize};

/// Minimum distance between items on a belt, px.
pub const SPACING: f64 = 24.0;
/// Belt speed, px per game second (60 px per real second at 1×).
pub const BELT_SPEED: f64 = 1.0;
const EPS: f64 = 1e-9;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BeltItem {
    pub pos: f64,
    pub ty: String,
}

fn qlen(q: &std::collections::BTreeMap<String, Vec<String>>, port: &str) -> usize {
    q.get(port).map_or(0, |v| v.len())
}

/// Presses and assemblers run their cycles; belt splitters and mergers route items.
pub fn run_machines(world: &mut World, dt: f64) {
    let ids: Vec<NodeId> = world.nodes.keys().copied().collect();
    for id in ids {
        match world.nodes[&id].kind.as_str() {
            "press" | "assembler" => machine(world, id, dt),
            "belt-split" => split(world, id),
            "belt-merge" => merge(world, id),
            "crate" => crate_out(world, id),
            "item-sink" => sink_credit(world, id, dt),
            _ => {}
        }
    }
}

fn machine(world: &mut World, id: NodeId, dt: f64) {
    let f = factor(world, &world.nodes[&id]);
    let def = world.kind_of(id).unwrap().clone();
    let is_press = def.kind == "press";
    let n = world.nodes.get_mut(&id).unwrap();
    let st = &mut n.st;
    let out_ty = if is_press { "plate" } else { "frame" };
    if !st.busy && f > 0.0 {
        // Start a cycle if the inputs are there.
        let ready = if is_press {
            st.inbuf.get("in").and_then(|m| m.get("Fe")).copied().unwrap_or(0.0) >= def.param("kg_per") - EPS
        } else {
            qlen(&st.inq, "in") >= def.param("need") as usize
        };
        if ready {
            if is_press {
                *st.inbuf.get_mut("in").unwrap().get_mut("Fe").unwrap() -= def.param("kg_per");
            } else {
                let q = st.inq.get_mut("in").unwrap();
                q.drain(0..def.param("need") as usize);
            }
            st.busy = true;
            st.cycle = 0.0;
        }
        st.starved = !ready;
    } else if !st.busy {
        st.starved = false;
    }
    if st.busy {
        st.starved = false;
        st.cycle = (st.cycle + dt / def.param("cycle_s") * f).min(1.0);
        if st.cycle >= 1.0 - EPS {
            st.cycle = 1.0;
            if qlen(&st.outq, "out") == 0 {
                st.outq.entry("out".into()).or_default().push(out_ty.into());
                st.made += 1;
                st.busy = false;
                st.cycle = 0.0;
                st.blocked = false;
            } else {
                st.blocked = true;
            }
        } else {
            st.blocked = false;
        }
    } else {
        st.blocked = false;
    }
}

fn split(world: &mut World, id: NodeId) {
    let n = world.nodes.get_mut(&id).unwrap();
    let Some(ty) = n.st.inq.get("in").and_then(|q| q.first()).cloned() else { return };
    let (ratio, overflow, filter) = (n.knobs["ratio"], n.knobs["overflow"] >= 0.5, n.knobs["filter"]);
    let free = |p: &str| qlen(&n.st.outq, p) == 0;
    let target = if filter >= 0.5 {
        let want = if filter < 1.5 { "plate" } else { "frame" };
        Some(if ty == want { "out_a" } else { "out_b" })
    } else if overflow {
        if free("out_a") { Some("out_a") } else if free("out_b") { Some("out_b") } else { None }
    } else {
        let to_a = n.st.acc + ratio >= 1.0 - EPS;
        Some(if to_a { "out_a" } else { "out_b" })
    };
    let Some(t) = target else { return };
    if !free(t) {
        return;
    }
    if filter < 0.5 && !overflow {
        n.st.acc = if t == "out_a" { n.st.acc + ratio - 1.0 } else { n.st.acc + ratio };
    }
    n.st.inq.get_mut("in").unwrap().remove(0);
    n.st.outq.entry(t.into()).or_default().push(ty);
}

fn merge(world: &mut World, id: NodeId) {
    let n = world.nodes.get_mut(&id).unwrap();
    if qlen(&n.st.outq, "out") > 0 {
        return;
    }
    let first = if n.st.acc < 0.5 { ["in_a", "in_b"] } else { ["in_b", "in_a"] };
    for p in first {
        if qlen(&n.st.inq, p) > 0 {
            let ty = n.st.inq.get_mut(p).unwrap().remove(0);
            n.st.outq.entry("out".into()).or_default().push(ty);
            n.st.acc = if p == "in_a" { 1.0 } else { 0.0 };
            return;
        }
    }
}

/// Take an item at the receiving end of a belt, if there is room.
/// An item sink earns `rate * dt / 60` credit a tick, never banking more than one tick's worth
/// (or one item), and forgets items taken over a game minute ago.
fn sink_credit(world: &mut World, id: NodeId, dt: f64) {
    let q = crate::world::sink_rate(world, &world.nodes[&id], "rate") * dt / 60.0;
    let now = world.clock.game_s;
    let st = &mut world.nodes.get_mut(&id).unwrap().st;
    st.taken_at.retain(|&t| t > now - 60.0);
    st.acc = if q > 0.0 { (st.acc + q).min(q.max(1.0)) } else { 0.0 };
}

/// A crate with its output belted on offers its oldest item; unbelted, an offered item goes back.
fn crate_out(world: &mut World, id: NodeId) {
    let linked = world.link_at(&PortRef { node: id, port: "out".into() }).is_some();
    let st = &mut world.nodes.get_mut(&id).unwrap().st;
    if !linked {
        if let Some(q) = st.outq.remove("out") {
            for ty in q.into_iter().rev() {
                st.fifo.insert(0, ty);
            }
        }
        return;
    }
    if qlen(&st.outq, "out") > 0 || st.fifo.is_empty() {
        return;
    }
    // Still held (and counted) until a belt takes it: see move_belts.
    let ty = st.fifo.remove(0);
    st.outq.entry("out".into()).or_default().push(ty);
}

fn accept(world: &mut World, to: &PortRef, ty: &str) -> bool {
    let now = world.clock.game_s;
    let n = world.nodes.get_mut(&to.node).unwrap();
    let def = world.catalog.get(&n.kind).unwrap();
    let port = def.port(&to.port).unwrap();
    if !port.accepts.is_empty() && !port.accepts.iter().any(|a| a == ty) {
        return false;
    }
    let cap = match n.kind.as_str() {
        "item-sink" => {
            // One item per whole credit; with none, the belt waits as at any full input.
            if n.st.acc < 1.0 - EPS {
                return false;
            }
            n.st.acc -= 1.0;
            n.st.taken += 1.0;
            n.st.taken_at.push(now);
            return true;
        }
        "crate" => {
            *n.st.counts.entry(ty.into()).or_default() += 1;
            n.st.fifo.push(ty.into());
            return true;
        }
        "assembler" => def.param("buf_items") as usize,
        "belt-split" | "belt-merge" => 1,
        _ => 0,
    };
    if qlen(&n.st.inq, &to.port) < cap {
        n.st.inq.entry(to.port.clone()).or_default().push(ty.into());
        true
    } else {
        false
    }
}

/// Hand off the head item, advance the rest (never closer than SPACING), let a new item on.
pub fn move_belts(world: &mut World, dt: f64) {
    let belts: Vec<LinkId> = world.links.values().filter(|l| l.kind == LinkKind::Belt).map(|l| l.id).collect();
    for lid in belts {
        let (from, to, len) = {
            let l = &world.links[&lid];
            (l.from.clone(), l.to.clone(), l.length)
        };
        let mut blocked = false;
        let head = world.links[&lid].items.first().cloned();
        if let Some(h) = head {
            if h.pos >= len - EPS {
                if accept(world, &to, &h.ty) {
                    world.links.get_mut(&lid).unwrap().items.remove(0);
                } else {
                    blocked = true;
                }
            }
        }
        let l = world.links.get_mut(&lid).unwrap();
        let step = BELT_SPEED * dt;
        for i in 0..l.items.len() {
            let limit = if i == 0 { len } else { l.items[i - 1].pos - SPACING };
            let p = (l.items[i].pos + step).min(limit);
            l.items[i].pos = p.max(l.items[i].pos.min(limit));
        }
        l.blocked = blocked;
        let room_at_start = l.items.last().map_or(true, |last| last.pos >= SPACING - EPS);
        if room_at_start {
            let node = world.nodes.get_mut(&from.node).unwrap();
            let is_crate = node.kind == "crate";
            let sender = &mut node.st;
            if let Some(q) = sender.outq.get_mut(&from.port) {
                if !q.is_empty() {
                    let ty = q.remove(0);
                    // A crate's count is what it received minus what it has passed on.
                    if is_crate {
                        if let Some(c) = sender.counts.get_mut(&ty) {
                            *c = c.saturating_sub(1);
                            if *c == 0 {
                                sender.counts.remove(&ty);
                            }
                        }
                    }
                    world.links.get_mut(&lid).unwrap().items.push(BeltItem { pos: 0.0, ty });
                }
            }
        }
    }
}
