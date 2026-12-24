// Draws the factory from layout + frame. Every number drawn comes from the engine.
import type { BeltFrame, Catalog, Frame, KindDef, Layout, LayoutLink, LinkKind, MState, NodeFrame } from '../protocol'
import { kindOf, pointAlong, portPos, type Pt } from './geometry'
import type { UiState } from './interact'

export const WIRE: Record<LinkKind, string> = { cable: '#facc15', pipe: '#3b82f6', belt: '#9ca3af', data: '#a78bfa' }
export const STATE: Record<MState, string> = {
  running: '#4ade80',
  starved: '#facc15',
  blocked: '#f97316',
  'low-power': '#fb7185',
  off: '#6b7280',
  held: '#60a5fa',
  broken: '#ef4444'
}
const ITEM: Record<string, string> = { plate: '#cbd5e1', frame: '#43a047' }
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

function fmt(v: number): string {
  const a = Math.abs(v)
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2)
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

function drawLink(ctx: CanvasRenderingContext2D, l: LayoutLink, d: DrawInput, selected: boolean): void {
  const f = d.frame
  ctx.save()
  ctx.lineJoin = 'round'
  if (selected) {
    ctx.strokeStyle = '#ffffff55'
    ctx.lineWidth = 12
    polyline(ctx, l.path)
    ctx.stroke()
  }
  ctx.strokeStyle = WIRE[l.kind]
  ctx.lineWidth = l.kind === 'belt' ? 8 : l.kind === 'pipe' ? 4 : 2
  if (l.kind === 'data') ctx.setLineDash([5, 4])
  polyline(ctx, l.path)
  ctx.stroke()
  ctx.setLineDash([])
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
          ctx.strokeStyle = '#f97316'
          ctx.shadowColor = '#f97316'
          ctx.shadowBlur = 12
          ctx.lineWidth = 10
          polyline(ctx, pts)
          ctx.stroke()
          ctx.shadowBlur = 0
        }
      }
      b.items.forEach(([, ty], i) => {
        const p = pointAlong(l.path, pos[i])
        ctx.fillStyle = ITEM[ty] ?? '#e5e7eb'
        ctx.fillRect(p.x - 7, p.y - 7, 14, 14)
        ctx.strokeStyle = '#111827'
        ctx.lineWidth = 1
        ctx.strokeRect(p.x - 7, p.y - 7, 14, 14)
      })
    }
  }
  if (l.kind === 'pipe' && f) {
    const pf = f.pipes.find((x) => x.id === l.id)
    if (pf && pf.rate > 0) {
      const mid = pointAlong(l.path, l.length / 2)
      ctx.fillStyle = '#93c5fd'
      ctx.font = '11px system-ui'
      ctx.fillText(`${fmt(pf.rate)} kg/min ${pf.element}`, mid.x + 6, mid.y - 6)
    }
  }
  ctx.restore()
}

function drawNode(ctx: CanvasRenderingContext2D, def: KindDef, x: number, y: number, nf: NodeFrame | undefined, selected: boolean, module: boolean): void {
  ctx.save()
  const border = nf?.state ? STATE[nf.state] : '#4b5563'
  ctx.fillStyle = '#23263a'
  ctx.strokeStyle = selected ? '#ffffff' : border
  ctx.lineWidth = selected ? 3 : 2
  ctx.beginPath()
  ctx.roundRect(x, y, def.w, def.h, 6)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#e5e7eb'
  ctx.font = 'bold 12px system-ui'
  ctx.fillText(def.name, x + 8, y + 18, def.w - 16)
  ctx.font = '11px system-ui'
  let line = y + 34
  if (nf?.state) {
    ctx.fillStyle = border
    ctx.fillText(nf.state.toUpperCase(), x + 8, line)
    line += 14
  }
  if (nf) {
    ctx.fillStyle = '#cbd5e1'
    for (const r of def.readouts) {
      if (r.id === 'state' || line > y + def.h - 8) continue
      const v = nf.readouts[r.id]
      if (v === undefined) continue
      ctx.fillText(`${r.label}: ${fmt(v)} ${r.unit}`, x + 8, line, def.w - 16)
      line += 13
    }
    const showsAmps = def.readouts.some((r) => r.id === 'a')
    if (!showsAmps && nf.a > 0 && line <= y + def.h - 8 && def.ports.some((p) => p.kind === 'cable' && p.dir === 'in')) {
      ctx.fillText(`${fmt(nf.a)} A`, x + 8, line)
    }
    if (nf.venting) {
      ctx.fillStyle = '#fbbf24'
      ctx.fillText('venting', x + def.w - 52, y + def.h - 6)
    }
  }
  if (module) {
    const tw = 44
    ctx.fillStyle = nf?.ctl ? STATE[nf.ctl.status] : '#60a5fa'
    ctx.fillRect(x + def.w - tw - 6, y - 10, tw, 12)
    ctx.fillStyle = '#0f172a'
    ctx.font = 'bold 9px system-ui'
    ctx.fillText(nf?.ctl?.pull ? 'CTL ■' : 'CTL', x + def.w - tw, y - 1)
  }
  for (const p of def.ports) {
    const at = portPos(def, { x, y }, p.id)
    ctx.fillStyle = WIRE[p.kind]
    ctx.beginPath()
    ctx.arc(at.x, at.y, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = 1
    ctx.stroke()
  }
  ctx.restore()
}

export function draw(ctx: CanvasRenderingContext2D, d: DrawInput): void {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#14151f'
  ctx.fillRect(0, 0, width, height)
  const cam = d.ui.camera
  const dpr = window.devicePixelRatio || 1
  ctx.setTransform(cam.zoom * dpr, 0, 0, cam.zoom * dpr, cam.x * dpr, cam.y * dpr)
  // Faint grid.
  ctx.strokeStyle = '#1d2030'
  ctx.lineWidth = 1
  const g = 40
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
  for (const l of d.layout.links) drawLink(ctx, l, d, d.ui.selection.link === l.id)
  const drag = d.ui.drag
  for (const n of d.layout.nodes) {
    const def = kindOf(d.catalog, n.kind)
    if (!def) continue
    const at: Pt = drag.kind === 'node' && drag.node === n.id ? drag.at : n
    const nf = d.frame?.nodes.find((q) => q.id === n.id)
    drawNode(ctx, def, at.x, at.y, nf, d.ui.selection.node === n.id, !!n.module)
  }
  if (drag.kind === 'wire') {
    ctx.strokeStyle = WIRE[drag.from.def.kind]
    ctx.lineWidth = 2
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(drag.from.at.x, drag.from.at.y)
    ctx.lineTo(drag.at.x, drag.at.y)
    ctx.stroke()
    ctx.setLineDash([])
  }
}
