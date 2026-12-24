// Replays a request script (same format as systems-cli). Used by New > Reference line, and by the
// developer aid SG_SCRIPT=<requests.json>, replayed once the window is ready (SG_SHOT=<file.png>
// captures the window after SG_SHOT_DELAY ms and quits).
import { readFileSync } from 'node:fs'

type Req = Record<string, unknown>

export class ScriptRunner {
  private waiting = new Map<string, (reply: Req) => void>()

  constructor(private send: (o: object) => void) {}

  /** Feed every engine line here; replies to "$name" ids resolve the script's waits. */
  onLine(line: string): void {
    if (!line.includes('"id":"$')) return
    try {
      const msg = JSON.parse(line) as Req
      const cb = this.waiting.get(msg.id as string)
      if (cb) {
        this.waiting.delete(msg.id as string)
        cb(msg)
      }
    } catch {
      /* not ours */
    }
  }

  async run(path: string): Promise<void> {
    await this.runAll(JSON.parse(readFileSync(path, 'utf-8')) as Req[])
  }

  /**
   * Sends each request in turn, waiting for its reply; "$name" ids name results for later ones.
   * Resolves to the messages of any refusals, in order.
   */
  async runAll(reqs: Req[]): Promise<string[]> {
    const errors: string[] = []
    const names = new Map<string, string>()
    const sub = (v: unknown): unknown => {
      if (typeof v === 'string' && v.startsWith('$')) return names.get(v) ?? v
      if (Array.isArray(v)) return v.map(sub)
      if (v && typeof v === 'object') {
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'id' ? x : sub(x)]))
      }
      return v
    }
    for (const [i, r] of reqs.entries()) {
      const name = typeof r.id === 'string' && r.id.startsWith('$') ? r.id : `$auto${i}`
      const reply = await new Promise<Req>((res) => {
        this.waiting.set(name, res)
        this.send({ ...(sub(r) as Req), id: name })
      })
      if (reply.type === 'error') errors.push(String(reply.message))
      const id = (reply.node ?? reply.link) as string | undefined
      if (id) names.set(name, id)
    }
    return errors
  }
}
