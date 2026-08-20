import type { NodeDef } from '../core/Node';
import type { PortDef } from '../core/types';

export interface PortLayout {
  port: PortDef;
  /** Position relative to the node's top-left corner, in world units. */
  x: number;
  y: number;
}

export const PORT_RADIUS = 6;

/**
 * Resource/power ports sit on the left (in) / right (out) edges.
 * Data ports sit on the top (in) / bottom (out) edges.
 */
export function layoutPorts(def: NodeDef): PortLayout[] {
  const sideIn = def.ports.filter((p) => p.kind !== 'data' && p.dir === 'in');
  const sideOut = def.ports.filter((p) => p.kind !== 'data' && p.dir === 'out');
  const topIn = def.ports.filter((p) => p.kind === 'data' && p.dir === 'in');
  const bottomOut = def.ports.filter((p) => p.kind === 'data' && p.dir === 'out');

  const layouts: PortLayout[] = [];
  const spread = (count: number, i: number, total: number) => (total + 1) * ((i + 1) / (count + 1));

  sideIn.forEach((port, i) => layouts.push({ port, x: 0, y: spread(sideIn.length, i, def.height) - 1 }));
  sideOut.forEach((port, i) => layouts.push({ port, x: def.width, y: spread(sideOut.length, i, def.height) - 1 }));
  topIn.forEach((port, i) => layouts.push({ port, x: spread(topIn.length, i, def.width) - 1, y: 0 }));
  bottomOut.forEach((port, i) => layouts.push({ port, x: spread(bottomOut.length, i, def.width) - 1, y: def.height }));

  return layouts;
}

export function findPortAt(def: NodeDef, localX: number, localY: number, hitRadius = PORT_RADIUS * 1.8): PortLayout | null {
  for (const layout of layoutPorts(def)) {
    const dx = localX - layout.x;
    const dy = localY - layout.y;
    if (dx * dx + dy * dy <= hitRadius * hitRadius) return layout;
  }
  return null;
}

export const PORT_COLORS: Record<string, string> = {
  power: '#ffca28',
  resource: '#4fc3f7',
  data: '#ce93d8',
};
