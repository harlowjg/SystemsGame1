// Base Node class

import type { NodeState, NodePort, Vector2 } from '../types';

// Data channel definition - what values a node can output
export interface DataChannel {
  id: string;
  label: string;
  unit: string;
  min?: number;
  max?: number;
}

// Control channel definition - what values a node can receive
export interface ControlChannel {
  id: string;
  label: string;
  type: 'boolean' | 'number';
  min?: number;
  max?: number;
  default?: number | boolean;
}

export abstract class Node {
  protected state: NodeState;

  constructor(id: string, type: string, position: Vector2) {
    this.state = {
      id,
      type,
      position,
      enabled: true,
      durability: 100,
      ports: [],
      resources: new Map(),
      powerDraw: 0,
      data: {}
    };
  }

  // Getters
  getId(): string {
    return this.state.id;
  }

  getType(): string {
    return this.state.type;
  }

  getPosition(): Vector2 {
    return { ...this.state.position };
  }

  getState(): NodeState {
    return { ...this.state };
  }

  isEnabled(): boolean {
    return this.state.enabled;
  }

  getDurability(): number {
    return this.state.durability;
  }

  getPorts(): NodePort[] {
    return [...this.state.ports];
  }

  // Setters
  setPosition(position: Vector2): void {
    this.state.position = position;
  }

  setEnabled(enabled: boolean): void {
    this.state.enabled = enabled;
  }

  // Resource management
  getResource(element: string): number {
    return this.state.resources.get(element) || 0;
  }

  addResource(element: string, amount: number): void {
    const current = this.getResource(element);
    this.state.resources.set(element, current + amount);
  }

  removeResource(element: string, amount: number): boolean {
    const current = this.getResource(element);
    if (current >= amount) {
      this.state.resources.set(element, current - amount);
      return true;
    }
    return false;
  }

  // Durability
  degradeDurability(amount: number): void {
    this.state.durability = Math.max(0, this.state.durability - amount);
  }

  repair(): void {
    this.state.durability = 100;
  }

  // Abstract methods for subclasses to implement
  abstract update(deltaTime: number, gameState: any): void;
  abstract getPowerConsumption(): number;
  abstract canOperate(): boolean;

  // Port management
  protected addPort(type: 'input' | 'output', portType: 'resource' | 'energy' | 'signal'): string {
    const portId = `${this.state.id}-${type}-${this.state.ports.length}`;
    this.state.ports.push({
      id: portId,
      type,
      portType,
      connectedTo: []
    });
    return portId;
  }

  getPortById(portId: string): NodePort | undefined {
    return this.state.ports.find(p => p.id === portId);
  }

  // Resource flow methods - override in subclasses for custom behavior

  // Get resources available for output (default: all resources)
  getOutputResources(): Map<string, number> {
    return new Map(this.state.resources);
  }

  // Try to extract resources for transfer (returns amount actually extracted)
  extractResource(element: string, amount: number): number {
    const available = this.getResource(element);
    const extracted = Math.min(available, amount);
    if (extracted > 0) {
      this.state.resources.set(element, available - extracted);
    }
    return extracted;
  }

  // Try to receive resources (returns amount actually accepted)
  receiveResource(element: string, amount: number): number {
    // Default behavior: accept all
    this.addResource(element, amount);
    return amount;
  }

  // Get total resources stored
  getTotalResources(): number {
    let total = 0;
    this.state.resources.forEach(amount => {
      total += amount;
    });
    return total;
  }

  // Data channel system - override in subclasses to expose data

  // Get available data output channels
  getDataChannels(): DataChannel[] {
    return []; // Override in subclasses
  }

  // Get current value of a data channel
  getDataValue(_channelId: string): number {
    return 0; // Override in subclasses
  }

  // Control channel system - override in subclasses to accept control

  // Get available control input channels
  getControlChannels(): ControlChannel[] {
    return []; // Override in subclasses
  }

  // Set a control channel value
  setControlValue(channelId: string, value: number | boolean): void {
    // Override in subclasses
    // Default: handle 'enable' control
    if (channelId === 'enable' && typeof value === 'boolean') {
      this.setEnabled(value);
    }
  }
}
