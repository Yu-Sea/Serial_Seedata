const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  platform: process.platform,
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  showItemInFolder: (target) => ipcRenderer.invoke('shell:show-item', target),
  openExternal: (target) => ipcRenderer.invoke('shell:open-external', target),
  onMaximized: (callback) => {
    const listener = (_event, value) => callback(Boolean(value))
    ipcRenderer.on('window:maximized', listener)
    ipcRenderer.invoke('window:is-maximized').then((value) => callback(Boolean(value)))
    return () => ipcRenderer.removeListener('window:maximized', listener)
  },
})
