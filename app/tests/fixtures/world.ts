// A tiny catalog and layout for canvas tests: a press at (100,50) belted to an assembler at (400,50).
import type { Catalog, Layout } from '../../src/renderer/src/protocol'

const knobs = [{ id: 'power', label: 'Power', min: 0, max: 1, step: 1, default: 1 }]
export const catalog: Catalog = {
  type: 'catalog',
  modules: [{ id: 'line-controller', name: 'Line controller', knobs: [] }],
  kinds: [
    {
      kind: 'press', name: 'Plate press', w: 130, h: 90, knobs, readouts: [], params: { watts: 150 },
      ports: [
        { id: 'pin', side: 'left', dir: 'in', kind: 'cable', volts: 48, accepts: [] },
        { id: 'in', side: 'left', dir: 'in', kind: 'pipe', accepts: ['Fe'] },
        { id: 'out', side: 'right', dir: 'out', kind: 'belt', accepts: ['plate'] },
        { id: 'run', side: 'top', dir: 'in', kind: 'data', accepts: [] },
        { id: 'd', side: 'bottom', dir: 'out', kind: 'data', accepts: [] }
      ]
    },
    {
      kind: 'assembler', name: 'Assembler', w: 130, h: 90, knobs, readouts: [], params: { watts: 150 },
      ports: [
        { id: 'pin', side: 'left', dir: 'in', kind: 'cable', volts: 48, accepts: [] },
        { id: 'in', side: 'left', dir: 'in', kind: 'belt', accepts: ['plate'] },
        { id: 'out', side: 'right', dir: 'out', kind: 'belt', accepts: ['frame'] },
        { id: 'run', side: 'top', dir: 'in', kind: 'data', accepts: [] },
        { id: 'd', side: 'bottom', dir: 'out', kind: 'data', accepts: [] }
      ]
    },
    {
      kind: 'solar', name: 'Solar panel', w: 120, h: 80, knobs: [], readouts: [], params: { peak_w: 96 },
      ports: [{ id: 'pout', side: 'right', dir: 'out', kind: 'cable', volts: 12, accepts: [] }]
    }
  ]
}

export const layout: Layout = {
  type: 'layout',
  seq: 1,
  nodes: [
    { id: 'n1', kind: 'press', x: 100, y: 50 },
    { id: 'n2', kind: 'assembler', x: 400, y: 50 }
  ],
  links: [
    {
      id: 'l1', kind: 'belt', from: { node: 'n1', port: 'out' }, to: { node: 'n2', port: 'in' },
      path: [230, 95, 250, 95, 250, 110, 380, 110, 400, 110], length: 170
    }
  ]
}
