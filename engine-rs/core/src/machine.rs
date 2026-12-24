//! Machine state shown on the panel, wear, and repair.
use crate::error::SimError;
use crate::ids::NodeId;
use crate::world::{Node, World};
use serde::{Deserialize, Serialize};

/// Durability lost per game hour while running, before multipliers.
pub const WEAR_PER_HOUR: f64 = 0.005;
pub const REPAIR_FE_KG: f64 = 5.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MState {
    #[default]
    Running,
    Starved,
    Blocked,
    #[serde(rename = "low-power")]
    LowPower,
    Off,
    Held,
    Broken,
}

impl MState {
    /// Value a data port carries for this state.
    /// The state's name as frames spell it.
    pub fn name(self) -> &'static str {
        match self {
            MState::Off => "off",
            MState::Running => "running",
            MState::Starved => "starved",
            MState::Blocked => "blocked",
            MState::LowPower => "low-power",
            MState::Held => "held",
            MState::Broken => "broken",
        }
    }

    pub fn code(self) -> f64 {
        match self {
            MState::Off => 0.0,
            MState::Running => 1.0,
            MState::Starved => 2.0,
            MState::Blocked => 3.0,
            MState::LowPower => 4.0,
            MState::Held => 5.0,
            MState::Broken => 6.0,
        }
    }
}

pub fn is_machine(kind: &str) -> bool {
    matches!(kind, "hematite-source" | "smelter" | "press" | "assembler")
}

/// Output multiplier from durability: 0.5 + 0.5 × dur, and 0 when broken.
pub fn efficiency(dur: f64) -> f64 {
    if dur <= 0.0 {
        0.0
    } else {
        0.5 + 0.5 * dur
    }
}

pub fn node_efficiency(_world: &World, n: &Node) -> f64 {
    if is_machine(&n.kind) {
        efficiency(n.st.dur)
    } else {
        1.0
    }
}

pub fn update_states_and_wear(world: &mut World, dt: f64) {
    let wear = world.tuning.wear_per_hour;
    for n in world.nodes.values_mut() {
        if !is_machine(&n.kind) {
            continue;
        }
        let off = n.knobs.get("power").copied().unwrap_or(1.0) < 0.5;
        let st = &mut n.st;
        let low = st.power_r < 0.95;
        st.state = if off {
            MState::Off
        } else if st.dur <= 0.0 {
            MState::Broken
        } else if st.held {
            MState::Held
        } else if low {
            MState::LowPower
        } else if st.blocked {
            MState::Blocked
        } else if st.starved {
            MState::Starved
        } else {
            MState::Running
        };
        // Held, off or broken machines rest; with no power at all nothing runs either.
        if matches!(st.state, MState::Off | MState::Broken | MState::Held) || st.power_r <= 0.0 {
            continue;
        }
        let mut mult = 1.0;
        if st.starved && !st.blocked {
            mult *= 1.2;
        }
        if st.blocked {
            mult *= 2.0;
        }
        if low {
            mult *= 1.5;
        }
        st.dur = (st.dur - wear * mult * dt / 3600.0).max(0.0);
    }
}

impl World {
    /// Restore a machine to 100% for 5 kg Fe from the first Fe tank that has it.
    pub fn repair(&mut self, id: NodeId) -> Result<(), SimError> {
        let kind = &self.nodes.get(&id).ok_or_else(|| SimError::not_found(format!("no node {id}")))?.kind;
        if !is_machine(kind) {
            return Err(SimError::refused("only machines wear out"));
        }
        let fe = self.tuning.repair_fe_kg;
        let tank = self
            .nodes
            .values()
            .filter(|n| n.kind == "tank-fe")
            .find(|n| n.st.outbuf.get("out").and_then(|m| m.get("Fe")).copied().unwrap_or(0.0) >= fe - 1e-9)
            .map(|n| n.id)
            .ok_or_else(|| SimError::refused(format!("repair needs {fe} kg Fe in a tank")))?;
        *self.nodes.get_mut(&tank).unwrap().st.outbuf.get_mut("out").unwrap().get_mut("Fe").unwrap() -= fe;
        self.nodes.get_mut(&id).unwrap().st.dur = 1.0;
        Ok(())
    }
}
