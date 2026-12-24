import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { FactoryCanvas } from './canvas/FactoryCanvas'
import { initialUi, type UiState } from './canvas/interact'
import { connect, say } from './engineClient'
import { Palette } from './panels/Palette'
import { useStore } from './store'

export function App(): React.JSX.Element {
  const s = useStore()
  const ui = useRef<UiState>({ ...initialUi(), camera: { x: 40, y: 40, zoom: 1 } })
  const [uiState, setUi] = useState<UiState>(ui.current)
  useEffect(() => {
    connect().catch((e) => say(String(e)))
  }, [])
  const msg = s.message && performance.now() - s.message.at < 5000 ? s.message.text : null
  return (
    <div className="app">
      {s.catalog ? <Palette catalog={s.catalog} /> : <div className="palette">Connecting…</div>}
      <main className="stage">
        <FactoryCanvas ui={ui} setUi={setUi} />
        {msg && <div className="toast">{msg}</div>}
      </main>
      <aside className="side" data-selected={uiState.selection.node ?? uiState.selection.link ?? ''} />
    </div>
  )
}
