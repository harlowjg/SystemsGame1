// Wind Turbine Node - Generates power based on wind speed

import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

export class WindTurbine extends Node {
  private readonly voltage: number = 24; // V
  private readonly minAmps: number = 5;  // A at low wind
  private readonly maxAmps: number = 20; // A at high wind
  private readonly maxPower: number = 24 * 20; // 480W
  private currentOutput: number = 0;

  constructor(id: string, position: Vector2) {
    super(id, 'wind-turbine', position);

    // Add output port for energy
    this.addPort('output', 'energy');
    // Signal output for data
    this.addPort('output', 'signal');
    // Signal input for control
    this.addPort('input', 'signal');

    this.state.powerDraw = 0; // Will be negative (generator)

    this.state.data = {
      voltage: this.voltage,
      currentAmps: 0,
      currentOutput: 0,
      windSpeed: 0
    };
  }

  update(deltaTime: number, gameState: any): void {
    if (!this.isEnabled()) {
      this.currentOutput = 0;
      this.state.data.currentOutput = 0;
      this.state.data.currentAmps = 0;
      return;
    }

    // Get wind speed from weather (0-10 m/s range)
    const windSpeed = gameState.weather?.windSpeed || 0;
    this.state.data.windSpeed = windSpeed;

    // Calculate output based on wind speed
    // Wind power scales with cube of wind speed, but we'll simplify
    // 0 m/s = 0W, 5 m/s = ~50% output, 10 m/s = 100% output
    const windFactor = Math.min(1, windSpeed / 10);

    // Interpolate amps based on wind factor
    const amps = this.minAmps + (this.maxAmps - this.minAmps) * windFactor;

    // Apply durability factor
    const durabilityFactor = this.getDurability() / 100;

    // Calculate power output
    this.currentOutput = this.voltage * amps * durabilityFactor;

    this.state.data.currentAmps = amps * durabilityFactor;
    this.state.data.currentOutput = this.currentOutput;

    // Slow degradation while running
    if (windSpeed > 0.5) {
      this.degradeDurability(0.005 * (deltaTime / 3600)); // Per hour
    }
  }

  getPowerConsumption(): number {
    // Negative = generation
    return -this.currentOutput;
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  getCurrentOutput(): number {
    return this.currentOutput;
  }

  getVoltage(): number {
    return this.voltage;
  }

  getCurrentAmps(): number {
    return this.state.data.currentAmps;
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    return [
      { id: 'currentOutput', label: 'Output', unit: 'W', min: 0, max: this.maxPower },
      { id: 'outputPercent', label: 'Output %', unit: '%', min: 0, max: 100 },
      { id: 'windSpeed', label: 'Wind Speed', unit: 'm/s', min: 0, max: 20 },
      { id: 'isEnabled', label: 'Enabled', unit: '', min: 0, max: 1 }
    ];
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'currentOutput':
        return this.currentOutput;
      case 'outputPercent':
        return (this.currentOutput / this.maxPower) * 100;
      case 'windSpeed':
        return this.state.data.windSpeed;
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
