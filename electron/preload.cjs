const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('torototDesktop', {
  isDesktop: true,
  platform: process.platform,
  toggleFullscreen: () => ipcRenderer.invoke('torotot:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('torotot:is-fullscreen'),
});
