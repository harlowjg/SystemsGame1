import type { Graph } from './Graph';
import { getNodeDef } from '../data/nodeDefs';
import { createTimeState, advanceTime, type TimeState } from '../systems/TimeSystem';
import type { SimContext } from './Node';

/** Durability lost per second for a fully-loaded, healthy machine running normally. */
const BASE_DEGRADE_PER_SECOND = 100 / (60 * 20); // fully wears out after ~20 minutes of continuous hard use
const EPSILON = 1e-6;

export class Simulation {
  graph: Graph;
  time: TimeState = createTimeState();

  constructor(graph: Graph) {
    this.graph = graph;
  }

  tick(realDt: number) {
    const dt = advanceTime(this.time, realDt);
    if (dt <= 0) return;
    const ctx: SimContext = { dt, time: this.time };

    // Phase 1: compute — each node reads its `in` buffers (filled by last tick's
    // propagation) and writes its `out` buffers.
    for (const node of this.graph.nodes.values()) {
      const def = getNodeDef(node.defId);
      for (const port of def.ports) {
        if (port.dir === 'out') {
          node.rt.out[port.id] = 0;
          node.rt.outType[port.id] = undefined;
        }
      }
      node.rt.starvedInput = false;
      node.rt.blockedOutput = false;
      node.rt.lowPower = false;
      if (node.enabled) def.update(node, ctx);
    }

    // Phase 2: propagate — copy each output across its (single) connection into
    // the destination's `in` buffer, clamped by the destination's declared capacity.
    for (const node of this.graph.nodes.values()) {
      const def = getNodeDef(node.defId);
      for (const port of def.ports) {
        if (port.dir === 'in') {
          node.rt.in[port.id] = 0;
          node.rt.inType[port.id] = undefined;
        }
      }
    }
    for (const conn of this.graph.connections.values()) {
      const src = this.graph.nodes.get(conn.fromNode);
      const dst = this.graph.nodes.get(conn.toNode);
      if (!src || !dst) continue;
      const dstDef = getNodeDef(dst.defId);
      const offered = src.rt.out[conn.fromPort] ?? 0;
      const cap = dstDef.getInputCapacity?.(dst, conn.toPort, ctx) ?? Infinity;
      const actual = Math.max(0, Math.min(offered, cap));
      dst.rt.in[conn.toPort] = actual;
      dst.rt.inType[conn.toPort] = src.rt.outType[conn.fromPort];
      if (offered - actual > EPSILON) src.rt.blockedOutput = true;
      const srcDef = getNodeDef(src.defId);
      srcDef.onOutputSent?.(src, conn.fromPort, actual, ctx);
    }

    // Phase 3: maintenance — active machinery wears down faster when starved,
    // blocked, or under-powered; effects stack multiplicatively.
    for (const node of this.graph.nodes.values()) {
      const def = getNodeDef(node.defId);
      if (!def.degrades || !node.enabled) continue;
      let rate = BASE_DEGRADE_PER_SECOND;
      if (node.rt.starvedInput) rate *= 1.2;
      if (def.category !== 'generator' && node.rt.blockedOutput) rate *= 2;
      if (node.rt.lowPower) rate *= 1.5;
      node.durability = Math.max(0, Math.min(100, node.durability - rate * dt));
    }
  }

  repair(nodeId: string) {
    const node = this.graph.nodes.get(nodeId);
    if (node) node.durability = 100;
  }
}
