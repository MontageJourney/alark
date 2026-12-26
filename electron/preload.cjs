const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('alark', {
  openPanel: () => ipcRenderer.send('alark:open-panel'),
  hidePopover: () => ipcRenderer.send('alark:hide-popover'),
  getVersion: () => ipcRenderer.invoke('alark:get-version'),
  checkUpdate: () => ipcRenderer.invoke('alark:check-update'),
  resizePopover: (height) => ipcRenderer.send('alark:resize-popover', height),
  openDataDir: () => ipcRenderer.invoke('alark:open-data-dir'),
  openSettings: () => ipcRenderer.send('alark:open-settings'),
  getAutostart: () => ipcRenderer.invoke('alark:get-autostart'),
  setAutostart: (enabled) => ipcRenderer.invoke('alark:set-autostart', enabled),
  closeWindow: () => ipcRenderer.send('alark:close-window'),
  onMenuAction: (callback) => {
    const listener = (_event, action) => callback(action)
    ipcRenderer.on('alark:menu-action', listener)
    return () => ipcRenderer.removeListener('alark:menu-action', listener)
  },
  onPopoverShown: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('alark:popover-shown', listener)
    return () => ipcRenderer.removeListener('alark:popover-shown', listener)
  },
  onOpenSupport: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('alark:open-support', listener)
    return () => ipcRenderer.removeListener('alark:open-support', listener)
  },
})
