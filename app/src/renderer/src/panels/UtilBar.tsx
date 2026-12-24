import type React from 'react'
import { STATE_ORDER, STYLE } from '../canvas/style'
import type { MState } from '../protocol'

/** Share of time in each state as one stacked bar (shares from the engine). */
export function UtilBar({ share, pct }: { share: Record<string, number>; pct: Record<string, number> }): React.JSX.Element {
  const states = STATE_ORDER.filter((s) => (share[s] ?? 0) > 0)
  return (
    <div className="util" role="img" aria-label={states.map((s) => `${s} ${(pct[s] ?? 0).toFixed(0)} %`).join(', ')}>
      {states.map((s) => (
        <span
          key={s}
          className="util-seg"
          title={`${s} ${(pct[s] ?? 0).toFixed(0)} %`}
          style={{ flexGrow: share[s], background: STYLE.state[s as MState] }}
        />
      ))}
    </div>
  )
}

/** The legend for utilisation bars: every state with its colour. */
export function UtilLegend(): React.JSX.Element {
  return (
    <div className="util-legend">
      {STATE_ORDER.map((s) => (
        <span key={s}>
          <i style={{ background: STYLE.state[s] }} />
          {s}
        </span>
      ))}
    </div>
  )
}
