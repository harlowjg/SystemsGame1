import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { FactoryCanvas } from './canvas/FactoryCanvas'
import { kindOf } from './canvas/geometry'
import { initialUi, type UiState } from './canvas/interact'
import { client, command, connect, say } from './engineClient'
import { Hud } from './panels/Hud'
import { NodePanel } from './panels/NodePanel'
import { Palette } from './panels/Palette'
import { StatusBar } from './panels/StatusBar'
import { show } from './panels/format'
import { store, useStore } from './store'

function fit(): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }))
}

/** Save to the autosave file once per game hour. */
function useAutosave(): void {
  useEffect(() => {
    let lastHour = -1
    let path: string | null = null
    void window.sg.autosavePath().then((p) => (path = p))
    return store.subscribe(() => {
      const f = store.get().frame
      if (!f || !path) return
      const hour = Math.floor(f.t / 3600)
      if (lastHour >= 0 && hour !== lastHour) void client.request({ cmd: 'save', path }).catch(() => {})
      lastHour = hour
    })
  }, [])
}

export function App(): React.JSX.Element {
  const s = useStore()
  const ui = useRef<UiState>({ ...initialUi(), camera: { x: 40, y: 40, zoom: 1 } })
  const [uiState, setUi] = useState<UiState>(ui.current)
  useEffect(() => {
    connect().catch((e) => say(String(e)))
  }, [])
  useAutosave()

  const restart = async (): Promise<void> => {
    await window.sg.restart()
    try {
      await connect()
      const path = await window.sg.autosavePath()
      await client.request({ cmd: 'load', path }).catch(() => say('Restarted; no autosave to reload'))
    } catch (e) {
      say(String(e))
    }
  }
  const save = async (): Promise<void> => {
    const path = await window.sg.chooseSave()
    if (path) await command({ cmd: 'save', path })
  }
  const load = async (): Promise<void> => {
    const path = await window.sg.chooseLoad()
    if (path) {
      await command({ cmd: 'load', path })
      setTimeout(fit, 300)
    }
  }

  const sel = uiState.selection
  const node = sel.node ? s.layout.nodes.find((n) => n.id === sel.node) : undefined
  const def = node && s.catalog ? kindOf(s.catalog, node.kind) : undefined
  const nf = node ? s.frame?.nodes.find((n) => n.id === node.id) : undefined
  const link = sel.link ? s.layout.links.find((l) => l.id === sel.link) : undefined
  const msg = s.message && performance.now() - s.message.at < 5000 ? s.message.text : null

  return (
    <div className="app">
      <Hud frame={s.frame} stopped={s.engineStopped} send={(c) => void command(c)} onRestart={() => void restart()} onSave={() => void save()} onLoad={() => void load()} onFit={fit} />
      {s.catalog ? <Palette catalog={s.catalog} /> : <div className="palette">Connecting…</div>}
      <main className="stage">
        <FactoryCanvas ui={ui} setUi={setUi} />
        {msg && <div className="toast">{msg}</div>}
      </main>
      <aside className="side">
        {node && def && s.catalog ? (
          <NodePanel node={node} def={def} frame={nf} knobs={nf?.knobs ?? {}} modules={s.catalog.modules} send={(c) => void command(c)} />
        ) : link ? (
          <div className="node-panel">
            <div className="panel-heading">{link.kind} <span className="dim">{link.id}</span></div>
            <div>Length {show(link.length)} px</div>
            {link.kind === 'pipe' && (() => {
              const p = s.frame?.pipes.find((q) => q.id === link.id)
              return p ? <div>{`${show(p.rate)} kg/min ${p.element}`}</div> : null
            })()}
            {link.kind === 'belt' && (() => {
              const b = s.frame?.belts.find((q) => q.id === link.id)
              return b ? <div>{`${b.items.length} items${b.blocked ? ' · backed up' : ''}`}</div> : null
            })()}
            <button onClick={() => void command({ cmd: 'disconnect', link: link.id })}>Disconnect</button>
          </div>
        ) : (
          <div className="dim">Select a part to see its panel.{s.engineVersion && <div>Engine {s.engineVersion}</div>}</div>
        )}
      </aside>
      <StatusBar frame={s.frame} />
    </div>
  )
}
