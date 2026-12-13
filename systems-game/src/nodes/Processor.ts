// Processor Node - Converts raw ore into constituent elements

import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

export type ProcessorTier = 'basic' | 'advanced' | 'industrial';

// Ore compositions from CLAUDE.md
const ORE_COMPOSITIONS: Record<string, Record<string, number>> = {
  hematite: { Fe: 0.70, O: 0.30 },
  bauxite: { Al: 0.52, Ga: 0.0001, O: 0.48 },
  silica: { Si: 0.47, O: 0.53 },
  chalcopyrite: { Cu: 0.34, Fe: 0.30, S: 0.35 },
  limestone: { Ca: 0.40, C: 0.12, O: 0.48 },
  uraninite: { U: 0.88, Pb: 0.10, trace: 0.02 }
};

// Processor specs by tier
const PROCESSOR_SPECS: Record<ProcessorTier, {
  efficiency: number;
  throughput: number; // kg per second
  powerConsumption: number; // watts
  extractsSecondary: boolean;
  extractsTrace: boolean;
}> = {
  basic: {
    efficiency: 0.70,
    throughput: 0.167, // ~10 kg/min
    powerConsumption: 1000, // 1kW
    extractsSecondary: false,
    extractsTrace: false
  },
  advanced: {
    efficiency: 0.85,
    throughput: 0.333, // ~20 kg/min
    powerConsumption: 2500, // 2.5kW
    extractsSecondary: true,
    extractsTrace: false
  },
  industrial: {
    efficiency: 0.95,
    throughput: 0.833, // ~50 kg/min
    powerConsumption: 5000, // 5kW
    extractsSecondary: true,
    extractsTrace: true
  }
};

export class Processor extends Node {
  private readonly tier: ProcessorTier;
  private readonly efficiency: number;
  private readonly throughput: number;
  private readonly powerConsumption: number;
  private readonly extractsSecondary: boolean;
  private readonly extractsTrace: boolean;
  private inputBuffer: Map<string, number> = new Map(); // Ore waiting to be processed

  constructor(id: string, position: Vector2, tier: ProcessorTier = 'basic') {
    super(id, 'processor', position);

    this.tier = tier;
    const specs = PROCESSOR_SPECS[tier];
    this.efficiency = specs.efficiency;
    this.throughput = specs.throughput;
    this.powerConsumption = specs.powerConsumption;
    this.extractsSecondary = specs.extractsSecondary;
    this.extractsTrace = specs.extractsTrace;

    // Energy input for power
    this.addPort('input', 'energy');
    // Resource input for ore
    this.addPort('input', 'resource');
    // Resource output for processed elements
    this.addPort('output', 'resource');
    // Signal output for data
    this.addPort('output', 'signal');
    // Signal input for control
    this.addPort('input', 'signal');

    this.state.powerDraw = this.powerConsumption;
    this.state.data.targetRate = 100; // Default to 100% speed

    this.state.data = {
      tier,
      efficiency: this.efficiency,
      throughput: this.throughput,
      isProcessing: false,
      currentOre: null,
      processedTotal: 0
    };
  }

  // Override receiveResource to put ore in input buffer
  receiveResource(element: string, amount: number): number {
    // Only accept ore types
    if (!ORE_COMPOSITIONS[element]) {
      return 0; // Reject non-ore resources
    }

    const current = this.inputBuffer.get(element) || 0;
    this.inputBuffer.set(element, current + amount);
    return amount;
  }

  // Override getOutputResources to only output processed elements (not ore)
  getOutputResources(): Map<string, number> {
    // Only return processed elements, not input ore
    return new Map(this.state.resources);
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) {
      this.state.data.isProcessing = false;
      return;
    }

    // Find ore to process from input buffer
    let oreToProcess: string | null = null;
    let oreAmount = 0;

    for (const [ore, amount] of this.inputBuffer) {
      if (amount > 0 && ORE_COMPOSITIONS[ore]) {
        oreToProcess = ore;
        oreAmount = amount;
        break;
      }
    }

    if (!oreToProcess || oreAmount <= 0) {
      this.state.data.isProcessing = false;
      this.state.data.currentOre = null;
      // Accelerated degradation when running empty
      this.degradeDurability(0.001 * deltaTime);
      return;
    }

    this.state.data.isProcessing = true;
    this.state.data.currentOre = oreToProcess;

    // Calculate how much ore we can process this tick
    const maxProcess = this.throughput * deltaTime;
    const actualProcess = Math.min(maxProcess, oreAmount);

    // Consume ore from input buffer
    this.inputBuffer.set(oreToProcess, oreAmount - actualProcess);

    // Get ore composition
    const composition = ORE_COMPOSITIONS[oreToProcess];

    // Extract elements based on tier capabilities
    for (const [element, fraction] of Object.entries(composition)) {
      // Skip trace elements for lower tiers
      if (element === 'trace' && !this.extractsTrace) continue;
      if (element === 'Ga' && !this.extractsSecondary) continue; // Gallium is secondary in bauxite

      // For basic processor, only extract the primary element (highest fraction)
      if (this.tier === 'basic') {
        const primaryElement = this.getPrimaryElement(composition);
        if (element !== primaryElement) continue;
      }

      // Calculate extracted amount with efficiency
      const extracted = actualProcess * fraction * this.efficiency;
      if (extracted > 0) {
        this.addResource(element, extracted);
      }
    }

    this.state.data.processedTotal += actualProcess;

    // Normal degradation
    this.degradeDurability(0.0002 * deltaTime);
  }

  private getPrimaryElement(composition: Record<string, number>): string {
    let primary = '';
    let maxFraction = 0;
    for (const [element, fraction] of Object.entries(composition)) {
      if (fraction > maxFraction) {
        maxFraction = fraction;
        primary = element;
      }
    }
    return primary;
  }

  getPowerConsumption(): number {
    return this.powerConsumption;
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  getTier(): ProcessorTier {
    return this.tier;
  }

  getInputBuffer(): Map<string, number> {
    return new Map(this.inputBuffer);
  }

  getInputBufferTotal(): number {
    let total = 0;
    this.inputBuffer.forEach(amount => { total += amount; });
    return total;
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    return [
      { id: 'inputBuffer', label: 'Input Buffer', unit: 'kg', min: 0 },
      { id: 'outputBuffer', label: 'Output Buffer', unit: 'kg', min: 0 },
      { id: 'isProcessing', label: 'Processing', unit: '', min: 0, max: 1 },
      { id: 'processedTotal', label: 'Total Processed', unit: 'kg', min: 0 },
      { id: 'isEnabled', label: 'Enabled', unit: '', min: 0, max: 1 }
    ];
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'inputBuffer':
        return this.getInputBufferTotal();
      case 'outputBuffer':
        return this.getTotalResources();
      case 'isProcessing':
        return this.state.data.isProcessing ? 1 : 0;
      case 'processedTotal':
        return this.state.data.processedTotal;
      case 'isEnabled':
        return this.isEnabled() ? 1 : 0;
      default:
        return 0;
    }
  }

  // Control channel system
  getControlChannels(): ControlChannel[] {
    return [
      { id: 'enable', label: 'Enable', type: 'boolean', default: true },
      { id: 'targetRate', label: 'Target Rate %', type: 'number', min: 0, max: 100, default: 100 }
    ];
  }

  setControlValue(channelId: string, value: number | boolean): void {
    switch (channelId) {
      case 'enable':
        this.setEnabled(typeof value === 'boolean' ? value : value > 0.5);
        break;
      case 'targetRate':
        this.state.data.targetRate = typeof value === 'number' ? Math.max(0, Math.min(100, value)) : 100;
        break;
    }
  }
}
