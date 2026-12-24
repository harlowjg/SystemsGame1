import { describe, expect, it } from 'vitest'
import { ScriptRunner } from '../src/main/devScript'

describe('ScriptRunner', () => {
  it('run_all_reports_refusals', async () => {
    const sent: Record<string, unknown>[] = []
    const r: ScriptRunner = new ScriptRunner((o) => {
      const m = o as Record<string, unknown>
      sent.push(m)
      queueMicrotask(() =>
        r.onLine(
          JSON.stringify(
            m.cmd === 'tune'
              ? { type: 'error', id: m.id, code: 'bad-request', message: 'unknown kind presss' }
              : { type: 'ack', id: m.id, node: 'n1' }
          )
        )
      )
    })
    const errs = await r.runAll([{ cmd: 'new' }, { cmd: 'tune', path: 'x' }, { cmd: 'place', id: '$a' }, { cmd: 'set', node: '$a' }])
    expect(errs).toEqual(['unknown kind presss'])
    expect(sent[3]).toMatchObject({ node: 'n1' })
  })
})
