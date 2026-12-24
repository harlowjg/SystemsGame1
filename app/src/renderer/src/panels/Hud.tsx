import { useState } from 'react'
import type React from 'react'
import type { NewKind } from '../balance'
import type { Frame } from '../protocol'
import type { EngineStopped } from '../store'
import { show } from './format'

type Send = (cmd: Record<string, unknown>) => void
const SPEEDS: [number, string][] = [[0, '⏸'], [1, '1×'], [2, '2×'], [5, '5×'], [20, '20×']]

export type BalanceAction = 'edit' | 'apply' | 'reset'
const NEW_ITEMS: [NewKind, string][] = [
  ['slice', 'Slice (goal 800)'],
  ['reference', 'Reference line'],
  ['sandbox', 'Sandbox (no goal)']
]
const BALANCE_ITEMS: [BalanceAction, string][] = [
  ['edit', 'Edit balance file'],
  ['apply', 'Apply balance file'],
  ['reset', 'Reset to built-in']
]

type MenuId = 'new' | 'balance' | null

function Menu<T>({ label, open, onToggle, items, onPick }: {
  label: string
  open: boolean
  onToggle: () => void
  items: [T, string][]
  onPick: (v: T) => void
}): React.JSX.Element {
  return (
    <span className="menu">
      <button className={open ? 'on' : ''} onClick={onToggle}>
        {label}
      </button>
      {open && (
        <span className="menu-items">
          {items.map(([v, text]) => (
            <button key={text} onClick={() => onPick(v)}>
              {text}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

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
  onNew?: (kind: NewKind) => void
  onBalance?: (action: BalanceAction) => void
  /** Grid snapping, toggled here or with G. */
  snap?: boolean
  onSnap?: () => void
}

export function Hud(props: HudProps): React.JSX.Element {
  const { frame, stopped, send, onRestart, onSave, onLoad, onFit, statsOpen, onStats, onNew, onBalance, snap, onSnap } = props
  const [menu, setMenu] = useState<MenuId>(null)
  const toggle = (m: MenuId) => () => setMenu((cur) => (cur === m ? null : m))
  const pick = <T,>(f?: (v: T) => void) => (v: T) => {
    setMenu(null)
    f?.(v)
  }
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
          {onNew && (
            <Menu label="New ▾" open={menu === 'new'} onToggle={toggle('new')} items={NEW_ITEMS} onPick={pick(onNew)} />
          )}
          {onBalance && (
            <Menu label="Balance ▾" open={menu === 'balance'} onToggle={toggle('balance')} items={BALANCE_ITEMS} onPick={pick(onBalance)} />
          )}
          {onStats && (
            <button className={statsOpen ? 'on' : ''} onClick={onStats}>
              Stats
            </button>
          )}
          {onSnap && (
            <button className={snap ? 'on' : ''} onClick={onSnap} title="Snap to grid (G)">
              Snap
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
