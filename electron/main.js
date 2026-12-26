// Electron shell for Alark: menu-bar app with a compact popover and a full panel.
import { app, BrowserWindow, shell, Tray, Menu, nativeImage, ipcMain, screen, net } from 'electron'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import liquidGlass from 'electron-liquid-glass'
import { startServer } from '../server.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PRELOAD = path.join(__dirname, 'preload.cjs')
const REPO_LATEST = 'https://api.github.com/repos/MontageJourney/alark/releases/latest'
const REPO_RELEASES_LATEST = 'https://github.com/MontageJourney/alark/releases/latest'
const REPO_RELEASES_ATOM = 'https://github.com/MontageJourney/alark/releases.atom'
const UPDATE_TIMEOUT_MS = 4500
// LaunchAgent: open Alark quietly at login with `--hidden` so no Panel/Popover appears.
const AUTOSTART_LABEL = 'com.alark.app.autostart'
const AUTOSTART_PREF = path.join(os.homedir(), '.alark', 'autostart.json')
const START_HIDDEN = process.argv.includes('--hidden')
const STARTED_AT = Date.now()
let hasUserInteracted = false
let lastTrayClick = 0
let activateTimer = null
let srv = null
let tray = null
let panelWin = null
let popoverWin = null
let quitting = false
let lastPopoverBlur = 0
const glassApplied = { popover: false, panel: false, settings: false }
let settingsWin = null
let popoverResizeTimer = null
let popoverFadeTimer = null
let popoverSlideOffset = 0
let dockVisible = false
let lastDockChange = 0
let dockTimer = null

function bindWindowShortcuts(win) {
  // Standard macOS Cmd+W should close/hide the focused window even though the
  // menu was intentionally trimmed down (no duplicate Close Window entries).
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.meta || input.control || input.alt || input.shift) return
    if (String(input.key || '').toLowerCase() !== 'w') return
    event.preventDefault()
    if (!win.isDestroyed()) win.close()
  })
}

function attachExternalLinks(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!srv || !url.startsWith(srv.url)) {
      event.preventDefault()
      if (/^https?:\/\//.test(url)) shell.openExternal(url)
    }
  })
}

function panelIsOpen() {
  return !!(panelWin && (panelWin.isVisible() || panelWin.isMinimized()))
}
function appWindowOpen() {
  return panelIsOpen() || !!(settingsWin && settingsWin.isVisible())
}

// Panel behaves like a regular app window: while it is open the app shows a
// Dock icon; once it is closed (hidden) Alark returns to menu-bar-only mode.
function syncDock() {
  if (process.platform !== 'darwin' || !app.dock) return
  clearTimeout(dockTimer)
  if (appWindowOpen()) {
    if (!dockVisible) {
      dockVisible = true
      lastDockChange = Date.now()
      try { Promise.resolve(app.dock.show()).catch(() => { dockVisible = false }) } catch { dockVisible = false }
    }
  } else if (dockVisible) {
    // Electron: dock.hide() within one second of another dock call is ignored.
    const wait = Math.max(0, 1100 - (Date.now() - lastDockChange))
    dockTimer = setTimeout(() => {
      if (appWindowOpen()) return
      dockVisible = false
      lastDockChange = Date.now()
      try { app.dock.hide() } catch {}
    }, wait)
  }
}

async function presentPanel() {
  if (!panelWin) return
  if (process.platform === 'darwin' && app.dock && !dockVisible) {
    dockVisible = true
    lastDockChange = Date.now()
    try { await app.dock.show() } catch { dockVisible = false }
  }
  if (panelWin.isMinimized()) panelWin.restore()
  panelWin.show()
  panelWin.focus()
  try { app.focus({ steal: true }) } catch {}
  syncDock()
}

function autostartSupported() {
  return process.platform === 'darwin' && app.isPackaged
}
function autostartPlistPath() {
  return path.join(os.homedir(), 'Library', 'LaunchAgents', `${AUTOSTART_LABEL}.plist`)
}
function autostartAppPath() {
  // process.execPath = <App>.app/Contents/MacOS/Alark
  return path.resolve(path.dirname(process.execPath), '..', '..')
}
function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}
function autostartPlistText() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${AUTOSTART_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(process.execPath)}</string>
    <string>--hidden</string>
  </array>
  <key>AssociatedBundleIdentifiers</key>
  <array>
    <string>com.alark.app</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
</dict>
</plist>
`
}
function readAutostartPref() {
  try {
    const data = JSON.parse(fs.readFileSync(AUTOSTART_PREF, 'utf8'))
    if (typeof data?.enabled === 'boolean') return data.enabled
  } catch {}
  return true // default enabled for existing/updated installs
}
function writeAutostartPref(enabled) {
  try {
    fs.mkdirSync(path.dirname(AUTOSTART_PREF), { recursive: true })
    fs.writeFileSync(AUTOSTART_PREF, JSON.stringify({ enabled: !!enabled }, null, 2) + '\n')
  } catch (err) {
    console.error('[alark] write autostart pref failed:', err.message)
  }
}
function autostartInstalled() {
  try { return fs.existsSync(autostartPlistPath()) } catch { return false }
}
function enableAutostart() {
  if (!autostartSupported()) return false
  try {
    const file = autostartPlistPath()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, autostartPlistText())
    return true
  } catch (err) {
    console.error('[alark] enable autostart failed:', err.message)
    return false
  }
}
function disableAutostart() {
  try { fs.rmSync(autostartPlistPath(), { force: true }) } catch {}
}
function syncAutostartOnStartup() {
  if (!autostartSupported()) return
  if (readAutostartPref()) enableAutostart()
  else disableAutostart()
}
function getAutostartState() {
  return { supported: autostartSupported(), enabled: autostartSupported() && autostartInstalled() }
}
function setAutostart(enabled) {
  if (!autostartSupported()) return { supported: false, enabled: false }
  const next = !!enabled
  if (next) enableAutostart()
  else disableAutostart()
  writeAutostartPref(next)
  return getAutostartState()
}

function createPanel() {
  if (panelWin) return panelWin
  panelWin = new BrowserWindow({
    width: 1120,
    height: 660,
    minWidth: 900,
    minHeight: 560,
    title: 'Alark',
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 20 },
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: true,
    hasShadow: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  if (typeof panelWin.setWindowButtonVisibility === 'function') panelWin.setWindowButtonVisibility(true)
  panelWin.once('ready-to-show', () => {
    if (!quitting && !START_HIDDEN) presentPanel()
  })
  panelWin.loadURL(`${srv.url}/`)
  panelWin.webContents.once('did-finish-load', () => applyWindowGlass(panelWin, 'panel', 14))
  attachExternalLinks(panelWin)
  bindWindowShortcuts(panelWin)
  // Closing the window hides it; the app keeps running in the menu bar.
  panelWin.on('close', (event) => {
    if (!quitting) { event.preventDefault(); panelWin.hide(); syncDock() }
  })
  panelWin.on('closed', () => { panelWin = null; syncDock() })
  for (const ev of ['show', 'hide', 'minimize', 'restore']) panelWin.on(ev, syncDock)
  return panelWin
}

// Real macOS 26+ Liquid Glass (NSGlassEffectView) through electron-liquid-glass;
// falls back to the native NSVisualEffectView material on older systems.
function applyWindowGlass(win, kind, cornerRadius) {
  if (!win || process.platform !== 'darwin' || glassApplied[kind]) return
  try {
    if (liquidGlass && liquidGlass.isGlassSupported && liquidGlass.isGlassSupported()) {
      const id = liquidGlass.addView(win.getNativeWindowHandle(), { cornerRadius })
      if (id >= 0) {
        glassApplied[kind] = true
        console.log(`[alark] native Liquid Glass applied (${kind}), id=`, id)
        return
      }
    }
  } catch (err) {
    console.error(`[alark] native Liquid Glass failed (${kind}):`, err?.message || err)
  }
  try {
    win.setVibrancy(kind === 'popover' ? 'popover' : 'under-window')
    glassApplied[kind] = true
  } catch {}
}

function openSettingsWindow(showSupport = false) {
  if (!srv) return
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show(); settingsWin.focus()
    if (showSupport) {
      const sendSupport = () => {
        if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('alark:open-support')
      }
      if (settingsWin.webContents.isLoading()) settingsWin.webContents.once('did-finish-load', sendSupport)
      else sendSupport()
    }
    return
  }
  settingsWin = new BrowserWindow({
    width: 680,
    height: 680,
    minWidth: 560,
    minHeight: 520,
    title: '设置',
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 20 },
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: true,
    hasShadow: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  if (typeof settingsWin.setWindowButtonVisibility === 'function') settingsWin.setWindowButtonVisibility(true)
  settingsWin.once('ready-to-show', () => {
    if (!quitting) { settingsWin.show(); settingsWin.focus(); try { app.focus({ steal: true }) } catch {} }
  })
  settingsWin.loadURL(`${srv.url}/settings${showSupport ? '?support=1' : ''}`)
  settingsWin.webContents.once('did-finish-load', () => applyWindowGlass(settingsWin, 'settings', 14))
  attachExternalLinks(settingsWin)
  bindWindowShortcuts(settingsWin)
  settingsWin.on('closed', () => { settingsWin = null; glassApplied.settings = false; syncDock() })
  settingsWin.on('show', syncDock)
  settingsWin.on('hide', syncDock)
  syncDock()
}

function createPopover() {
  if (popoverWin) return popoverWin
  popoverWin = new BrowserWindow({
    width: 420,
    height: 600,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  popoverWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  popoverWin.loadURL(`${srv.url}/popover`)
  popoverWin.webContents.once('did-finish-load', () => applyWindowGlass(popoverWin, 'popover', 18))
  attachExternalLinks(popoverWin)
  bindWindowShortcuts(popoverWin)
  popoverWin.on('blur', () => {
    if (quitting || !popoverWin || !popoverWin.isVisible()) return
    if (popoverWin.webContents.isDevToolsOpened()) return
    lastPopoverBlur = Date.now()
    hidePopover()
  })
  popoverWin.on('close', (event) => {
    if (!quitting) { event.preventDefault(); hidePopover(true) }
  })
  popoverWin.on('closed', () => { popoverWin = null; stopPopoverFade(); popoverSlideOffset = 0 })
  return popoverWin
}

function showPanel() {
  hasUserInteracted = true
  if (!srv) return
  if (!panelWin) { createPanel(); return }
  presentPanel()
}

function positionPopover() {
  if (!popoverWin || !tray) return
  const bounds = tray.getBounds()
  const [w, h] = popoverWin.getSize()
  const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y })
  const area = display.workArea
  let x = Math.round(bounds.x + bounds.width / 2 - w / 2)
  let y = Math.round(bounds.y + bounds.height + 6) + popoverSlideOffset
  x = Math.max(area.x + 8, Math.min(x, area.x + area.width - w - 8))
  y = Math.max(area.y + 8, Math.min(y, area.y + area.height - h - 8))
  popoverWin.setPosition(x, y, false)
}

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3) }
function stopPopoverFade() {
  if (popoverFadeTimer) { clearInterval(popoverFadeTimer); popoverFadeTimer = null }
}
function hidePopover(instant = false) {
  if (!popoverWin || popoverWin.isDestroyed()) return
  stopPopoverFade()
  if (!popoverWin.isVisible()) {
    popoverSlideOffset = 0
    try { popoverWin.setOpacity(1) } catch {}
    return
  }
  if (instant || quitting || process.env.ALARK_NO_ANIM) {
    popoverSlideOffset = 0
    try { popoverWin.setOpacity(1) } catch {}
    popoverWin.hide()
    return
  }
  const fromOpacity = popoverWin.getOpacity()
  const fromSlide = popoverSlideOffset
  const start = Date.now()
  const dur = 200
  popoverFadeTimer = setInterval(() => {
    if (!popoverWin || popoverWin.isDestroyed() || quitting) { stopPopoverFade(); return }
    const t = Math.min(1, (Date.now() - start) / dur)
    const e = t * t * (3 - 2 * t)
    try { popoverWin.setOpacity(Math.max(0, fromOpacity * (1 - e))) } catch {}
    popoverSlideOffset = fromSlide + (-5 - fromSlide) * e
    positionPopover()
    if (t >= 1) {
      stopPopoverFade()
      popoverSlideOffset = 0
      popoverWin.hide()
      try { popoverWin.setOpacity(1) } catch {}
    }
  }, 16)
}

function showPopover() {
  hasUserInteracted = true
  if (!srv) return
  if (!popoverWin) createPopover()
  stopPopoverFade()
  const wasVisible = popoverWin.isVisible()
  if (!wasVisible) {
    popoverSlideOffset = -8
    try { popoverWin.setOpacity(0) } catch {}
  }
  positionPopover()
  if (!wasVisible) {
    popoverWin.show()
    popoverWin.focus()
    try { app.focus({ steal: true }) } catch {}
  }
  // Always refresh the popover on show: bindings/accounts may have changed in
  // Panel while the window was hidden (macOS does not reliably deliver DOM
  // focus events for a re-shown BrowserWindow).
  const notifyShown = () => {
    if (popoverWin && !popoverWin.isDestroyed()) popoverWin.webContents.send('alark:popover-shown')
  }
  if (popoverWin.webContents.isLoading()) popoverWin.webContents.once('did-finish-load', notifyShown)
  else notifyShown()
  if (process.env.ALARK_NO_ANIM) {
    popoverSlideOffset = 0
    try { popoverWin.setOpacity(1) } catch {}
    positionPopover()
    return
  }
  const fromOpacity = wasVisible ? popoverWin.getOpacity() : 0
  const fromSlide = wasVisible ? popoverSlideOffset : -8
  const start = Date.now()
  const dur = 280
  popoverFadeTimer = setInterval(() => {
    if (!popoverWin || popoverWin.isDestroyed() || quitting) { stopPopoverFade(); return }
    const t = Math.min(1, (Date.now() - start) / dur)
    const e = easeOutCubic(t)
    try { popoverWin.setOpacity(fromOpacity + (1 - fromOpacity) * e) } catch {}
    popoverSlideOffset = fromSlide * (1 - e)
    positionPopover()
    if (t >= 1) {
      stopPopoverFade()
      popoverSlideOffset = 0
      try { popoverWin.setOpacity(1) } catch {}
      positionPopover()
    }
  }, 16)
}

function togglePopover() {
  if (!popoverWin) return
  if (popoverWin.isVisible()) { hidePopover(); return }
  // Clicking the tray icon makes the popover lose focus just before the click
  // event; don't immediately reopen it in that case.
  if (Date.now() - lastPopoverBlur < 300) return
  showPopover()
}

function createTray() {
  if (tray) return
  const iconPath = path.join(__dirname, '..', 'assets', 'trayTemplate.png')
  const icon = nativeImage.createFromPath(iconPath)
  icon.setTemplateImage(true)
  tray = new Tray(icon)
  tray.setToolTip('Alark')
  const menu = Menu.buildFromTemplate([
    { label: '打开 Panel', click: () => { showPanel() } },
    { label: '打开 Popover', click: () => { showPopover() } },
    { type: 'separator' },
    { label: '退出 Alark', click: () => { quitting = true; app.quit() } },
  ])
  tray.on('click', () => { hasUserInteracted = true; lastTrayClick = Date.now(); togglePopover() })
  tray.on('right-click', () => { hasUserInteracted = true; lastTrayClick = Date.now(); tray.popUpContextMenu(menu) })
}

function compareVersions(a, b) {
  const pa = String(a || '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d > 0 ? 1 : -1
  }
  return 0
}

async function fetchUpdateResponse(url, accept, current) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPDATE_TIMEOUT_MS)
  try {
    return await net.fetch(url, {
      headers: { 'User-Agent': `Alark/${current}`, Accept: accept },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

function normalizeUpdateTag(tag) {
  return String(tag || '').trim().replace(/^v/i, '')
}

// github.com/releases/latest is a plain 302 redirect (no API quota, not subject
// to GitHub's unauthenticated API rate limit); use it as the primary source.
async function latestFromReleaseRedirect(current) {
  const res = await fetchUpdateResponse(REPO_RELEASES_LATEST, 'text/html,application/xhtml+xml', current)
  if (!res.ok) throw new Error(`GitHub Releases HTTP ${res.status}`)
  const finalUrl = res.url || res.headers.get('location') || ''
  const match = finalUrl.match(/\/releases\/tag\/([^/?#]+)/)
  if (!match) throw new Error('GitHub Releases 未定位到最新版本')
  const latest = normalizeUpdateTag(decodeURIComponent(match[1]))
  if (!latest) throw new Error('GitHub Releases 返回空版本号')
  return { latest, url: finalUrl.split('#')[0] }
}

// Atom feed is also static and has no API rate limit; used if the redirect is blocked.
async function latestFromReleaseAtom(current) {
  const res = await fetchUpdateResponse(REPO_RELEASES_ATOM, 'application/atom+xml, application/xml;q=0.9, */*;q=0.8', current)
  if (!res.ok) throw new Error(`GitHub Releases Atom HTTP ${res.status}`)
  const text = await res.text()
  const match = text.match(/href="([^"]*\/releases\/tag\/([^"#]+))"/)
  if (!match) throw new Error('GitHub Releases Atom 未找到版本条目')
  const latest = normalizeUpdateTag(decodeURIComponent(match[2]))
  if (!latest) throw new Error('GitHub Releases Atom 返回空版本号')
  return { latest, url: match[1].replace(/&amp;/g, '&') }
}

async function latestFromApi(current) {
  const res = await fetchUpdateResponse(REPO_LATEST, 'application/vnd.github+json', current)
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`)
  const data = await res.json()
  const latest = normalizeUpdateTag(data.tag_name)
  if (!latest) throw new Error('GitHub API 返回空版本号')
  return {
    latest,
    url: data.html_url || `https://github.com/MontageJourney/alark/releases/tag/v${latest}`,
  }
}

async function checkForUpdate() {
  const current = app.getVersion()
  const attempts = [
    ['releases', latestFromReleaseRedirect],
    ['atom', latestFromReleaseAtom],
    ['api', latestFromApi],
  ]
  const errors = []
  for (const [name, fn] of attempts) {
    try {
      const info = await fn(current)
      return {
        ok: true,
        current,
        latest: info.latest,
        hasUpdate: compareVersions(info.latest, current) > 0,
        url: info.url || `https://github.com/MontageJourney/alark/releases/tag/v${info.latest}`,
        source: name,
      }
    } catch (err) {
      errors.push(`${name}: ${err?.name === 'AbortError' ? '请求超时' : String(err?.message || err)}`)
    }
  }
  return { ok: false, current, error: errors.join('；') || '网络错误' }
}

function sendPanelAction(action) {
  showPanel()
  const deliver = () => {
    if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('alark:menu-action', action)
  }
  if (panelWin && panelWin.webContents.isLoading()) panelWin.webContents.once('did-finish-load', deliver)
  else setTimeout(deliver, 120)
}

function setupAppMenu() {
  if (process.platform !== 'darwin') return
  const sep = { type: 'separator' }
  const template = [
    {
      label: 'Alark',
      submenu: [
        { label: '关于 Alark', click: () => app.showAboutPanel() },
        sep,
        { label: '设置…', accelerator: 'Command+,', click: () => openSettingsWindow() },
        sep,
        { role: 'hide', label: '隐藏 Alark' },
        sep,
        { label: '退出 Alark', accelerator: 'Command+Q', click: () => { quitting = true; app.quit() } },
      ],
    },
    {
      label: '文件',
      submenu: [
        { label: '添加飞书账号…', accelerator: 'Command+Shift+N', click: () => sendPanelAction('add-account') },
        { label: '添加 Agent…', accelerator: 'Command+Shift+A', click: () => sendPanelAction('add-agent') },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        sep,
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '显示',
      submenu: [
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        sep,
        { role: 'togglefullscreen', label: '进入全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: 'GitHub 仓库', click: () => shell.openExternal('https://github.com/MontageJourney/alark') },
        { label: '使用说明', click: () => shell.openExternal('https://github.com/MontageJourney/alark#readme') },
        { label: '支持 Alark…', click: () => openSettingsWindow(true) },
        { label: '问题反馈', click: () => shell.openExternal('https://github.com/MontageJourney/alark/issues') },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  app.setAboutPanelOptions({
    applicationName: 'Alark',
    applicationVersion: app.getVersion(),
    copyright: 'MIT License',
    credits: 'macOS 菜单栏飞书账号管理',
  })
}

async function boot() {
  if (!srv) srv = await startServer({ port: Number(process.env.FEISHU_HUB_PORT || 0) })
  if (!panelWin) createPanel()
  if (!popoverWin) createPopover()
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  ipcMain.handle('alark:get-version', () => app.getVersion())
  ipcMain.handle('alark:check-update', () => checkForUpdate())
  ipcMain.handle('alark:get-autostart', () => getAutostartState())
  ipcMain.handle('alark:set-autostart', (_event, enabled) => setAutostart(!!enabled))
  ipcMain.handle('alark:open-data-dir', async () => {
    try { return await shell.openPath(path.join(os.homedir(), '.alark')) } catch (err) { return String(err?.message || err) }
  })
  ipcMain.on('alark:open-panel', () => {
    showPanel()
    hidePopover()
  })
  ipcMain.on('alark:hide-popover', () => { hidePopover() })
  ipcMain.on('alark:resize-popover', (event, height) => {
    if (!popoverWin || event.sender !== popoverWin.webContents) return
    const h = Number(height)
    if (!Number.isFinite(h)) return
    const next = Math.max(360, Math.min(860, Math.ceil(h)))
    const [w, curH] = popoverWin.getSize()
    if (curH === next) return
    if (popoverResizeTimer) { clearInterval(popoverResizeTimer); popoverResizeTimer = null }
    const fromH = curH
    const start = Date.now()
    const dur = Math.min(480, Math.max(280, 260 + Math.abs(next - fromH) * 0.9))
    popoverResizeTimer = setInterval(() => {
      if (!popoverWin || popoverWin.isDestroyed() || quitting) { clearInterval(popoverResizeTimer); popoverResizeTimer = null; return }
      const t = Math.min(1, (Date.now() - start) / dur)
      const hNow = Math.round(fromH + (next - fromH) * easeOutCubic(t))
      popoverWin.setSize(w, hNow, false)
      positionPopover()
      if (t >= 1) { clearInterval(popoverResizeTimer); popoverResizeTimer = null }
    }, 16)
  })
  ipcMain.on('alark:open-settings', () => { openSettingsWindow() })
  ipcMain.on('alark:close-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win && !win.isDestroyed()) win.close()
  })

  app.on('second-instance', () => { showPanel() })

  app.whenReady().then(async () => {
    // Menu-bar only: hide the Dock icon (also set by LSUIElement in Info.plist).
    if (process.platform === 'darwin' && app.dock) {
      try { app.dock.hide() } catch {}
    }
    setupAppMenu()
    syncAutostartOnStartup()
    createTray()
    await boot()
  })

  // On macOS keep running in the menu bar even when windows are closed.
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('activate', () => {
    // A login-item launch and a tray-icon click can both emit an initial
    // activate event. Stay quiet for the former; for the latter, wait briefly
    // so the tray handler can open the Popover without also opening Panel.
    if (START_HIDDEN && !hasUserInteracted && Date.now() - STARTED_AT < 15000) return
    if (activateTimer) clearTimeout(activateTimer)
    activateTimer = setTimeout(() => {
      activateTimer = null
      if (Date.now() - lastTrayClick < 700) return
      if (!panelWin || panelWin.isDestroyed() || panelWin.isVisible()) return
      if (popoverWin && !popoverWin.isDestroyed() && popoverWin.isVisible()) return
      if (settingsWin && !settingsWin.isDestroyed() && settingsWin.isVisible()) return
      showPanel()
    }, 300)
  })
  app.on('before-quit', () => { quitting = true; if (popoverResizeTimer) clearInterval(popoverResizeTimer); stopPopoverFade(); srv?.close?.() })
}
