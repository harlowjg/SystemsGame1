/** Show an engine number as sent, trimmed to at most two decimals (no other arithmetic). */
export function show(v: number | undefined): string {
  if (v === undefined || Number.isNaN(v)) return '—'
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}
