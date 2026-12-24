import { describe, expect, it, vi } from 'vitest'
import { EngineClient, EngineError, UnsupportedProtocol } from '../src/renderer/src/protocol'

function setup() {
  const sent: Record<string, unknown>[] = []
  const client = new EngineClient((o) => sent.push(o))
  return { sent, client }
}

describe('EngineClient', () => {
  it('request_resolves_by_id', async () => {
    const { sent, client } = setup()
    const p = client.request({ cmd: 'place', kind: 'press', x: 0, y: 0 })
    const id = sent[0].id as string
    client.handle(JSON.stringify({ type: 'ack', id: 'other', node: 'n9' }))
    client.handle(JSON.stringify({ type: 'ack', id, node: 'n1' }))
    await expect(p).resolves.toMatchObject({ type: 'ack', node: 'n1' })
  })

  it('history_reply_resolves', async () => {
    const { sent, client } = setup()
    const p = client.request({ cmd: 'history' })
    const id = sent[0].id as string
    client.handle(JSON.stringify({ type: 'history', id, every_s: 600, samples: [] }))
    await expect(p).resolves.toMatchObject({ type: 'history', every_s: 600 })
  })

  it('error_rejects_matching_request', async () => {
    const { sent, client } = setup()
    const p = client.request({ cmd: 'connect' })
    client.handle(JSON.stringify({ type: 'error', id: sent[0].id, code: 'refused', message: 'voltage mismatch' }))
    await expect(p).rejects.toBeInstanceOf(EngineError)
    await expect(p).rejects.toMatchObject({ code: 'refused', message: 'voltage mismatch' })
  })

  it('unknown_fields_ignored', () => {
    const { client } = setup()
    const frames: unknown[] = []
    client.onFrame((f) => frames.push(f))
    client.handle(JSON.stringify({ type: 'frame', seq: 1, nodes: [], extra: { deep: true } }))
    client.handle(JSON.stringify({ type: 'brand-new-reply', x: 1 }))
    expect(frames).toHaveLength(1)
  })

  it('rejects_wrong_protocol', async () => {
    const { sent, client } = setup()
    const p = client.ping()
    client.handle(JSON.stringify({ type: 'pong', id: sent[0].id, protocol: 2 }))
    await expect(p).rejects.toBeInstanceOf(UnsupportedProtocol)
  })

  it('accepts_protocol_1', async () => {
    const { sent, client } = setup()
    const p = client.ping()
    client.handle(JSON.stringify({ type: 'pong', id: sent[0].id, protocol: 1, version: '0.1.0' }))
    await expect(p).resolves.toMatchObject({ protocol: 1 })
  })

  it('garbage_line_ignored', () => {
    const { client } = setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => client.handle('not json {')).not.toThrow()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('rejects_pending_on_engine_exit', async () => {
    const { client } = setup()
    const p = client.request({ cmd: 'save', path: 'x' })
    client.failAll('engine stopped')
    await expect(p).rejects.toMatchObject({ code: 'engine' })
  })
})
