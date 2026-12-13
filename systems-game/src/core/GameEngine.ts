// Main game engine - handles simulation loop

import type { GameState, Connection } from '../types';
import { Node } from './Node';
import { Battery } from '../nodes/Battery';
import { Sensor, FillSensor, LightSensor, PowerMeter } from '../nodes/Sensor';
import { Display, Gauge, IndicatorLight, DigitalReadout } from '../nodes/Display';
import { ControlCenter, LogicBlock } from '../nodes/ControlCenter';
import { SolarPanel } from '../nodes/SolarPanel';
import { WindTurbine } from '../nodes/WindTurbine';
import { Storage } from '../nodes/Storage';
import { OreSource } from '../nodes/OreSource';
import { Processor } from '../nodes/Processor';
import { EnergySwitch } from '../nodes/EnergySwitch';
import { EnergyRouter } from '../nodes/EnergyRouter';

// Serialized data format
export interface SerializedNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data?: Record<string, any>;
}

export interface SerializedGameState {
  version: number;
  nodes: SerializedNode[];
  connections: Connection[];
  time: { hour: number; minute: number; day: number };
}

export class GameEngine {
  private gameState: GameState;
  private nodes: Map<string, Node>;
  private lastUpdate: number;
  private timeScale: number = 1; // Time acceleration
  private isPaused: boolean = false;
  private totalPowerGeneration: number = 0;
  private totalPowerConsumption: number = 0;
  private poweredNodes: Set<string> = new Set();

  constructor() {
    this.gameState = {
      nodes: new Map(),
      connections: new Map(),
      time: {
        hour: 12,
        minute: 0,
        day: 1
      },
      weather: {
        solarEfficiency: 1.0,
        windSpeed: 5.0
      },
      resources: new Map()
    };

    this.nodes = new Map();
    this.lastUpdate = Date.now();
  }

  // Add/remove nodes
  addNode(node: Node): void {
    this.nodes.set(node.getId(), node);
    this.gameState.nodes.set(node.getId(), node.getState());
  }

  removeNode(nodeId: string): void {
    this.nodes.delete(nodeId);
    this.gameState.nodes.delete(nodeId);

    // Remove connections involving this node
    this.gameState.connections.forEach((conn, id) => {
      if (conn.fromNodeId === nodeId || conn.toNodeId === nodeId) {
        this.gameState.connections.delete(id);
      }
    });
  }

  getNode(nodeId: string): Node | undefined {
    return this.nodes.get(nodeId);
  }

  getAllNodes(): Node[] {
    return Array.from(this.nodes.values());
  }

  // Connection management
  addConnection(connection: Connection): boolean {
    // TODO: Validate connection (compatible port types, etc.)
    this.gameState.connections.set(connection.id, connection);
    return true;
  }

  removeConnection(connectionId: string): void {
    this.gameState.connections.delete(connectionId);
  }

  getConnections(): Connection[] {
    return Array.from(this.gameState.connections.values());
  }

  getConnection(connectionId: string): Connection | undefined {
    return this.gameState.connections.get(connectionId);
  }

  // Set the data channel for a signal connection
  setConnectionDataChannel(connectionId: string, channelId: string): void {
    const conn = this.gameState.connections.get(connectionId);
    if (conn && conn.flowType === 'signal') {
      conn.dataChannel = channelId;
    }
  }

  // Set the control channel for a signal connection
  setConnectionControlChannel(connectionId: string, channelId: string): void {
    const conn = this.gameState.connections.get(connectionId);
    if (conn && conn.flowType === 'signal') {
      conn.controlChannel = channelId;
    }
  }

  // Get available data channels for a node (for UI dropdown)
  getNodeDataChannels(nodeId: string): { id: string; label: string; unit: string }[] {
    const node = this.nodes.get(nodeId);
    if (!node) return [];
    return node.getDataChannels();
  }

  // Get available control channels for a node (for UI dropdown)
  getNodeControlChannels(nodeId: string): { id: string; label: string; type: string }[] {
    const node = this.nodes.get(nodeId);
    if (!node) return [];
    return node.getControlChannels();
  }

  // Game loop
  update(): void {
    const now = Date.now();
    const rawDelta = (now - this.lastUpdate) / 1000; // seconds
    this.lastUpdate = now;

    if (this.isPaused) return;

    // Apply time scale to everything
    const deltaTime = Math.min(rawDelta * this.timeScale, 1); // cap at 1s to prevent huge jumps

    // Update game time
    this.updateTime(deltaTime);

    // Calculate power grid BEFORE updating nodes
    this.calculatePowerGrid(deltaTime);

    // Update all nodes (they can check if they're powered)
    this.nodes.forEach(node => {
      node.update(deltaTime, this.gameState);
      // Sync state back
      this.gameState.nodes.set(node.getId(), node.getState());
    });

    // Process resource flow through connections
    this.processResourceFlow(deltaTime);

    // Process signal flow (sensors → displays/control centers)
    this.processSignalFlow();
  }

  // Process signal flow through signal connections
  private processSignalFlow(): void {
    this.gameState.connections.forEach(conn => {
      if (conn.flowType !== 'signal') return;

      const fromNode = this.nodes.get(conn.fromNodeId);
      const toNode = this.nodes.get(conn.toNodeId);

      if (!fromNode || !toNode) return;

      // Get signal value from source node
      let signalValue = 0;

      // Handle ControlCenter output
      if (fromNode instanceof ControlCenter) {
        // Get port index from port ID
        const portIndex = this.getSignalPortIndex(fromNode, conn.fromPortId, 'output');
        signalValue = fromNode.getOutputValue(portIndex);
      } else if (conn.dataChannel) {
        // Use selected data channel
        signalValue = fromNode.getDataValue(conn.dataChannel);
      } else if (fromNode instanceof Sensor) {
        // Legacy: standalone sensors
        signalValue = fromNode.getOutputValue();
      } else {
        // Default: try to get first data channel
        const channels = fromNode.getDataChannels();
        if (channels.length > 0) {
          signalValue = fromNode.getDataValue(channels[0].id);
        }
      }

      // Send to destination node
      if (toNode instanceof EnergySwitch) {
        toNode.setSignalValue(signalValue);
      } else if (toNode instanceof ControlCenter) {
        // Get port index from port ID
        const portIndex = this.getSignalPortIndex(toNode, conn.toPortId, 'input');
        toNode.setInputValue(portIndex, signalValue);
      } else if (toNode instanceof Display) {
        // Displays always receive to their input
        toNode.setInputValue(signalValue);
      } else if (conn.controlChannel) {
        // Send to specific control channel
        toNode.setControlValue(conn.controlChannel, signalValue);
      }

      // Update connection flow data for visualization
      conn.flowData = {
        element: 'signal',
        rate: signalValue,
        lastFlow: Date.now()
      };
    });
  }

  // Helper to get signal port index from port ID
  private getSignalPortIndex(node: Node, portId: string, type: 'input' | 'output'): number {
    const ports = node.getPorts();
    let signalIndex = 0;

    for (const port of ports) {
      if (port.portType === 'signal' && port.type === type) {
        if (port.id === portId) {
          return signalIndex;
        }
        signalIndex++;
      }
    }

    return 0;
  }

  // Process resource flow through all connections
  private processResourceFlow(deltaTime: number): void {
    const flowRate = 10; // kg per second base flow rate

    this.gameState.connections.forEach(conn => {
      // Only process resource connections
      if (conn.flowType !== 'resource') return;

      const fromNode = this.nodes.get(conn.fromNodeId);
      const toNode = this.nodes.get(conn.toNodeId);

      if (!fromNode || !toNode) return;

      // Both nodes must be enabled for flow
      if (!fromNode.isEnabled() || !toNode.isEnabled()) return;

      // Get resources available from source
      const availableResources = fromNode.getOutputResources();

      // Transfer each resource type
      availableResources.forEach((amount, element) => {
        if (amount <= 0) return;

        // Calculate flow amount for this tick
        const maxFlow = flowRate * deltaTime;
        const toTransfer = Math.min(amount, maxFlow);

        // Extract from source
        const extracted = fromNode.extractResource(element, toTransfer);

        if (extracted > 0) {
          // Send to destination
          const accepted = toNode.receiveResource(element, extracted);

          // If not all accepted, return remainder to source
          const remainder = extracted - accepted;
          if (remainder > 0) {
            fromNode.receiveResource(element, remainder);
          }

          // Update connection flow data for visualization
          conn.flowData = {
            element,
            rate: extracted / deltaTime,
            lastFlow: Date.now()
          };
        }
      });
    });
  }

  private updateTime(deltaTime: number): void {
    const minutesPerSecond = 1; // 1 real second = 1 game minute
    const gameMinutes = deltaTime * minutesPerSecond;

    this.gameState.time.minute += gameMinutes;

    // Handle minute overflow
    while (this.gameState.time.minute >= 60) {
      this.gameState.time.minute -= 60;
      this.gameState.time.hour += 1;
    }

    // Handle hour overflow
    while (this.gameState.time.hour >= 24) {
      this.gameState.time.hour -= 24;
      this.gameState.time.day += 1;
    }

    // Update weather based on time (simple simulation)
    this.updateWeather();
  }

  private updateWeather(): void {
    const hour = this.gameState.time.hour;
    const minute = this.gameState.time.minute;

    // Solar efficiency varies with cloud cover (simulated)
    // For now, just use a simple sine wave
    this.gameState.weather.solarEfficiency = 0.8 + 0.2 * Math.sin(hour * Math.PI / 12);

    // Wind speed varies smoothly using sine waves at different frequencies
    const baseSin = Math.sin((hour + minute / 60) * Math.PI / 6); // 12-hour cycle
    const variationSin = Math.sin((hour + minute / 60) * Math.PI / 3); // 6-hour cycle
    this.gameState.weather.windSpeed = 5 + 3 * baseSin + 2 * variationSin; // 0-10 m/s range, smooth
  }

  // Getters
  getGameState(): GameState {
    return { ...this.gameState };
  }

  getTime(): { hour: number; minute: number; day: number } {
    return { ...this.gameState.time };
  }

  getWeather(): { solarEfficiency: number; windSpeed: number } {
    return { ...this.gameState.weather };
  }

  pause(): void { this.isPaused = true; }
  resume(): void { this.isPaused = false; }
  togglePause(): void { this.isPaused = !this.isPaused; }
  getIsPaused(): boolean { return this.isPaused; }

  setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.1, Math.min(20, scale));
  }

  getTimeScale(): number {
    return this.timeScale;
  }

  // Build connected subgraphs based on energy connections
  private buildEnergyNetworks(): Set<string>[] {
    const visited = new Set<string>();
    const networks: Set<string>[] = [];

    // Initialize adjacency for every node (even isolated ones)
    const adjacency = new Map<string, Set<string>>();
    this.nodes.forEach((_, nodeId) => adjacency.set(nodeId, new Set()));

    this.gameState.connections.forEach(conn => {
      if (conn.flowType !== 'energy') return;

      const fromNode = this.nodes.get(conn.fromNodeId);
      const toNode = this.nodes.get(conn.toNodeId);

      // Open switches break the network
      if (fromNode instanceof EnergySwitch && !fromNode.isPassthrough()) return;
      if (toNode instanceof EnergySwitch && !toNode.isPassthrough()) return;

      // Router connections handled separately via routing matrix
      if (fromNode instanceof EnergyRouter || toNode instanceof EnergyRouter) return;

      // Battery backfeed prevention: connections INTO battery input are one-directional
      const toPort = toNode?.getPorts().find(p => p.id === conn.toPortId);
      const isBatteryInput = toNode instanceof Battery && toPort?.type === 'input';

      adjacency.get(conn.fromNodeId)?.add(conn.toNodeId);
      if (!isBatteryInput) {
        adjacency.get(conn.toNodeId)?.add(conn.fromNodeId);
      }
    });

    // EnergyRouter: add virtual direct edges between routed input/output sides
    this.nodes.forEach(node => {
      if (!(node instanceof EnergyRouter)) return;
      const router = node as EnergyRouter;
      const matrix = router.getRoutingMatrix();

      // Find external nodes connected to each router port
      const inputNeighbors = new Map<number, string>();
      const outputNeighbors = new Map<number, string>();

      this.gameState.connections.forEach(conn => {
        if (conn.flowType !== 'energy') return;
        if (conn.toNodeId === router.getId()) {
          const idx = router.getEnergyInputPortIndex(conn.toPortId);
          if (idx >= 0) inputNeighbors.set(idx, conn.fromNodeId);
        }
        if (conn.fromNodeId === router.getId()) {
          const idx = router.getEnergyOutputPortIndex(conn.fromPortId);
          if (idx >= 0) outputNeighbors.set(idx, conn.toNodeId);
        }
      });

      for (let i = 0; i < matrix.length; i++) {
        for (let j = 0; j < (matrix[i]?.length ?? 0); j++) {
          if (!matrix[i][j]) continue;
          const inId = inputNeighbors.get(i);
          const outId = outputNeighbors.get(j);
          if (inId && outId) {
            adjacency.get(inId)?.add(outId);
            adjacency.get(outId)?.add(inId);
            // Also tie both sides to the router node itself
            adjacency.get(inId)?.add(router.getId());
            adjacency.get(router.getId())?.add(inId);
            adjacency.get(outId)?.add(router.getId());
            adjacency.get(router.getId())?.add(outId);
          }
        }
      }
    });

    // Find all connected components using BFS
    this.nodes.forEach((_, nodeId) => {
      if (visited.has(nodeId)) return;

      const network = new Set<string>();
      const queue = [nodeId];

      while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;

        visited.add(current);
        network.add(current);

        const neighbors = adjacency.get(current);
        if (neighbors) {
          neighbors.forEach(neighbor => {
            if (!visited.has(neighbor)) {
              queue.push(neighbor);
            }
          });
        }
      }

      networks.push(network);
    });

    return networks;
  }

  // Power grid calculation - connection-based
  private calculatePowerGrid(deltaTime: number): void {
    // Reset power tracking
    this.totalPowerGeneration = 0;
    this.totalPowerConsumption = 0;
    this.poweredNodes.clear();

    // Reset all batteries and disable all power-consuming nodes by default
    // They will only be enabled if connected to a powered network
    this.nodes.forEach(node => {
      if (node instanceof Battery) {
        node.resetFlowState();
      }
      // Disable nodes that require power - they must be connected to a network
      const power = node.getPowerConsumption();
      if (power > 0) {
        node.setEnabled(false);
      }
    });

    // Build energy networks (connected subgraphs)
    const networks = this.buildEnergyNetworks();

    // Process each network independently
    for (const network of networks) {
      let networkGeneration = 0;
      let networkConsumption = 0;
      const networkBatteries: Battery[] = [];
      const networkNodes: Node[] = [];

      // Calculate generation and consumption for this network
      network.forEach(nodeId => {
        const node = this.nodes.get(nodeId);
        if (!node) return;

        networkNodes.push(node);

        if (node instanceof Battery) {
          networkBatteries.push(node);
          return;
        }

        const power = node.getPowerConsumption();
        if (power < 0) {
          networkGeneration += Math.abs(power);
        } else if (power > 0) {
          networkConsumption += power;
        }
      });

      // Calculate power balance for this network
      let powerBalance = networkGeneration - networkConsumption;

      // Handle batteries in this network
      if (powerBalance > 0) {
        // Excess power - charge batteries
        for (const battery of networkBatteries) {
          if (powerBalance <= 0) break;
          const charged = battery.chargeWith(powerBalance, deltaTime);
          powerBalance -= charged;
        }
      } else if (powerBalance < 0) {
        // Power deficit - discharge batteries
        const deficit = Math.abs(powerBalance);
        let provided = 0;
        for (const battery of networkBatteries) {
          if (provided >= deficit) break;
          provided += battery.discharge(deficit - provided, deltaTime);
        }
        powerBalance += provided;
        networkGeneration += provided;
      }

      // Update totals for display
      this.totalPowerGeneration += networkGeneration;
      this.totalPowerConsumption += networkConsumption;

      // Determine if this network is powered
      const isPowered = powerBalance >= 0;

      // Update node states in this network
      for (const node of networkNodes) {
        if (isPowered) {
          this.poweredNodes.add(node.getId());
          if (node.getDurability() > 0) {
            node.setEnabled(true);
          }
        } else {
          // Only generators and batteries stay enabled when underpowered
          if (node.getPowerConsumption() < 0 || node instanceof Battery) {
            this.poweredNodes.add(node.getId());
            if (node.getDurability() > 0) {
              node.setEnabled(true);
            }
          } else {
            node.setEnabled(false);
          }
        }
      }
    }
  }

  // Check if a node is powered
  isNodePowered(nodeId: string): boolean {
    return this.poweredNodes.has(nodeId);
  }

  // Get power stats
  getPowerStats(): { generation: number; consumption: number; available: number } {
    return {
      generation: this.totalPowerGeneration,
      consumption: this.totalPowerConsumption,
      available: this.totalPowerGeneration - this.totalPowerConsumption
    };
  }

  // Export game state to JSON
  exportState(): SerializedGameState {
    const nodes: SerializedNode[] = [];

    this.nodes.forEach(node => {
      const state = node.getState();
      const serialized: SerializedNode = {
        id: state.id,
        type: state.type,
        position: state.position,
        data: {}
      };

      // Add type-specific data
      if (node instanceof EnergyRouter) {
        serialized.data = {
          numInputs: node.getNumInputs(),
          numOutputs: node.getNumOutputs(),
          routingMatrix: node.getRoutingMatrix()
        };
      } else if (node instanceof ControlCenter) {
        serialized.data = {
          tier: node.getTier(),
          blocks: node.getBlocks()
        };
      } else if (node instanceof OreSource) {
        serialized.data = {
          oreType: state.data?.oreType,
          extractionRate: state.data?.extractionRate
        };
      } else if (node instanceof Processor) {
        serialized.data = {
          tier: state.data?.tier
        };
      } else if (node instanceof Gauge) {
        serialized.data = {
          label: state.data?.label
        };
      } else if (node instanceof IndicatorLight) {
        serialized.data = {
          thresholds: state.data?.thresholds
        };
      } else if (node instanceof DigitalReadout) {
        serialized.data = {
          label: state.data?.label,
          unit: state.data?.unit,
          decimals: state.data?.decimals
        };
      } else if (node instanceof PowerMeter) {
        serialized.data = {
          meterType: state.data?.meterType
        };
      }

      nodes.push(serialized);
    });

    return {
      version: 1,
      nodes,
      connections: Array.from(this.gameState.connections.values()),
      time: { ...this.gameState.time }
    };
  }

  // Import game state from JSON
  importState(data: SerializedGameState): void {
    // Clear existing state
    this.nodes.clear();
    this.gameState.nodes.clear();
    this.gameState.connections.clear();

    // Import time
    if (data.time) {
      this.gameState.time = { ...data.time };
    }

    // Import nodes
    for (const nodeData of data.nodes) {
      const node = this.createNodeFromData(nodeData);
      if (node) {
        this.addNode(node);
      }
    }

    // Import connections
    for (const conn of data.connections) {
      this.gameState.connections.set(conn.id, conn);
    }
  }

  // Create a node from serialized data
  private createNodeFromData(data: SerializedNode): Node | null {
    const { id, type, position } = data;
    const nodeData = data.data || {};

    switch (type) {
      case 'solar-panel':
        return new SolarPanel(id, position);
      case 'wind-turbine':
        return new WindTurbine(id, position);
      case 'battery':
        return new Battery(id, position);
      case 'storage':
        return new Storage(id, position);
      case 'ore-source':
        return new OreSource(id, position, nodeData.oreType || 'hematite', nodeData.extractionRate || 5);
      case 'processor':
        return new Processor(id, position, nodeData.tier || 'basic');
      case 'fill-sensor':
        return new FillSensor(id, position);
      case 'light-sensor':
        return new LightSensor(id, position);
      case 'power-meter':
        return new PowerMeter(id, position, nodeData.meterType || 'net');
      case 'gauge':
        return new Gauge(id, position, nodeData.label || 'Value');
      case 'indicator-light': {
        const defaultThresholds = [
          { value: 0, color: '#888888' },
          { value: 25, color: '#ef4444' },
          { value: 50, color: '#facc15' },
          { value: 75, color: '#4ade80' }
        ];
        return new IndicatorLight(id, position, nodeData.thresholds || defaultThresholds);
      }
      case 'digital-readout':
        return new DigitalReadout(id, position, nodeData.label || '', nodeData.unit || '', nodeData.decimals || 1);
      case 'energy-switch':
        return new EnergySwitch(id, position);
      case 'energy-router':
        return new EnergyRouter(id, position, nodeData.numInputs || 2, nodeData.numOutputs || 2);
      case 'control-center': {
        const controller = new ControlCenter(id, position, nodeData.tier || 'basic');
        // Restore blocks
        if (nodeData.blocks && Array.isArray(nodeData.blocks)) {
          for (const block of nodeData.blocks as LogicBlock[]) {
            controller.addBlock(block);
          }
        }
        return controller;
      }
      default:
        console.warn(`Unknown node type: ${type}`);
        return null;
    }
  }

  // Clear all nodes and connections
  clearAll(): void {
    this.nodes.clear();
    this.gameState.nodes.clear();
    this.gameState.connections.clear();
  }
}
