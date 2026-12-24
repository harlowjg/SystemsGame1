import type React from 'react'
import { useState } from 'react'
import { STYLE } from '../canvas/style'
import type { History, Sample } from '../protocol'
import { fixed } from './format'
import { UtilBar, UtilLegend } from './UtilBar'

interface Series {
  name: string
  color: string
  values: (number | null)[]
}

const W = 248
const H = 92
const TOP = 12
const BOTTOM = 14

/**
 * One line chart, one y-axis. The only numbers written are sample values
 * (the series' lowest and highest, and the hovered sample), formatted only.
 */
function LineChart({ title, series, clocks, format }: { title: string; series: Series[]; clocks: string[]; format: (v: number) => string }): React.JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const n = clocks.length
  const vals = series.flatMap((s) => s.values).filter((v): v is number => v !== null && Number.isFinite(v))
  const lo = vals.length ? Math.min(...vals) : 0
  const hi = vals.length ? Math.max(...vals) : 0
  const span = hi - lo || 1
  const x = (i: number): number => (n <= 1 ? W / 2 : (i / (n - 1)) * W)
  const y = (v: number): number => TOP + (1 - (v - lo) / span) * (H - TOP - BOTTOM)
  const onMove = (e: React.MouseEvent<SVGSVGElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    const fx = r.width ? (e.clientX - r.left) / r.width : 0
    setHover(n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(fx * (n - 1)))))
  }
  return (
    <figure className="chart-box">
      <figcaption>{title}</figcaption>
      {series.length >= 2 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.name}>
              <i style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <svg className="chart" viewBox={`-4 0 ${W + 40} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={y(lo)} y2={y(lo)} stroke={STYLE.chart.axis} strokeWidth={1} />
        <line x1={0} x2={W} y1={y(hi)} y2={y(hi)} stroke={STYLE.chart.grid} strokeWidth={1} />
        {vals.length > 0 && (
          <>
            <text className="value" x={0} y={y(hi) - 3} fill={STYLE.chart.ink2}>{format(hi)}</text>
            {hi !== lo && <text className="value" x={0} y={y(lo) - 3} fill={STYLE.chart.ink2}>{format(lo)}</text>}
          </>
        )}
        {series.map((s) => (
          <polyline
            key={s.name}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={s.values.flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [`${x(i)},${y(v)}`])).join(' ')}
          />
        ))}
        {series.length >= 2 &&
          series.map((s) => {
            const last = s.values[n - 1]
            return last === null || last === undefined ? null : (
              <text key={s.name} className="name" x={W + 4} y={y(last) + 3} fill={STYLE.chart.ink2}>{s.name}</text>
            )
          })}
        <text className="axis" x={0} y={H - 2} fill={STYLE.chart.ink2}>{clocks[0]}</text>
        <text className="axis" x={W} y={H - 2} textAnchor="end" fill={STYLE.chart.ink2}>{clocks[n - 1]}</text>
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={H - BOTTOM} stroke={STYLE.chart.ink2} strokeWidth={1} />}
      </svg>
      {hover !== null && (
        <div className="tip">
          <b>{clocks[hover]}</b>
          {series.map((s) => (
            <span key={s.name}>
              <i style={{ background: s.color }} />
              {s.name}: {s.values[hover] === null ? '—' : format(s.values[hover] as number)}
            </span>
          ))}
        </div>
      )}
    </figure>
  )
}

const dayClock = (s: Sample): string => s.clock

export function StatsPanel({ history }: { history?: History }): React.JSX.Element {
  const samples = history?.samples ?? []
  if (samples.length === 0) {
    return (
      <div className="stats">
        <div className="panel-heading">Stats</div>
        <div className="dim">No samples yet (one every 10 game minutes)</div>
      </div>
    )
  }
  const clocks = samples.map(dayClock)
  const netIds = [...new Set(samples.flatMap((s) => s.nets.map((n) => n.id)))].sort((a, b) => a - b)
  const net = (s: Sample, id: number) => s.nets.find((n) => n.id === id)
  const vNom = (id: number): number => samples.map((s) => net(s, id)?.v_nom).find((v) => v !== undefined) ?? 0
  const battNets = netIds.filter((id) => samples.some((s) => (net(s, id)?.batt_pct ?? null) !== null))
  const last = samples[samples.length - 1]
  const W_ = (v: number): string => fixed(v, 'W')
  return (
    <div className="stats">
      <div className="panel-heading">Stats</div>
      {netIds.map((id) => (
        <LineChart
          key={`net${id}`}
          title={`${vNom(id)} V network (W)`}
          clocks={clocks}
          format={W_}
          series={[
            { name: 'in', color: STYLE.series[0], values: samples.map((s) => net(s, id)?.w_gen ?? null) },
            { name: 'out', color: STYLE.series[1], values: samples.map((s) => net(s, id)?.w_use ?? null) }
          ]}
        />
      ))}
      {battNets.length > 0 && (
        <LineChart
          title="Battery (%)"
          clocks={clocks}
          format={(v) => fixed(v, 'batt%')}
          series={battNets.map((id, i) => ({ name: `${vNom(id)} V`, color: STYLE.series[i % STYLE.series.length], values: samples.map((s) => net(s, id)?.batt_pct ?? null) }))}
        />
      )}
      <LineChart title="Frames shipped" clocks={clocks} format={(v) => String(v)} series={[{ name: 'frames', color: STYLE.series[0], values: samples.map((s) => s.goal) }]} />
      <LineChart title="Frames per game hour" clocks={clocks} format={(v) => fixed(v, 'items')} series={[{ name: 'per hour', color: STYLE.series[0], values: samples.map((s) => s.goal_per_h) }]} />
      {Object.keys(last.waste_kg ?? {}).length > 0 && (
        <>
          <div className="panel-heading">Waste, last 10 game min</div>
          {Object.keys(last.waste_kg ?? {})
            .sort()
            .map((m) => (
              <div key={m} className="waste-row">{`${m} ${fixed(last.waste_window_kg?.[m] ?? 0, 'kg')} / 10 min · ${fixed(last.waste_kg?.[m], 'kg')} total`}</div>
            ))}
        </>
      )}
      <div className="panel-heading">Machines, last 10 game min</div>
      <UtilLegend />
      {Object.entries(last.machines).map(([id, m]) => (
        <div key={id} className="util-row">
          <span className="util-name">{m.kind} <span className="dim">{id}</span></span>
          <UtilBar share={m.share} pct={m.share_pct} />
          <span className="util-made">{fixed(m.made, m.kind === 'hematite-source' || m.kind === 'smelter' ? 'kg' : 'items')}</span>
        </div>
      ))}
      <details>
        <summary>Table</summary>
        <table className="samples">
          <thead>
            <tr>
              <th>Time</th>
              <th>Frames</th>
              {netIds.map((id) => <th key={id}>{vNom(id)} V in / out</th>)}
            </tr>
          </thead>
          <tbody>
            {samples.map((s) => (
              <tr key={s.t}>
                <td>{`D${s.day} ${s.clock}`}</td>
                <td>{s.goal ?? '—'}</td>
                {netIds.map((id) => {
                  const q = net(s, id)
                  return <td key={id}>{q ? `${fixed(q.w_gen, 'W')} / ${fixed(q.w_use, 'W')}${q.batt_pct === null ? '' : ` · ${fixed(q.batt_pct, 'batt%')}`}` : '—'}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
