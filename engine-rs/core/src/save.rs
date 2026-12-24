//! Save files: `{"format":1, …world…}` as JSON.
use crate::error::SimError;
use crate::world::World;
use serde::Serialize;

pub const SAVE_FORMAT: u64 = 1;

#[derive(Serialize)]
struct SaveRef<'a> {
    format: u64,
    #[serde(flatten)]
    world: &'a World,
}

impl World {
    pub fn save_json(&self) -> String {
        serde_json::to_string(&SaveRef { format: SAVE_FORMAT, world: self }).expect("world serializes")
    }

    /// Build a world from a save. Malformed JSON or another format is a bad request.
    pub fn load_json(s: &str) -> Result<World, SimError> {
        let mut v: serde_json::Value =
            serde_json::from_str(s).map_err(|e| SimError::bad_request(format!("save is not valid JSON: {e}")))?;
        match v.get("format").and_then(|f| f.as_u64()) {
            Some(SAVE_FORMAT) => {}
            other => return Err(SimError::bad_request(format!("unsupported save format {other:?}"))),
        }
        v.as_object_mut().unwrap().remove("format");
        let mut w: World = serde_json::from_value(v).map_err(|e| SimError::bad_request(format!("save is damaged: {e}")))?;
        w.tuning.check(&crate::catalog::Catalog::builtin()).map_err(|e| SimError::bad_request(format!("save is damaged: tuning: {e}")))?;
        w.catalog = w.tuning.apply(&crate::catalog::Catalog::builtin());
        w.check_loaded().map_err(|e| SimError::bad_request(format!("save is damaged: {e}")))?;
        // Saves from before crate outputs have counts but no queue: rebuild it, by type name.
        for n in w.nodes.values_mut().filter(|n| n.kind == "crate" && n.st.fifo.is_empty()) {
            n.st.fifo = n.st.counts.iter().flat_map(|(t, &c)| std::iter::repeat(t.clone()).take(c as usize)).collect();
        }
        Ok(w)
    }

    /// Everything later code unwraps: kinds exist, links end on real ports, ids are fresh.
    fn check_loaded(&self) -> Result<(), String> {
        for (id, n) in &self.nodes {
            if n.id != *id {
                return Err(format!("node {id} is stored as {}", n.id));
            }
            if self.catalog.get(&n.kind).is_none() {
                return Err(format!("{id} has unknown kind {:?}", n.kind));
            }
            if id.0 >= self.next_node {
                return Err(format!("next_node {} is not above {id}", self.next_node));
            }
        }
        for (id, l) in &self.links {
            if l.id != *id {
                return Err(format!("link {id} is stored as {}", l.id));
            }
            if id.0 >= self.next_link {
                return Err(format!("next_link {} is not above {id}", self.next_link));
            }
            for end in [&l.from, &l.to] {
                let n = self.nodes.get(&end.node).ok_or(format!("{id} ends on missing node {}", end.node))?;
                if self.catalog.get(&n.kind).and_then(|k| k.port(&end.port)).is_none() {
                    return Err(format!("{id} ends on missing port {}.{}", end.node, end.port));
                }
            }
        }
        for (id, l) in &self.loose {
            if l.id != *id || self.links.contains_key(id) {
                return Err(format!("set-aside line {id} is stored as {} or also a link", l.id));
            }
            if id.0 >= self.next_link {
                return Err(format!("next_link {} is not above {id}", self.next_link));
            }
            for end in [&l.from, &l.to].into_iter().filter_map(|e| e.port()) {
                let n = self.nodes.get(&end.node).ok_or(format!("{id} ends on missing node {}", end.node))?;
                if self.catalog.get(&n.kind).and_then(|k| k.port(&end.port)).is_none() {
                    return Err(format!("{id} ends on missing port {}.{}", end.node, end.port));
                }
            }
        }
        Ok(())
    }
}
