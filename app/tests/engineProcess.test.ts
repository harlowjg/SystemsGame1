import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { referenceScriptPath, startEngine } from '../src/main/engine'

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

describe('reference script', () => {
  it('dev_path_is_the_cli_script', () => {
    const p = referenceScriptPath('/w/v3/app', false, '/res').replace(/\\/g, '/')
    expect(p.endsWith('/w/v3/engine-rs/cli/scripts/slice-line.json')).toBe(true)
  })

  it('packaged_path_is_in_resources', () => {
    const p = referenceScriptPath('/w/v3/app', true, '/res').replace(/\\/g, '/')
    expect(p.endsWith('/res/scripts/slice-line.json')).toBe(true)
  })

  it('bundled_script_exists_in_repo', () => {
    expect(existsSync(referenceScriptPath(process.cwd(), false, ''))).toBe(true)
  })
})
