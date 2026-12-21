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
  writeClipboardImage: (dataUrl) => ipcRenderer.invoke('clipboard:write-image', dataUrl),
  quickConvertClipboard: (mode) => ipcRenderer.invoke('clipboard:quick-convert', mode),
  getBeanfunState: () => ipcRenderer.invoke('beanfun:get-state'),
  openBeanfun: (target = 'login') => ipcRenderer.invoke('beanfun:open', { target }),
  focusBeanfun: () => ipcRenderer.invoke('beanfun:focus'),
  reloadBeanfun: () => ipcRenderer.invoke('beanfun:reload'),
  scanBeanfunDom: () => ipcRenderer.invoke('beanfun:scan-dom'),
  clearBeanfunSession: () => ipcRenderer.invoke('beanfun:clear-session'),
  closeBeanfun: () => ipcRenderer.invoke('beanfun:close'),
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  skipUpdateVersion: (version) => ipcRenderer.invoke('update:skip', version),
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

  onBeanfunState: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('beanfun:state', listener);
    return () => ipcRenderer.removeListener('beanfun:state', listener);
  },

  onBeanfunCaptured: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('beanfun:captured', listener);
    return () => ipcRenderer.removeListener('beanfun:captured', listener);
  },

  onUpdateState: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  },
});
