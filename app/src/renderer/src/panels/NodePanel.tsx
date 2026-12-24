import type React from 'react'
import { useState } from 'react'
import { EngineError, type KindDef, type KnobDef, type LayoutNode, type MachineSample, type ModuleDef, type NodeFrame } from '../protocol'
import { ConfirmBox } from './ConfirmBox'
import { fixed, readoutText, show } from './format'
import { UtilBar } from './UtilBar'

type Send = (cmd: Record<string, unknown>) => void

const VENT_MODES = ['Closed', 'Relief', 'Open']

function Knob({ k, value, onSet }: { k: KnobDef; value: number; onSet: (v: number) => void }): React.JSX.Element {
  const id = `knob-${k.id}`
  if (k.id === 'vent') {
    // A tank's vent: one of three modes, the current one lit.
    return (
      <div className="knob">
        <span>{k.label}</span>
        <span className="modes" role="group" aria-label={k.label}>
          {VENT_MODES.map((m, i) => (
            <button key={m} aria-pressed={Math.round(value) === i} className={Math.round(value) === i ? 'mode on' : 'mode'} onClick={() => onSet(i)}>
              {m}
            </button>
          ))}
        </span>
      </div>
    )
  }
  if (k.min === 0 && k.max === 1 && k.step === 1) {
    return (
      <label className="knob" htmlFor={id}>
        <input id={id} type="checkbox" aria-label={k.label} checked={value >= 0.5} onChange={(e) => onSet(e.target.checked ? 1 : 0)} />
        {k.label}
      </label>
    )
  }
  return (
    <div className="knob">
      <label htmlFor={id}>{k.label}</label>
      <input id={id} type="range" aria-label={k.label} min={k.min} max={k.max} step={k.step} value={value} onChange={(e) => onSet(Number(e.target.value))} />
      <span className="knob-value">{show(value)}</span>
    </div>
  )
}

export interface NodePanelProps {
  node: LayoutNode
  def: KindDef
  frame?: NodeFrame
  knobs: Record<string, number>
  modules: ModuleDef[]
  send: Send
  /** The selected machine's newest history sample, if any. */
  util?: MachineSample
  /** Commands whose refusal the panel answers (a needs-confirm shrink); falls back to `send`. */
  request?: (cmd: Record<string, unknown>) => Promise<unknown>
}

const MAX_TAPS = 12

/** A crate's items held now: one row per type, by name, then the total. */
function Contents({ contents }: { contents: Record<string, number> }): React.JSX.Element {
  const types = Object.keys(contents).sort()
  const total = types.reduce((s, t) => s + contents[t], 0)
  return (
    <>
      <div className="panel-title">Contents</div>
      {types.length === 0 ? (
        <div className="dim">Empty</div>
      ) : (
        <ul className="contents">
          {types.map((t) => (
            <li key={t}>{`${t} ${contents[t]}`}</li>
          ))}
          <li className="contents-total">{`Total ${total}`}</li>
        </ul>
      )}
    </>
  )
}

/** "Taps in" / "Taps out" steppers on a bus bar, with a confirm before a shrink unplugs cables. */
function TapSteppers({ node, request }: { node: LayoutNode; request: (cmd: Record<string, unknown>) => Promise<unknown> }): React.JSX.Element {
  const taps = node.taps ?? { inputs: 4, outputs: 6 }
  const [confirm, setConfirm] = useState<{ text: string; cmd: Record<string, unknown> } | null>(null)
  const set = (side: 'in' | 'out', n: number): void => {
    const cmd = { cmd: 'set_taps', node: node.id, side, n }
    request(cmd).catch((e: unknown) => {
      if (e instanceof EngineError && e.code === 'needs-confirm') {
        const links = e.links ?? []
        setConfirm({ text: `Shrink to ${n} taps? This unplugs ${links.length} cables: ${links.join(', ')}`, cmd })
      }
    })
  }
  return (
    <>
      <div className="panel-title">Taps</div>
      {(['in', 'out'] as const).map((side) => {
        const n = side === 'in' ? taps.inputs : taps.outputs
        return (
          <div className="stepper" key={side}>
            <span className="stepper-label">{side === 'in' ? 'Taps in' : 'Taps out'}</span>
            <button aria-label={`Fewer taps ${side}`} disabled={n <= 1} onClick={() => set(side, n - 1)}>−</button>
            <span className="knob-value">{n}</span>
            <button aria-label={`More taps ${side}`} disabled={n >= MAX_TAPS} onClick={() => set(side, n + 1)}>+</button>
          </div>
        )
      })}
      {confirm && (
        <ConfirmBox
          text={confirm.text}
          confirmLabel="Unplug"
          onConfirm={() => {
            void request({ ...confirm.cmd, force: true }).catch(() => {})
            setConfirm(null)
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  )
}

export function NodePanel({ node, def, frame, knobs, modules, send, util, request }: NodePanelProps): React.JSX.Element {
  const mod = node.module ? modules.find((m) => m.id === node.module) : undefined
  const isMachine = frame?.state !== undefined
  const isBreaker = def.kind.startsWith('breaker-')
  return (
    <div className="node-panel">
      <div className="panel-heading">{def.name} <span className="dim">{node.id}</span></div>
      {frame?.state && <div className={`state state-${frame.state}`}>{frame.state}</div>}
      <table className="readouts">
        <tbody>
          {frame && isBreaker && (
            <>
              <tr><td>State</td><td>{(frame.readouts.state ?? 0) >= 0.5 ? 'Closed' : 'Open'}</td></tr>
              <tr><td>Power through</td><td>{fixed(frame.readouts.w, 'W')}</td></tr>
            </>
          )}
          {frame && !isBreaker && (
            <>
              <tr><td>Power</td><td>{fixed(frame.w, 'W')}</td></tr>
              <tr><td>Current</td><td>{fixed(frame.a, 'A')}</td></tr>
            </>
          )}
          {frame?.dur !== undefined && <tr><td>Durability</td><td>{fixed(frame.readouts.dur, '%')}</td></tr>}
          {def.readouts
            .filter((r) => !['state', 'w', 'a', 'dur'].includes(r.id))
            .map((r) => (
              <tr key={r.id}><td>{r.label}</td><td>{readoutText(frame?.readouts[r.id], r.unit)}</td></tr>
            ))}
          {frame?.venting && <tr><td>{def.kind.startsWith('tank-') ? 'State' : 'Byproduct'}</td><td>venting</td></tr>}
        </tbody>
      </table>
      {def.kind === 'crate' && <Contents contents={frame?.contents ?? {}} />}
      {def.knobs.length > 0 && <div className="panel-title">Controls</div>}
      {def.knobs.map((k) => (
        <Knob key={k.id} k={k} value={knobs[k.id] ?? k.default} onSet={(v) => send({ cmd: 'set', node: node.id, knob: k.id, value: v })} />
      ))}
      {def.kind.startsWith('bus-') && (
        <TapSteppers
          key={node.id}
          node={node}
          request={
            request ??
            ((c) => {
              send(c)
              return Promise.resolve()
            })
          }
        />
      )}
      {isMachine && util && (
        <div className="util-row" title="Share of the last 10 game minutes in each state">
          <span className="util-name">Last 10 min</span>
          <UtilBar share={util.share} pct={util.share_pct} />
        </div>
      )}
      {isMachine && <button onClick={() => send({ cmd: 'repair', node: node.id })}>Repair</button>}
      {mod && (
        <>
          <div className="panel-title">
            {mod.name} {frame?.ctl && <span className={`state state-${frame.ctl.status}`}>{frame.ctl.status}</span>}
            {frame?.ctl?.pull && <span className="dim"> · says enough</span>}
          </div>
          {mod.knobs.map((k) => (
            <Knob
              key={k.id}
              k={k}
              value={frame?.ctl?.knobs?.[k.id] ?? k.default}
              onSet={(v) => send({ cmd: 'set', node: node.id, knob: k.id, value: v, module: true })}
            />
          ))}
          <button onClick={() => send({ cmd: 'unclip', node: node.id })}>Unclip</button>
        </>
      )}
    </div>
  )
}
