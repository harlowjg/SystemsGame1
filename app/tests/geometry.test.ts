import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hitLink, hitNode, hitPort, portPos } from '../src/renderer/src/canvas/geometry'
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
