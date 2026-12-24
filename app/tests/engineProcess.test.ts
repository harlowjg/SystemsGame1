import { describe, expect, it } from 'vitest'
import { startEngine } from '../src/main/engine'

// Review finding 8: writing to an engine that has closed its stdin but not yet
// exited must not throw in the main process; the exit still reaches onExit.
describe('startEngine', () => {
  it('survives writes after the engine closes stdin', async () => {
    const errors: unknown[] = []
    const onErr = (e: unknown): void => void errors.push(e)
    process.on('uncaughtException', onErr)
    try {
      const code = await new Promise<number | null>((resolve) => {
        const h = startEngine(
          process.execPath,
          () => {},
          (c) => resolve(c),
          ['-e', 'process.stdin.destroy(); setTimeout(() => process.exit(3), 1500)']
        )
        const timer = setInterval(() => h.send({ cmd: 'ping', id: 'x'.repeat(4096) }), 20)
        setTimeout(() => clearInterval(timer), 1200)
      })
      expect(code).toBe(3)
      expect(errors).toEqual([])
    } finally {
      process.off('uncaughtException', onErr)
    }
  }, 10000)
})
