// Electron shell for Alark: one window, zips the server + UI into an app.
import { app, BrowserWindow, shell } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer } from '../server.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
let win = null
let srv = null

async function boot() {
  if (!srv) srv = await startServer({ port: Number(process.env.FEISHU_HUB_PORT || 0) })
  win = new BrowserWindow({
    width: 1260,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: 'Alark',
    backgroundColor: '#f6f7f9',
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  win.once('ready-to-show', () => win.show())
  win.loadURL(srv.url)

  // lark-cli 的授权页、二维码链接都交给系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(srv.url)) {
      event.preventDefault()
      if (/^https?:\/\//.test(url)) shell.openExternal(url)
    }
  })
  win.on('closed', () => { win = null })
}

app.whenReady().then(boot)
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('activate', () => { if (!win) boot() })
app.on('before-quit', () => { srv?.close?.() })
