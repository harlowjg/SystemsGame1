import type React from 'react'
import type { Frame } from '../protocol'
import type { EngineStopped } from '../store'
import { show } from './format'

type Send = (cmd: Record<string, unknown>) => void
const SPEEDS: [number, string][] = [[0, '⏸'], [1, '1×'], [2, '2×'], [5, '5×'], [20, '20×']]

export interface HudProps {
  frame?: Frame
  stopped?: EngineStopped
  send: Send
  onRestart: () => void
  onSave: () => void
  onLoad: () => void
  onFit: () => void
}

export function Hud({ frame, stopped, send, onRestart, onSave, onLoad, onFit }: HudProps): React.JSX.Element {
  return (
    <header className="hud">
      {stopped && (
        <div className="banner">
          Engine stopped (exit {String(stopped.code)}). {stopped.stderrTail.slice(-1)[0] ?? ''}
          <button onClick={onRestart}>Restart</button>
        </div>
      )}
      <div className="hud-row">
        <span className="hud-clock">{frame ? `Day ${frame.day} · ${frame.clock}` : '—'}</span>
        <span className="speeds">
          {SPEEDS.map(([v, label]) => (
            <button key={v} className={frame?.speed === v ? 'on' : ''} onClick={() => send({ cmd: 'speed', value: v })}>
              {label}
            </button>
          ))}
        </span>
        {frame && (
          <>
            <span>Sun {show(frame.sun * 100)} %</span>
            <span>Wind {show(frame.wind * 100)} %</span>
            {frame.nets
              .filter((n) => n.w_gen > 0 || n.w_use > 0)
              .map((n) => (
                <span key={n.id} className={n.r < 0.95 ? 'net short' : 'net'}>
                  {`${n.v_nom} V net: ${show(n.v)} V · ${show(n.w_gen)} W in · ${show(n.w_use)} W out`}
                  {n.batt_pct !== null && ` · battery ${show(n.batt_pct)} %`}
                  {n.r < 1 && ` · ${show(n.r * 100)} % power`}
                </span>
              ))}
            {frame.goals.map((g) => (
              <span key={g.id} className={g.done ? 'goal done' : 'goal'} title={g.label}>
                {g.label}: <b>{`${show(g.value)} / ${show(g.target)}`}</b>
              </span>
            ))}
          </>
        )}
        <span className="hud-actions">
          <button onClick={onFit}>Fit</button>
          <button onClick={onSave}>Save</button>
          <button onClick={onLoad}>Load</button>
        </span>
      </div>
    </header>
  )
}
