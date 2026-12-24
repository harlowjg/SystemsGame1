// Draws the factory from layout + frame. Every number drawn comes from the engine.
import { fixed, readoutText } from '../panels/format'
import type { BeltFrame, Catalog, End, Frame, KindDef, Layout, LayoutLink, LayoutLoose, LinkKind, NodeFrame } from '../protocol'
import { activePorts, canAccept, canPlug, GRID, hitLink, hitPort, kindOf, nodeH, pointAlong, portLabel, portPos, type NodeAt, type PortHit, type Pt } from './geometry'
import type { UiState } from './interact'
import { bandDash, bodyColours, cableVolts, FONT_MONO, FONT_MONO_SMALL, lampColour, linkLabel, STYLE } from './style'

const SPACING = 24
const BELT_PX_PER_REAL_S = 60

export interface DrawInput {
  catalog: Catalog
  layout: Layout
  frame?: Frame
  frameAt: number
  ui: UiState
  now: number
}


function polyline(ctx: CanvasRenderingContext2D, path: number[]): void {
  ctx.beginPath()
  ctx.moveTo(path[0], path[1])
  for (let i = 2; i + 1 < path.length; i += 2) ctx.lineTo(path[i], path[i + 1])
}

/** Item positions for display: engine positions, moved on at belt speed since the frame, never overlapping. */
export function displayItems(b: BeltFrame, length: number, speed: number, elapsedS: number): number[] {
  const out: number[] = []
  const step = BELT_PX_PER_REAL_S * speed * Math.max(0, Math.min(elapsedS, 0.2))
  b.items.forEach(([pos], i) => {
    const cap = i === 0 ? length : out[i - 1] - SPACING
    out.push(Math.max(Math.min(pos, cap), Math.min(pos + step, cap)))
  })
  return out
}

/** An insulated cable: outline, base, voltage bands, highlight. */
function strokeCable(ctx: CanvasRenderingContext2D, path: number[], volts: number | undefined): void {
  const c = STYLE.cable
  ctx.lineCap = 'butt'
  ctx.setLineDash([])
  ctx.strokeStyle = c.outline
  ctx.lineWidth = c.width + 2
  polyline(ctx, path)
  ctx.stroke()
  ctx.strokeStyle = c.base
  ctx.lineWidth = c.width
  ctx.stroke()
  const band = bandDash(volts)
  if (band) {
    ctx.setLineDash(band.dash)
    ctx.strokeStyle = band.color
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.strokeStyle = c.highlight
  ctx.lineWidth = 1
  ctx.stroke()
}

function drawLink(ctx: CanvasRenderingContext2D, l: LayoutLink, d: DrawInput, selected: boolean): void {
  const f = d.frame
  ctx.save()
  ctx.lineJoin = 'round'
  if (selected) {
    ctx.strokeStyle = STYLE.selectedLink
    ctx.lineWidth = 12
    polyline(ctx, l.path)
    ctx.stroke()
  }
  if (l.kind === 'cable') {
    strokeCable(ctx, l.path, cableVolts(l, d.layout, d.catalog))
  } else if (l.kind === 'pipe') {
    const el = f?.pipes.find((x) => x.id === l.id)?.element
    ctx.strokeStyle = STYLE.pipe.outline
    ctx.lineWidth = STYLE.pipe.width + 2
    polyline(ctx, l.path)
    ctx.stroke()
    ctx.strokeStyle = (el && STYLE.pipe.material[el]) || STYLE.pipe.fallback
    ctx.lineWidth = STYLE.pipe.width
    ctx.stroke()
  } else if (l.kind === 'belt') {
    ctx.strokeStyle = STYLE.belt.color
    ctx.lineWidth = STYLE.belt.width
    polyline(ctx, l.path)
    ctx.stroke()
  } else {
    ctx.strokeStyle = STYLE.data.color
    ctx.lineWidth = STYLE.data.width
    ctx.setLineDash(STYLE.data.dash)
    polyline(ctx, l.path)
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (l.kind === 'belt' && f) {
    const b = f.belts.find((x) => x.id === l.id)
    if (b) {
      const pos = displayItems(b, l.length, f.speed, (d.now - d.frameAt) / 1000)
      if (b.blocked && pos.length) {
        // Glow the backed-up stretch: from the last queued item to the end.
        let k = 0
        while (k + 1 < pos.length && pos[k] - pos[k + 1] <= SPACING + 0.5) k++
        const from = pos[k] - 10
        const pts: number[] = []
        for (let s = from; s <= l.length; s += 4) {
          const p = pointAlong(l.path, s)
          pts.push(p.x, p.y)
        }
        if (pts.length >= 4) {
          ctx.strokeStyle = STYLE.belt.glow
          ctx.shadowColor = STYLE.belt.glow
          ctx.shadowBlur = 12
          ctx.lineWidth = 10
          polyline(ctx, pts)
          ctx.stroke()
          ctx.shadowBlur = 0
        }
      }
      b.items.forEach(([, ty], i) => {
        const p = pointAlong(l.path, pos[i])
        ctx.fillStyle = STYLE.item[ty] ?? STYLE.item.other
        ctx.fillRect(p.x - 7, p.y - 7, 14, 14)
        ctx.strokeStyle = STYLE.item.outline
        ctx.lineWidth = 1
        ctx.strokeRect(p.x - 7, p.y - 7, 14, 14)
      })
    }
  }
  if (l.kind === 'pipe' && f) {
    const pf = f.pipes.find((x) => x.id === l.id)
    if (pf && pf.rate > 0) {
      const mid = pointAlong(l.path, l.length / 2)
      ctx.fillStyle = STYLE.pipe.label
      ctx.font = FONT_MONO
      ctx.fillText(`${fixed(pf.rate, 'kg/min')} ${pf.element}`, mid.x + 6, mid.y - 6)
    }
  }
  ctx.restore()
}

/** The plain look of a line of `kind` along `path` (no belt items, no labels). */
function strokeLine(ctx: CanvasRenderingContext2D, kind: LinkKind, path: number[], volts: number | undefined): void {
  if (kind === 'cable') return strokeCable(ctx, path, volts)
  ctx.strokeStyle = lineColour(kind, volts)
  ctx.lineWidth = kind === 'pipe' ? STYLE.pipe.width : kind === 'belt' ? STYLE.belt.width : STYLE.data.width
  if (kind === 'data') ctx.setLineDash(STYLE.data.dash)
  polyline(ctx, path)
  ctx.stroke()
  ctx.setLineDash([])
}

function lineColour(kind: LinkKind, volts: number | undefined): string {
  if (kind === 'cable') return bandDash(volts)?.color ?? STYLE.cable.base
  return kind === 'pipe' ? STYLE.pipe.fallback : kind === 'belt' ? STYLE.belt.color : STYLE.data.color
}

/**
 * A set-aside line: its normal look, its frozen belt items, a dashed red overlay, and a plug at
 * each free end (lying along the line's last leg).
 */
function drawLoose(ctx: CanvasRenderingContext2D, l: LayoutLoose, d: DrawInput, selected: boolean): void {
  ctx.save()
  ctx.lineJoin = 'round'
  if (selected) {
    ctx.strokeStyle = STYLE.selectedLink
    ctx.lineWidth = 12
    polyline(ctx, l.path)
    ctx.stroke()
  }
  strokeLine(ctx, l.kind, l.path, l.volts)
  const b = l.kind === 'belt' ? d.frame?.belts.find((x) => x.id === l.id) : undefined
  for (const [pos, ty] of b?.items ?? []) {
    const p = pointAlong(l.path, pos)
    ctx.fillStyle = STYLE.item[ty] ?? STYLE.item.other
    ctx.fillRect(p.x - 7, p.y - 7, 14, 14)
    ctx.strokeStyle = STYLE.item.outline
    ctx.lineWidth = 1
    ctx.strokeRect(p.x - 7, p.y - 7, 14, 14)
  }
  ctx.strokeStyle = STYLE.loose.color
  ctx.lineWidth = STYLE.loose.width
  ctx.setLineDash(STYLE.loose.dash)
  polyline(ctx, l.path)
  ctx.stroke()
  ctx.setLineDash([])
  const n = l.path.length
  const ends: [End, number, number][] = [
    [l.from, 0, 2],
    [l.to, n - 2, n - 4]
  ]
  for (const [e, i, j] of ends) {
    if (!('at' in e)) continue
    const along = Math.abs(l.path[i] - l.path[j]) >= Math.abs(l.path[i + 1] - l.path[j + 1])
    const [w, h] = along ? [12, 8] : [8, 12]
    ctx.fillStyle = STYLE.loose.plug
    ctx.strokeStyle = lineColour(l.kind, l.volts)
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(e.at[0] - w / 2, e.at[1] - h / 2, w, h, 2)
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

/** Where a line's end is drawn: its port, or its free point. */
function endPoint(d: DrawInput, e: End): Pt | undefined {
  if ('at' in e) return { x: e.at[0], y: e.at[1] }
  const n = d.layout.nodes.find((q) => q.id === e.port.node)
  const def = n && kindOf(d.catalog, n.kind)
  return n && def ? portPos(def, n, e.port.port) : undefined
}

function drawNode(ctx: CanvasRenderingContext2D, def: KindDef, node: NodeAt, nf: NodeFrame | undefined, selected: boolean, module: boolean): void {
  const { x, y } = node
  const h = nodeH(def, node)
  ctx.save()
  const border = nf?.state ? STYLE.state[nf.state] : STYLE.node.border
  const body = bodyColours(def.kind, def.category)
  ctx.fillStyle = body.fill
  ctx.strokeStyle = selected ? STYLE.node.selected : border
  ctx.lineWidth = selected ? 3 : 2
  ctx.beginPath()
  ctx.roundRect(x, y, def.w, h, 6)
  ctx.fill()
  ctx.stroke()
  const lamp = lampColour(def.kind, nf)
  if (lamp) {
    // Status lamp: the state colour (or a breaker's closed/open), ringed, top-right.
    ctx.fillStyle = lamp
    ctx.strokeStyle = '#111'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x + def.w - 9, y + 9, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  ctx.fillStyle = body.ink
  ctx.font = 'bold 12px system-ui'
  ctx.fillText(def.name, x + 8, y + 18, def.w - 30)
  ctx.font = FONT_MONO_SMALL
  let line = y + 34
  if (nf?.state) {
    ctx.fillStyle = body.ink
    ctx.fillText(nf.state.toUpperCase(), x + 8, line)
    line += 14
  }
  if (nf) {
    ctx.fillStyle = body.ink
    for (const r of def.readouts) {
      if (r.id === 'state' || line > y + h - 8) continue
      const v = nf.readouts[r.id]
      if (v === undefined) continue
      ctx.fillText(`${r.label}: ${readoutText(v, r.unit)}`, x + 8, line, def.w - 16)
      line += 13
    }
    const showsAmps = def.readouts.some((r) => r.id === 'a')
    if (!showsAmps && nf.a > 0 && line <= y + h - 8 && def.ports.some((p) => p.kind === 'cable' && p.dir === 'in')) {
      ctx.fillText(fixed(nf.a, 'A'), x + 8, line)
    }
    if (nf.venting) {
      ctx.fillStyle = body.ink
      ctx.fillText('venting', x + def.w - 52, y + h - 6)
    }
  }
  if (module) {
    const tw = 44
    ctx.fillStyle = nf?.ctl ? STYLE.state[nf.ctl.status] : STYLE.state.held
    ctx.fillRect(x + def.w - tw - 6, y - 10, tw, 12)
    ctx.fillStyle = STYLE.ctlText
    ctx.font = 'bold 9px system-ui'
    ctx.fillText(nf?.ctl?.pull ? 'CTL ■' : 'CTL', x + def.w - tw, y - 1)
  }
  for (const p of activePorts(def, node)) {
    const at = portPos(def, node, p.id)
    ctx.fillStyle = STYLE.port.fill[p.kind]
    ctx.beginPath()
    ctx.arc(at.x, at.y, STYLE.port.r, 0, Math.PI * 2)
    ctx.fill()
    const band = p.kind === 'cable' ? bandDash(p.volts) : undefined
    ctx.strokeStyle = band ? band.color : STYLE.port.outline
    ctx.lineWidth = band ? STYLE.port.ring : 1
    ctx.stroke()
  }
  ctx.restore()
}

export function draw(ctx: CanvasRenderingContext2D, d: DrawInput): void {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = STYLE.bg
  ctx.fillRect(0, 0, width, height)
  const cam = d.ui.camera
  const dpr = window.devicePixelRatio || 1
  ctx.setTransform(cam.zoom * dpr, 0, 0, cam.zoom * dpr, cam.x * dpr, cam.y * dpr)
  // Faint grid: minor lines at the snap step (when zoomed in enough to see them), major every 40.
  ctx.lineWidth = 1
  if (cam.zoom >= 0.6) {
    ctx.strokeStyle = STYLE.gridMinor
    const m = GRID
    const mx = Math.floor(-cam.x / cam.zoom / m) * m
    const my = Math.floor(-cam.y / cam.zoom / m) * m
    ctx.beginPath()
    for (let gx = mx; gx < mx + width / cam.zoom + m; gx += m) {
      ctx.moveTo(gx, my)
      ctx.lineTo(gx, my + height / cam.zoom + m)
    }
    for (let gy = my; gy < my + height / cam.zoom + m; gy += m) {
      ctx.moveTo(mx, gy)
      ctx.lineTo(mx + width / cam.zoom + m, gy)
    }
    ctx.stroke()
  }
  ctx.strokeStyle = STYLE.grid
  const g = 2 * GRID
  const x0 = Math.floor(-cam.x / cam.zoom / g) * g
  const y0 = Math.floor(-cam.y / cam.zoom / g) * g
  for (let gx = x0; gx < x0 + width / cam.zoom + g; gx += g) {
    ctx.beginPath()
    ctx.moveTo(gx, y0)
    ctx.lineTo(gx, y0 + height / cam.zoom + g)
    ctx.stroke()
  }
  for (let gy = y0; gy < y0 + height / cam.zoom + g; gy += g) {
    ctx.beginPath()
    ctx.moveTo(x0, gy)
    ctx.lineTo(x0 + width / cam.zoom + g, gy)
    ctx.stroke()
  }
  const drag = d.ui.drag
  // A line whose end is being carried is drawn as a preview instead (below).
  const carried = drag.kind === 'replug' ? drag.link : undefined
  for (const l of d.layout.links) if (l.id !== carried) drawLink(ctx, l, d, d.ui.selection.link === l.id)
  for (const l of d.layout.loose ?? []) if (l.id !== carried) drawLoose(ctx, l, d, d.ui.selection.link === l.id)
  for (const n of d.layout.nodes) {
    const def = kindOf(d.catalog, n.kind)
    if (!def) continue
    const at: Pt = drag.kind === 'node' && drag.node === n.id ? drag.at : n
    const nf = d.frame?.nodes.find((q) => q.id === n.id)
    drawNode(ctx, def, { ...n, x: at.x, y: at.y }, nf, d.ui.selection.node === n.id, !!n.module)
  }
  const selLink = d.ui.selection.link ? d.layout.links.find((q) => q.id === d.ui.selection.link) : undefined
  if (selLink) drawHandles(ctx, selLink, drag.kind === 'via' && drag.link === selLink.id ? drag : undefined, cam.zoom)
  if (drag.kind === 'replug') {
    drawTargets(ctx, d, drag.origin, (h) => canPlug(d.layout, d.catalog, drag.link, drag.end, h), cam.zoom)
    const l = d.layout.links.find((q) => q.id === drag.link)
    const loose = l ? undefined : (d.layout.loose ?? []).find((q) => q.id === drag.link)
    const from = endPoint(d, drag.other)
    if (from && (l || loose)) {
      ctx.save()
      ctx.lineJoin = 'round'
      const kind = (l?.kind ?? loose?.kind)!
      strokeLine(ctx, kind, [from.x, from.y, drag.at.x, drag.at.y], l ? cableVolts(l, d.layout, d.catalog) : loose?.volts)
      ctx.restore()
    }
  } else if (drag.kind === 'wire') {
    drawTargets(ctx, d, drag.from, (h) => canAccept(drag.from, h, d.layout), cam.zoom)
    const seg = [drag.from.at.x, drag.from.at.y, drag.at.x, drag.at.y]
    if (drag.from.def.kind === 'cable') {
      strokeCable(ctx, seg, drag.from.def.volts)
    } else {
      ctx.strokeStyle = STYLE.port.fill[drag.from.def.kind]
      ctx.lineWidth = 2
      ctx.setLineDash([6, 4])
      polyline(ctx, seg)
      ctx.stroke()
      ctx.setLineDash([])
    }
  } else if (drag.kind === 'none') {
    const port = hitPort(d.layout, d.catalog, d.ui.hover)
    if (port) {
      drawLabel(ctx, portLabel(port.def), d.ui.hover, cam.zoom)
      return
    }
    const id = hitLink(d.layout, d.ui.hover)
    const l = id ? d.layout.links.find((q) => q.id === id) : undefined
    if (l) drawLabel(ctx, linkLabel(l, d.frame, d.layout, d.catalog), d.ui.hover, cam.zoom)
  }
}

/** While a wire or a line's end is dragged: ports that would take it get a bright ring, the rest dim. */
function drawTargets(
  ctx: CanvasRenderingContext2D,
  d: DrawInput,
  from: { node: string; port: string } | undefined,
  ok: (h: PortHit) => boolean,
  zoom: number
): void {
  for (const n of d.layout.nodes) {
    const def = kindOf(d.catalog, n.kind)
    if (!def) continue
    for (const p of activePorts(def, n)) {
      if (from && n.id === from.node && p.id === from.port) continue
      const at = portPos(def, n, p.id)
      ctx.beginPath()
      if (ok({ node: n.id, port: p.id, def: p, at })) {
        ctx.arc(at.x, at.y, 9, 0, Math.PI * 2)
        ctx.strokeStyle = STYLE.hint.ok
        ctx.lineWidth = 3 / Math.max(zoom, 0.5)
        ctx.stroke()
      } else {
        ctx.arc(at.x, at.y, 7, 0, Math.PI * 2)
        ctx.fillStyle = STYLE.hint.dim
        ctx.fill()
      }
    }
  }
}

/**
 * Square handles on a selected line's bend points. While one is dragged, a dashed preview runs
 * from the line's ends through the bend points (the engine draws the real route on release).
 */
function drawHandles(
  ctx: CanvasRenderingContext2D,
  l: LayoutLink,
  drag: { index: number; at: Pt } | undefined,
  zoom: number
): void {
  const via = (l.via ?? []).map((v, i): [number, number] => (drag && i === drag.index ? [drag.at.x, drag.at.y] : v))
  if (drag) {
    const n = l.path.length
    const pts = [l.path[0], l.path[1], ...via.flat(), l.path[n - 2], l.path[n - 1]]
    ctx.strokeStyle = STYLE.handle.stroke
    ctx.lineWidth = 1.5 / zoom
    ctx.setLineDash([6 / zoom, 4 / zoom])
    polyline(ctx, pts)
    ctx.stroke()
    ctx.setLineDash([])
  }
  const s = 10 / Math.max(zoom, 0.5)
  for (const [x, y] of via) {
    ctx.fillStyle = STYLE.handle.fill
    ctx.strokeStyle = STYLE.handle.stroke
    ctx.lineWidth = 2 / zoom
    ctx.fillRect(x - s / 2, y - s / 2, s, s)
    ctx.strokeRect(x - s / 2, y - s / 2, s, s)
  }
}

/** A small label box near the cursor, drawn at screen size whatever the zoom. */
function drawLabel(ctx: CanvasRenderingContext2D, text: string, at: Pt, zoom: number): void {
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.scale(1 / zoom, 1 / zoom)
  ctx.font = FONT_MONO
  const w = ctx.measureText(text).width + 12
  ctx.fillStyle = STYLE.label.bg
  ctx.strokeStyle = STYLE.label.border
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(14, 10, w, 20, 4)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = STYLE.label.text
  ctx.fillText(text, 20, 24)
  ctx.restore()
}
