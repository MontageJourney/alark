const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('alark', {
  openPanel: () => ipcRenderer.send('alark:open-panel'),
  hidePopover: () => ipcRenderer.send('alark:hide-popover'),
  getVersion: () => ipcRenderer.invoke('alark:get-version'),
  checkUpdate: () => ipcRenderer.invoke('alark:check-update'),
  resizePopover: (height) => ipcRenderer.send('alark:resize-popover', height),
  openDataDir: () => ipcRenderer.invoke('alark:open-data-dir'),
  openSettings: () => ipcRenderer.send('alark:open-settings'),
  closeWindow: () => ipcRenderer.send('alark:close-window'),
})
