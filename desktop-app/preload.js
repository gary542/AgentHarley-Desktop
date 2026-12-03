/**
 * Harley Desktop — Electron Preload Bridge
 * Runs inside an isolated sandboxed preload context and exposes only
 * minimal, validated IPC primitives via contextBridge.
 */

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const DEFAULT_GATEWAY_URL = 'http://127.0.0.1:4789';

function isSafeBrowserUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed === 'about:blank') return true;
  if (/^data:\s*text\/html/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

contextBridge.exposeInMainWorld('harleyDesktop', {
  isElectron: true,
  version: '2.0.0',
  upgradedFrom: '1.0.0',
  platform: process.platform,
  arch: process.arch,
  gatewayUrl: DEFAULT_GATEWAY_URL,
  browserPartition: 'persist:harley-browser',
  versions: {
    harley: '2.0.0',
    electron: process.versions.electron || 'unknown',
    chrome: process.versions.chrome || 'unknown',
    node: process.versions.node || 'unknown'
  },

  getConfig: () => ipcRenderer.invoke('harley:get-config'),

  windowControls: {
    minimize: () => ipcRenderer.invoke('harley:window-minimize'),
    maximize: () => ipcRenderer.invoke('harley:window-maximize'),
    close: () => ipcRenderer.invoke('harley:window-close'),
    isMaximized: () => ipcRenderer.invoke('harley:window-is-maximized'),
    onMaximizeChange: (listener) => {
      if (typeof listener !== 'function') return () => {};
      const wrapped = (_event, isMaximized) => listener(Boolean(isMaximized));
      ipcRenderer.on('harley:maximize-changed', wrapped);
      return () => ipcRenderer.removeListener('harley:maximize-changed', wrapped);
    }
  },

  browser: {
    isSafeUrl: isSafeBrowserUrl,
    clearPartition: () => ipcRenderer.invoke('harley:browser-clear-partition'),
    openExternal: (url) => ipcRenderer.invoke('harley:open-external', url),
    executeInBrowserView: (webContentsId, script) => {
      if (!Number.isInteger(webContentsId) || webContentsId <= 0 || typeof script !== 'string') {
        return Promise.resolve({ ok: false, error: 'Invalid webContentsId or script' });
      }
      return ipcRenderer.invoke('harley:execute-in-browser-view', { webContentsId, script });
    },
    onOpenTabRequest: (listener) => {
      if (typeof listener !== 'function') return () => {};
      const wrapped = (_event, payload) => listener(payload);
      ipcRenderer.on('harley:browser-open-tab', wrapped);
      return () => ipcRenderer.removeListener('harley:browser-open-tab', wrapped);
    }
  }
});
