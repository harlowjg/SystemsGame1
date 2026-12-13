// OreSource Node - Generates ore resources (infinite source for testing/early game)

import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

export type OreType = 'hematite' | 'bauxite' | 'silica' | 'chalcopyrite';

// Ore compositions based on CLAUDE.md specs
const ORE_COMPOSITIONS: Record<OreType, Record<string, number>> = {
  hematite: { Fe: 0.70, O: 0.30 },
  bauxite: { Al: 0.52, Ga: 0.0001, O: 0.48 },
  silica: { Si: 0.47, O: 0.53 },
  chalcopyrite: { Cu: 0.34, Fe: 0.30, S: 0.35 }
};

export class OreSource extends Node {
  private readonly oreType: OreType;
  private readonly outputRate: number; // kg per second
  private readonly powerConsumption: number; // watts

  constructor(id: string, position: Vector2, oreType: OreType = 'hematite', outputRate: number = 5) {
    super(id, 'ore-source', position);

    this.oreType = oreType;
    this.outputRate = outputRate;
    this.powerConsumption = 200; // 200W to operate

    // Add input port for energy
    this.addPort('input', 'energy');
    // Add output port for resources
    this.addPort('output', 'resource');
    // Signal output for data
    this.addPort('output', 'signal');
    // Signal input for control
    this.addPort('input', 'signal');

    this.state.powerDraw = this.powerConsumption;

    this.state.data = {
      oreType,
      outputRate,
      totalProduced: 0
    };
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) return;

    // Generate ore based on output rate
    const oreAmount = this.outputRate * deltaTime;

    // Add raw ore to resources (simplified: just add the ore type name)
    // In a full implementation, ores would go to a processor
    this.addResource(this.oreType, oreAmount);

    this.state.data.totalProduced += oreAmount;

    // Slow degradation
    this.degradeDurability(0.0001 * deltaTime);
  }

  getPowerConsumption(): number {
    // Always report power requirement - the power grid uses this to determine
    // if the node should be enabled, not the other way around
    return this.powerConsumption;
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  getOreType(): OreType {
    return this.oreType;
  }

  getComposition(): Record<string, number> {
    return ORE_COMPOSITIONS[this.oreType];
  }

  getOutputRate(): number {
    return this.outputRate;
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    return [
      { id: 'outputRate', label: 'Output Rate', unit: 'kg/s', min: 0, max: this.outputRate },
      { id: 'totalProduced', label: 'Total Produced', unit: 'kg', min: 0 },
      { id: 'bufferAmount', label: 'Buffer', unit: 'kg', min: 0 },
      { id: 'isEnabled', label: 'Enabled', unit: '', min: 0, max: 1 }
    ];
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'outputRate':
        return this.isEnabled() ? this.outputRate : 0;
      case 'totalProduced':
        return this.state.data.totalProduced;
      case 'bufferAmount':
        return this.getTotalResources();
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
