import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { activePorts, canAccept, hitFreeEnd, hitLink, hitLoose, hitNode, hitPort, kindOf, portLabel, portPos, type PortHit } from '../src/renderer/src/canvas/geometry'
import type { Catalog, KindDef, Layout, PortDef } from '../src/renderer/src/protocol'
import { catalog, layout } from './fixtures/world'

const cases = JSON.parse(readFileSync(join(__dirname, '../../fixtures/ports.json'), 'utf-8')) as {
  kind: string
  x: number
  y: number
  port: string
  expect: [number, number]
}[]

describe('geometry', () => {
  it('port_positions_match_core', () => {
    for (const c of cases) {
      const def = catalog.kinds.find((k) => k.kind === c.kind)!
      expect(portPos(def, { x: c.x, y: c.y }, c.port)).toEqual({ x: c.expect[0], y: c.expect[1] })
    }
  })

  it('hits_node_port_and_link', () => {
    expect(hitNode(layout, catalog, { x: 150, y: 60 })).toBe('n1')
    expect(hitNode(layout, catalog, { x: 5, y: 5 })).toBeNull()
    expect(hitPort(layout, catalog, { x: 231, y: 96 })).toMatchObject({ node: 'n1', port: 'out' })
    expect(hitLink(layout, { x: 300, y: 112 })).toBe('l1')
    expect(hitLink(layout, { x: 300, y: 200 })).toBeNull()
  })
})

describe('wiring hints', () => {
  const port = (id: string, dir: 'in' | 'out', kind: PortDef['kind'], extra: Partial<PortDef> = {}): PortDef => ({ id, side: dir === 'in' ? 'left' : 'right', dir, kind, accepts: [], ...extra })
  const cat: Catalog = {
    ...catalog,
    kinds: [
      ...catalog.kinds,
      { kind: 'bus-48', name: 'Bus', w: 60, h: 160, knobs: [], readouts: [], params: {}, ports: [port('out1', 'out', 'cable', { volts: 48 })] },
      { kind: 'tank-o', name: 'O tank', w: 100, h: 80, knobs: [], readouts: [], params: {}, ports: [port('out', 'out', 'pipe', { accepts: ['O'] })] }
    ]
  }
  const lay: Layout = {
    ...layout,
    nodes: [...layout.nodes, { id: 'b', kind: 'bus-48', x: 0, y: 300 }, { id: 's', kind: 'solar', x: 0, y: 500 }, { id: 't', kind: 'tank-o', x: 0, y: 700 }],
    links: [
      ...layout.links,
      { id: 'l2', kind: 'data', from: { node: 'n1', port: 'd' }, to: { node: 'n2', port: 'run' }, path: [], length: 0 }
    ]
  }
  const h = (node: string, p: string): PortHit => {
    const n = lay.nodes.find((q) => q.id === node)!
    const def = kindOf(cat, n.kind)!
    return { node, port: p, def: def.ports.find((q) => q.id === p)!, at: { x: 0, y: 0 } }
  }
  const ok = (a: PortHit, b: PortHit): boolean => canAccept(a, b, lay)

  it('can_accept_matches_rules', () => {
    expect(ok(h('b', 'out1'), h('n1', 'pin'))).toBe(true)
    expect(ok(h('n1', 'pin'), h('b', 'out1'))).toBe(true) // dragged from the input end
    expect(ok(h('s', 'pout'), h('n1', 'pin'))).toBe(false) // 12 V into 48 V
    expect(ok(h('b', 'out1'), h('n1', 'in'))).toBe(false) // cable into a pipe
    expect(ok(h('t', 'out'), h('n1', 'in'))).toBe(false) // O into an Fe pipe
    expect(ok(h('n1', 'out'), h('n2', 'out'))).toBe(false) // out to out
    expect(ok(h('n1', 'pin'), h('n1', 'pin'))).toBe(false) // same port
    expect(ok(h('n1', 'out'), h('n2', 'in'))).toBe(false) // both already linked by l1
    expect(ok(h('n1', 'd'), h('n1', 'run'))).toBe(true) // a data output fans out
    expect(ok(h('n1', 'd'), h('n2', 'run'))).toBe(false) // but an input takes one
  })

  it('port_label_text', () => {
    expect(portLabel(h('n1', 'pin').def)).toBe('pin · 48 V cable in')
    expect(portLabel(h('n1', 'in').def)).toBe('in · Fe pipe in')
    expect(portLabel(h('n1', 'out').def)).toBe('out · plate belt out')
    expect(portLabel(h('n1', 'd').def)).toBe('d · data out')
  })
})

describe('set-aside lines', () => {
  const loose: Layout = {
    ...layout,
    loose: [{ id: 'l9', kind: 'belt', from: { port: { node: 'n2', port: 'out' } }, to: { at: [700, 300] }, path: [530, 95, 550, 95, 550, 300, 700, 300] }]
  }
  it('hitFreeEnd_finds_free_ends_only', () => {
    expect(hitFreeEnd(loose, { x: 705, y: 300 })).toEqual({ link: 'l9', end: 'to' })
    expect(hitFreeEnd(loose, { x: 530, y: 95 })).toBeNull()
    expect(hitFreeEnd(loose, { x: 720, y: 300 })).toBeNull()
  })
  it('hitLoose_finds_the_line_body', () => {
    expect(hitLoose(loose, { x: 552, y: 200 })).toBe('l9')
    expect(hitLoose(loose, { x: 600, y: 200 })).toBeNull()
  })
})

describe('bus taps', () => {
  const tap = (dir: 'in' | 'out', k: number) => ({ id: `${dir}${k}`, side: dir === 'in' ? 'left' : 'right', dir, kind: 'cable', volts: 48, accepts: [] }) as PortDef
  const bus: KindDef = {
    kind: 'bus-48', name: 'Bus bar 48 V', w: 60, h: 160, knobs: [], readouts: [], params: {},
    ports: [...Array.from({ length: 12 }, (_, i) => tap('in', i + 1)), ...Array.from({ length: 12 }, (_, i) => tap('out', i + 1))]
  }
  it('portPos_spreads_active_taps_over_node_height', () => {
    const node = { id: 'n7', kind: 'bus-48', x: 0, y: 0, h: 200, taps: { inputs: 8, outputs: 6 } }
    expect(portPos(bus, node, 'in1')).toEqual({ x: 0, y: 200 / 9 })
    expect(portPos(bus, node, 'in8')).toEqual({ x: 0, y: (200 * 8) / 9 })
    expect(portPos(bus, node, 'out6')).toEqual({ x: 60, y: (200 * 6) / 7 })
    expect(activePorts(bus, node).map((p) => p.id)).toContain('in8')
    expect(activePorts(bus, node).map((p) => p.id)).not.toContain('in9')
  })
  it('bus_without_taps_uses_defaults', () => {
    const node = { id: 'n7', kind: 'bus-48', x: 0, y: 0 }
    expect(activePorts(bus, node).length).toBe(10)
    expect(portPos(bus, node, 'in4')).toEqual({ x: 0, y: 128 })
  })
  it('hit_tests_use_node_height', () => {
    const lay: Layout = { type: 'layout', seq: 1, nodes: [{ id: 'n7', kind: 'bus-48', x: 0, y: 0, h: 280, taps: { inputs: 12, outputs: 6 } }], links: [] }
    const cat: Catalog = { type: 'catalog', kinds: [bus], modules: [] }
    expect(hitNode(lay, cat, { x: 30, y: 270 })).toBe('n7')
    expect(hitPort(lay, cat, { x: 0, y: (280 * 12) / 13 })).toMatchObject({ port: 'in12' })
    expect(hitPort(lay, cat, { x: 60, y: (280 * 7) / 7 - 1 })).toBeNull()
  })
})
