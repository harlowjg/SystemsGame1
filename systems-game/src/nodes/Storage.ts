// Storage Node - Stores resources

import { Node, DataChannel } from '../core/Node';
import type { Vector2 } from '../types';

export class Storage extends Node {
  private readonly capacity: number;

  constructor(id: string, position: Vector2, capacity: number = 1000) {
    super(id, 'storage', position);

    this.capacity = capacity;

    // Add input and output ports for resources
    this.addPort('input', 'resource');
    this.addPort('output', 'resource');

    // Add signal output for fill level
    this.addPort('output', 'signal');

    this.state.powerDraw = 5; // 5W for monitoring

    this.state.data = {
      capacity,
      fillLevel: 0 // percentage 0-100
    };
  }

  update(deltaTime: number, _gameState: any): void {
    // Calculate total stored resources
    let total = 0;
    this.state.resources.forEach(amount => {
      total += amount;
    });

    // Update fill level percentage
    this.state.data.fillLevel = (total / this.capacity) * 100;

    // Very slow degradation when operating
    if (this.isEnabled()) {
      this.degradeDurability(0.001 * (deltaTime / 3600));
    }
  }

  getPowerConsumption(): number {
    return this.isEnabled() ? this.state.powerDraw : 0;
  }

  canOperate(): boolean {
    return this.getDurability() > 0;
  }

  canStore(_element: string, amount: number): boolean {
    const current = this.getTotalStored();
    return (current + amount) <= this.capacity;
  }

  getTotalStored(): number {
    let total = 0;
    this.state.resources.forEach(amount => {
      total += amount;
    });
    return total;
  }

  getFillLevel(): number {
    return this.state.data.fillLevel;
  }

  getCapacity(): number {
    return this.capacity;
  }

  getAvailableSpace(): number {
    return this.capacity - this.getTotalStored();
  }

  // Override receiveResource to respect capacity
  receiveResource(element: string, amount: number): number {
    const availableSpace = this.getAvailableSpace();
    const accepted = Math.min(amount, availableSpace);
    if (accepted > 0) {
      this.addResource(element, accepted);
    }
    return accepted;
  }

  // Data channel system
  getDataChannels(): DataChannel[] {
    const channels: DataChannel[] = [
      { id: 'fillPercent', label: 'Fill %', unit: '%', min: 0, max: 100 },
      { id: 'totalKg', label: 'Total', unit: 'kg', min: 0, max: this.capacity },
      { id: 'availableSpace', label: 'Available', unit: 'kg', min: 0, max: this.capacity }
    ];

    // Add channels for each stored element
    this.state.resources.forEach((_, element) => {
      channels.push({ id: `element:${element}`, label: element, unit: 'kg', min: 0 });
    });

    return channels;
  }

  getDataValue(channelId: string): number {
    switch (channelId) {
      case 'fillPercent':
        return this.getFillLevel();
      case 'totalKg':
        return this.getTotalStored();
      case 'availableSpace':
        return this.getAvailableSpace();
      default:
        // Check for element channels
        if (channelId.startsWith('element:')) {
          const element = channelId.replace('element:', '');
          return this.getResource(element);
        }
        return 0;
    }
  }
}
