// The side panel for a set-aside line: what it is, how to plug it back in, and Disconnect.
import type React from 'react'
import type { LayoutLoose } from '../protocol'

export function LoosePanel(props: { line: LayoutLoose; items?: number; send: (c: Record<string, unknown>) => void }): React.JSX.Element {
  const { line, items, send } = props
  return (
    <div className="node-panel">
      <div className="panel-heading">{line.kind} <span className="dim">{line.id}</span></div>
      <div>Set aside: carries nothing.</div>
      {items !== undefined && <div>{`${items} items`}</div>}
      <div className="dim">Drag a free end onto a port to plug it in; Ctrl+drag a plugged end to free it.</div>
      <button onClick={() => send({ cmd: 'disconnect', link: line.id })}>Disconnect</button>
    </div>
  )
}
