//! Node kinds, their ports, knobs and readouts (data/catalog.toml).
use crate::error::SimError;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LinkKind { Cable, Pipe, Belt, Data }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side { Left, Right, Top, Bottom }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Dir { In, Out }

/// For an In port `accepts` lists the materials it takes (empty = anything);
/// for an Out port it lists what it carries (empty = whatever arrives).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PortDef {
    pub id: String,
    pub side: Side,
    pub dir: Dir,
    pub kind: LinkKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volts: Option<u32>,
    #[serde(default)]
    pub accepts: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct KnobDef {
    pub id: String,
    pub label: String,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    pub default: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ReadoutDef {
    pub id: String,
    pub label: String,
    pub unit: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct KindDef {
    pub kind: String,
    pub name: String,
    /// Parts-menu group and body colour: one of `CATEGORIES`.
    pub category: String,
    /// Position in the catalog file (set by the loader; kinds are otherwise sorted by id).
    #[serde(default)]
    pub order: u32,
    pub w: f64,
    pub h: f64,
    pub ports: Vec<PortDef>,
    #[serde(default)]
    pub knobs: Vec<KnobDef>,
    #[serde(default)]
    pub readouts: Vec<ReadoutDef>,
    #[serde(default)]
    pub params: BTreeMap<String, f64>,
}

impl KindDef {
    pub fn port(&self, id: &str) -> Option<&PortDef> {
        self.ports.iter().find(|p| p.id == id)
    }
    pub fn knob(&self, id: &str) -> Option<&KnobDef> {
        self.knobs.iter().find(|k| k.id == id)
    }
    /// A numeric parameter; panics on a catalog typo (a programming error).
    pub fn param(&self, id: &str) -> f64 {
        *self.params.get(id).unwrap_or_else(|| panic!("{}: missing param {id}", self.kind))
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Catalog {
    pub kinds: BTreeMap<String, KindDef>,
}

/// Kind categories, in parts-menu order.
pub const CATEGORIES: [&str; 7] = ["power", "ore", "manufacturing", "storage", "logistics", "control", "test"];

#[derive(Deserialize)]
struct CatalogFile {
    kind: Vec<KindDef>,
}

impl Catalog {
    pub fn builtin() -> Catalog {
        Catalog::from_toml(BUILTIN_TOML).expect("builtin catalog")
    }

    /// Parse a catalog. Every kind with a data output port `d` gets a
    /// `channel` knob choosing which readout that port carries.
    pub fn from_toml(s: &str) -> Result<Catalog, SimError> {
        let file: CatalogFile =
            toml::from_str(s).map_err(|e| SimError::bad_request(format!("catalog: {e}")))?;
        let mut kinds = BTreeMap::new();
        for (i, mut k) in file.kind.into_iter().enumerate() {
            if !CATEGORIES.contains(&k.category.as_str()) {
                return Err(SimError::bad_request(format!("catalog: {} has unknown category {:?}", k.kind, k.category)));
            }
            k.order = i as u32;
            if k.port("d").is_some() && k.knob("channel").is_none() && !k.readouts.is_empty() {
                k.knobs.push(KnobDef {
                    id: "channel".into(),
                    label: "Data channel".into(),
                    min: 0.0,
                    max: (k.readouts.len() - 1) as f64,
                    step: 1.0,
                    default: 0.0,
                });
            }
            kinds.insert(k.kind.clone(), k);
        }
        Ok(Catalog { kinds })
    }

    pub fn get(&self, kind: &str) -> Option<&KindDef> {
        self.kinds.get(kind)
    }
}

/// The built-in catalog source, exposed so tests can extend it.
pub const BUILTIN_TOML: &str = include_str!("../data/catalog.toml");
