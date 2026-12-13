// Control Center Node - Processes logic and controls other nodes

import { Node, DataChannel, ControlChannel } from '../core/Node';
import type { Vector2 } from '../types';

export type ControllerTier = 'basic' | 'advanced' | 'industrial';

// Logic block types
export type BlockType =
  | 'input'      // Read from input port
  | 'output'     // Write to output port
  | 'constant'   // Constant value
  | 'compare'    // Comparison (>, <, ==, !=, >=, <=)
  | 'math'       // Math operation (+, -, *, /, %)
  | 'logic'      // Logic operation (AND, OR, NOT, XOR)
  | 'condition'  // IF/THEN/ELSE
  | 'threshold'  // Output 1 if input > threshold, else 0
  | 'clamp'      // Clamp value between min/max
  | 'map';       // Map input range to output range

export interface LogicBlock {
  id: string;
  type: BlockType;
  params: Record<string, any>;
  inputConnections: string[]; // Block IDs this reads from
  computeCost: number;
}

// Controller specs by tier
const CONTROLLER_SPECS: Record<ControllerTier, {
  computeUnits: number;
  inputPorts: number;
  outputPorts: number;
  expansionSlots: number;
  powerConsumption: number;
}> = {
  basic: {
    computeUnits: 50,
    inputPorts: 4,
    outputPorts: 4,
    expansionSlots: 2,
    powerConsumption: 50
  },
  advanced: {
    computeUnits: 200,
    inputPorts: 8,
    outputPorts: 8,
    expansionSlots: 4,
    powerConsumption: 150
  },
  industrial: {
    computeUnits: 500,
    inputPorts: 16,
    outputPorts: 16,
    expansionSlots: 8,
    powerConsumption: 400
  }
};

export class ControlCenter extends Node {
  private readonly tier: ControllerTier;
  private readonly maxComputeUnits: number;
  private readonly numInputPorts: number;
  private readonly numOutputPorts: number;
  private readonly powerConsumption: number;

  private inputValues: number[] = [];
  private outputValues: number[] = [];
  private blocks: LogicBlock[] = [];
  private blockValues: Map<string, number> = new Map();
  private usedComputeUnits: number = 0;

  constructor(id: string, position: Vector2, tier: ControllerTier = 'basic') {
    super(id, 'control-center', position);

    this.tier = tier;
    const specs = CONTROLLER_SPECS[tier];
    this.maxComputeUnits = specs.computeUnits;
    this.numInputPorts = specs.inputPorts;
    this.numOutputPorts = specs.outputPorts;
    this.powerConsumption = specs.powerConsumption;

    // Energy input port (must be first for power grid connection)
    this.addPort('input', 'energy');

    // Create signal input ports
    for (let i = 0; i < this.numInputPorts; i++) {
      this.addPort('input', 'signal');
    }

    // Create signal output ports
    for (let i = 0; i < this.numOutputPorts; i++) {
      this.addPort('output', 'signal');
    }

    // Initialize arrays
    this.inputValues = new Array(this.numInputPorts).fill(0);
    this.outputValues = new Array(this.numOutputPorts).fill(0);

    this.state.powerDraw = this.powerConsumption;

    this.state.data = {
      tier,
      maxComputeUnits: this.maxComputeUnits,
      usedComputeUnits: 0,
      inputValues: this.inputValues,
      outputValues: this.outputValues,
      blockCount: 0,
      isRunning: false
    };
  }

  // Set input value (called by signal flow system)
  setInputValue(portIndex: number, value: number): void {
    if (portIndex >= 0 && portIndex < this.numInputPorts) {
      this.inputValues[portIndex] = value;
    }
  }

  // Get output value (read by signal flow system)
  getOutputValue(portIndex: number): number {
    if (portIndex >= 0 && portIndex < this.numOutputPorts) {
      return this.outputValues[portIndex];
    }
    return 0;
  }

  // Add a logic block
  addBlock(block: LogicBlock): boolean {
    const newUsage = this.usedComputeUnits + block.computeCost;
    if (newUsage > this.maxComputeUnits) {
      return false; // Not enough compute units
    }

    this.blocks.push(block);
    this.usedComputeUnits = newUsage;
    this.state.data.usedComputeUnits = this.usedComputeUnits;
    this.state.data.blockCount = this.blocks.length;
    return true;
  }

  // Remove a logic block
  removeBlock(blockId: string): void {
    const index = this.blocks.findIndex(b => b.id === blockId);
    if (index >= 0) {
      this.usedComputeUnits -= this.blocks[index].computeCost;
      this.blocks.splice(index, 1);
      this.state.data.usedComputeUnits = this.usedComputeUnits;
      this.state.data.blockCount = this.blocks.length;
    }
  }

  // Update an existing logic block
  updateBlock(blockId: string, updatedBlock: LogicBlock): boolean {
    const index = this.blocks.findIndex(b => b.id === blockId);
    if (index < 0) return false;

    const oldBlock = this.blocks[index];
    const computeDiff = updatedBlock.computeCost - oldBlock.computeCost;

    // Check if we have enough compute units for the change
    if (this.usedComputeUnits + computeDiff > this.maxComputeUnits) {
      return false;
    }

    this.blocks[index] = updatedBlock;
    this.usedComputeUnits += computeDiff;
    this.state.data.usedComputeUnits = this.usedComputeUnits;
    return true;
  }

  // Get a specific block by ID
  getBlock(blockId: string): LogicBlock | undefined {
    return this.blocks.find(b => b.id === blockId);
  }

  // Clear all blocks
  clearBlocks(): void {
    this.blocks = [];
    this.usedComputeUnits = 0;
    this.blockValues.clear();
    this.state.data.usedComputeUnits = 0;
    this.state.data.blockCount = 0;
  }

  // Get all blocks (for UI)
  getBlocks(): LogicBlock[] {
    return [...this.blocks];
  }

  // Execute all logic blocks
  private executeBlocks(): void {
    this.blockValues.clear();

    // Execute blocks in order (simple sequential execution)
    for (const block of this.blocks) {
      const result = this.executeBlock(block);
      this.blockValues.set(block.id, result);
    }
  }

  private executeBlock(block: LogicBlock): number {
    const getInput = (index: number): number => {
      if (block.inputConnections[index]) {
        return this.blockValues.get(block.inputConnections[index]) || 0;
      }
      return 0;
    };

    switch (block.type) {
      case 'input': {
        const portIndex = block.params.portIndex || 0;
        return this.inputValues[portIndex] || 0;
      }

      case 'output': {
        const portIndex = block.params.portIndex || 0;
        const value = getInput(0);
        if (portIndex >= 0 && portIndex < this.numOutputPorts) {
          this.outputValues[portIndex] = value;
        }
        return value;
      }

      case 'constant': {
        return block.params.value || 0;
      }

      case 'compare': {
        const a = getInput(0);
        const b = block.params.value !== undefined ? block.params.value : getInput(1);
        const op = block.params.operator || '>';

        switch (op) {
          case '>': return a > b ? 1 : 0;
          case '<': return a < b ? 1 : 0;
          case '>=': return a >= b ? 1 : 0;
          case '<=': return a <= b ? 1 : 0;
          case '==': return a === b ? 1 : 0;
          case '!=': return a !== b ? 1 : 0;
          default: return 0;
        }
      }

      case 'math': {
        const a = getInput(0);
        const b = block.params.value !== undefined ? block.params.value : getInput(1);
        const op = block.params.operator || '+';

        switch (op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b !== 0 ? a / b : 0;
          case '%': return b !== 0 ? a % b : 0;
          case 'min': return Math.min(a, b);
          case 'max': return Math.max(a, b);
          case 'abs': return Math.abs(a);
          default: return a;
        }
      }

      case 'logic': {
        const a = getInput(0);
        const b = getInput(1);
        const op = block.params.operator || 'AND';

        switch (op) {
          case 'AND': return (a > 0 && b > 0) ? 1 : 0;
          case 'OR': return (a > 0 || b > 0) ? 1 : 0;
          case 'NOT': return a > 0 ? 0 : 1;
          case 'XOR': return ((a > 0) !== (b > 0)) ? 1 : 0;
          default: return 0;
        }
      }

      case 'condition': {
        const condition = getInput(0);
        const thenValue = block.params.thenValue !== undefined ? block.params.thenValue : getInput(1);
        const elseValue = block.params.elseValue !== undefined ? block.params.elseValue : getInput(2);
        return condition > 0 ? thenValue : elseValue;
      }

      case 'threshold': {
        const value = getInput(0);
        const threshold = block.params.threshold || 50;
        return value >= threshold ? 1 : 0;
      }

      case 'clamp': {
        const value = getInput(0);
        const min = block.params.min || 0;
        const max = block.params.max || 100;
        return Math.max(min, Math.min(max, value));
      }

      case 'map': {
        const value = getInput(0);
        const inMin = block.params.inMin || 0;
        const inMax = block.params.inMax || 100;
        const outMin = block.params.outMin || 0;
        const outMax = block.params.outMax || 100;

        if (inMax === inMin) return outMin;
        const normalized = (value - inMin) / (inMax - inMin);
        return outMin + normalized * (outMax - outMin);
      }

      default:
        return 0;
    }
  }

  update(deltaTime: number, _gameState: any): void {
    if (!this.isEnabled()) {
      this.state.data.isRunning = false;
      return;
    }

    this.state.data.isRunning = true;

    // Execute logic blocks
    this.executeBlocks();

    // Update state
    this.state.data.inputValues = [...this.inputValues];
    this.state.data.outputValues = [...this.outputValues];

    // Slow degradation
    this.degradeDurability(0.0001 * deltaTime);
  }

  getPowerConsumption(): number {
    return this.powerConsumption;
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    const channels: DataChannel[] = [
      { id: 'computeUsed', label: 'Compute Used', unit: '', min: 0, max: this.maxComputeUnits },
      { id: 'computePercent', label: 'Compute %', unit: '%', min: 0, max: 100 },
      { id: 'blockCount', label: 'Blocks', unit: '', min: 0 },
      { id: 'isRunning', label: 'Running', unit: '', min: 0, max: 1 }
    ];

    // Add output channels
    for (let i = 0; i < this.numOutputPorts; i++) {
      channels.push({
        id: `output:${i}`,
        label: `Output ${i + 1}`,
        unit: '',
        min: -99999,
        max: 99999
      });
    }

    return channels;
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'computeUsed':
        return this.usedComputeUnits;
      case 'computePercent':
        return (this.usedComputeUnits / this.maxComputeUnits) * 100;
      case 'blockCount':
        return this.blocks.length;
      case 'isRunning':
        return this.state.data.isRunning ? 1 : 0;
      default:
        if (channelId.startsWith('output:')) {
          const index = parseInt(channelId.replace('output:', ''), 10);
          return this.getOutputValue(index);
        }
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
    if (channelId === 'enable') {
      this.setEnabled(typeof value === 'boolean' ? value : value > 0.5);
    }
  }

  // Getters
  getTier(): ControllerTier {
    return this.tier;
  }

  getMaxComputeUnits(): number {
    return this.maxComputeUnits;
  }

  getUsedComputeUnits(): number {
    return this.usedComputeUnits;
  }

  getNumInputPorts(): number {
    return this.numInputPorts;
  }

  getNumOutputPorts(): number {
    return this.numOutputPorts;
  }

  getInputValues(): number[] {
    return [...this.inputValues];
  }

  getOutputValues(): number[] {
    return [...this.outputValues];
  }
}

// Helper to create common block configurations
export const BlockFactory = {
  input(id: string, portIndex: number): LogicBlock {
    return {
      id,
      type: 'input',
      params: { portIndex },
      inputConnections: [],
      computeCost: 1
    };
  },

  output(id: string, portIndex: number, inputBlockId: string): LogicBlock {
    return {
      id,
      type: 'output',
      params: { portIndex },
      inputConnections: [inputBlockId],
      computeCost: 1
    };
  },

  constant(id: string, value: number): LogicBlock {
    return {
      id,
      type: 'constant',
      params: { value },
      inputConnections: [],
      computeCost: 1
    };
  },

  compare(id: string, operator: string, inputBlockId: string, value?: number): LogicBlock {
    return {
      id,
      type: 'compare',
      params: { operator, value },
      inputConnections: [inputBlockId],
      computeCost: 2
    };
  },

  math(id: string, operator: string, inputBlockId: string, value?: number): LogicBlock {
    return {
      id,
      type: 'math',
      params: { operator, value },
      inputConnections: [inputBlockId],
      computeCost: 2
    };
  },

  threshold(id: string, threshold: number, inputBlockId: string): LogicBlock {
    return {
      id,
      type: 'threshold',
      params: { threshold },
      inputConnections: [inputBlockId],
      computeCost: 2
    };
  },

  condition(id: string, conditionBlockId: string, thenValue: number, elseValue: number): LogicBlock {
    return {
      id,
      type: 'condition',
      params: { thenValue, elseValue },
      inputConnections: [conditionBlockId],
      computeCost: 3
    };
  },

  clamp(id: string, min: number, max: number, inputBlockId: string): LogicBlock {
    return {
      id,
      type: 'clamp',
      params: { min, max },
      inputConnections: [inputBlockId],
      computeCost: 2
    };
  },

  map(id: string, inMin: number, inMax: number, outMin: number, outMax: number, inputBlockId: string): LogicBlock {
    return {
      id,
      type: 'map',
      params: { inMin, inMax, outMin, outMax },
      inputConnections: [inputBlockId],
      computeCost: 3
    };
  }
};
