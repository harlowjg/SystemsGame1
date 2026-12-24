// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { client } from '../src/renderer/src/engineClient'
import { applyBalance, applyBalanceAtStart, editBalance, newWorld, resetBalance, _resetForTests } from '../src/renderer/src/balance'
import { store } from '../src/renderer/src/store'

const PATH = 'C:/u/balance.toml'
let sent: Record<string, unknown>[]
let files: Set<string>
let opened: string[]
let refs: (string | undefined)[]
let refErrors: string[]
let refuse: (o: Record<string, unknown>) => string | null

// A fake engine behind the preload bridge: records commands and answers each one.
function fakeSg(): void {
  ;(window as unknown as { sg: unknown }).sg = {
    send: (o: Record<string, unknown>) => {
      sent.push(o)
      const why = refuse(o)
      queueMicrotask(() => {
        if (why) client.handle(JSON.stringify({ type: 'error', id: o.id, code: 'bad-request', message: why }))
        else if (o.cmd === 'catalog') client.handle(JSON.stringify({ type: 'catalog', id: o.id, kinds: [], modules: [] }))
        else {
          if (o.cmd === 'tune-dump') files.add(o.path as string)
          client.handle(JSON.stringify({ type: 'ack', id: o.id }))
        }
      })
    },
    balancePath: async () => PATH,
    exists: async (p: string) => files.has(p),
    openPath: async (p: string) => {
      opened.push(p)
      return ''
    },
    runReference: async (balance?: string) => {
      refs.push(balance)
      return refErrors
    }
  }
}

const cmds = (): string[] => sent.map((o) => (o.cmd === 'tune' ? (o.reset ? 'tune-reset' : 'tune') : (o.cmd as string)))

beforeEach(() => {
  sent = []
  files = new Set()
  opened = []
  refs = []
  refErrors = []
  refuse = () => null
  _resetForTests()
  store.set({ message: undefined })
  fakeSg()
})

describe('balance', () => {
  it('start_applies_existing_file', async () => {
    files.add(PATH)
    await applyBalanceAtStart()
    expect(sent[0]).toMatchObject({ cmd: 'tune', path: PATH })
    expect(cmds()).toEqual(['tune', 'catalog'])
  })

  it('start_without_file_sends_nothing', async () => {
    await applyBalanceAtStart()
    expect(sent).toEqual([])
  })

  it('edit_dumps_only_when_missing', async () => {
    await editBalance()
    expect(cmds()).toEqual(['tune-dump'])
    expect(sent[0]).toMatchObject({ path: PATH })
    await editBalance()
    expect(cmds()).toEqual(['tune-dump'])
    expect(opened).toEqual([PATH, PATH])
  })

  it('bad_file_shows_reason', async () => {
    files.add(PATH)
    refuse = (o) => (o.cmd === 'tune' ? 'balance.toml: unknown kind presss' : null)
    await applyBalance()
    expect(store.get().message?.text).toContain('unknown kind presss')
    expect(cmds()).toEqual(['tune'])
  })

  it('new_reapplies_applied_file', async () => {
    files.add(PATH)
    await applyBalance()
    sent = []
    await newWorld('sandbox')
    expect(sent[0]).toMatchObject({ cmd: 'new', scenario: 'sandbox' })
    expect(cmds()).toEqual(['new', 'tune', 'catalog'])
  })

  // Parts take knob defaults and battery charge from the catalog when placed, so the balance
  // file must be in force before the reference script builds (as `systems-cli --tune` does).
  it('reference_line_built_under_balance', async () => {
    files.add(PATH)
    await applyBalance()
    sent = []
    await newWorld('reference')
    expect(refs).toEqual([PATH])
    expect(cmds()).toEqual(['catalog'])
  })

  it('reference_line_without_balance', async () => {
    await newWorld('reference')
    expect(refs).toEqual([undefined])
    expect(cmds()).toEqual(['catalog'])
  })

  it('reference_line_errors_shown', async () => {
    files.add(PATH)
    await applyBalance()
    refErrors = ['balance.toml: unknown kind presss']
    await newWorld('reference')
    expect(store.get().message?.text).toContain('unknown kind presss')
  })

  it('reset_stops_reapplying', async () => {
    files.add(PATH)
    await applyBalance()
    await resetBalance()
    sent = []
    await newWorld('slice')
    expect(cmds()).toEqual(['new', 'catalog'])
  })
})
