import type React from 'react'
import type { KindDef, KnobDef, LayoutNode, MachineSample, ModuleDef, NodeFrame } from '../protocol'
import { fixed, readoutText, show } from './format'
import { UtilBar } from './UtilBar'

type Send = (cmd: Record<string, unknown>) => void

function Knob({ k, value, onSet }: { k: KnobDef; value: number; onSet: (v: number) => void }): React.JSX.Element {
  const id = `knob-${k.id}`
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
}

export function NodePanel({ node, def, frame, knobs, modules, send, util }: NodePanelProps): React.JSX.Element {
  const mod = node.module ? modules.find((m) => m.id === node.module) : undefined
  const isMachine = frame?.state !== undefined
  return (
    <div className="node-panel">
      <div className="panel-heading">{def.name} <span className="dim">{node.id}</span></div>
      {frame?.state && <div className={`state state-${frame.state}`}>{frame.state}</div>}
      <table className="readouts">
        <tbody>
          {frame && (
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
          {frame?.venting && <tr><td>Byproduct</td><td>venting</td></tr>}
        </tbody>
      </table>
      {def.knobs.length > 0 && <div className="panel-title">Controls</div>}
      {def.knobs.map((k) => (
        <Knob key={k.id} k={k} value={knobs[k.id] ?? k.default} onSet={(v) => send({ cmd: 'set', node: node.id, knob: k.id, value: v })} />
      ))}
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
