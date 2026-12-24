import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { FactoryCanvas } from './canvas/FactoryCanvas'
import { kindOf } from './canvas/geometry'
import { initialUi, type UiState } from './canvas/interact'
import { applyBalance, applyBalanceAtStart, editBalance, newWorld, refreshCatalog, resetBalance, type NewKind } from './balance'
import { ask, client, command, connect, say } from './engineClient'
import { Hud, type BalanceAction } from './panels/Hud'
import { LoosePanel } from './panels/LoosePanel'
import { NodePanel } from './panels/NodePanel'
import { Palette } from './panels/Palette'
import { StatsPanel } from './panels/StatsPanel'
import { StatusBar } from './panels/StatusBar'
import { show } from './panels/format'
import type { History } from './protocol'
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
    connect()
      .then(applyBalanceAtStart)
      .catch((e) => say(String(e)))
  }, [])
  useAutosave()
  const [statsOpen, setStatsOpen] = useState(!!window.sg?.devStats)
  // Grid snapping: on unless the player turned it off (remembered between sessions).
  const [snap, setSnap] = useState(() => localStorage.getItem('sg.snap') !== '0')
  const toggleSnap = (): void =>
    setSnap((on) => {
      localStorage.setItem('sg.snap', on ? '0' : '1')
      return !on
    })
  const [history, setHistory] = useState<History>()
  // History: poll while the Stats panel is open, otherwise every 10 s for the node panel.
  useEffect(() => {
    let live = true
    const pull = (): void => {
      client
        .request({ cmd: 'history' })
        .then((h) => live && setHistory(h as History))
        .catch(() => {})
    }
    pull()
    const t = setInterval(pull, statsOpen ? 2000 : 10000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [statsOpen])

  const restart = async (): Promise<void> => {
    await window.sg.restart()
    try {
      await connect()
      const path = await window.sg.autosavePath()
      await client.request({ cmd: 'load', path }).catch(() => say('Restarted; no autosave to reload'))
      await refreshCatalog()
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
      await refreshCatalog()
      setTimeout(fit, 300)
    }
  }
  const startNew = async (kind: NewKind): Promise<void> => {
    await newWorld(kind)
    setTimeout(fit, 300)
  }
  const balance = (a: BalanceAction): void => {
    void (a === 'edit' ? editBalance() : a === 'apply' ? applyBalance() : resetBalance())
  }

  const sel = uiState.selection
  const node = sel.node ? s.layout.nodes.find((n) => n.id === sel.node) : undefined
  const def = node && s.catalog ? kindOf(s.catalog, node.kind) : undefined
  const nf = node ? s.frame?.nodes.find((n) => n.id === node.id) : undefined
  const link = sel.link ? s.layout.links.find((l) => l.id === sel.link) : undefined
  const loose = sel.link && !link ? s.layout.loose?.find((l) => l.id === sel.link) : undefined
  const msg = s.message && performance.now() - s.message.at < 5000 ? s.message.text : null

  return (
    <div className="app">
      <Hud frame={s.frame} stopped={s.engineStopped} send={(c) => void command(c)} onRestart={() => void restart()} onSave={() => void save()} onLoad={() => void load()} onFit={fit} statsOpen={statsOpen} onStats={() => setStatsOpen((o) => !o)} onNew={(k) => void startNew(k)} onBalance={balance} snap={snap} onSnap={toggleSnap} />
      {s.catalog ? <Palette catalog={s.catalog} /> : <div className="palette">Connecting…</div>}
      <main className="stage">
        <FactoryCanvas ui={ui} setUi={setUi} snap={snap} onToggleSnap={toggleSnap} />
        {msg && <div className="toast">{msg}</div>}
      </main>
      <aside className="side">
        {statsOpen ? (
          <StatsPanel history={history} />
        ) : node && def && s.catalog ? (
          <NodePanel
            node={node}
            def={def}
            frame={nf}
            knobs={nf?.knobs ?? {}}
            modules={s.catalog.modules}
            send={(c) => void command(c)}
            request={ask}
            util={history?.samples[history.samples.length - 1]?.machines[node.id]}
          />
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
            <div className="dim">Double-click the line to add a bend point; drag a handle to move it; double-click a handle to remove it.</div>
            {(link.via?.length ?? 0) > 0 && (
              <button onClick={() => void command({ cmd: 'route', link: link.id, via: [] })}>Straighten</button>
            )}
            <button onClick={() => void command({ cmd: 'disconnect', link: link.id })}>Disconnect</button>
          </div>
        ) : loose ? (
          <LoosePanel
            line={loose}
            items={loose.kind === 'belt' ? s.frame?.belts.find((b) => b.id === loose.id)?.items.length : undefined}
            send={(c) => void command(c)}
          />
        ) : (
          <div className="dim">Select a part to see its panel.{s.engineVersion && <div>Engine {s.engineVersion}</div>}</div>
        )}
      </aside>
      <StatusBar frame={s.frame} />
    </div>
  )
}
