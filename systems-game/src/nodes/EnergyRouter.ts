// EnergyRouter - Routes power from inputs to outputs via a configurable matrix

import { Node } from '../core/Node';
import type { Vector2 } from '../types';

export class EnergyRouter extends Node {
  private routingMatrix: boolean[][];
  private energyInputPortIds: string[] = [];
  private energyOutputPortIds: string[] = [];
  private readonly numInputs: number;
  private readonly numOutputs: number;

  constructor(id: string, position: Vector2, numInputs: number = 2, numOutputs: number = 2) {
    super(id, 'energy-router', position);
    this.numInputs = numInputs;
    this.numOutputs = numOutputs;

    for (let i = 0; i < numInputs; i++) {
      this.energyInputPortIds.push(this.addPort('input', 'energy'));
    }
    for (let i = 0; i < numOutputs; i++) {
      this.energyOutputPortIds.push(this.addPort('output', 'energy'));
    }

    // Default: diagonal routing (input i → output i)
    this.routingMatrix = Array.from({ length: numInputs }, (_, i) =>
      Array.from({ length: numOutputs }, (_, j) => i === j)
    );

    this.state.data = { routingMatrix: this.routingMatrix, numInputs, numOutputs };
  }

  update(_deltaTime: number, _gameState: any): void {
    this.state.data = { routingMatrix: this.routingMatrix, numInputs: this.numInputs, numOutputs: this.numOutputs };
  }

  getPowerConsumption(): number { return 0; }
  canOperate(): boolean { return true; }

  getRoutingMatrix(): boolean[][] { return this.routingMatrix; }

  setRouting(inputIdx: number, outputIdx: number, enabled: boolean): void {
    if (inputIdx >= 0 && inputIdx < this.numInputs && outputIdx >= 0 && outputIdx < this.numOutputs) {
      this.routingMatrix[inputIdx][outputIdx] = enabled;
    }
  }

  getEnergyInputPortIndex(portId: string): number {
    return this.energyInputPortIds.indexOf(portId);
  }

  getEnergyOutputPortIndex(portId: string): number {
    return this.energyOutputPortIds.indexOf(portId);
  }

  getNumInputs(): number { return this.numInputs; }
  getNumOutputs(): number { return this.numOutputs; }
}
