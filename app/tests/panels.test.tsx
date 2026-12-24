// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Hud } from '../src/renderer/src/panels/Hud'
import { NodePanel } from '../src/renderer/src/panels/NodePanel'
import type { Frame, KindDef, NodeFrame } from '../src/renderer/src/protocol'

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
    expect(screen.getByText('123.4 W')).toBeTruthy()
    expect(screen.getByText('999 A')).toBeTruthy()
    expect(screen.getByText('17.25 kg')).toBeTruthy()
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
