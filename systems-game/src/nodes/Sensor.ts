// Sensor Nodes - Read values and output signals

import { Node } from '../core/Node';
import type { Vector2 } from '../types';

// Base sensor class
export abstract class Sensor extends Node {
  protected outputValue: number = 0;
  protected readonly minValue: number;
  protected readonly maxValue: number;

  constructor(
    id: string,
    type: string,
    position: Vector2,
    minValue: number = 0,
    maxValue: number = 100
  ) {
    super(id, type, position);
    this.minValue = minValue;
    this.maxValue = maxValue;

    // Signal output port
    this.addPort('output', 'signal');

    // Sensors use minimal power
    this.state.powerDraw = 5; // 5W

    this.state.data = {
      outputValue: 0,
      minValue,
      maxValue
    };
  }

  getOutputValue(): number {
    return this.outputValue;
  }

  getPowerConsumption(): number {
    return 0; // Sensors work without external power for now
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  protected setOutputValue(value: number): void {
    this.outputValue = Math.max(this.minValue, Math.min(this.maxValue, value));
    this.state.data.outputValue = this.outputValue;
  }
}

// Fill Sensor - Reads fill level from a connected storage node
export class FillSensor extends Sensor {
  private targetNodeId: string | null = null;

  constructor(id: string, position: Vector2) {
    super(id, 'fill-sensor', position, 0, 100);

    // Resource input to "attach" to a storage node (read-only, doesn't consume)
    this.addPort('input', 'resource');

    this.state.data.targetNodeId = null;
  }

  // Override to reject all resources - sensor only reads, doesn't consume
  receiveResource(_element: string, _amount: number): number {
    return 0; // Accept nothing
  }

  setTarget(nodeId: string | null): void {
    this.targetNodeId = nodeId;
    this.state.data.targetNodeId = nodeId;
  }

  getTargetNodeId(): string | null {
    return this.targetNodeId;
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) {
      this.setOutputValue(0);
      return;
    }

    // Read fill level from target (set by GameEngine based on connections)
    // For now, output the stored value
    this.degradeDurability(0.0001 * deltaTime);
  }

  // Called by GameEngine when it detects a connection to a storage node
  readFromStorage(fillPercent: number): void {
    this.setOutputValue(fillPercent);
  }
}

// Light Sensor - Reads ambient light level based on time of day
export class LightSensor extends Sensor {
  constructor(id: string, position: Vector2) {
    super(id, 'light-sensor', position, 0, 100);
  }

  update(deltaTime: number, gameState: any): void {
    if (!this.isEnabled()) {
      this.setOutputValue(0);
      return;
    }

    // Calculate light level based on time of day
    const hour = gameState.time?.hour || 12;
    const minute = gameState.time?.minute || 0;
    const timeDecimal = hour + minute / 60;

    // Simple day/night curve: peak at noon, zero at midnight
    // Using sine wave: 0 at 6am, peak at noon, 0 at 6pm, negative (clamped) at night
    let lightLevel: number;
    if (timeDecimal >= 6 && timeDecimal <= 18) {
      // Daytime: sine curve from 6am to 6pm
      const dayProgress = (timeDecimal - 6) / 12; // 0 to 1
      lightLevel = Math.sin(dayProgress * Math.PI) * 100;
    } else {
      // Nighttime
      lightLevel = 0;
    }

    // Apply weather/cloud factor
    const solarEfficiency = gameState.weather?.solarEfficiency || 1.0;
    lightLevel *= solarEfficiency;

    this.setOutputValue(lightLevel);
    this.degradeDurability(0.0001 * deltaTime);
  }
}

// Power Meter - Reads power flow (can be attached to measure generation or consumption)
export class PowerMeter extends Sensor {
  private measureMode: 'generation' | 'consumption' | 'net' = 'net';

  constructor(id: string, position: Vector2, mode: 'generation' | 'consumption' | 'net' = 'net') {
    super(id, 'power-meter', position, -10000, 10000); // Can show negative for consumption
    this.measureMode = mode;

    // Energy input to measure power flow
    this.addPort('input', 'energy');

    this.state.data.measureMode = mode;
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) {
      this.setOutputValue(0);
      return;
    }

    // Value will be set by GameEngine based on connected power flow
    this.degradeDurability(0.0001 * deltaTime);
  }

  setMeasuredPower(watts: number): void {
    this.setOutputValue(watts);
  }

  getMeasureMode(): string {
    return this.measureMode;
  }
}
