// Port positions (same rule as engine core `port_pos_in`) and hit tests, in world coordinates.
import type { Catalog, KindDef, Layout, PortDef } from '../protocol'

export interface Pt {
  x: number
  y: number
}

export const PORT_HIT = 8
export const LINK_HIT = 6

export function kindOf(catalog: Catalog, kind: string): KindDef | undefined {
  return catalog.kinds.find((k) => k.kind === kind)
}

/** Ports spread evenly along their side. */
export function portPos(def: KindDef, node: Pt, portId: string): Pt {
  const p = def.ports.find((q) => q.id === portId)!
  const same = def.ports.filter((q) => q.side === p.side)
  const f = (same.indexOf(p) + 1) / (same.length + 1)
  switch (p.side) {
    case 'left':
      return { x: node.x, y: node.y + def.h * f }
    case 'right':
      return { x: node.x + def.w, y: node.y + def.h * f }
    case 'top':
      return { x: node.x + def.w * f, y: node.y }
    case 'bottom':
      return { x: node.x + def.w * f, y: node.y + def.h }
  }
}

/** The topmost node under p (later nodes draw on top). */
export function hitNode(layout: Layout, catalog: Catalog, p: Pt): string | null {
  for (let i = layout.nodes.length - 1; i >= 0; i--) {
    const n = layout.nodes[i]
    const def = kindOf(catalog, n.kind)
    if (def && p.x >= n.x && p.x <= n.x + def.w && p.y >= n.y && p.y <= n.y + def.h) return n.id
  }
  return null
}

export interface PortHit {
  node: string
  port: string
  def: PortDef
  at: Pt
}

export function hitPort(layout: Layout, catalog: Catalog, p: Pt): PortHit | null {
  let best: PortHit | null = null
  let bestD = PORT_HIT
  for (const n of layout.nodes) {
    const def = kindOf(catalog, n.kind)
    if (!def) continue
    for (const port of def.ports) {
      const at = portPos(def, n, port.id)
      const d = Math.hypot(at.x - p.x, at.y - p.y)
      if (d <= bestD) {
        bestD = d
        best = { node: n.id, port: port.id, def: port, at }
      }
    }
  }
  return best
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function hitLink(layout: Layout, p: Pt): string | null {
  for (const l of layout.links) {
    for (let i = 0; i + 3 < l.path.length; i += 2) {
      const a = { x: l.path[i], y: l.path[i + 1] }
      const b = { x: l.path[i + 2], y: l.path[i + 3] }
      if (segDist(p, a, b) <= LINK_HIT) return l.id
    }
  }
  return null
}

/** The point `dist` px along a flat x,y polyline. */
export function pointAlong(path: number[], dist: number): Pt {
  let left = Math.max(0, dist)
  for (let i = 0; i + 3 < path.length; i += 2) {
    const a = { x: path[i], y: path[i + 1] }
    const b = { x: path[i + 2], y: path[i + 3] }
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (left <= len || i + 4 >= path.length) {
      const t = len === 0 ? 0 : Math.min(1, left / len)
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    left -= len
  }
  return { x: path[0] ?? 0, y: path[1] ?? 0 }
}

/** Snap grid, world px (the drawn grid's minor lines). */
export const GRID = 20

/** A world coordinate to send: whole px, or the nearest grid line when snapping is on. */
export function snap(v: number, on?: boolean): number {
  return on ? Math.round(v / GRID) * GRID : Math.round(v)
}
