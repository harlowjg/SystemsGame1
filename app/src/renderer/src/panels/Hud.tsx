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
  statsOpen?: boolean
  onStats?: () => void
}

export function Hud({ frame, stopped, send, onRestart, onSave, onLoad, onFit, statsOpen, onStats }: HudProps): React.JSX.Element {
  return (
    <header className="hud">
      {stopped && (
        <div className="banner">
          <span>Engine stopped (exit {String(stopped.code)}).</span>
          <pre className="banner-tail">{stopped.stderrTail.slice(-3).join('\n')}</pre>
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
            {frame.goals.map((g) => (
              <span key={g.id} className={g.done ? 'goal done' : 'goal'} title={g.label}>
                {g.label}: <b>{`${show(g.value)} / ${show(g.target)}`}</b>
              </span>
            ))}
          </>
        )}
        <span className="hud-actions">
          {onStats && (
            <button className={statsOpen ? 'on' : ''} onClick={onStats}>
              Stats
            </button>
          )}
          <button onClick={onFit}>Fit</button>
          <button onClick={onSave}>Save</button>
          <button onClick={onLoad}>Load</button>
        </span>
      </div>
    </header>
  )
}
