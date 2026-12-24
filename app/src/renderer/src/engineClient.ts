// The renderer's single EngineClient, wired to the preload bridge and the store.
import { EngineClient, EngineError } from './protocol'
import { store } from './store'

export const client = new EngineClient((o) => window.sg.send(o))

export function say(text: string): void {
  store.set({ message: { text, at: performance.now() } })
}

/** Send a command; a refusal shows as a message instead of throwing. */
export function command(cmd: Record<string, unknown>): Promise<unknown> {
  return client.request(cmd).catch((e: unknown) => {
    say(e instanceof EngineError ? e.message : String(e))
  })
}

/**
 * Like `command`, but a `needs-confirm` refusal is passed back (rejected) for the caller to ask
 * the player; every other error is shown as a toast, as `command` does.
 */
export function ask(cmd: Record<string, unknown>): Promise<unknown> {
  return client.request(cmd).catch((e: unknown) => {
    if (e instanceof EngineError && e.code === 'needs-confirm') throw e
    say(e instanceof EngineError ? e.message : String(e))
  })
}

let wired = false
export async function connect(): Promise<void> {
  if (!wired) {
    wired = true
    window.sg.onLine((l) => client.handle(l))
    client.onFrame((frame) => store.set({ frame, frameAt: performance.now() }))
    client.onLayout((layout) => store.set({ layout }))
    client.onError((e) => say(`engine: ${e.message}`))
    window.sg.onEngineExit((info) => {
      client.failAll('engine stopped')
      store.set({ engineStopped: info })
    })
  }
  const pong = await client.ping()
  const catalog = await client.catalog()
  store.set({ catalog, engineVersion: pong.version, engineStopped: undefined })
  window.sg.ready()
}
