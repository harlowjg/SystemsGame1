// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Hud } from '../src/renderer/src/panels/Hud'
import { NodePanel } from '../src/renderer/src/panels/NodePanel'
import { LoosePanel } from '../src/renderer/src/panels/LoosePanel'
import { Palette } from '../src/renderer/src/panels/Palette'
import { StatusBar } from '../src/renderer/src/panels/StatusBar'
import { fixed } from '../src/renderer/src/panels/format'
import { EngineError, type Frame, type KindDef, type NodeFrame } from '../src/renderer/src/protocol'

afterEach(cleanup)

const press: KindDef = {
  kind: 'press', name: 'Plate press', w: 130, h: 90, params: {},
  ports: [],
  knobs: [
    { id: 'power', label: 'Power', min: 0, max: 1, step: 1, default: 1 },
    { id: 'speed', label: 'Speed', min: 0.25, max: 1, step: 0.25, default: 1 }
  ],
  readouts: [{ id: 'buf', label: 'Fe buffer', unit: 'kg' }]
}
const nf: NodeFrame = { id: 'n1', state: 'blocked', w: 123.4, a: 999, dur: 0.5, buf_in: 0, buf_out: 0, readouts: { buf: 17.25, dur: 50 } }
const modules = [{ id: 'line-controller', name: 'Line controller', knobs: [{ id: 'hold_full', label: 'Hold when full', min: 0, max: 1, step: 1, default: 0 }] }]
const frame = { type: 'frame', seq: 1, t: 0, day: 2, clock: '13:05', speed: 1, sun: 0.9, wind: 0.3, nets: [{ id: 0, v_nom: 48, v: 46.5, w_gen: 700, w_use: 650, r: 0.8, batt_pct: 61 }], nodes: [], belts: [], pipes: [], goals: [{ id: 'frames', label: 'Ship frames to the crate', value: 12, target: 800, done: false }] } as Frame

describe('NodePanel', () => {
  it('node_panel_shows_frame_values_only', () => {
    render(<NodePanel node={{ id: 'n1', kind: 'press', x: 0, y: 0 }} def={press} frame={nf} knobs={{ power: 1, speed: 1 }} modules={modules} send={() => {}} />)
    expect(screen.getByText('123 W')).toBeTruthy()
    expect(screen.getByText('999.00 A')).toBeTruthy()
    expect(screen.getByText('17.3 kg')).toBeTruthy()
    expect(screen.getByText('50 %')).toBeTruthy()
    expect(screen.getByText('blocked')).toBeTruthy()
  })

  it('knob_change_sends_set', () => {
    const send = vi.fn()
    render(<NodePanel node={{ id: 'n1', kind: 'press', x: 0, y: 0 }} def={press} frame={nf} knobs={{ power: 1, speed: 1 }} modules={modules} send={send} />)
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '0.5' } })
    expect(send).toHaveBeenCalledWith({ cmd: 'set', node: 'n1', knob: 'speed', value: 0.5 })
    fireEvent.click(screen.getByLabelText('Power'))
    expect(send).toHaveBeenCalledWith({ cmd: 'set', node: 'n1', knob: 'power', value: 0 })
  })

  it('controller_knob_sends_module_set', () => {
    const send = vi.fn()
    render(<NodePanel node={{ id: 'n1', kind: 'press', x: 0, y: 0, module: 'line-controller' }} def={press} frame={{ ...nf, ctl: { status: 'held', pull: false } }} knobs={{ power: 1, speed: 1 }} modules={modules} send={send} />)
    fireEvent.click(screen.getByLabelText('Hold when full'))
    expect(send).toHaveBeenCalledWith({ cmd: 'set', node: 'n1', knob: 'hold_full', value: 1, module: true })
    fireEvent.click(screen.getByText('Repair'))
    expect(send).toHaveBeenCalledWith({ cmd: 'repair', node: 'n1' })
  })
})

describe('Hud', () => {
  const noop = () => {}
  it('speed_button_sends_speed', () => {
    const send = vi.fn()
    render(<Hud frame={frame} send={send} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} />)
    fireEvent.click(screen.getByText('5×'))
    expect(send).toHaveBeenCalledWith({ cmd: 'speed', value: 5 })
    expect(screen.getByText('Day 2 · 13:05')).toBeTruthy()
    expect(screen.getByText('12 / 800')).toBeTruthy()
  })

  it('engine_stopped_banner_on_exit', () => {
    const onRestart = vi.fn()
    render(<Hud send={noop} stopped={{ code: 101, stderrTail: ['panicked at power.rs'], exe: 'x' }} onRestart={onRestart} onSave={noop} onLoad={noop} onFit={noop} />)
    expect(screen.getByText(/Engine stopped/)).toBeTruthy()
    fireEvent.click(screen.getByText('Restart'))
    expect(onRestart).toHaveBeenCalled()
  })
})

describe('fixed', () => {
  it('fixed decimals and width', () => {
    expect(fixed(207.95, 'W', 6)).toBe('   208 W')
    expect(fixed(10.98, 'V')).toBe('10.98 V')
    expect(fixed(39.16, 'batt%')).toBe('39.2 %')
    expect(fixed(NaN, 'W', 6)).toBe('     — W')
    expect(fixed(null, '%', 3)).toBe('  — %')
    expect(fixed(undefined, 'kg/min', 5)).toBe('    — kg/min')
  })
})

describe('StatusBar', () => {
  const fa = { ...frame, sun_pct: 54.15, wind_pct: 5.39, nets: [{ id: 0, v_nom: 12, v: 10.98, w_gen: 207.95, w_use: 207.95, r: 0.4313, r_pct: 43.13, batt_pct: null }, { id: 2, v_nom: 48, v: 48, w_gen: 462.41, w_use: 458, r: 1, r_pct: 100, batt_pct: 39.16 }] } as Frame
  const fb = { ...frame, sun_pct: 100, wind_pct: 0, nets: [{ id: 0, v_nom: 12, v: 9.5, w_gen: 9.5, w_use: 9.5, r: 0.05, r_pct: 5, batt_pct: null }, { id: 2, v_nom: 48, v: 48, w_gen: 1462.4, w_use: 1458, r: 1, r_pct: 100, batt_pct: 9 }] } as Frame
  const fields = (c: HTMLElement) => Array.from(c.querySelectorAll('.status .field')).map((e) => e.textContent ?? '')
  it('status bar is steady', () => {
    const { container, rerender } = render(<StatusBar frame={fa} />)
    const a = fields(container)
    expect(a.length).toBe(4) // sun, wind, two nets
    expect(a.join('|')).toContain('10.98 V')
    expect(a.join('|')).toContain('39.2 %')
    rerender(<StatusBar frame={fb} />)
    const b = fields(container)
    expect(b.map((t) => t.length)).toEqual(a.map((t) => t.length))
  })
  it('no nets', () => {
    const { container } = render(<StatusBar frame={{ ...frame, sun_pct: undefined, nets: [] } as unknown as Frame} />)
    expect(container.textContent).toContain('No power networks')
    expect(container.textContent).not.toContain('NaN')
    expect(container.textContent).toContain('—')
  })
  it('no frame yet', () => {
    const { container } = render(<StatusBar />)
    expect(container.textContent).not.toContain('NaN')
  })
})

describe('Hud banner', () => {
  it('banner shows 3 lines', () => {
    const tail = ['one', 'two', 'three', 'four', 'five']
    const noop = () => {}
    const { container } = render(<Hud send={noop} stopped={{ code: 101, stderrTail: tail, exe: 'x' }} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} />)
    const text = container.querySelector('.banner')?.textContent ?? ''
    expect(text).toContain('three')
    expect(text).toContain('four')
    expect(text).toContain('five')
    expect(text).not.toContain('two')
  })
  it('top bar has no power figures', () => {
    const noop = () => {}
    const { container } = render(<Hud frame={frame} send={noop} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} />)
    expect(container.textContent).not.toContain('V net')
  })
})

describe('Hud menus', () => {
  const noop = (): void => {}
  it('new_menu_items', () => {
    const onNew = vi.fn()
    render(<Hud send={noop} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} onNew={onNew} onBalance={noop} />)
    expect(screen.queryByText('Reference line')).toBeNull()
    fireEvent.click(screen.getByText('New ▾'))
    fireEvent.click(screen.getByText('Reference line'))
    expect(onNew).toHaveBeenLastCalledWith('reference')
    expect(screen.queryByText('Reference line')).toBeNull()
    fireEvent.click(screen.getByText('New ▾'))
    fireEvent.click(screen.getByText('Slice (goal 800)'))
    expect(onNew).toHaveBeenLastCalledWith('slice')
    fireEvent.click(screen.getByText('New ▾'))
    fireEvent.click(screen.getByText('Sandbox (no goal)'))
    expect(onNew).toHaveBeenLastCalledWith('sandbox')
  })

  it('balance_menu_items', () => {
    const onBalance = vi.fn()
    render(<Hud send={noop} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} onNew={noop} onBalance={onBalance} />)
    for (const [label, action] of [
      ['Edit balance file', 'edit'],
      ['Apply balance file', 'apply'],
      ['Reset to built-in', 'reset']
    ]) {
      fireEvent.click(screen.getByText('Balance ▾'))
      fireEvent.click(screen.getByText(label))
      expect(onBalance).toHaveBeenLastCalledWith(action)
    }
  })

  it('opening_one_menu_closes_the_other', () => {
    render(<Hud send={noop} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} onNew={noop} onBalance={noop} />)
    fireEvent.click(screen.getByText('New ▾'))
    fireEvent.click(screen.getByText('Balance ▾'))
    expect(screen.queryByText('Reference line')).toBeNull()
    expect(screen.getByText('Apply balance file')).toBeTruthy()
  })
})

describe('Hud snap', () => {
  const noop = (): void => {}
  it('hud_snap_toggle', () => {
    const onSnap = vi.fn()
    const { rerender } = render(<Hud send={noop} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} snap={true} onSnap={onSnap} />)
    const b = screen.getByText('Snap')
    expect(b.className).toContain('on')
    fireEvent.click(b)
    expect(onSnap).toHaveBeenCalledTimes(1)
    rerender(<Hud send={noop} onRestart={noop} onSave={noop} onLoad={noop} onFit={noop} snap={false} onSnap={onSnap} />)
    expect(screen.getByText('Snap').className).not.toContain('on')
  })
})

describe('Palette', () => {
  it('palette_groups_by_category', () => {
    localStorage.clear()
    const k = (kind: string, name: string, category: KindDef['category'], order: number): KindDef => ({ kind, name, category, order, w: 10, h: 10, ports: [], knobs: [], readouts: [], params: {} })
    const catalog = { type: 'catalog' as const, modules: [], kinds: [k('smelter', 'Smelter', 'ore', 1), k('wind', 'Wind turbine', 'power', 2), k('solar', 'Solar panel', 'power', 0)] }
    const { container } = render(<Palette catalog={catalog} />)
    const heads = [...container.querySelectorAll('.palette-group-head')].map((e) => e.textContent)
    expect(heads).toEqual(['Power', 'Ore and smelting'])
    const items = [...container.querySelectorAll('.palette-item')].map((e) => e.textContent)
    expect(items).toEqual(['Solar panel', 'Wind turbine', 'Smelter'])
    fireEvent.click(screen.getByText('Power'))
    expect(screen.queryByText('Solar panel')).toBeNull()
    expect(JSON.parse(localStorage.getItem('sg.palette.closed') ?? '[]')).toEqual(['power'])
  })
})

describe('LoosePanel', () => {
  afterEach(cleanup)
  it('loose_panel_explains_and_disconnects', () => {
    const send = vi.fn()
    const line = { id: 'l9', kind: 'belt' as const, from: { port: { node: 'n2', port: 'out' } }, to: { at: [700, 300] as [number, number] }, path: [530, 95, 700, 95] }
    render(<LoosePanel line={line} items={3} send={send} />)
    expect(screen.getByText(/set aside/i)).toBeTruthy()
    expect(screen.getByText('3 items')).toBeTruthy()
    fireEvent.click(screen.getByText('Disconnect'))
    expect(send).toHaveBeenCalledWith({ cmd: 'disconnect', link: 'l9' })
  })
})

describe('bus taps', () => {
  afterEach(cleanup)
  const tap = (dir: 'in' | 'out', k: number) => ({ id: `${dir}${k}`, side: dir === 'in' ? 'left' : 'right', dir, kind: 'cable', volts: 48, accepts: [] }) as KindDef['ports'][number]
  const bus: KindDef = {
    kind: 'bus-48', name: 'Bus bar 48 V', w: 60, h: 160, knobs: [], readouts: [], params: {},
    ports: [...Array.from({ length: 12 }, (_, i) => tap('in', i + 1)), ...Array.from({ length: 12 }, (_, i) => tap('out', i + 1))]
  }
  const node = (outputs: number) => ({ id: 'n7', kind: 'bus-48', x: 0, y: 0, h: 160, taps: { inputs: 4, outputs } })

  it('bus_steppers_send_set_taps', () => {
    const request = vi.fn(() => Promise.resolve({}))
    render(<NodePanel node={node(6)} def={bus} knobs={{}} modules={modules} send={() => {}} request={request} />)
    expect(screen.getByText('Taps out')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('More taps out'))
    expect(request).toHaveBeenCalledWith({ cmd: 'set_taps', node: 'n7', side: 'out', n: 7 })
    fireEvent.click(screen.getByLabelText('Fewer taps in'))
    expect(request).toHaveBeenCalledWith({ cmd: 'set_taps', node: 'n7', side: 'in', n: 3 })
  })

  it('shrink_confirm_resends_with_force', async () => {
    const request = vi.fn((c: Record<string, unknown>) =>
      c.force ? Promise.resolve({}) : Promise.reject(new EngineError('needs-confirm', 'shrinking to 1 taps unplugs 2 cables: l3, l5', ['l3', 'l5']))
    )
    render(<NodePanel node={node(3)} def={bus} knobs={{}} modules={modules} send={() => {}} request={request} />)
    fireEvent.click(screen.getByLabelText('Fewer taps out'))
    expect(await screen.findByText('Shrink to 2 taps? This unplugs 2 cables: l3, l5')).toBeTruthy()
    fireEvent.click(screen.getByText('Unplug'))
    expect(request).toHaveBeenLastCalledWith({ cmd: 'set_taps', node: 'n7', side: 'out', n: 2, force: true })
    await waitFor(() => expect(screen.queryByText(/Shrink to/)).toBeNull())
  })

  it('shrink_cancel_sends_nothing_more', async () => {
    const request = vi.fn(() => Promise.reject(new EngineError('needs-confirm', 'x', ['l3'])))
    render(<NodePanel node={node(3)} def={bus} knobs={{}} modules={modules} send={() => {}} request={request} />)
    fireEvent.click(screen.getByLabelText('Fewer taps out'))
    await screen.findByText(/Shrink to 2 taps/)
    fireEvent.click(screen.getByText('Cancel'))
    expect(request).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Shrink to/)).toBeNull()
  })

  it('steppers_stop_at_1_and_12', () => {
    const request = vi.fn(() => Promise.resolve({}))
    render(<NodePanel node={{ ...node(12), taps: { inputs: 1, outputs: 12 } }} def={bus} knobs={{}} modules={modules} send={() => {}} request={request} />)
    expect((screen.getByLabelText('More taps out') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText('Fewer taps in') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('tank vent', () => {
  afterEach(cleanup)
  const tank: KindDef = {
    kind: 'tank-o', name: 'O tank', w: 110, h: 80, params: { cap_kg: 1000, vent_kg_min: 30 },
    knobs: [{ id: 'vent', label: 'Vent', min: 0, max: 2, step: 1, default: 0 }],
    readouts: [{ id: 'kg', label: 'Stored', unit: 'kg' }, { id: 'vented', label: 'Vented', unit: 'kg' }],
    ports: []
  }
  const tf: NodeFrame = { id: 'n4', w: 0, a: 0, buf_in: 0, buf_out: 0, venting: true, readouts: { kg: 1000, vented: 12.5 } }

  it('vent_selector_sends_mode', () => {
    const send = vi.fn()
    render(<NodePanel node={{ id: 'n4', kind: 'tank-o', x: 0, y: 0 }} def={tank} frame={tf} knobs={{ vent: 0 }} modules={modules} send={send} />)
    expect(screen.getByText('Closed').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Relief').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByText('Relief'))
    expect(send).toHaveBeenCalledWith({ cmd: 'set', node: 'n4', knob: 'vent', value: 1 })
    fireEvent.click(screen.getByText('Open'))
    expect(send).toHaveBeenCalledWith({ cmd: 'set', node: 'n4', knob: 'vent', value: 2 })
  })

  it('venting_tank_shows_state', () => {
    render(<NodePanel node={{ id: 'n4', kind: 'tank-o', x: 0, y: 0 }} def={tank} frame={tf} knobs={{ vent: 2 }} modules={modules} send={() => {}} />)
    expect(screen.getByText('12.5 kg')).toBeTruthy()
    expect(screen.getByText('venting')).toBeTruthy()
    expect(screen.queryByText('Byproduct')).toBeNull()
  })
})

describe('crate contents', () => {
  afterEach(cleanup)
  const crate: KindDef = { kind: 'crate', name: 'Crate', w: 100, h: 80, params: {}, knobs: [], readouts: [{ id: 'count', label: 'Items', unit: 'items' }], ports: [] }
  const cf = (contents?: Record<string, number>): NodeFrame => ({ id: 'n5', w: 0, a: 0, buf_in: 0, buf_out: 0, readouts: { count: 5 }, contents })

  it('crate_panel_lists_contents', () => {
    render(<NodePanel node={{ id: 'n5', kind: 'crate', x: 0, y: 0 }} def={crate} frame={cf({ plate: 3, frame: 2 })} knobs={{}} modules={modules} send={() => {}} />)
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(rows).toEqual(['frame 2', 'plate 3', 'Total 5'])
  })

  it('empty_crate_says_empty', () => {
    render(<NodePanel node={{ id: 'n5', kind: 'crate', x: 0, y: 0 }} def={crate} frame={cf()} knobs={{}} modules={modules} send={() => {}} />)
    expect(screen.getByText('Empty')).toBeTruthy()
  })
})

describe('breaker panel', () => {
  afterEach(cleanup)
  const brk: KindDef = {
    kind: 'breaker-48', name: 'Breaker 48 V', w: 60, h: 40, params: {}, ports: [],
    knobs: [{ id: 'on', label: 'Closed', min: 0, max: 1, step: 1, default: 1 }],
    readouts: [{ id: 'state', label: 'State', unit: '' }, { id: 'w', label: 'Power through', unit: 'W' }]
  }
  const bf = (state: number, w: number): NodeFrame => ({ id: 'n3', w: 0, a: 0, buf_in: 0, buf_out: 0, readouts: { state, w } })
  it('breaker_panel_shows_state_and_power_through', () => {
    render(<NodePanel node={{ id: 'n3', kind: 'breaker-48', x: 0, y: 0 }} def={brk} frame={bf(1, 250)} knobs={{ on: 1 }} modules={modules} send={() => {}} />)
    expect(screen.getByText('Power through')).toBeTruthy()
    expect(screen.getByText('250 W')).toBeTruthy()
    expect(screen.getByText('Closed', { selector: 'td' })).toBeTruthy()
    expect(screen.queryByText('Current')).toBeNull()
    expect(screen.queryByText('0 W')).toBeNull()
  })
  it('open_breaker_says_open', () => {
    render(<NodePanel node={{ id: 'n3', kind: 'breaker-48', x: 0, y: 0 }} def={brk} frame={bf(0, 0)} knobs={{ on: 1 }} modules={modules} send={() => {}} />)
    expect(screen.getByText('Open', { selector: 'td' })).toBeTruthy()
  })
})

describe('tap confirm follows the bus', () => {
  afterEach(cleanup)
  it('confirm_clears_when_another_bus_is_selected', async () => {
    const tap = (dir: 'in' | 'out', k: number) => ({ id: `${dir}${k}`, side: dir === 'in' ? 'left' : 'right', dir, kind: 'cable', volts: 48, accepts: [] }) as KindDef['ports'][number]
    const bus: KindDef = { kind: 'bus-48', name: 'Bus bar 48 V', w: 60, h: 160, knobs: [], readouts: [], params: {}, ports: [tap('in', 1), tap('out', 1)] }
    const request = vi.fn(() => Promise.reject(new EngineError('needs-confirm', 'x', ['l3'])))
    const node = (id: string) => ({ id, kind: 'bus-48', x: 0, y: 0, h: 160, taps: { inputs: 4, outputs: 3 } })
    const { rerender } = render(<NodePanel node={node('n7')} def={bus} knobs={{}} modules={modules} send={() => {}} request={request} />)
    fireEvent.click(screen.getByLabelText('Fewer taps out'))
    await screen.findByText(/Shrink to 2 taps/)
    rerender(<NodePanel node={node('n8')} def={bus} knobs={{}} modules={modules} send={() => {}} request={request} />)
    expect(screen.queryByText(/Shrink to/)).toBeNull()
  })
})
