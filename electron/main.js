// Electron shell for Alark: menu-bar app with one window (no Dock icon).
import { app, BrowserWindow, shell, Tray, Menu, nativeImage } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer } from '../server.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
let win = null
let srv = null
let tray = null
let quitting = false

async function boot() {
  if (!srv) srv = await startServer({ port: Number(process.env.FEISHU_HUB_PORT || 0) })
  if (win) return win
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
  win.once('ready-to-show', () => {
    if (!quitting) {
      win.show()
      win.focus()
    }
  })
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
  // Closing the window hides it; the app keeps running in the menu bar.
  win.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => { win = null })
  return win
}

async function showWindow() {
  if (!win) await boot()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  try { app.focus({ steal: true }) } catch {}
}

function createTray() {
  if (tray) return
  const iconPath = path.join(__dirname, '..', 'assets', 'trayTemplate.png')
  const icon = nativeImage.createFromPath(iconPath)
  icon.setTemplateImage(true)
  tray = new Tray(icon)
  tray.setToolTip('Alark')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开 Alark', click: () => { showWindow() } },
    { type: 'separator' },
    { label: '退出 Alark', click: () => { quitting = true; app.quit() } },
  ]))
  tray.on('double-click', () => { showWindow() })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => { showWindow() })

  app.whenReady().then(async () => {
    // Menu-bar only: hide the Dock icon (also set by LSUIElement in Info.plist).
    if (process.platform === 'darwin' && app.dock) {
      try { app.dock.hide() } catch {}
    }
    createTray()
    await boot()
  })

  // On macOS keep running in the menu bar even when the window is closed.
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('activate', () => { showWindow() })
  app.on('before-quit', () => { quitting = true; srv?.close?.() })
}
