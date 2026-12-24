import type React from 'react'
import { useState } from 'react'
import { GROUPS, groupColour } from '../canvas/style'
import type { Catalog, Category } from '../protocol'

const CLOSED_KEY = 'sg.palette.closed'

function loadClosed(): Category[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(v) ? (v as Category[]) : []
  } catch {
    return []
  }
}

export const DND_TYPE = 'application/x-systemsgame'

export function Palette({ catalog }: { catalog: Catalog }): React.JSX.Element {
  const item = (label: string, payload: object, key: string): React.JSX.Element => (
    <div
      key={key}
      className="palette-item"
      draggable
      onDragStart={(e) => e.dataTransfer.setData(DND_TYPE, JSON.stringify(payload))}
    >
      {label}
    </div>
  )
  const [closed, setClosed] = useState<Category[]>(loadClosed)
  const toggle = (c: Category): void => {
    const next = closed.includes(c) ? closed.filter((x) => x !== c) : [...closed, c]
    setClosed(next)
    localStorage.setItem(CLOSED_KEY, JSON.stringify(next))
  }
  const kinds = [...catalog.kinds].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  return (
    <div className="palette">
      <div className="panel-title">Parts</div>
      {GROUPS.map(({ category, title }) => {
        const mine = kinds.filter((k) => (k.category ?? 'logistics') === category)
        const mods = category === 'control' ? catalog.modules : []
        if (mine.length === 0 && mods.length === 0) return null
        const open = !closed.includes(category)
        return (
          <div key={category} className="palette-group">
            <div className="palette-group-head" role="button" aria-expanded={open} onClick={() => toggle(category)}>
              <span className="palette-swatch" style={{ background: groupColour(category) }} />
              {title}
            </div>
            {open && mine.map((k) => item(k.name, { kind: k.kind }, k.kind))}
            {open && mods.map((m) => item(m.name, { module: m.id }, m.id))}
          </div>
        )
      })}
      <div className="hint">Drag onto the canvas. Drag from a port to a port to connect (ports that fit light up). Double-click a line to bend it. Ctrl+drag a plugged line to unplug or move it; drop it on empty floor to set it aside. Delete removes, Esc cancels, G snaps to the grid, F fits the view.</div>
    </div>
  )
}
