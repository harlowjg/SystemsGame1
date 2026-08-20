import type { PortDef } from './types';
import type { TimeState } from '../systems/TimeSystem';

export interface NodeRuntime {
  in: Record<string, number>;
  out: Record<string, number>;
  inType: Record<string, string | undefined>;
  outType: Record<string, string | undefined>;
  starvedInput: boolean;
  blockedOutput: boolean;
  lowPower: boolean;
}

export interface NodeInstance {
  id: string;
  defId: string;
  x: number;
  y: number;
  durability: number; // 0-100
  enabled: boolean;
  state: Record<string, number | string>;
  /** Runtime port buffers, rebuilt on load, not persisted directly (excluded from save). */
  rt: NodeRuntime;
}

export interface SimContext {
  dt: number;
  time: TimeState;
}

export interface NodeDef {
  id: string;
  label: string;
  category: 'generator' | 'processor' | 'storage' | 'sensor' | 'ore' | 'widget' | 'control';
  width: number;
  height: number;
  color: string;
  ports: PortDef[];
  initialState: Record<string, number | string>;
  description?: string;
  /** Whether this node wears down over time (only active machinery does). */
  degrades: boolean;
  update(node: NodeInstance, ctx: SimContext): void;
  /** Remaining capacity this tick for a given input port, in the port's native units. Default: Infinity. */
  getInputCapacity?(node: NodeInstance, portId: string, ctx: SimContext): number;
  /** Called after propagation with the amount actually accepted downstream, so stateful sources (storage, batteries) can deplete themselves accordingly. */
  onOutputSent?(node: NodeInstance, portId: string, actual: number, ctx: SimContext): void;
  /** Called when the player clicks the node body (for widgets like switches). */
  onClick?(node: NodeInstance): void;
}

export function makeRuntime(ports: PortDef[]): NodeRuntime {
  const rt: NodeRuntime = { in: {}, out: {}, inType: {}, outType: {}, starvedInput: false, blockedOutput: false, lowPower: false };
  for (const p of ports) {
    if (p.dir === 'in') rt.in[p.id] = 0;
    else rt.out[p.id] = 0;
  }
  return rt;
}

let nextId = 1;
export function createNodeInstance(def: NodeDef, x: number, y: number): NodeInstance {
  return {
    id: `n${nextId++}`,
    defId: def.id,
    x,
    y,
    durability: 100,
    enabled: true,
    state: { ...def.initialState },
    rt: makeRuntime(def.ports),
  };
}

export function resetIdCounter(startAt: number) {
  nextId = startAt;
}
