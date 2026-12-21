'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  saveSettings: (settings) => ipcRenderer.invoke('app:save-settings', settings),
  convertAndCopy: (deeplink, mode) =>
    ipcRenderer.invoke('deeplink:convert-copy', { deeplink, mode }),
  previewUrls: (deeplink) => ipcRenderer.invoke('deeplink:preview', { deeplink }),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  quickConvertClipboard: (mode) => ipcRenderer.invoke('clipboard:quick-convert', mode),
  hideToTray: () => ipcRenderer.invoke('window:hide-to-tray'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),

  onQuickConvertResult: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('quick-convert:result', listener);
    return () => ipcRenderer.removeListener('quick-convert:result', listener);
  },

  onSettingsUpdated: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('settings:updated', listener);
    return () => ipcRenderer.removeListener('settings:updated', listener);
  },

  onWindowShown: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('window:shown', listener);
    return () => ipcRenderer.removeListener('window:shown', listener);
  },
});
