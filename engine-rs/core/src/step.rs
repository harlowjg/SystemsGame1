//! One simulation tick, in a fixed order.
use crate::time::GAME_S_PER_TICK;
use crate::world::World;
use crate::{control, flow, items, machine, power};

impl World {
    pub fn step(&mut self) {
        let dt = GAME_S_PER_TICK;
        self.clock.advance();
        self.env.update(&self.clock, self.seed);
        control::update_data(self);
        control::apply_controllers(self);
        self.nets = power::solve(self, dt);
        flow::produce_flows(self, dt);
        items::run_machines(self, dt);
        flow::move_pipes(self, dt);
        items::move_belts(self, dt);
        machine::update_states_and_wear(self, dt);
        self.update_goals();
    }
}
