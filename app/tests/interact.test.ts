import { describe, expect, it } from 'vitest'
import { initialUi, reduce, type Ctx, type UiState } from '../src/renderer/src/canvas/interact'
import type { Layout } from '../src/renderer/src/protocol'
import { catalog, layout } from './fixtures/world'

const ctx: Ctx = { layout, catalog }

function run(evs: Parameters<typeof reduce>[1][], start: UiState = initialUi()) {
  let s = start
  const cmds: Record<string, unknown>[] = []
  for (const e of evs) {
    const r = reduce(s, e, ctx)
    s = r.state
    cmds.push(...r.cmds)
  }
  return { s, cmds }
}

describe('interact', () => {
  it('drag_out_to_in_emits_connect', () => {
    const { cmds } = run([
      { type: 'down', x: 230, y: 95, button: 0 },
      { type: 'move', x: 330, y: 105, button: 0 },
      { type: 'up', x: 400, y: 110, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'connect', from: { node: 'n1', port: 'out' }, to: { node: 'n2', port: 'in' } }])
  })

  // Wrong drags go to the engine so its refusal reason reaches the player as a toast.
  it('in_to_in_drag_is_sent', () => {
    const { cmds } = run([
      { type: 'down', x: 100, y: 110, button: 0 },
      { type: 'up', x: 400, y: 110, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'connect', from: { node: 'n1', port: 'in' }, to: { node: 'n2', port: 'in' } }])
  })

  it('out_to_out_drag_is_sent', () => {
    const { cmds } = run([
      { type: 'down', x: 230, y: 95, button: 0 },
      { type: 'up', x: 530, y: 95, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'connect', from: { node: 'n1', port: 'out' }, to: { node: 'n2', port: 'out' } }])
  })

  it('wrong_kind_drag_is_sent', () => {
    const { cmds } = run([
      { type: 'down', x: 100, y: 80, button: 0 },
      { type: 'up', x: 100, y: 110, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'connect', from: { node: 'n1', port: 'pin' }, to: { node: 'n1', port: 'in' } }])
  })

  it('same_port_drag_sends_nothing', () => {
    const { cmds } = run([
      { type: 'down', x: 230, y: 95, button: 0 },
      { type: 'up', x: 231, y: 96, button: 0 }
    ])
    expect(cmds).toEqual([])
  })

  it('drop_controller_on_machine_emits_clip', () => {
    const { cmds } = run([{ type: 'drop', x: 150, y: 60, button: 0, palette: { module: 'line-controller' } }])
    expect(cmds).toEqual([{ cmd: 'clip', node: 'n1', module: 'line-controller' }])
  })

  it('drop_kind_emits_place_in_world_coords', () => {
    const start = { ...initialUi(), camera: { x: 50, y: 10, zoom: 2 } }
    const { cmds } = run([{ type: 'drop', x: 250, y: 210, button: 0, palette: { kind: 'solar' } }], start)
    expect(cmds).toEqual([{ cmd: 'place', kind: 'solar', x: 100, y: 100 }])
  })

  it('drag_node_emits_move', () => {
    const { cmds, s } = run([
      { type: 'down', x: 150, y: 60, button: 0 },
      { type: 'move', x: 170, y: 80, button: 0 },
      { type: 'up', x: 170, y: 80, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'move', node: 'n1', x: 120, y: 70 }])
    expect(s.selection).toEqual({ node: 'n1' })
  })

  it('click_empty_clears_selection', () => {
    const start = { ...initialUi(), selection: { node: 'n1' } }
    const { s } = run([
      { type: 'down', x: 5, y: 500, button: 0 },
      { type: 'up', x: 5, y: 500, button: 0 }
    ], start)
    expect(s.selection).toEqual({})
  })

  it('delete_removes_selected', () => {
    const start = { ...initialUi(), selection: { node: 'n2' } }
    expect(run([{ type: 'key', x: 0, y: 0, button: 0, key: 'Delete' }], start).cmds).toEqual([{ cmd: 'remove', node: 'n2' }])
    const s2 = { ...initialUi(), selection: { link: 'l1' } }
    expect(run([{ type: 'key', x: 0, y: 0, button: 0, key: 'Delete' }], s2).cmds).toEqual([{ cmd: 'disconnect', link: 'l1' }])
  })
})

describe('fit', () => {
  it('fit_key_frames_all_nodes', () => {
    const r = reduce(initialUi(), { type: 'key', x: 0, y: 0, button: 0, key: 'f' }, { ...ctx, viewport: { w: 300, h: 200 } })
    const c = r.state.camera
    // Content spans x 100..530, y 50..140; every corner must land inside the viewport.
    for (const [x, y] of [[100, 50], [530, 140]]) {
      const sx = x * c.zoom + c.x
      const sy = y * c.zoom + c.y
      expect(sx).toBeGreaterThanOrEqual(0)
      expect(sx).toBeLessThanOrEqual(300)
      expect(sy).toBeGreaterThanOrEqual(0)
      expect(sy).toBeLessThanOrEqual(200)
    }
    expect(r.cmds).toEqual([])
  })
})

describe('snap', () => {
  const runCtx = (c: Ctx, evs: Parameters<typeof reduce>[1][], start: UiState = initialUi()) => {
    let s = start
    const cmds: Record<string, unknown>[] = []
    for (const e of evs) {
      const r = reduce(s, e, c)
      s = r.state
      cmds.push(...r.cmds)
    }
    return { s, cmds }
  }
  const drag = [
    { type: 'down' as const, x: 150, y: 60, button: 0 },
    { type: 'move' as const, x: 183, y: 97, button: 0 },
    { type: 'up' as const, x: 183, y: 97, button: 0 }
  ]

  it('drag_node_snaps_when_on', () => {
    expect(runCtx({ ...ctx, snap: true }, drag).cmds).toEqual([{ cmd: 'move', node: 'n1', x: 140, y: 80 }])
  })

  it('drag_node_free_when_off', () => {
    expect(runCtx({ ...ctx, snap: false }, drag).cmds).toEqual([{ cmd: 'move', node: 'n1', x: 133, y: 87 }])
  })

  it('drop_kind_snaps', () => {
    const { cmds } = runCtx({ ...ctx, snap: true }, [{ type: 'drop', x: 253, y: 207, button: 0, palette: { kind: 'solar' } }])
    expect(cmds).toEqual([{ cmd: 'place', kind: 'solar', x: 260, y: 200 }])
  })
})

describe('route editing', () => {
  // l1 routed through two bend points; camera is identity, snapping on.
  const routed: Layout = {
    ...layout,
    links: [{ ...layout.links[0], via: [[250, 200], [380, 200]], path: [230, 95, 250, 95, 250, 200, 380, 200, 380, 110, 400, 110], length: 400 }]
  }
  const c: Ctx = { layout: routed, catalog, snap: true }
  const go = (evs: Parameters<typeof reduce>[1][], start: UiState = { ...initialUi(), selection: { link: 'l1' } }) => {
    let s = start
    const cmds: Record<string, unknown>[] = []
    for (const e of evs) {
      const r = reduce(s, e, c)
      s = r.state
      cmds.push(...r.cmds)
    }
    return { s, cmds }
  }

  it('drag_via_sends_route', () => {
    const { cmds, s } = go([
      { type: 'down', x: 251, y: 201, button: 0 },
      { type: 'move', x: 263, y: 217, button: 0 },
      { type: 'up', x: 263, y: 217, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'route', link: 'l1', via: [[260, 220], [380, 200]] }])
    expect(s.selection).toEqual({ link: 'l1' })
  })

  it('click_via_without_moving_sends_nothing', () => {
    const { cmds } = go([
      { type: 'down', x: 251, y: 201, button: 0 },
      { type: 'up', x: 251, y: 201, button: 0 }
    ])
    expect(cmds).toEqual([])
  })

  it('dblclick_line_adds_via_in_order', () => {
    expect(go([{ type: 'dblclick', x: 322, y: 203, button: 0 }]).cmds).toEqual([
      { cmd: 'route', link: 'l1', via: [[250, 200], [320, 200], [380, 200]] }
    ])
    // On the first leg (before both bend points), kept on the line: y stays 95.
    expect(go([{ type: 'dblclick', x: 241, y: 96, button: 0 }]).cmds).toEqual([
      { cmd: 'route', link: 'l1', via: [[240, 95], [250, 200], [380, 200]] }
    ])
  })

  it('dblclick_via_removes_it', () => {
    expect(go([{ type: 'dblclick', x: 380, y: 201, button: 0 }]).cmds).toEqual([{ cmd: 'route', link: 'l1', via: [[250, 200]] }])
  })

  it('dblclick_line_selects_and_adds', () => {
    const { s, cmds } = go([{ type: 'dblclick', x: 322, y: 203, button: 0 }], initialUi())
    expect(s.selection).toEqual({ link: 'l1' })
    expect(cmds).toHaveLength(1)
  })

  it('dblclick_empty_does_nothing', () => {
    const { s, cmds } = go([{ type: 'dblclick', x: 5, y: 500, button: 0 }])
    expect(cmds).toEqual([])
    expect(s.selection).toEqual({ link: 'l1' })
  })
})

describe('escape', () => {
  it('escape_cancels_wire_drag', () => {
    const { cmds, s } = run([
      { type: 'down', x: 230, y: 95, button: 0 },
      { type: 'key', x: 0, y: 0, button: 0, key: 'Escape' },
      { type: 'up', x: 530, y: 95, button: 0 }
    ])
    expect(cmds).toEqual([])
    expect(s.drag).toEqual({ kind: 'none' })
  })

  it('escape_clears_selection', () => {
    const { s } = run([{ type: 'key', x: 0, y: 0, button: 0, key: 'Escape' }], { ...initialUi(), selection: { node: 'n1' } })
    expect(s.selection).toEqual({})
  })
})

describe('route editing, real pointer sequences', () => {
  const routed: Layout = {
    ...layout,
    links: [{ ...layout.links[0], via: [[250, 200], [380, 200]], path: [230, 95, 250, 95, 250, 200, 380, 200, 380, 110, 400, 110], length: 400 }]
  }
  const go = (snapOn: boolean, evs: Parameters<typeof reduce>[1][]) => {
    const c: Ctx = { layout: routed, catalog, snap: snapOn }
    let s: UiState = { ...initialUi(), selection: { link: 'l1' } }
    const cmds: Record<string, unknown>[] = []
    for (const e of evs) {
      const r = reduce(s, e, c)
      s = r.state
      cmds.push(...r.cmds)
    }
    return { s, cmds }
  }

  // The browser sends down/up/down/up/dblclick, with a little jitter on a real mouse.
  it('double_click_handle_with_jitter_only_removes', () => {
    const { cmds } = go(true, [
      { type: 'down', x: 255, y: 205, button: 0 },
      { type: 'move', x: 256, y: 205, button: 0 },
      { type: 'up', x: 256, y: 205, button: 0 },
      { type: 'down', x: 256, y: 205, button: 0 },
      { type: 'up', x: 256, y: 205, button: 0 },
      { type: 'dblclick', x: 256, y: 205, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'route', link: 'l1', via: [[380, 200]] }])
  })

  it('drag_keeps_grab_offset', () => {
    const { cmds } = go(false, [
      { type: 'down', x: 256, y: 206, button: 0 },
      { type: 'move', x: 300, y: 206, button: 0 },
      { type: 'up', x: 300, y: 206, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'route', link: 'l1', via: [[294, 200], [380, 200]] }])
  })

  // Machine ports sit off the 20 px grid (a press's belt port at y+45): a bend point dragged
  // near a neighbour's line lines up with it instead of the grid, so the run can go straight.
  it('drag_via_aligns_with_port', () => {
    const { cmds } = go(true, [
      { type: 'down', x: 380, y: 200, button: 0 },
      { type: 'move', x: 383, y: 117, button: 0 },
      { type: 'up', x: 383, y: 117, button: 0 }
    ])
    expect(cmds).toEqual([{ cmd: 'route', link: 'l1', via: [[250, 200], [380, 110]] }])
  })

  it('dblclick_on_port_or_node_adds_nothing', () => {
    expect(go(true, [{ type: 'dblclick', x: 231, y: 96, button: 0 }]).cmds).toEqual([])
    expect(go(true, [{ type: 'dblclick', x: 150, y: 60, button: 0 }]).cmds).toEqual([])
  })
})

describe('splice', () => {
  const cableCtx: Ctx = {
    layout: {
      ...layout,
      nodes: [...layout.nodes, { id: 'n3', kind: 'solar', x: 100, y: 300 }],
      links: [...layout.links, { id: 'l2', kind: 'cable', from: { node: 'n3', port: 'pout' }, to: { node: 'n1', port: 'pin' }, path: [220, 340, 240, 340, 240, 400, 80, 400, 80, 80, 100, 80], length: 600 }]
    },
    catalog
  }
  const drop = (kind: string, x: number, y: number) => reduce(initialUi(), { type: 'drop', x, y, button: 0, palette: { kind } }, cableCtx).cmds

  it('drop_breaker_on_cable_splices', () => {
    expect(drop('breaker-48', 240, 370)).toEqual([{ cmd: 'splice', kind: 'breaker-48', link: 'l2', x: 240, y: 370 }])
  })
  it('drop_breaker_on_empty_floor_places', () => {
    expect(drop('breaker-48', 700, 700)).toEqual([{ cmd: 'place', kind: 'breaker-48', x: 700, y: 700 }])
  })
  it('drop_valve_on_belt_places', () => {
    expect(drop('valve', 300, 110)[0].cmd).toBe('place')
  })
})
