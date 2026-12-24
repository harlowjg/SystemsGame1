// The one place that decides how things look: colours, widths, band patterns,
// fonts. A later skeuomorphic pass replaces this module, not the drawing code.
import { fixed } from '../panels/format'
import type { Catalog, Category, Frame, Layout, LayoutLink, LinkKind, MState, NodeFrame, PortRef } from '../protocol'
import { kindOf } from './geometry'

export const FONT_MONO = '11px ui-monospace, Consolas, monospace'
export const FONT_MONO_SMALL = '10px ui-monospace, Consolas, monospace'

type Band = { color: string; count: number }

export const STYLE = {
  bg: '#14151f',
  grid: '#1d2030',
  gridMinor: '#181a28',
  /** Wire drag: rings on ports that would take the wire, a veil over the rest. */
  hint: { ok: '#7dffb0', dim: 'rgba(20, 21, 31, 0.7)' },
  /** Bend-point handles on a selected line. */
  handle: { fill: '#f1eee3', stroke: '#1d1d1b' },
  /** Set-aside lines: a dashed red overlay, and a dark plug at each free end. */
  loose: { color: '#ff5a47', dash: [8, 6], width: 2, plug: '#1d1d1b' },
  node: { fill: '#23263a', border: '#4b5563', selected: '#ffffff', title: '#e5e7eb', text: '#cbd5e1', venting: '#fbbf24' },
  /** Machine states. Validated (dataviz validate_palette, dark, surface #1b1d2b) in the
   *  stack order STATE_ORDER; "off" is a neutral grey outside the categorical set. */
  /** Breaker lamp: closed (passing power) or open. */
  lamp: { closed: '#3fbf6f', open: '#eb6263' },
  state: {
    broken: '#eb6263',
    running: '#338ced',
    starved: '#e76624',
    blocked: '#00a888',
    'low-power': '#d28e05',
    held: '#e24d8b',
    off: '#6b7280'
  } as Record<MState, string>,
  /** Chart series, in fixed order (validated on the panel surface). */
  series: ['#338ced', '#e76624'],
  chart: { surface: '#1b1d2b', grid: '#303030', axis: '#474747', ink: '#efefef', ink2: '#9c9c9c' },
  ctlText: '#0f172a',
  item: { plate: '#cbd5e1', frame: '#43a047', other: '#e5e7eb', outline: '#111827' } as Record<string, string>,
  selectedLink: '#ffffff55',
  cable: {
    base: '#facc15',
    outline: '#3b3410',
    highlight: '#ffffff66',
    width: 5,
    bands: {
      48: { color: '#dc2626', count: 1 },
      24: { color: '#16a34a', count: 2 },
      12: { color: '#2563eb', count: 3 }
    } as Record<number, Band>
  },
  pipe: {
    width: 5,
    outline: '#0f172a',
    material: { hematite: '#b45309', Fe: '#94a3b8', O: '#a5f3fc' } as Record<string, string>,
    fallback: '#3b82f6',
    label: '#93c5fd'
  },
  belt: { color: '#9ca3af', width: 8, glow: '#f97316' },
  data: { color: '#a78bfa', width: 2, dash: [5, 4] },
  port: {
    fill: { cable: '#facc15', pipe: '#3b82f6', belt: '#9ca3af', data: '#a78bfa' } as Record<LinkKind, string>,
    outline: '#0f172a',
    r: 5,
    ring: 2
  },
  label: { bg: '#0f172aee', text: '#e5e7eb', border: '#475569' }
}

/** Stack order of machine states in utilisation bars (adjacent pairs validated). */
export const STATE_ORDER: MState[] = ['broken', 'running', 'starved', 'blocked', 'low-power', 'held', 'off']

/** The band stripes for a voltage: `count` 4 px stripes 3 px apart, then a 24 px gap. */
export function bandDash(volts: number | undefined): { color: string; dash: number[] } | undefined {
  const b = volts === undefined ? undefined : STYLE.cable.bands[volts]
  if (!b) return undefined
  const dash: number[] = []
  for (let i = 0; i < b.count; i++) dash.push(4, i < b.count - 1 ? 3 : 24)
  return { color: b.color, dash }
}

function portVolts(ref: PortRef, layout: Layout, catalog: Catalog): number | undefined {
  const node = layout.nodes.find((n) => n.id === ref.node)
  const def = node && kindOf(catalog, node.kind)
  return def?.ports.find((p) => p.id === ref.port)?.volts
}

/** A cable's voltage, from its ports (both ends match: the engine refuses otherwise). */
export function cableVolts(link: LayoutLink, layout: Layout, catalog: Catalog): number | undefined {
  return portVolts(link.from, layout, catalog) ?? portVolts(link.to, layout, catalog)
}

/**
 * The hover label for a connection. A cable shows the current the engine reports
 * for its load end (the `to` part, or the `from` part when the `to` end draws none,
 * such as a bus bar).
 */
export function linkLabel(link: LayoutLink, frame: Frame | undefined, layout: Layout, catalog: Catalog): string {
  switch (link.kind) {
    case 'cable': {
      const v = cableVolts(link, layout, catalog)
      if (v === undefined) return 'Cable'
      const node = (id: string) => frame?.nodes.find((n) => n.id === id)
      // The load end's current; a converter's input side is `a_in` (its `a` is the output side).
      const to = node(link.to.node)
      const a = (to?.a_in ?? to?.a ?? 0) || (node(link.from.node)?.a ?? 0)
      return a ? `${v} V cable · ${fixed(a, 'A')}` : `${v} V cable`
    }
    case 'pipe': {
      const p = frame?.pipes.find((q) => q.id === link.id)
      return p && p.element ? `Pipe · ${p.element} · ${fixed(p.rate, 'kg/min')}` : 'Pipe'
    }
    case 'belt': {
      const b = frame?.belts.find((q) => q.id === link.id)
      return b ? `Belt · ${fixed(b.items.length, 'items')}` : 'Belt'
    }
    default:
      return 'Data'
  }
}

const INK_DARK = '#1d1d1b'
const INK_LIGHT = '#f1eee3'
/** Body colour per category (the concept art's panel enamels). */
const CATEGORY_FILL: Record<Category, string> = {
  power: '#b8963a',
  ore: '#8f4532',
  manufacturing: '#48698c',
  storage: '#4a7262',
  logistics: '#5b616b',
  control: '#665a8c',
  test: '#a3a8b0'
}
/** Kinds with their own shade within a category. */
const KIND_FILL: Record<string, string> = {
  solar: '#d3b551',
  wind: '#d3b551',
  battery: '#cf9b3f',
  smelter: '#7d5236',
  assembler: '#3f6188'
}
const DARK_INK: Set<Category> = new Set(['power', 'test'])

/** A machine body's fill and the ink for text drawn on it. */
export function bodyColours(kind: string, category: Category | undefined): { fill: string; ink: string } {
  const cat = category ?? 'logistics'
  return { fill: KIND_FILL[kind] ?? CATEGORY_FILL[cat], ink: DARK_INK.has(cat) ? INK_DARK : INK_LIGHT }
}

/** Parts-menu groups, in order. */
export const GROUPS: { category: Category; title: string }[] = [
  { category: 'power', title: 'Power' },
  { category: 'ore', title: 'Ore and smelting' },
  { category: 'manufacturing', title: 'Manufacturing' },
  { category: 'storage', title: 'Storage' },
  { category: 'logistics', title: 'Logistics' },
  { category: 'control', title: 'Control' },
  { category: 'test', title: 'Test' }
]

/** Swatch colour for a group heading. */
export function groupColour(c: Category): string {
  return CATEGORY_FILL[c]
}

/** The status lamp on a part's body: machine state, or a breaker's closed/open; none for the rest. */
export function lampColour(kind: string, nf: NodeFrame | undefined): string | undefined {
  if (nf?.state) return STYLE.state[nf.state]
  if (kind.startsWith('breaker-') && nf) return (nf.readouts.state ?? 0) >= 0.5 ? STYLE.lamp.closed : STYLE.lamp.open
  return undefined
}
