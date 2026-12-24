import { contextBridge, ipcRenderer } from 'electron'

export interface EngineExit {
  code: number | null
  stderrTail: string[]
  exe: string
}

const api = {
  send: (obj: object): void => ipcRenderer.send('sg:send', obj),
  onLine: (cb: (line: string) => void): void => {
    ipcRenderer.on('sg:line', (_e, line: string) => cb(line))
  },
  onEngineExit: (cb: (info: EngineExit) => void): void => {
    ipcRenderer.on('sg:engine-exit', (_e, info: EngineExit) => cb(info))
  },
  restart: (): Promise<void> => ipcRenderer.invoke('sg:restart'),
  autosavePath: (): Promise<string> => ipcRenderer.invoke('sg:autosave-path'),
  chooseSave: (): Promise<string | null> => ipcRenderer.invoke('sg:choose-save'),
  chooseLoad: (): Promise<string | null> => ipcRenderer.invoke('sg:choose-load'),
  ready: (): void => ipcRenderer.send('sg:ready'),
  /** Developer aid: SG_STATS=1 opens the Stats panel on start (for screenshots). */
  devStats: process.env.SG_STATS === '1',
  /**
   * Starts a slice world, applies the balance file if given, and builds the reference line from
   * the bundled script. Resolves to the engine's refusals, if any.
   */
  runReference: (balance?: string): Promise<string[]> => ipcRenderer.invoke('sg:run-reference', balance),
  balancePath: (): Promise<string> => ipcRenderer.invoke('sg:balance-path'),
  exists: (p: string): Promise<boolean> => ipcRenderer.invoke('sg:exists', p),
  /** Opens a file in the system's editor; resolves to '' or the reason it could not. */
  openPath: (p: string): Promise<string> => ipcRenderer.invoke('sg:open-path', p)
}

export type SgApi = typeof api
contextBridge.exposeInMainWorld('sg', api)
