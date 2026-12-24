//! Balance overrides: a few global numbers plus per-kind params and knob
//! defaults, laid over the built-in catalog. Stored in the world and saved.
use crate::catalog::Catalog;
use crate::error::SimError;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt::Write as _;

/// Params the engine divides by (or that would make something from nothing at 0).
pub const POSITIVE_PARAMS: &[&str] = &["eff", "cycle_s", "kg_per", "wh", "need"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Tuning {
    pub wear_per_hour: f64,
    pub repair_fe_kg: f64,
    pub pipe_kg_min: f64,
    pub controller_w: f64,
    pub goal_frames: f64,
    pub kinds: BTreeMap<String, KindTune>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct KindTune {
    pub params: BTreeMap<String, f64>,
    /// Knob defaults (what a newly placed part starts with).
    pub knobs: BTreeMap<String, f64>,
}

impl Default for Tuning {
    fn default() -> Self {
        Tuning {
            wear_per_hour: crate::machine::WEAR_PER_HOUR,
            repair_fe_kg: crate::machine::REPAIR_FE_KG,
            pipe_kg_min: crate::flow::PIPE_KG_MIN,
            controller_w: crate::control::CONTROLLER_W,
            goal_frames: crate::snapshot::SLICE_GOAL,
            kinds: BTreeMap::new(),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawFile {
    #[serde(default)]
    tuning: RawGlobals,
    #[serde(default)]
    kind: Vec<RawKind>,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct RawGlobals {
    wear_per_hour: Option<f64>,
    repair_fe_kg: Option<f64>,
    pipe_kg_min: Option<f64>,
    controller_w: Option<f64>,
    goal_frames: Option<f64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawKind {
    kind: String,
    #[serde(default)]
    params: BTreeMap<String, f64>,
    #[serde(default)]
    knobs: BTreeMap<String, f64>,
}

impl Tuning {
    /// Parse a balance file. Unknown names or values that are negative or
    /// not finite are a bad request.
    pub fn from_toml(s: &str, base: &Catalog) -> Result<Tuning, SimError> {
        let raw: RawFile = toml::from_str(s).map_err(|e| SimError::bad_request(format!("balance file: {e}")))?;
        let d = Tuning::default();
        let g = raw.tuning;
        let mut t = Tuning {
            wear_per_hour: g.wear_per_hour.unwrap_or(d.wear_per_hour),
            repair_fe_kg: g.repair_fe_kg.unwrap_or(d.repair_fe_kg),
            pipe_kg_min: g.pipe_kg_min.unwrap_or(d.pipe_kg_min),
            controller_w: g.controller_w.unwrap_or(d.controller_w),
            goal_frames: g.goal_frames.unwrap_or(d.goal_frames),
            kinds: BTreeMap::new(),
        };
        for k in raw.kind {
            let e = t.kinds.entry(k.kind).or_default();
            e.params.extend(k.params);
            e.knobs.extend(k.knobs);
        }
        t.check(base).map_err(|m| SimError::bad_request(format!("balance file: {m}")))?;
        Ok(t)
    }

    /// Every name exists in `base` and every value is finite and ≥ 0, the params in
    /// `POSITIVE_PARAMS` > 0 (knob defaults also within the knob's range).
    pub fn check(&self, base: &Catalog) -> Result<(), String> {
        let ok = |name: &str, v: f64| {
            if v.is_finite() && v >= 0.0 {
                Ok(())
            } else {
                Err(format!("{name} = {v} must be a finite number ≥ 0"))
            }
        };
        ok("wear_per_hour", self.wear_per_hour)?;
        ok("repair_fe_kg", self.repair_fe_kg)?;
        ok("pipe_kg_min", self.pipe_kg_min)?;
        ok("controller_w", self.controller_w)?;
        ok("goal_frames", self.goal_frames)?;
        for (kind, kt) in &self.kinds {
            let def = base.get(kind).ok_or(format!("unknown kind {kind:?}"))?;
            for (p, &v) in &kt.params {
                if !def.params.contains_key(p) {
                    return Err(format!("{kind} has no param {p:?}"));
                }
                ok(&format!("{kind}.{p}"), v)?;
                if POSITIVE_PARAMS.contains(&p.as_str()) && v <= 0.0 {
                    return Err(format!("{kind}.{p} = {v} must be > 0"));
                }
            }
            for (k, &v) in &kt.knobs {
                let kd = def.knob(k).ok_or(format!("{kind} has no knob {k:?}"))?;
                ok(&format!("{kind}.{k}"), v)?;
                if v < kd.min || v > kd.max {
                    return Err(format!("{kind}.{k} = {v} is outside {}..{}", kd.min, kd.max));
                }
            }
        }
        Ok(())
    }

    /// The catalog with these overrides laid over `base` (names already checked).
    pub fn apply(&self, base: &Catalog) -> Catalog {
        let mut c = base.clone();
        for (kind, kt) in &self.kinds {
            let Some(def) = c.kinds.get_mut(kind) else { continue };
            for (p, &v) in &kt.params {
                if let Some(slot) = def.params.get_mut(p) {
                    *slot = v;
                }
            }
            for (k, &v) in &kt.knobs {
                if let Some(kd) = def.knobs.iter_mut().find(|kd| &kd.id == k) {
                    kd.default = v;
                }
            }
        }
        c
    }

    /// Every tunable value with its effective value, as a balance file.
    pub fn to_toml(&self, base: &Catalog) -> String {
        let eff = self.apply(base);
        let mut s = String::from("# SystemsGame balance file. Edit values, then Balance → Apply.\n");
        s.push_str("# Unknown names or negative values are refused and change nothing.\n\n[tuning]\n");
        for (k, v) in [
            ("wear_per_hour", self.wear_per_hour),
            ("repair_fe_kg", self.repair_fe_kg),
            ("pipe_kg_min", self.pipe_kg_min),
            ("controller_w", self.controller_w),
            ("goal_frames", self.goal_frames),
        ] {
            let _ = writeln!(s, "{k} = {v:?}");
        }
        for def in eff.kinds.values() {
            let knobs: Vec<String> =
                def.knobs.iter().filter(|k| k.id != "channel").map(|k| format!("{} = {:?}", k.id, k.default)).collect();
            if def.params.is_empty() && knobs.is_empty() {
                continue;
            }
            let _ = writeln!(s, "\n[[kind]]  # {}\nkind = {:?}", def.name, def.kind);
            if !def.params.is_empty() {
                let ps: Vec<String> = def.params.iter().map(|(k, v)| format!("{k} = {v:?}")).collect();
                let _ = writeln!(s, "params = {{ {} }}", ps.join(", "));
            }
            if !knobs.is_empty() {
                let _ = writeln!(s, "knobs = {{ {} }}", knobs.join(", "));
            }
        }
        s
    }
}
