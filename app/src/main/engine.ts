// Spawns systems-engine and relays JSON lines; keeps the stderr tail for error reports.
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LineSplitter } from './lineSplitter'

const EXE = process.platform === 'win32' ? 'systems-engine.exe' : 'systems-engine'
const STDERR_LINES = 50

export interface EngineHandle {
  send(obj: object): void
  stop(): void
}

/**
 * Where the engine binary is: SG_ENGINE_PATH, else next to the packaged app,
 * else the Cargo target dir named in engine-rs/.cargo/config.toml (debug build).
 */
export function enginePath(appPath: string, packaged: boolean, resourcesPath: string): string {
  if (process.env.SG_ENGINE_PATH) return process.env.SG_ENGINE_PATH
  if (packaged) return join(resourcesPath, 'engine', EXE)
  const engineRs = resolve(appPath, '..', 'engine-rs')
  let target = join(engineRs, 'target')
  const cfg = join(engineRs, '.cargo', 'config.toml')
  if (existsSync(cfg)) {
    const m = /target-dir\s*=\s*"([^"]+)"/.exec(readFileSync(cfg, 'utf-8'))
    if (m) target = m[1]
  }
  return join(target, 'debug', EXE)
}

/** The reference line script: bundled in resources/scripts when packaged, else the CLI's copy. */
export function referenceScriptPath(appPath: string, packaged: boolean, resourcesPath: string): string {
  if (packaged) return join(resourcesPath, 'scripts', 'slice-line.json')
  return resolve(appPath, '..', 'engine-rs', 'cli', 'scripts', 'slice-line.json')
}

export function startEngine(
  exe: string,
  onLine: (line: string) => void,
  onExit: (code: number | null, stderrTail: string[]) => void,
  args: string[] = []
): EngineHandle {
  const tail: string[] = []
  let child: ChildProcessWithoutNullStreams
  try {
    child = spawn(exe, args, { stdio: 'pipe', windowsHide: true })
  } catch (e) {
    queueMicrotask(() => onExit(null, [String(e)]))
    return { send: () => {}, stop: () => {} }
  }
  const out = new LineSplitter()
  const err = new LineSplitter()
  child.stdout.setEncoding('utf-8')
  child.stderr.setEncoding('utf-8')
  child.stdout.on('data', (c: string) => out.push(c).forEach(onLine))
  child.stderr.on('data', (c: string) => {
    for (const l of err.push(c)) {
      tail.push(l)
      if (tail.length > STDERR_LINES) tail.shift()
    }
  })
  let exited = false
  const done = (code: number | null): void => {
    if (exited) return
    exited = true
    onExit(code, tail.slice())
  }
  child.on('error', (e) => {
    tail.push(String(e))
    done(null)
  })
  child.on('exit', (code) => done(code))
  // A write after the engine closed its stdin (EPIPE) must not throw in main; 'exit' still follows.
  child.stdin.on('error', (e) => {
    tail.push(`stdin: ${String(e)}`)
    if (tail.length > STDERR_LINES) tail.shift()
  })
  return {
    send(obj: object) {
      if (!exited && child.stdin.writable) child.stdin.write(JSON.stringify(obj) + '\n')
    },
    stop() {
      if (exited) return
      this.send({ cmd: 'quit' })
      setTimeout(() => {
        if (!exited) child.kill()
      }, 1000)
    }
  }
}
