// Port positions (same rule as engine core `port_pos_in`) and hit tests, in world coordinates.
import type { Catalog, End, KindDef, Layout, LayoutLink, PortDef, PortRef, Taps } from '../protocol'

export interface Pt {
  x: number
  y: number
}

export const PORT_HIT = 8
export const LINK_HIT = 6

export function kindOf(catalog: Catalog, kind: string): KindDef | undefined {
  return catalog.kinds.find((k) => k.kind === kind)
}

/** A node's position, and (from the layout) its height and a bus bar's taps. */
export type NodeAt = Pt & { h?: number; taps?: Taps }

const DEFAULT_TAPS: Taps = { inputs: 4, outputs: 6 }

/** A bus bar's taps (the defaults when the layout has none); undefined for other parts. */
export function nodeTaps(def: KindDef, node: NodeAt): Taps | undefined {
  return def.kind.startsWith('bus-') ? (node.taps ?? DEFAULT_TAPS) : undefined
}

function tapActive(t: Taps, id: string): boolean {
  const m = /^(in|out)(\d+)$/.exec(id)
  return !m || Number(m[2]) <= (m[1] === 'in' ? t.inputs : t.outputs)
}

/** The ports drawn and offered: all of them, except a bus bar's taps above its counts. */
export function activePorts(def: KindDef, node: NodeAt): PortDef[] {
  const t = nodeTaps(def, node)
  return t ? def.ports.filter((p) => tapActive(t, p.id)) : def.ports
}

/** A node's height: the engine's, else a bus bar's from its taps, else the catalog's. */
export function nodeH(def: KindDef, node: NodeAt): number {
  const t = nodeTaps(def, node)
  return node.h ?? (t ? 20 * Math.max(t.inputs, t.outputs) + 40 : def.h)
}

/** Active ports spread evenly along their side (same rule as engine core `port_pos_taps`). */
export function portPos(def: KindDef, node: NodeAt, portId: string): Pt {
  const p = def.ports.find((q) => q.id === portId)!
  const same = activePorts(def, node).filter((q) => q.side === p.side)
  if (!same.includes(p)) same.push(p)
  const f = (same.indexOf(p) + 1) / (same.length + 1)
  const h = nodeH(def, node)
  switch (p.side) {
    case 'left':
      return { x: node.x, y: node.y + h * f }
    case 'right':
      return { x: node.x + def.w, y: node.y + h * f }
    case 'top':
      return { x: node.x + def.w * f, y: node.y }
    case 'bottom':
      return { x: node.x + def.w * f, y: node.y + h }
  }
}

/** The topmost node under p (later nodes draw on top). */
export function hitNode(layout: Layout, catalog: Catalog, p: Pt): string | null {
  for (let i = layout.nodes.length - 1; i >= 0; i--) {
    const n = layout.nodes[i]
    const def = kindOf(catalog, n.kind)
    if (def && p.x >= n.x && p.x <= n.x + def.w && p.y >= n.y && p.y <= n.y + nodeH(def, n)) return n.id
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
    for (const port of activePorts(def, n)) {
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

function pathDist(path: number[], p: Pt): number {
  let best = Infinity
  for (let i = 0; i + 3 < path.length; i += 2) {
    best = Math.min(best, segDist(p, { x: path[i], y: path[i + 1] }, { x: path[i + 2], y: path[i + 3] }))
  }
  return best
}

export function hitLink(layout: Layout, p: Pt): string | null {
  return layout.links.find((l) => pathDist(l.path, p) <= LINK_HIT)?.id ?? null
}

/** The set-aside line under p, or null. */
export function hitLoose(layout: Layout, p: Pt): string | null {
  return (layout.loose ?? []).find((l) => pathDist(l.path, p) <= LINK_HIT)?.id ?? null
}

export type EndName = 'from' | 'to'

/** A set-aside line's free end within PORT_HIT of p (plugged ends are ports, not ends). */
export function hitFreeEnd(layout: Layout, p: Pt): { link: string; end: EndName } | null {
  for (const l of layout.loose ?? []) {
    for (const end of ['from', 'to'] as const) {
      const e = l[end]
      if ('at' in e && Math.hypot(e.at[0] - p.x, e.at[1] - p.y) <= PORT_HIT) return { link: l.id, end }
    }
  }
  return null
}

const samePort = (a: PortRef, b: { node: string; port: string }): boolean => a.node === b.node && a.port === b.port

/**
 * The line plugged into `port` (normal or set aside) and which of its ends sits there. On a data
 * output with several lines, the one whose path passes nearest p.
 */
export function lineAtPort(layout: Layout, port: PortHit, p: Pt): { link: string; end: EndName; other: End } | null {
  let best: { link: string; end: EndName; other: End } | null = null
  let bestD = Infinity
  const consider = (id: string, from: End, to: End, path: number[]): void => {
    for (const [end, here, other] of [['from', from, to], ['to', to, from]] as const) {
      if (!('port' in here) || !samePort(here.port, port)) continue
      const d = pathDist(path.slice(2, -2).length >= 4 ? path.slice(2, -2) : path, p)
      if (d < bestD) {
        bestD = d
        best = { link: id, end, other }
      }
    }
  }
  for (const l of layout.links) consider(l.id, { port: l.from }, { port: l.to }, l.path)
  for (const l of layout.loose ?? []) consider(l.id, l.from, l.to, l.path)
  return best
}

/** Whether a port already holds a line (normal, or a set-aside line's plugged end), ignoring line `ignore`. */
export function portTaken(layout: Layout, h: { node: string; port: string }, ignore?: string): boolean {
  return (
    layout.links.some((l) => l.id !== ignore && (samePort(l.from, h) || samePort(l.to, h))) ||
    (layout.loose ?? []).some((l) => l.id !== ignore && [l.from, l.to].some((e) => 'port' in e && samePort(e.port, h)))
  )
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

/** Grab distance for a bend-point handle, world px. */
export const VIA_HIT = 8

/** The bend point of `link` under p (topmost last), or null. */
export function hitVia(link: LayoutLink, p: Pt): number | null {
  const v = link.via ?? []
  for (let i = v.length - 1; i >= 0; i--) {
    if (Math.abs(p.x - v[i][0]) <= VIA_HIT && Math.abs(p.y - v[i][1]) <= VIA_HIT) return i
  }
  return null
}

/** The point on a flat x,y path closest to p, how far along the path it is, and its leg's axis. */
export function nearestOnPath(path: number[], p: Pt): { at: Pt; arc: number; horizontal: boolean } {
  let best = { at: { x: path[0] ?? 0, y: path[1] ?? 0 }, arc: 0, horizontal: true }
  let bestD = Infinity
  let run = 0
  for (let i = 0; i + 3 < path.length; i += 2) {
    const a = { x: path[i], y: path[i + 1] }
    const b = { x: path[i + 2], y: path[i + 3] }
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)))
    const at = { x: a.x + dx * t, y: a.y + dy * t }
    const d = Math.hypot(p.x - at.x, p.y - at.y)
    if (d < bestD) {
      bestD = d
      best = { at, arc: run + len * t, horizontal: Math.abs(dy) < Math.abs(dx) }
    }
    run += len
  }
  return best
}

/** How far along the path its first vertex at (x, y) lies, or Infinity if none. */
function arcOfVertex(path: number[], x: number, y: number): number {
  let run = 0
  for (let i = 0; i + 1 < path.length; i += 2) {
    if (path[i] === x && path[i + 1] === y) return run
    if (i + 3 < path.length) run += Math.hypot(path[i + 2] - path[i], path[i + 3] - path[i + 1])
  }
  return Infinity
}

/**
 * Where a new bend point goes for a double-click at p: on the line (snapped only along its leg,
 * so the route doesn't jog), and its index among the existing bend points, in path order.
 */
export function viaInsert(link: LayoutLink, p: Pt, snapOn?: boolean): { index: number; point: [number, number] } {
  const n = nearestOnPath(link.path, p)
  const point: [number, number] = n.horizontal ? [snap(n.at.x, snapOn), Math.round(n.at.y)] : [Math.round(n.at.x), snap(n.at.y, snapOn)]
  const index = (link.via ?? []).filter((v) => arcOfVertex(link.path, v[0], v[1]) < n.arc).length
  return { index, point }
}

/**
 * Whether the engine would take a connection between two ports, in either drag order: a hint
 * for drawing only (the engine still decides, and explains a refusal). Mirrors World::connect:
 * one output and one input, same kind, same volts for cables, a shared material, and one link
 * per port except data outputs. The converter-loop rule is left to the engine.
 */
export function canAccept(a: PortHit, b: PortHit, layout: Layout, ignore?: string): boolean {
  if (a.node === b.node && a.port === b.port) return false
  if (a.def.dir === b.def.dir) return false
  const [out, inp] = a.def.dir === 'out' ? [a, b] : [b, a]
  if (out.def.kind !== inp.def.kind) return false
  if (out.def.kind === 'cable' && out.def.volts !== inp.def.volts) return false
  if (out.def.accepts.length && inp.def.accepts.length && !out.def.accepts.some((m) => inp.def.accepts.includes(m))) return false
  if (out.def.kind !== 'data' && portTaken(layout, out, ignore)) return false
  return !portTaken(layout, inp, ignore)
}

/**
 * Hint while an end of line `link` is carried to `target`: with the other end plugged, the same
 * test as connect (ignoring this line's own ports); with it free, any free port of the line's kind.
 */
export function canPlug(layout: Layout, catalog: Catalog, link: string, end: EndName, target: PortHit): boolean {
  const l = layout.links.find((q) => q.id === link)
  const loose = l ? undefined : (layout.loose ?? []).find((q) => q.id === link)
  const kind = l?.kind ?? loose?.kind
  if (!kind || target.def.kind !== kind) return false
  const other: End | undefined = l ? { port: end === 'from' ? l.to : l.from } : loose && (end === 'from' ? loose.to : loose.from)
  if (other && 'port' in other) {
    const n = layout.nodes.find((q) => q.id === other.port.node)
    const def = n && kindOf(catalog, n.kind)
    const pd = def?.ports.find((q) => q.id === other.port.port)
    if (!n || !def || !pd) return false
    return canAccept({ node: n.id, port: pd.id, def: pd, at: portPos(def, n, pd.id) }, target, layout, link)
  }
  return (target.def.kind === 'data' && target.def.dir === 'out') || !portTaken(layout, target, link)
}

/** Hover text for a port, e.g. "pin · 48 V cable in". */
export function portLabel(p: PortDef): string {
  const what =
    p.kind === 'cable' ? (p.volts ? `${p.volts} V cable` : 'cable') : p.kind === 'data' ? 'data' : [p.accepts.join('/'), p.kind].filter(Boolean).join(' ')
  return `${p.id} · ${what} ${p.dir}`
}

/**
 * Where a dragged bend point lands. On each axis it first lines up with a neighbour within reach
 * (the previous and next bend points, or the line's ends and stubs): machine ports sit off the
 * grid, and a run should still go straight into them. Otherwise it snaps to the grid (when on).
 */
export function placeVia(link: LayoutLink, index: number, raw: Pt, snapOn?: boolean): [number, number] {
  const v = link.via ?? []
  const p = link.path
  const n = p.length
  const near: [number, number][] = [
    ...(index > 0 ? [v[index - 1]] : [[p[0], p[1]] as [number, number], [p[2], p[3]] as [number, number]]),
    ...(index < v.length - 1 ? [v[index + 1]] : [[p[n - 2], p[n - 1]] as [number, number], [p[n - 4], p[n - 3]] as [number, number]])
  ]
  const reach = snapOn ? GRID / 2 : 4
  const axis = (val: number, k: 0 | 1): number => {
    let best: number | undefined
    for (const q of near) {
      if (q[k] === undefined || !Number.isFinite(q[k])) continue
      if (Math.abs(q[k] - val) <= reach && (best === undefined || Math.abs(q[k] - val) < Math.abs(best - val))) best = q[k]
    }
    return best ?? snap(val, snapOn)
  }
  return [axis(raw.x, 0), axis(raw.y, 1)]
}
