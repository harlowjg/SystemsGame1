// EnergySwitch - Controllable energy pass-through

import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

export type SwitchMode = 'auto' | 'on' | 'off';

export class EnergySwitch extends Node {
  private isClosed: boolean = false; // Default: open (fail-safe)
  private signalValue: number = 0;
  private mode: SwitchMode = 'auto';

  constructor(id: string, position: Vector2) {
    super(id, 'energy-switch', position);
    this.addPort('input', 'energy');  // Left: energy in
    this.addPort('output', 'energy'); // Right: energy out
    this.addPort('input', 'signal');  // Top: control signal
    this.state.data = { isClosed: false, signalValue: 0, mode: 'auto' };
  }

  update(_deltaTime: number, _gameState: any): void {
    switch (this.mode) {
      case 'on':  this.isClosed = true;  break;
      case 'off': this.isClosed = false; break;
      default:    this.isClosed = this.signalValue > 0; break;
    }
    this.state.data = { isClosed: this.isClosed, signalValue: this.signalValue, mode: this.mode };
  }

  isPassthrough(): boolean { return this.isClosed; }
  setSignalValue(value: number): void { this.signalValue = value; }
  getMode(): SwitchMode { return this.mode; }
  setMode(mode: SwitchMode): void { this.mode = mode; }

  getPowerConsumption(): number { return 0; }
  canOperate(): boolean { return true; }

  getDataChannels(): DataChannel[] {
    return [{ id: 'state', label: 'Switch State', unit: '', min: 0, max: 1 }];
  }

  getDataValue(channelId: string): number {
    return channelId === 'state' ? (this.isClosed ? 1 : 0) : 0;
  }

  getControlChannels(): ControlChannel[] {
    return [];
  }
}
