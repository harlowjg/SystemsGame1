import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ScriptRunner } from './devScript'
import { EngineHandle, enginePath, referenceScriptPath, startEngine } from './engine'

let win: BrowserWindow | null = null
let engine: EngineHandle | null = null
let runner: ScriptRunner | null = null
const smoke = !!process.env.SG_SMOKE

function launchEngine(): void {
  const exe = enginePath(app.getAppPath(), app.isPackaged, process.resourcesPath)
  engine = startEngine(
    exe,
    (line) => {
      runner?.onLine(line)
      if (smoke && line.includes('"main-ping"')) {
        console.log('SMOKE', line)
        app.quit()
      }
      win?.webContents.send('sg:line', line)
    },
    (code, tail) => {
      engine = null
      if (smoke) {
        console.log('SMOKE engine exited', code, tail.join(' | '))
        app.exit(1)
      }
      win?.webContents.send('sg:engine-exit', { code, stderrTail: tail, exe })
    }
  )
  runner = new ScriptRunner((o) => engine?.send(o))
  engine.send({ cmd: 'ping', id: 'main-ping' })
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: !smoke && !process.env.SG_SHOT,
    backgroundColor: '#14151f',
    title: 'SystemsGame',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

ipcMain.on('sg:send', (_e, obj: object) => engine?.send(obj))
ipcMain.on('sg:ready', async () => {
  if (process.env.SG_SCRIPT && runner) {
    await runner.run(process.env.SG_SCRIPT)
    engine?.send({ cmd: 'speed', value: Number(process.env.SG_SPEED ?? 20) })
  }
  const shot = process.env.SG_SHOT
  if (shot && win) {
    setTimeout(async () => {
      const img = await win!.webContents.capturePage()
      writeFileSync(shot, img.toPNG())
      console.log('SHOT', shot)
      app.quit()
    }, Number(process.env.SG_SHOT_DELAY ?? 4000))
  }
})
ipcMain.handle('sg:restart', () => {
  engine?.stop()
  launchEngine()
})
// A fresh slice world, the balance file (if given) before anything is placed, then the script.
ipcMain.handle('sg:run-reference', async (_e, balance?: string) => {
  if (!runner) return ['engine not running']
  const path = referenceScriptPath(app.getAppPath(), app.isPackaged, process.resourcesPath)
  const reqs = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>[]
  const tune = balance ? [{ cmd: 'tune', path: balance }] : []
  return runner.runAll([{ cmd: 'new', scenario: 'slice' }, ...tune, ...reqs])
})
ipcMain.handle('sg:balance-path', () => join(app.getPath('userData'), 'balance.toml'))
ipcMain.handle('sg:exists', (_e, p: string) => existsSync(p))
ipcMain.handle('sg:open-path', async (_e, p: string) => {
  const err = await shell.openPath(p)
  // No program is set for .toml on many machines: show the file in its folder instead.
  if (err) shell.showItemInFolder(p)
  return err
})
ipcMain.handle('sg:autosave-path', () => join(app.getPath('userData'), 'autosave.json'))
ipcMain.handle('sg:choose-save', async () => {
  const r = await dialog.showSaveDialog(win!, { filters: [{ name: 'SystemsGame save', extensions: ['json'] }] })
  return r.canceled ? null : r.filePath
})
ipcMain.handle('sg:choose-load', async () => {
  const r = await dialog.showOpenDialog(win!, {
    properties: ['openFile'],
    filters: [{ name: 'SystemsGame save', extensions: ['json'] }]
  })
  return r.canceled ? null : r.filePaths[0]
})

app.whenReady().then(() => {
  createWindow()
  launchEngine()
})
app.on('window-all-closed', () => {
  engine?.stop()
  app.quit()
})
