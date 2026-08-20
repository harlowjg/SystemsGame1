import { createNodeInstance, makeRuntime, resetIdCounter, type NodeInstance } from './Node';
import { createConnection, resetConnIdCounter, type Connection } from './Connection';
import { getNodeDef } from '../data/nodeDefs';
import type { PortKind } from './types';

export interface SerializedNode {
  id: string;
  defId: string;
  x: number;
  y: number;
  durability: number;
  enabled: boolean;
  state: Record<string, number | string>;
}

export interface SerializedGraph {
  nodes: SerializedNode[];
  connections: Connection[];
}

export class Graph {
  nodes = new Map<string, NodeInstance>();
  connections = new Map<string, Connection>();

  addNode(defId: string, x: number, y: number): NodeInstance {
    const def = getNodeDef(defId);
    const node = createNodeInstance(def, x, y);
    this.nodes.set(node.id, node);
    return node;
  }

  removeNode(nodeId: string) {
    this.nodes.delete(nodeId);
    for (const conn of [...this.connections.values()]) {
      if (conn.fromNode === nodeId || conn.toNode === nodeId) {
        this.connections.delete(conn.id);
      }
    }
  }

  /** Returns null if the connection is valid, otherwise a reason string. */
  validateConnection(fromNode: string, fromPort: string, toNode: string, toPort: string): string | null {
    if (fromNode === toNode) return 'Cannot connect a node to itself';
    const src = this.nodes.get(fromNode);
    const dst = this.nodes.get(toNode);
    if (!src || !dst) return 'Missing node';
    const srcDef = getNodeDef(src.defId);
    const dstDef = getNodeDef(dst.defId);
    const srcPort = srcDef.ports.find((p) => p.id === fromPort);
    const dstPort = dstDef.ports.find((p) => p.id === toPort);
    if (!srcPort || srcPort.dir !== 'out') return 'Source is not an output port';
    if (!dstPort || dstPort.dir !== 'in') return 'Target is not an input port';
    if (srcPort.kind !== dstPort.kind) return `Cannot connect ${srcPort.kind} to ${dstPort.kind}`;
    for (const c of this.connections.values()) {
      if (c.toNode === toNode && c.toPort === toPort) return 'Input port already has a connection';
      if (c.fromNode === fromNode && c.fromPort === fromPort) return 'Output port already has a connection';
    }
    return null;
  }

  addConnection(fromNode: string, fromPort: string, toNode: string, toPort: string): Connection | null {
    const src = this.nodes.get(fromNode)!;
    const srcDef = getNodeDef(src.defId);
    const srcPort = srcDef.ports.find((p) => p.id === fromPort)!;
    if (this.validateConnection(fromNode, fromPort, toNode, toPort) !== null) return null;
    const conn = createConnection(fromNode, fromPort, toNode, toPort, srcPort.kind as PortKind);
    this.connections.set(conn.id, conn);
    return conn;
  }

  removeConnection(connId: string) {
    this.connections.delete(connId);
  }

  connectionsAt(nodeId: string, portId: string): Connection[] {
    return [...this.connections.values()].filter(
      (c) => (c.fromNode === nodeId && c.fromPort === portId) || (c.toNode === nodeId && c.toPort === portId),
    );
  }

  clear() {
    this.nodes.clear();
    this.connections.clear();
  }

  serialize(): SerializedGraph {
    return {
      nodes: [...this.nodes.values()].map((n) => ({
        id: n.id,
        defId: n.defId,
        x: n.x,
        y: n.y,
        durability: n.durability,
        enabled: n.enabled,
        state: { ...n.state },
      })),
      connections: [...this.connections.values()],
    };
  }

  static deserialize(data: SerializedGraph): Graph {
    const g = new Graph();
    let maxNodeNum = 0;
    for (const sn of data.nodes) {
      const def = getNodeDef(sn.defId);
      const node: NodeInstance = {
        id: sn.id,
        defId: sn.defId,
        x: sn.x,
        y: sn.y,
        durability: sn.durability,
        enabled: sn.enabled,
        state: { ...sn.state },
        rt: makeRuntime(def.ports),
      };
      g.nodes.set(node.id, node);
      const num = parseInt(node.id.replace(/^n/, ''), 10);
      if (!isNaN(num)) maxNodeNum = Math.max(maxNodeNum, num);
    }
    let maxConnNum = 0;
    for (const c of data.connections) {
      g.connections.set(c.id, c);
      const num = parseInt(c.id.replace(/^c/, ''), 10);
      if (!isNaN(num)) maxConnNum = Math.max(maxConnNum, num);
    }
    resetIdCounter(maxNodeNum + 1);
    resetConnIdCounter(maxConnNum + 1);
    return g;
  }
}
