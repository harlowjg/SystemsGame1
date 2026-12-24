// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { STYLE } from '../src/renderer/src/canvas/style'
import { fixed } from '../src/renderer/src/panels/format'
import { StatsPanel } from '../src/renderer/src/panels/StatsPanel'
import { UtilBar } from '../src/renderer/src/panels/UtilBar'
import type { History } from '../src/renderer/src/protocol'

afterEach(cleanup)

const net = (w_gen: number, w_use: number, batt_pct: number) => ({ id: 2, v_nom: 48, w_gen, w_use, batt_pct, r_pct: 100 })
const mach = (running: number) => ({ kind: 'press', share: { running, starved: 1 - running }, share_pct: { running: running * 100, starved: (1 - running) * 100 }, made: 6 })
const history: History = {
  every_s: 600,
  samples: [
    { t: 22200, day: 1, clock: '06:10', nets: [net(400, 380, 50.5)], goal: 3, goal_per_h: 18, machines: { n16: mach(0.5) } },
    { t: 22800, day: 1, clock: '06:20', nets: [net(450, 420, 52.25)], goal: 7, goal_per_h: 24, machines: { n16: mach(0.75) } },
    { t: 23400, day: 1, clock: '06:30', nets: [net(500, 410, 55)], goal: 12, goal_per_h: 30, machines: { n16: mach(1) } }
  ]
}

describe('StatsPanel', () => {
  it('empty history', () => {
    render(<StatsPanel history={{ every_s: 600, samples: [] }} />)
    expect(screen.getByText('No samples yet (one every 10 game minutes)')).toBeTruthy()
    render(<StatsPanel />)
  })

  it('charts from samples', () => {
    const { container } = render(<StatsPanel history={history} />)
    const charts = container.querySelectorAll('svg.chart')
    // power (one per net), battery, frames shipped, frames per hour: one axis each.
    expect(charts.length).toBe(4)
    expect(charts[0].querySelectorAll('polyline').length).toBe(2)
    const allowed = new Set<string>()
    for (const s of history.samples) {
      for (const n of s.nets) {
        allowed.add(fixed(n.w_gen, 'W')).add(fixed(n.w_use, 'W')).add(fixed(n.batt_pct, 'batt%'))
      }
      allowed.add(`${s.goal}`).add(fixed(s.goal_per_h, 'items'))
    }
    const shown = Array.from(container.querySelectorAll('svg.chart text.value')).map((t) => t.textContent ?? '')
    expect(shown.length).toBeGreaterThan(0)
    for (const t of shown) expect(allowed, t).toContain(t)
    expect(container.textContent).toContain('06:10')
    expect(container.textContent).toContain('06:30')
  })

  it('table view lists samples', () => {
    const { container } = render(<StatsPanel history={history} />)
    const rows = container.querySelectorAll('table.samples tbody tr')
    expect(rows.length).toBe(3)
  })
})

describe('UtilBar', () => {
  it('util bar widths', () => {
    const { container } = render(<UtilBar share={{ running: 0.5, blocked: 0.25, starved: 0.25 }} pct={{ running: 50, blocked: 25, starved: 25 }} />)
    const segs = Array.from(container.querySelectorAll('.util-seg')) as HTMLElement[]
    expect(segs.length).toBe(3)
    expect(segs.map((s) => s.style.flexGrow)).toEqual(['0.5', '0.25', '0.25'])
    expect(segs[0].title).toBe('running 50 %')
    expect(segs[0].style.background).toBeTruthy()
    expect(STYLE.state.running).toBe('#338ced')
  })
})

describe('waste', () => {
  it('waste_row_shows_ten_minutes_and_total', () => {
    const s = history.samples
    const h: History = {
      every_s: 600,
      samples: [
        { ...s[0], waste_kg: { O: 4 }, waste_window_kg: { O: 4 } },
        { ...s[1], waste_kg: { O: 10 }, waste_window_kg: { O: 6 } },
        { ...s[2], waste_kg: { O: 40, Fe: 2.25 }, waste_window_kg: { O: 30, Fe: 2.25 } }
      ]
    }
    render(<StatsPanel history={h} />)
    expect(screen.getByText('Waste, last 10 game min')).toBeTruthy()
    expect(screen.getByText('O 30.0 kg / 10 min · 40.0 kg total')).toBeTruthy()
    expect(screen.getByText('Fe 2.3 kg / 10 min · 2.3 kg total')).toBeTruthy()
  })

  it('no_waste_no_row', () => {
    render(<StatsPanel history={history} />)
    expect(screen.queryByText(/Waste/)).toBeNull()
  })
})
