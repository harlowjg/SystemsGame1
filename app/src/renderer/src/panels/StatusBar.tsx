import type React from 'react'
import type { Frame } from '../protocol'
import { fixed } from './format'

/**
 * The bottom bar: sun, wind and every power network in fixed-width fields
 * (monospaced, fixed decimals), so nothing moves while the numbers change.
 */
export function StatusBar({ frame }: { frame?: Frame }): React.JSX.Element {
  const field = (key: string, text: string, cls = ''): React.JSX.Element => (
    <span key={key} className={`field ${cls}`.trim()}>
      {text}
    </span>
  )
  const nets = frame?.nets ?? []
  return (
    <footer className="status">
      {field('sun', `Sun ${fixed(frame?.sun_pct, '%', 3)}`)}
      {field('wind', `Wind ${fixed(frame?.wind_pct, '%', 3)}`)}
      {frame && nets.length === 0 && field('none', 'No power networks', 'dim')}
      {nets.map((n) =>
        field(
          `net${n.id}`,
          [
            `${String(n.v_nom).padStart(2)} V`,
            fixed(n.v, 'V', 5),
            `${fixed(n.w_gen, 'W', 5)} in`,
            `${fixed(n.w_use, 'W', 5)} out`,
            `${fixed(n.r_pct, '%', 3)} power`,
            `batt ${fixed(n.batt_pct, 'batt%', 5)}`
          ].join(' │ '),
          (n.r_pct ?? 100) < 95 ? 'net short' : 'net'
        )
      )}
    </footer>
  )
}
