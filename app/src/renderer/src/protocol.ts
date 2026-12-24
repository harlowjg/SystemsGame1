// Protocol 1 message types (mirror of engine-rs core/src/snapshot.rs and catalog.rs) and the client.
// Unknown fields are ignored; fields are only ever added.

export type LinkKind = 'cable' | 'pipe' | 'belt' | 'data'
export type Side = 'left' | 'right' | 'top' | 'bottom'
export type MState = 'running' | 'starved' | 'blocked' | 'low-power' | 'off' | 'held' | 'broken'

export interface PortDef {
  id: string
  side: Side
  dir: 'in' | 'out'
  kind: LinkKind
  volts?: number
  accepts: string[]
}
export interface KnobDef {
  id: string
  label: string
  min: number
  max: number
  step: number
  default: number
}
export interface ReadoutDef {
  id: string
  label: string
  unit: string
}
export type Category = 'power' | 'ore' | 'manufacturing' | 'storage' | 'logistics' | 'control' | 'test'
export interface KindDef {
  kind: string
  name: string
  /** Parts-menu group and body colour (always sent by the engine). */
  category?: Category
  /** Position in the engine's catalog file. */
  order?: number
  w: number
  h: number
  ports: PortDef[]
  knobs: KnobDef[]
  readouts: ReadoutDef[]
  params: Record<string, number>
}
export interface ModuleDef {
  id: string
  name: string
  knobs: KnobDef[]
}
export interface Catalog {
  type: 'catalog'
  id?: string
  kinds: KindDef[]
  modules: ModuleDef[]
}

export interface PortRef {
  node: string
  port: string
}
/** A bus bar's active taps per side. */
export interface Taps {
  inputs: number
  outputs: number
}
export interface LayoutNode {
  id: string
  kind: string
  x: number
  y: number
  module?: string
  /** Height in px from the engine (bus bars grow with their taps); older engines omit it. */
  h?: number
  taps?: Taps
}
export interface LayoutLink {
  id: string
  kind: LinkKind
  from: PortRef
  to: PortRef
  path: number[]
  length: number
  /** User bend points (world px), in order; absent = automatic route. */
  via?: [number, number][]
}
/** One end of a set-aside line: plugged into a port, or free at a world point. */
export type End = { port: PortRef } | { at: [number, number] }
/** A set-aside line: carries nothing; a plugged end still holds its port. */
export interface LayoutLoose {
  id: string
  kind: LinkKind
  from: End
  to: End
  path: number[]
  via?: [number, number][]
  /** Cables: the voltage it last had (for its bands). */
  volts?: number
}
export interface Layout {
  type: 'layout'
  seq: number
  nodes: LayoutNode[]
  links: LayoutLink[]
  /** Set-aside lines; absent when there are none. */
  loose?: LayoutLoose[]
}

export interface NetState {
  id: number
  v_nom: number
  v: number
  w_gen: number
  w_use: number
  r: number
  batt_pct: number | null
  r_pct?: number
}
export interface NodeFrame {
  id: string
  state?: MState
  w: number
  a: number
  dur?: number
  buf_in: number
  buf_out: number
  readouts: Record<string, number>
  knobs?: Record<string, number>
  ctl?: { status: MState; pull: boolean; knobs?: Record<string, number> }
  venting?: boolean
  /** Crates only: items held now, by type (absent when empty). */
  contents?: Record<string, number>
  /** Converters only: input-side current (`a` is the output side). */
  a_in?: number
}
export interface BeltFrame {
  id: string
  items: [number, string][]
  blocked: boolean
}
export interface PipeFrame {
  id: string
  rate: number
  element: string
}
export interface Goal {
  id: string
  label: string
  value: number
  target: number
  done: boolean
}
export interface Frame {
  type: 'frame'
  seq: number
  t: number
  day: number
  clock: string
  speed: number
  sun: number
  wind: number
  sun_pct?: number
  wind_pct?: number
  nets: NetState[]
  nodes: NodeFrame[]
  belts: BeltFrame[]
  pipes: PipeFrame[]
  goals: Goal[]
}

export interface Pong {
  type: 'pong'
  protocol: number
  version?: string
  engine?: string
}
export interface Ack {
  type: 'ack'
  id: string
  node?: string
  link?: string
}
export interface ErrorReply {
  type: 'error'
  id: string | null
  code: string
  message: string
  /** needs-confirm: the lines the command would unplug. */
  links?: string[]
}

export const PROTOCOL = 1

export class EngineError extends Error {
  constructor(
    public code: string,
    message: string,
    public links?: string[]
  ) {
    super(message)
    this.name = 'EngineError'
  }
}

export class UnsupportedProtocol extends Error {
  constructor(public protocol: unknown) {
    super(`engine speaks protocol ${String(protocol)}, this app needs ${PROTOCOL}`)
    this.name = 'UnsupportedProtocol'
  }
}

export interface NetSample {
  id: number
  v_nom: number
  w_gen: number
  w_use: number
  batt_pct: number | null
  r_pct: number
}
export interface MachineSample {
  kind: string
  share: Record<string, number>
  share_pct: Record<string, number>
  made: number
}
export interface Sample {
  t: number
  day: number
  clock: string
  nets: NetSample[]
  /** Waste so far by material (kg), and its rise over this sample's window; older engines omit them. */
  waste_kg?: Record<string, number>
  waste_window_kg?: Record<string, number>
  goal: number | null
  goal_per_h: number | null
  machines: Record<string, MachineSample>
}
export interface History {
  type?: 'history'
  every_s: number
  samples: Sample[]
}

type Reply = Ack | Catalog | Pong | History
interface Pending {
  resolve: (r: Reply) => void
  reject: (e: Error) => void
}

export class EngineClient {
  private next = 1
  private pending = new Map<string, Pending>()
  private frameCbs: ((f: Frame) => void)[] = []
  private layoutCbs: ((l: Layout) => void)[] = []
  private errorCbs: ((e: ErrorReply) => void)[] = []

  constructor(private send: (obj: Record<string, unknown>) => void) {}

  request(cmd: Record<string, unknown>): Promise<Reply> {
    const id = `r${this.next++}`
    return new Promise<Reply>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.send({ ...cmd, id })
    })
  }

  /** Send without waiting for a reply (speed changes and the like). */
  fire(cmd: Record<string, unknown>): void {
    this.send(cmd)
  }

  async ping(): Promise<Pong> {
    const r = (await this.request({ cmd: 'ping' })) as Pong
    if (r.protocol !== PROTOCOL) throw new UnsupportedProtocol(r.protocol)
    return r
  }

  async catalog(): Promise<Catalog> {
    return (await this.request({ cmd: 'catalog' })) as Catalog
  }

  onFrame(cb: (f: Frame) => void): void {
    this.frameCbs.push(cb)
  }
  onLayout(cb: (l: Layout) => void): void {
    this.layoutCbs.push(cb)
  }
  /** Errors with no matching request (for example an unreadable line). */
  onError(cb: (e: ErrorReply) => void): void {
    this.errorCbs.push(cb)
  }

  /** Reject every waiting request, for example when the engine process exits. */
  failAll(message: string): void {
    for (const p of this.pending.values()) p.reject(new EngineError('engine', message))
    this.pending.clear()
  }

  handle(line: string): void {
    let msg: { type?: string; id?: string | null } & Record<string, unknown>
    try {
      msg = JSON.parse(line)
    } catch {
      console.warn('engine sent a line that is not JSON:', line.slice(0, 200))
      return
    }
    if (typeof msg !== 'object' || msg === null) return
    const id = typeof msg.id === 'string' ? msg.id : null
    const waiting = id ? this.pending.get(id) : undefined
    switch (msg.type) {
      case 'frame':
        this.frameCbs.forEach((cb) => cb(msg as unknown as Frame))
        return
      case 'layout':
        this.layoutCbs.forEach((cb) => cb(msg as unknown as Layout))
        return
      case 'error': {
        const e = msg as unknown as ErrorReply
        if (waiting && id) {
          this.pending.delete(id)
          waiting.reject(new EngineError(e.code, e.message, e.links))
        } else {
          this.errorCbs.forEach((cb) => cb(e))
        }
        return
      }
      default:
        // Any other reply (ack, catalog, pong, history, or a newer type) answers
        // the request with its id; without a matching request it is ignored.
        if (waiting && id) {
          this.pending.delete(id)
          waiting.resolve(msg as unknown as Reply)
        }
        return
    }
  }
}
