// Pure pointer/keyboard reducer: UI state + event → new state + engine commands.
import type { Catalog, End, Layout, PortRef } from '../protocol'
import { hitFreeEnd, hitLink, hitLoose, hitNode, hitPort, hitVia, kindOf, lineAtPort, nodeH, placeVia, snap, viaInsert, type EndName, type PortHit, type Pt } from './geometry'

export interface Camera {
  x: number
  y: number
  zoom: number
}

export interface Selection {
  node?: string
  link?: string
}

export type Drag =
  | { kind: 'none' }
  | { kind: 'node'; node: string; offset: Pt; at: Pt; moved: boolean }
  | { kind: 'wire'; from: PortHit; at: Pt }
  | { kind: 'pan'; last: Pt; moved: boolean }
  /**
   * Moving bend point `index` of a selected link. `grab` is the point's offset from the pointer
   * (so it doesn't jump to the cursor); `start` the screen point where the press began.
   */
  | { kind: 'via'; link: string; index: number; at: Pt; grab: Pt; start: Pt; moved: boolean }
  /**
   * Carrying end `end` of line `link` (Ctrl+drag from its port, or a set-aside line's free end).
   * `other` is the line's far end; `origin` the port this end came from (none for a free end).
   */
  | { kind: 'replug'; link: string; end: EndName; at: Pt; other: End; origin?: PortRef; moved: boolean }

export interface UiState {
  camera: Camera
  selection: Selection
  drag: Drag
  hover: Pt
}

export interface PointerEv {
  type: 'down' | 'move' | 'up' | 'wheel' | 'key' | 'drop' | 'dblclick'
  x: number
  y: number
  button: number
  key?: string
  deltaY?: number
  palette?: { kind?: string; module?: string }
  /** Ctrl held (pointer down): pick up the line at a port instead of starting a new one. */
  ctrl?: boolean
}

export interface Ctx {
  layout: Layout
  catalog: Catalog
  /** Canvas size in CSS px (needed for fit). */
  viewport?: { w: number; h: number }
  /** Snap placed and moved things to the grid. */
  snap?: boolean
}

type Cmd = Record<string, unknown>

export function initialUi(): UiState {
  return { camera: { x: 0, y: 0, zoom: 1 }, selection: {}, drag: { kind: 'none' }, hover: { x: 0, y: 0 } }
}

export function toWorld(c: Camera, p: Pt): Pt {
  return { x: (p.x - c.x) / c.zoom, y: (p.y - c.y) / c.zoom }
}

/** A camera that shows every node with a margin, or null for an empty layout. */
export function fitCamera(ctx: Ctx, vw: number, vh: number): Camera | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const n of ctx.layout.nodes) {
    const def = kindOf(ctx.catalog, n.kind)
    if (!def) continue
    x0 = Math.min(x0, n.x)
    y0 = Math.min(y0, n.y)
    x1 = Math.max(x1, n.x + def.w)
    y1 = Math.max(y1, n.y + nodeH(def, n))
  }
  if (!isFinite(x0)) return null
  const m = 40
  const zoom = Math.min(1.5, Math.max(0.25, Math.min((vw - 2 * m) / (x1 - x0), (vh - 2 * m) / (y1 - y0))))
  return { zoom, x: (vw - (x1 - x0) * zoom) / 2 - x0 * zoom, y: (vh - (y1 - y0) * zoom) / 2 - y0 * zoom }
}

/** Screen px the pointer must travel before pressing a bend point becomes a drag. */
const DRAG_START = 3

const MACHINES = new Set(['hematite-source', 'smelter', 'press', 'assembler'])

export function reduce(s: UiState, ev: PointerEv, ctx: Ctx): { state: UiState; cmds: Cmd[] } {
  const w = toWorld(s.camera, ev)
  const none = { state: s, cmds: [] as Cmd[] }
  switch (ev.type) {
    case 'down': {
      if (ev.button === 1) return { state: { ...s, drag: { kind: 'pan', last: ev, moved: false } }, cmds: [] }
      // A selected line's bend-point handles sit on top of everything.
      const sel = s.selection.link ? ctx.layout.links.find((l) => l.id === s.selection.link) : undefined
      const vi = sel ? hitVia(sel, w) : null
      if (sel && vi !== null) {
        const v = sel.via![vi]
        const drag: Drag = { kind: 'via', link: sel.id, index: vi, at: { x: v[0], y: v[1] }, grab: { x: v[0] - w.x, y: v[1] - w.y }, start: { x: ev.x, y: ev.y }, moved: false }
        return { state: { ...s, drag }, cmds: [] }
      }
      const free = hitFreeEnd(ctx.layout, w)
      if (free) {
        const l = ctx.layout.loose!.find((q) => q.id === free.link)!
        const drag: Drag = { kind: 'replug', link: l.id, end: free.end, at: w, other: free.end === 'from' ? l.to : l.from, moved: false }
        return { state: { ...s, selection: { link: l.id }, drag }, cmds: [] }
      }
      const port = hitPort(ctx.layout, ctx.catalog, w)
      const held = port && ev.ctrl ? lineAtPort(ctx.layout, port, w) : null
      if (port && held) {
        const drag: Drag = { kind: 'replug', link: held.link, end: held.end, at: w, other: held.other, origin: { node: port.node, port: port.port }, moved: false }
        return { state: { ...s, drag }, cmds: [] }
      }
      if (port) return { state: { ...s, drag: { kind: 'wire', from: port, at: w } }, cmds: [] }
      const node = hitNode(ctx.layout, ctx.catalog, w)
      if (node) {
        const n = ctx.layout.nodes.find((q) => q.id === node)!
        return {
          state: {
            ...s,
            selection: { node },
            drag: { kind: 'node', node, offset: { x: w.x - n.x, y: w.y - n.y }, at: { x: n.x, y: n.y }, moved: false }
          },
          cmds: []
        }
      }
      const link = hitLink(ctx.layout, w) ?? hitLoose(ctx.layout, w)
      if (link) return { state: { ...s, selection: { link } }, cmds: [] }
      return { state: { ...s, selection: {}, drag: { kind: 'pan', last: ev, moved: false } }, cmds: [] }
    }
    case 'move': {
      const d = s.drag
      const hover = w
      if (d.kind === 'node') {
        const at = { x: snap(w.x - d.offset.x, ctx.snap), y: snap(w.y - d.offset.y, ctx.snap) }
        return { state: { ...s, hover, drag: { ...d, at, moved: true } }, cmds: [] }
      }
      if (d.kind === 'wire') return { state: { ...s, hover, drag: { ...d, at: w } }, cmds: [] }
      if (d.kind === 'replug') return { state: { ...s, hover, drag: { ...d, at: w, moved: true } }, cmds: [] }
      if (d.kind === 'via') {
        // A click with a little jitter is not a drag (it may be half of a double-click).
        if (!d.moved && Math.hypot(ev.x - d.start.x, ev.y - d.start.y) < DRAG_START) return { state: { ...s, hover }, cmds: [] }
        const l = ctx.layout.links.find((q) => q.id === d.link)
        if (!l) return { state: { ...s, hover }, cmds: [] }
        const [x, y] = placeVia(l, d.index, { x: w.x + d.grab.x, y: w.y + d.grab.y }, ctx.snap)
        return { state: { ...s, hover, drag: { ...d, at: { x, y }, moved: true } }, cmds: [] }
      }
      if (d.kind === 'pan') {
        const cam = { ...s.camera, x: s.camera.x + ev.x - d.last.x, y: s.camera.y + ev.y - d.last.y }
        return { state: { ...s, hover, camera: cam, drag: { ...d, last: ev, moved: true } }, cmds: [] }
      }
      return { state: { ...s, hover }, cmds: [] }
    }
    case 'up': {
      const d = s.drag
      const state = { ...s, drag: { kind: 'none' } as Drag }
      if (d.kind === 'node' && d.moved) return { state, cmds: [{ cmd: 'move', node: d.node, x: d.at.x, y: d.at.y }] }
      if (d.kind === 'via') {
        const l = ctx.layout.links.find((q) => q.id === d.link)
        if (!d.moved || !l) return { state, cmds: [] }
        const via = (l.via ?? []).map((v, i): [number, number] => (i === d.index ? [d.at.x, d.at.y] : v))
        return { state, cmds: [{ cmd: 'route', link: l.id, via }] }
      }
      if (d.kind === 'replug') {
        if (!d.moved) return { state, cmds: [] }
        const to = hitPort(ctx.layout, ctx.catalog, w)
        if (to && d.origin && to.node === d.origin.node && to.port === d.origin.port) return { state, cmds: [] }
        // A wrong port comes back refused with the reason (a toast) and the line stays as it was.
        if (to) return { state, cmds: [{ cmd: 'plug', link: d.link, end: d.end, port: { node: to.node, port: to.port } }] }
        return { state, cmds: [{ cmd: 'unplug', link: d.link, end: d.end, x: snap(w.x, ctx.snap), y: snap(w.y, ctx.snap) }] }
      }
      if (d.kind === 'wire') {
        const to = hitPort(ctx.layout, ctx.catalog, w)
        if (!to || to.node === d.from.node && to.port === d.from.port) return { state, cmds: [] }
        // Every drag goes to the engine; a wrong one comes back refused with the reason, shown as
        // a toast. Only an out/in pair is reordered; otherwise the drag's own order is kept.
        const a = d.from
        const [out, inp] = a.def.dir === 'in' && to.def.dir === 'out' ? [to, a] : [a, to]
        return {
          state,
          cmds: [{ cmd: 'connect', from: { node: out.node, port: out.port }, to: { node: inp.node, port: inp.port } }]
        }
      }
      return { state, cmds: [] }
    }
    case 'wheel': {
      const z = Math.min(3, Math.max(0.25, s.camera.zoom * (ev.deltaY && ev.deltaY > 0 ? 0.9 : 1.1)))
      // Keep the world point under the cursor fixed.
      const cam = { zoom: z, x: ev.x - w.x * z, y: ev.y - w.y * z }
      return { state: { ...s, camera: cam }, cmds: [] }
    }
    case 'key': {
      if ((ev.key === 'f' || ev.key === 'F') && ctx.viewport) {
        const cam = fitCamera(ctx, ctx.viewport.w, ctx.viewport.h)
        return cam ? { state: { ...s, camera: cam }, cmds: [] } : none
      }
      if (ev.key === 'Escape') return { state: { ...s, drag: { kind: 'none' }, selection: {} }, cmds: [] }
      if (ev.key !== 'Delete' && ev.key !== 'Backspace') return none
      if (s.selection.node) return { state: { ...s, selection: {} }, cmds: [{ cmd: 'remove', node: s.selection.node }] }
      if (s.selection.link)
        return { state: { ...s, selection: {} }, cmds: [{ cmd: 'disconnect', link: s.selection.link }] }
      return none
    }
    case 'dblclick': {
      // On a selected line's handle: remove that bend point. On any line: add one there.
      const sel = s.selection.link ? ctx.layout.links.find((l) => l.id === s.selection.link) : undefined
      const vi = sel ? hitVia(sel, w) : null
      if (sel && vi !== null) {
        const via = (sel.via ?? []).filter((_, i) => i !== vi)
        return { state: { ...s, drag: { kind: 'none' } }, cmds: [{ cmd: 'route', link: sel.id, via }] }
      }
      // Same order as a press: a port or a part wins over the line beneath it.
      if (hitPort(ctx.layout, ctx.catalog, w)) return none
      const onNode = hitNode(ctx.layout, ctx.catalog, w)
      if (onNode) return { state: { ...s, selection: { node: onNode } }, cmds: [] }
      const id = hitLink(ctx.layout, w)
      const l = id ? ctx.layout.links.find((q) => q.id === id) : undefined
      if (!l) {
        const loose = hitLoose(ctx.layout, w)
        return loose ? { state: { ...s, selection: { link: loose } }, cmds: [] } : none
      }
      const { index, point } = viaInsert(l, w, ctx.snap)
      const via = [...(l.via ?? [])]
      via.splice(index, 0, point)
      return { state: { ...s, selection: { link: l.id }, drag: { kind: 'none' } }, cmds: [{ cmd: 'route', link: l.id, via }] }
    }
    case 'drop': {
      if (ev.palette?.kind) {
        const kind = ev.palette.kind
        // A breaker dropped on a cable, or a valve on a pipe, goes into that line.
        const lineKind = kind.startsWith('breaker-') ? 'cable' : kind === 'valve' ? 'pipe' : undefined
        const hit = lineKind ? hitLink(ctx.layout, w) : null
        const line = hit ? ctx.layout.links.find((l) => l.id === hit) : undefined
        if (line && line.kind === lineKind) {
          return { state: s, cmds: [{ cmd: 'splice', kind, link: line.id, x: snap(w.x, ctx.snap), y: snap(w.y, ctx.snap) }] }
        }
        return { state: s, cmds: [{ cmd: 'place', kind, x: snap(w.x, ctx.snap), y: snap(w.y, ctx.snap) }] }
      }
      if (ev.palette?.module) {
        const node = hitNode(ctx.layout, ctx.catalog, w)
        const n = node ? ctx.layout.nodes.find((q) => q.id === node) : undefined
        if (n && MACHINES.has(n.kind)) return { state: s, cmds: [{ cmd: 'clip', node: n.id, module: ev.palette.module }] }
      }
      return none
    }
  }
}
