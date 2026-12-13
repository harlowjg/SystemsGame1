// Core game types

export type Vector2 = {
  x: number;
  y: number;
}

export type NodePort = {
  id: string;
  type: 'input' | 'output';
  portType: 'resource' | 'energy' | 'signal';
  connectedTo: string[]; // Connection IDs
}

export type NodeState = {
  id: string;
  type: string;
  position: Vector2;
  enabled: boolean;
  durability: number; // 0-100%
  ports: NodePort[];
  resources: Map<string, number>; // element -> kg
  powerDraw: number; // watts
  data: Record<string, any>; // Node-specific data
}

export type Connection = {
  id: string;
  fromNodeId: string;
  fromPortId: string;
  toNodeId: string;
  toPortId: string;
  flowType: 'resource' | 'energy' | 'signal';
  flowData: any; // Current flow data
  dataChannel?: string; // Selected data channel (for signal connections)
  controlChannel?: string; // Selected control channel (for signal connections)
}

export type GameState = {
  nodes: Map<string, NodeState>;
  connections: Map<string, Connection>;
  time: {
    hour: number; // 0-23
    minute: number;
    day: number;
  };
  weather: {
    solarEfficiency: number; // 0.0-1.0
    windSpeed: number; // m/s
  };
  resources: Map<string, number>; // Global storage
}

export type NodeType =
  | 'solar-panel'
  | 'wind-turbine'
  | 'battery'
  | 'fuel-cell'
  | 'processor'
  | 'storage'
  | 'sensor'
  | 'control-center';

export interface NodeDefinition {
  type: NodeType;
  name: string;
  description: string;
  cost: Map<string, number>; // element -> kg
  powerDraw: number; // watts (negative for generators)
  ports: Omit<NodePort, 'id' | 'connectedTo'>[];
  defaultData: Record<string, any>;
}
