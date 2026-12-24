import type React from 'react'
import { useEffect, useRef } from 'react'
import { command } from '../engineClient'
import { store } from '../store'
import { DND_TYPE } from '../panels/Palette'
import { draw } from './draw'
import { reduce, type PointerEv, type UiState } from './interact'

export interface FactoryCanvasProps {
  ui: React.MutableRefObject<UiState>
  setUi: (s: UiState) => void
  snap?: boolean
  onToggleSnap?: () => void
}

export function FactoryCanvas({ ui, setUi, snap, onToggleSnap }: FactoryCanvasProps): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let raf = 0
    const loop = (): void => {
      const c = ref.current
      const s = store.get()
      if (c && s.catalog) {
        const dpr = window.devicePixelRatio || 1
        const w = Math.floor(c.clientWidth * dpr)
        const h = Math.floor(c.clientHeight * dpr)
        if (c.width !== w || c.height !== h) {
          c.width = w
          c.height = h
        }
        draw(c.getContext('2d')!, { catalog: s.catalog, layout: s.layout, frame: s.frame, frameAt: s.frameAt, ui: ui.current, now: performance.now() })
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [ui])

  const dispatch = (ev: PointerEv): void => {
    const s = store.get()
    if (!s.catalog) return
    const c = ref.current
    const viewport = c ? { w: c.clientWidth, h: c.clientHeight } : undefined
    const r = reduce(ui.current, ev, { layout: s.layout, catalog: s.catalog, viewport, snap })
    ui.current = r.state
    setUi(r.state)
    r.cmds.forEach((c) => void command(c))
  }
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const b = ref.current!.getBoundingClientRect()
    return { x: e.clientX - b.left, y: e.clientY - b.top }
  }

  // Fit the first non-empty layout into view (until the user moves the camera themselves).
  // Debounced so a burst of layouts (a load, a script) settles first; happens once.
  const fitted = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    let seq = -1
    return store.subscribe(() => {
      const s = store.get()
      if (fitted.current || !s.catalog || s.layout.nodes.length === 0 || s.layout.seq === seq) return
      seq = s.layout.seq
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        fitted.current = true
        dispatch({ type: 'key', x: 0, y: 0, button: 0, key: 'f' })
      }, 800)
    })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return
      if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.metaKey) {
        onToggleSnap?.()
        return
      }
      dispatch({ type: 'key', x: 0, y: 0, button: 0, key: e.key })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <canvas
      ref={ref}
      className="factory"
      tabIndex={0}
      onPointerDown={(e) => {
        ref.current?.setPointerCapture(e.pointerId)
        dispatch({ type: 'down', ...local(e), button: e.button, ctrl: e.ctrlKey })
      }}
      onPointerMove={(e) => dispatch({ type: 'move', ...local(e), button: e.button })}
      onPointerUp={(e) => dispatch({ type: 'up', ...local(e), button: e.button })}
      onDoubleClick={(e) => dispatch({ type: 'dblclick', ...local(e), button: 0 })}
      onWheel={(e) => dispatch({ type: 'wheel', ...local(e), button: 0, deltaY: e.deltaY })}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const raw = e.dataTransfer.getData(DND_TYPE)
        if (raw) dispatch({ type: 'drop', ...local(e), button: 0, palette: JSON.parse(raw) })
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  )
}
