// Solar Panel Node - Generates power based on sunlight

import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

export class SolarPanel extends Node {
  private readonly maxPower = 96; // 12V × 8A = 96W
  private readonly voltage = 12; // V

  constructor(id: string, position: Vector2) {
    super(id, 'solar-panel', position);

    // Add output port for energy
    this.addPort('output', 'energy');
    // Signal output for data
    this.addPort('output', 'signal');
    // Signal input for control
    this.addPort('input', 'signal');

    this.state.data = {
      currentOutput: 0,
      currentAmps: 0,
      voltage: this.voltage,
      efficiency: 1.0
    };
  }

  update(deltaTime: number, gameState: any): void {
    if (!this.isEnabled()) {
      this.state.data.currentOutput = 0;
      this.state.data.currentAmps = 0;
      return;
    }

    // Calculate output based on time of day and weather
    const solarEfficiency = gameState.weather?.solarEfficiency || 0;
    const lightLevel = this.calculateLightLevel(gameState.time);

    // Output = maxPower × light level × weather × durability
    const durabilityFactor = this.getDurability() / 100;
    this.state.data.currentOutput =
      this.maxPower * lightLevel * solarEfficiency * durabilityFactor;
    this.state.data.currentAmps = this.voltage > 0
      ? this.state.data.currentOutput / this.voltage : 0;

    // Solar panels degrade slowly (0.01% per hour in daylight)
    if (lightLevel > 0.1) {
      this.degradeDurability(0.01 * (deltaTime / 3600));
    }
  }

  private calculateLightLevel(time: any): number {
    const hour = time?.hour || 12;

    // Daylight hours: 6am-6pm (hours 6-18)
    if (hour < 6 || hour >= 18) {
      return 0; // Night time
    }

    // Peak at noon (hour 12)
    // Ramp up from 6am to 12pm, ramp down from 12pm to 6pm
    if (hour < 12) {
      return (hour - 6) / 6; // 0.0 to 1.0
    } else {
      return (18 - hour) / 6; // 1.0 to 0.0
    }
  }

  getPowerConsumption(): number {
    // Negative = generates power
    return -this.state.data.currentOutput;
  }

  canOperate(): boolean {
    return this.isEnabled() && this.getDurability() > 0;
  }

  getCurrentOutput(): number {
    return this.state.data.currentOutput;
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    return [
      { id: 'currentOutput', label: 'Output', unit: 'W', min: 0, max: this.maxPower },
      { id: 'outputPercent', label: 'Output %', unit: '%', min: 0, max: 100 },
      { id: 'isEnabled', label: 'Enabled', unit: '', min: 0, max: 1 }
    ];
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'currentOutput':
        return this.state.data.currentOutput;
      case 'outputPercent':
        return (this.state.data.currentOutput / this.maxPower) * 100;
      case 'isEnabled':
        return this.isEnabled() ? 1 : 0;
      default:
        return 0;
    }
  }

  // Control channel system
  getControlChannels(): ControlChannel[] {
    return [
      { id: 'enable', label: 'Enable', type: 'boolean', default: true }
    ];
  }

  setControlValue(channelId: string, value: number | boolean): void {
    switch (channelId) {
      case 'enable':
        this.setEnabled(typeof value === 'boolean' ? value : value > 0.5);
        break;
    }
  }
}
