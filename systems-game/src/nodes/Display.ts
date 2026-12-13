// Display Nodes - Receive signals and display values visually

import { Node } from '../core/Node';
import type { Vector2 } from '../types';

// Base display class
export abstract class Display extends Node {
  protected inputValue: number = 0;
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

    // Signal input port
    this.addPort('input', 'signal');

    // Displays use minimal power
    this.state.powerDraw = 2; // 2W

    this.state.data = {
      inputValue: 0,
      minValue,
      maxValue
    };
  }

  getInputValue(): number {
    return this.inputValue;
  }

  setInputValue(value: number): void {
    this.inputValue = value;
    this.state.data.inputValue = value;
  }

  getPowerConsumption(): number {
    return 0; // Displays work without external power for now
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }
}

// Gauge - Displays value as a circular arc/dial (0-100)
export class Gauge extends Display {
  private label: string;

  constructor(id: string, position: Vector2, label: string = 'Value') {
    super(id, 'gauge', position, 0, 100);
    this.label = label;
    this.state.data.label = label;
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) return;
    this.degradeDurability(0.00005 * deltaTime);
  }

  getLabel(): string {
    return this.label;
  }

  // Get normalized value (0-1) for rendering
  getNormalizedValue(): number {
    const range = this.maxValue - this.minValue;
    if (range === 0) return 0;
    return Math.max(0, Math.min(1, (this.inputValue - this.minValue) / range));
  }
}

// Indicator Light - Shows on/off or color based on thresholds
export class IndicatorLight extends Display {
  private thresholds: { value: number; color: string }[];

  constructor(
    id: string,
    position: Vector2,
    thresholds: { value: number; color: string }[] = [
      { value: 0, color: '#888888' },   // Off/gray
      { value: 1, color: '#4ade80' }    // On/green
    ]
  ) {
    super(id, 'indicator-light', position, 0, 100);
    this.thresholds = thresholds.sort((a, b) => b.value - a.value); // Sort descending
    this.state.data.thresholds = thresholds;
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) return;
    this.degradeDurability(0.00005 * deltaTime);
  }

  // Get the color based on current input value
  getColor(): string {
    if (!this.isEnabled()) return '#333333';

    for (const threshold of this.thresholds) {
      if (this.inputValue >= threshold.value) {
        return threshold.color;
      }
    }
    return this.thresholds[this.thresholds.length - 1]?.color || '#888888';
  }

  getThresholds(): { value: number; color: string }[] {
    return this.thresholds;
  }
}

// Digital Readout - Shows numeric value with optional units
export class DigitalReadout extends Display {
  private label: string;
  private units: string;
  private decimals: number;

  constructor(
    id: string,
    position: Vector2,
    label: string = '',
    units: string = '',
    decimals: number = 1,
    minValue: number = -99999,
    maxValue: number = 99999
  ) {
    super(id, 'digital-readout', position, minValue, maxValue);
    this.label = label;
    this.units = units;
    this.decimals = decimals;

    this.state.data.label = label;
    this.state.data.units = units;
    this.state.data.decimals = decimals;
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) return;
    this.degradeDurability(0.00005 * deltaTime);
  }

  getLabel(): string {
    return this.label;
  }

  getUnits(): string {
    return this.units;
  }

  getFormattedValue(): string {
    if (!this.isEnabled()) return '---';
    return this.inputValue.toFixed(this.decimals);
  }

  getDecimals(): number {
    return this.decimals;
  }
}
