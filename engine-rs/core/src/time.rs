//! Game clock and environment (sun, wind).
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const GAME_S_PER_TICK: f64 = 3.0;
pub const TICKS_PER_REAL_S: u32 = 20;

/// Game seconds since day 1, 00:00.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Clock {
    pub game_s: f64,
}

impl Default for Clock {
    fn default() -> Self {
        Clock { game_s: 6.0 * 3600.0 }
    }
}

impl Clock {
    pub fn day(&self) -> u32 {
        (self.game_s / 86_400.0).floor() as u32 + 1
    }
    pub fn hours_of_day(&self) -> f64 {
        (self.game_s % 86_400.0) / 3600.0
    }
    pub fn hhmm(&self) -> (u32, u32) {
        let m = ((self.game_s % 86_400.0) / 60.0 + 1e-9).floor() as u32;
        (m / 60, m % 60)
    }
    pub fn advance(&mut self) {
        self.game_s += GAME_S_PER_TICK;
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Env {
    pub sun: f64,
    pub wind: f64,
    /// Tests pin (sun, wind) here.
    pub override_: Option<(f64, f64)>,
}

fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn knot(seed: u64, hour: u64) -> f64 {
    let h = splitmix64(seed ^ splitmix64(hour));
    (h >> 11) as f64 / (1u64 << 53) as f64
}

impl Env {
    pub fn update(&mut self, clock: &Clock, seed: u64) {
        if let Some((s, w)) = self.override_ {
            self.sun = s;
            self.wind = w;
            return;
        }
        let h = clock.hours_of_day();
        self.sun = if (6.0..18.0).contains(&h) { (PI * (h - 6.0) / 12.0).sin().max(0.0) } else { 0.0 };
        let t = clock.game_s / 3600.0;
        let i = t.floor() as u64;
        let f = t - t.floor();
        let mix = (1.0 - (PI * f).cos()) / 2.0;
        self.wind = knot(seed, i) * (1.0 - mix) + knot(seed, i + 1) * mix;
    }
}
