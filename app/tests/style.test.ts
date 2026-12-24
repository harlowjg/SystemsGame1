import { describe, expect, it } from 'vitest'
import { bandDash, bodyColours, cableVolts, lampColour, linkLabel, STYLE } from '../src/renderer/src/canvas/style'
import type { Catalog, Frame, Layout, LayoutLink } from '../src/renderer/src/protocol'

const cable = (id: string, volts?: number) => ({ id, side: 'right' as const, dir: 'out' as const, kind: 'cable' as const, volts, accepts: [] })
const catalog: Catalog = {
  type: 'catalog',
  modules: [],
  kinds: [
    { kind: 'bus-48', name: 'Bus bar 48 V', w: 60, h: 160, knobs: [], readouts: [], params: {}, ports: [cable('out1', 48)] },
    { kind: 'press', name: 'Plate press', w: 130, h: 90, knobs: [], readouts: [], params: {}, ports: [{ ...cable('pin', 48), side: 'left', dir: 'in' }, { id: 'in', side: 'left', dir: 'in', kind: 'pipe', accepts: ['Fe'] }] },
    { kind: 'tank-fe', name: 'Fe tank', w: 100, h: 80, knobs: [], readouts: [], params: {}, ports: [{ id: 'out', side: 'right', dir: 'out', kind: 'pipe', accepts: ['Fe'] }] },
    { kind: 'odd', name: 'Odd', w: 60, h: 60, knobs: [], readouts: [], params: {}, ports: [cable('x'), { ...cable('y'), dir: 'in', side: 'left' }] }
  ]
}
const link = (id: string, kind: LayoutLink['kind'], from: [string, string], to: [string, string]): LayoutLink => ({
  id, kind, from: { node: from[0], port: from[1] }, to: { node: to[0], port: to[1] }, path: [0, 0, 10, 0], length: 10
})
const layout: Layout = {
  type: 'layout',
  seq: 1,
  nodes: [
    { id: 'n1', kind: 'bus-48', x: 0, y: 0 },
    { id: 'n2', kind: 'press', x: 200, y: 0 },
    { id: 'n3', kind: 'tank-fe', x: 0, y: 200 },
    { id: 'n4', kind: 'odd', x: 0, y: 400 },
    { id: 'n5', kind: 'odd', x: 200, y: 400 }
  ],
  links: [
    link('l1', 'cable', ['n1', 'out1'], ['n2', 'pin']),
    link('l2', 'pipe', ['n3', 'out'], ['n2', 'in']),
    link('l3', 'belt', ['n2', 'out'], ['n1', 'x']),
    link('l4', 'data', ['n2', 'd'], ['n1', 'r']),
    link('l5', 'cable', ['n4', 'x'], ['n5', 'y'])
  ]
}
const frame = {
  type: 'frame', seq: 1, t: 0, day: 1, clock: '06:00', speed: 1, sun: 0, wind: 0, sun_pct: 0, wind_pct: 0, nets: [],
  nodes: [
    { id: 'n1', w: 0, a: 0, buf_in: 0, buf_out: 0, readouts: {} },
    { id: 'n2', w: 198, a: 4.123, buf_in: 0, buf_out: 0, readouts: {} }
  ],
  belts: [{ id: 'l3', items: [[30, 'plate'], [6, 'plate'], [0, 'plate']], blocked: false }],
  pipes: [{ id: 'l2', rate: 9.94, element: 'Fe' }],
  goals: []
} as unknown as Frame

describe('cable style', () => {
  it('band patterns', () => {
    expect(bandDash(48)).toEqual({ color: STYLE.cable.bands[48].color, dash: [4, 24] })
    expect(bandDash(24)).toEqual({ color: STYLE.cable.bands[24].color, dash: [4, 3, 4, 24] })
    expect(bandDash(12)).toEqual({ color: STYLE.cable.bands[12].color, dash: [4, 3, 4, 3, 4, 24] })
    expect(STYLE.cable.bands[48].color).toBe('#dc2626')
    expect(STYLE.cable.bands[24].color).toBe('#16a34a')
    expect(STYLE.cable.bands[12].color).toBe('#2563eb')
    expect(STYLE.cable.base).toBe('#facc15')
  })
  it('unknown volts', () => {
    expect(bandDash(undefined)).toBeUndefined()
    expect(bandDash(36)).toBeUndefined()
    expect(cableVolts(layout.links[4], layout, catalog)).toBeUndefined()
    expect(linkLabel(layout.links[4], frame, layout, catalog)).toBe('Cable')
  })
  it('cableVolts reads the port volts', () => {
    expect(cableVolts(layout.links[0], layout, catalog)).toBe(48)
  })
})

describe('link labels', () => {
  it('labels', () => {
    expect(linkLabel(layout.links[0], frame, layout, catalog)).toBe('48 V cable · 4.12 A')
    expect(linkLabel(layout.links[1], frame, layout, catalog)).toBe('Pipe · Fe · 9.9 kg/min')
    expect(linkLabel(layout.links[2], frame, layout, catalog)).toBe('Belt · 3 items')
    expect(linkLabel(layout.links[3], frame, layout, catalog)).toBe('Data')
  })
  it('no frame yet', () => {
    expect(linkLabel(layout.links[0], undefined, layout, catalog)).toBe('48 V cable')
    expect(linkLabel(layout.links[1], undefined, layout, catalog)).toBe('Pipe')
  })
})

describe('converter cable label', () => {
  // A converter's `a` is its output side; the cable into it carries the input-side `a_in`.
  const conv = (id: string, v: number, dir: 'in' | 'out', side: 'left' | 'right') => ({ ...cable(id, v), dir, side })
  const cat: Catalog = {
    ...catalog,
    kinds: [
      ...catalog.kinds,
      { kind: 'bus-12', name: 'Bus bar 12 V', w: 60, h: 160, knobs: [], readouts: [], params: {}, ports: [cable('out1', 12)] },
      { kind: 'conv-12-48', name: 'Converter', w: 120, h: 80, knobs: [], readouts: [], params: {}, ports: [conv('pin', 12, 'in', 'left'), conv('pout', 48, 'out', 'right')] }
    ]
  }
  const lay: Layout = {
    type: 'layout', seq: 1,
    nodes: [{ id: 'b', kind: 'bus-12', x: 0, y: 0 }, { id: 'c', kind: 'conv-12-48', x: 100, y: 0 }, { id: 'p', kind: 'press', x: 300, y: 0 }],
    links: [link('in', 'cable', ['b', 'out1'], ['c', 'pin']), link('out', 'cable', ['c', 'pout'], ['p', 'pin'])]
  }
  const fr = {
    ...frame,
    nodes: [
      { id: 'b', w: 0, a: 0, buf_in: 0, buf_out: 0, readouts: {} },
      { id: 'c', w: 300, a: 6.25, a_in: 26.04, buf_in: 0, buf_out: 0, readouts: {} },
      { id: 'p', w: 0, a: 0, buf_in: 0, buf_out: 0, readouts: {} }
    ]
  } as unknown as Frame
  it('input_cable_uses_a_in', () => {
    expect(linkLabel(lay.links[0], fr, lay, cat)).toBe('12 V cable · 26.04 A')
  })
  it('output_cable_uses_a', () => {
    expect(linkLabel(lay.links[1], fr, lay, cat)).toBe('48 V cable · 6.25 A')
  })
})

describe('bodyColours', () => {
  it('body_colours_by_kind_and_category', () => {
    expect(bodyColours('smelter', 'ore')).toEqual({ fill: '#7d5236', ink: '#f1eee3' })
    expect(bodyColours('bus-48', 'power')).toEqual({ fill: '#b8963a', ink: '#1d1d1b' })
    expect(bodyColours('solar', 'power').fill).toBe('#d3b551')
    expect(bodyColours('new-thing', 'storage').fill).toBe('#4a7262')
  })
})

describe('lamps', () => {
  it('breaker_lamp_shows_closed_or_open', () => {
    const nf = (state: number) => ({ id: 'n3', w: 0, a: 0, buf_in: 0, buf_out: 0, readouts: { state } })
    expect(lampColour('breaker-48', nf(1))).toBe(STYLE.lamp.closed)
    expect(lampColour('breaker-48', nf(0))).toBe(STYLE.lamp.open)
    expect(lampColour('press', { ...nf(0), state: 'running' })).toBe(STYLE.state.running)
    expect(lampColour('tank-o', nf(0))).toBeUndefined()
  })
})
