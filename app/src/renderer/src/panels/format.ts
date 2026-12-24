/** Show an engine number as sent, trimmed to at most two decimals (no other arithmetic). */
export function show(v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return '—'
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}

export type Unit = 'W' | 'A' | 'V' | '%' | 'batt%' | 'kg' | 'kg/min' | 'items'
const DECIMALS: Record<Unit, number> = { W: 0, A: 2, V: 2, '%': 0, 'batt%': 1, kg: 1, 'kg/min': 1, items: 0 }
const UNIT_TEXT: Record<Unit, string> = { W: 'W', A: 'A', V: 'V', '%': '%', 'batt%': '%', kg: 'kg', 'kg/min': 'kg/min', items: 'items' }

/**
 * An engine number with a fixed number of decimals for its unit, left-padded to
 * `width` characters, then the unit. Missing or non-finite values show "—" in the
 * same width, so text never jumps while numbers change. Formatting only.
 */
export function fixed(v: number | null | undefined, unit: Unit, width = 0): string {
  const num = v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(DECIMALS[unit])
  return `${num.padStart(width)} ${UNIT_TEXT[unit]}`
}

/** The Unit for a catalog readout unit string, if it is one we format. */
export function unitOf(u: string): Unit | undefined {
  return u in DECIMALS ? (u as Unit) : undefined
}

/** A catalog readout with its unit's fixed decimals (other units: two decimals). */
export function readoutText(v: number | null | undefined, unit: string): string {
  const u = unitOf(unit)
  if (u) return fixed(v, u)
  const num = v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(2)
  return `${num} ${unit}`.trimEnd()
}
