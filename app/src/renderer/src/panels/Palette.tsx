import type React from 'react'
import type { Catalog } from '../protocol'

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
  return (
    <div className="palette">
      <div className="panel-title">Parts</div>
      {catalog.kinds.map((k) => item(k.name, { kind: k.kind }, k.kind))}
      <div className="panel-title">Modules</div>
      {catalog.modules.map((m) => item(m.name, { module: m.id }, m.id))}
      <div className="hint">Drag onto the canvas. Drag from a port to a port to connect (ports that fit light up). Double-click a line to bend it. Delete removes, Esc cancels, G snaps to the grid, F fits the view.</div>
    </div>
  )
}
