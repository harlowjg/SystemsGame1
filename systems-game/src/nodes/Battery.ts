// Battery Node - Stores electrical energy

import { Node, DataChannel } from '../core/Node';
import type { Vector2 } from '../types';

export class Battery extends Node {
  private readonly capacity: number; // Wh
  private readonly voltage: number = 48; // V
  private charge: number; // Current charge in Wh
  private readonly maxChargeRate: number; // W
  private readonly maxDischargeRate: number; // W

  constructor(
    id: string,
    position: Vector2,
    capacity: number = 1000, // 1 kWh for testing (spec: 9.6 kWh)
    maxChargeRate: number = 500, // 500W max charge
    maxDischargeRate: number = 500 // 500W max discharge
  ) {
    super(id, 'battery', position);

    this.capacity = capacity;
    this.charge = capacity * 0.5; // Start at 50% charge
    this.maxChargeRate = maxChargeRate;
    this.maxDischargeRate = maxDischargeRate;

    // Energy input for charging
    this.addPort('input', 'energy');
    // Energy output for discharging
    this.addPort('output', 'energy');
    // Signal output for data
    this.addPort('output', 'signal');

    this.state.powerDraw = 0; // Dynamic - depends on charge/discharge

    this.state.data = {
      capacity,
      voltage: this.voltage,
      charge: this.charge,
      chargePercent: 50,
      isCharging: false,
      isDischarging: false,
      currentFlow: 0, // Positive = charging, negative = discharging
      inputWatts: 0,  // Power flowing in (charging)
      outputWatts: 0, // Power flowing out (discharging)
      inputAmps: 0,
      outputAmps: 0
    };
  }

  update(deltaTime: number, _gameState: any): void {
    // Update state data
    this.state.data.charge = this.charge;
    this.state.data.chargePercent = (this.charge / this.capacity) * 100;
    this.state.data.inputWatts = Math.max(0, this.state.data.currentFlow);
    this.state.data.outputWatts = Math.max(0, -this.state.data.currentFlow);
    this.state.data.inputAmps = this.state.data.inputWatts / this.voltage;
    this.state.data.outputAmps = this.state.data.outputWatts / this.voltage;

    // Slow degradation when cycling
    if (this.state.data.isCharging || this.state.data.isDischarging) {
      this.degradeDurability(0.0005 * deltaTime);
    }
  }

  getPowerConsumption(): number {
    // Negative = providing power, Positive = consuming power
    return this.state.data.currentFlow;
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  // Reset flow state at start of each frame
  resetFlowState(): void {
    this.state.data.isCharging = false;
    this.state.data.isDischarging = false;
    this.state.data.currentFlow = 0;
    this.state.data.inputWatts = 0;
    this.state.data.outputWatts = 0;
    this.state.data.inputAmps = 0;
    this.state.data.outputAmps = 0;
  }

  // Called by power grid to charge battery with excess power
  chargeWith(watts: number, deltaTime: number): number {
    if (!this.isEnabled() || this.charge >= this.capacity) {
      this.state.data.isCharging = false;
      return 0;
    }

    const effectiveRate = Math.min(watts, this.maxChargeRate);
    const energyToAdd = effectiveRate * (deltaTime / 3600); // Convert to Wh
    const spaceAvailable = this.capacity - this.charge;
    const actualEnergy = Math.min(energyToAdd, spaceAvailable);

    this.charge += actualEnergy;
    this.state.data.isCharging = actualEnergy > 0;
    this.state.data.currentFlow = (actualEnergy / deltaTime) * 3600; // Back to watts

    return (actualEnergy / deltaTime) * 3600; // Return watts actually used
  }

  // Called by power grid to discharge battery to cover deficit
  discharge(watts: number, deltaTime: number): number {
    if (!this.isEnabled() || this.charge <= 0) {
      this.state.data.isDischarging = false;
      return 0;
    }

    const effectiveRate = Math.min(watts, this.maxDischargeRate);
    const energyNeeded = effectiveRate * (deltaTime / 3600); // Convert to Wh
    const actualEnergy = Math.min(energyNeeded, this.charge);

    this.charge -= actualEnergy;
    this.state.data.isDischarging = actualEnergy > 0;
    this.state.data.currentFlow = -(actualEnergy / deltaTime) * 3600; // Negative = providing

    return (actualEnergy / deltaTime) * 3600; // Return watts actually provided
  }

  getCharge(): number {
    return this.charge;
  }

  getChargePercent(): number {
    return (this.charge / this.capacity) * 100;
  }

  getCapacity(): number {
    return this.capacity;
  }

  setCharge(charge: number): void {
    this.charge = Math.max(0, Math.min(this.capacity, charge));
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    return [
      { id: 'chargePercent', label: 'Charge %', unit: '%', min: 0, max: 100 },
      { id: 'chargeWh', label: 'Charge', unit: 'Wh', min: 0, max: this.capacity },
      { id: 'flowRate', label: 'Flow Rate', unit: 'W', min: -this.maxDischargeRate, max: this.maxChargeRate },
      { id: 'isCharging', label: 'Charging', unit: '', min: 0, max: 1 },
      { id: 'isDischarging', label: 'Discharging', unit: '', min: 0, max: 1 }
    ];
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'chargePercent':
        return this.getChargePercent();
      case 'chargeWh':
        return this.charge;
      case 'flowRate':
        return this.state.data.currentFlow;
      case 'isCharging':
        return this.state.data.isCharging ? 1 : 0;
      case 'isDischarging':
        return this.state.data.isDischarging ? 1 : 0;
      default:
        return 0;
    }
  }
}
