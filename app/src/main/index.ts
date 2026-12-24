import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { EngineHandle, enginePath, startEngine } from './engine'

let win: BrowserWindow | null = null
let engine: EngineHandle | null = null
const smoke = !!process.env.SG_SMOKE

function launchEngine(): void {
  const exe = enginePath(app.getAppPath(), app.isPackaged, process.resourcesPath)
  engine = startEngine(
    exe,
    (line) => {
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
  engine.send({ cmd: 'ping', id: 'main-ping' })
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: !smoke,
    backgroundColor: '#14151f',
    title: 'SystemsGame',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

ipcMain.on('sg:send', (_e, obj: object) => engine?.send(obj))
ipcMain.handle('sg:restart', () => {
  engine?.stop()
  launchEngine()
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
