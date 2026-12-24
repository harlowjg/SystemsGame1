// Latest catalog / layout / frame from the engine, plus app-level status. Holds only engine values.
import { useSyncExternalStore } from 'react'
import type { Catalog, Frame, Layout } from './protocol'

export interface EngineStopped {
  code: number | null
  stderrTail: string[]
  exe: string
}

export interface AppState {
  catalog?: Catalog
  layout: Layout
  frame?: Frame
  /** performance.now() when the latest frame arrived (for item animation only). */
  frameAt: number
  engineVersion?: string
  engineStopped?: EngineStopped
  message?: { text: string; at: number }
}

type Listener = () => void

export class Store {
  private state: AppState = { layout: { type: 'layout', seq: 0, nodes: [], links: [] }, frameAt: 0 }
  private listeners = new Set<Listener>()

  get = (): AppState => this.state

  set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
}

export const store = new Store()

export function useStore(s: Store = store): AppState {
  return useSyncExternalStore(s.subscribe, s.get)
}
