/**
 * Harley Desktop — Electron Main Process
 * Enforces strict Electron security posture:
 *   - contextIsolation: true, nodeIntegration: false, sandbox: true
 *   - Strict Content-Security-Policy on main window
 *   - Isolated built-in browser partition: persist:harley-browser
 *   - Blocks dangerous URL schemes (javascript:, file:, vbscript:, data:text/html)
 *   - Connects to or auto-starts local Harley Gateway (http://127.0.0.1:4789)
 */

import { app, BrowserWindow, ipcMain, session, shell, webContents } from 'electron';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

const GATEWAY_HOST = process.env.HARLEY_HOST || '127.0.0.1';
const GATEWAY_PORT = Number(process.env.HARLEY_PORT || 4789);
const GATEWAY_URL = `http://${GATEWAY_HOST}:${GATEWAY_PORT}`;
const BROWSER_PARTITION = 'persist:harley-browser';

const BLOCKED_SCHEMES = new Set([
  'javascript:',
  'file:',
  'vbscript:',
  'about:blank#blocked'
]);

let mainWindow = null;
let embeddedGateway = null;

/**
 * Validate whether a navigation target URL is safe for Harley's built-in browser.
 */
function isSafeNavigationUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed === 'about:blank') return true;
  if (/^data:\s*text\/html/i.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    if (BLOCKED_SCHEMES.has(parsed.protocol.toLowerCase())) {
      return false;
    }
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Check if the Harley Gateway is already accepting HTTP requests.
 */
function pingGateway(timeoutMs = 1200) {
  return new Promise((resolve) => {
    const req = http.get(`${GATEWAY_URL}/api/health`, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

/**
 * Ensure the local Harley Gateway is running before loading the renderer.
 */
async function ensureGatewayRunning() {
  if (await pingGateway()) {
    return true;
  }

  const candidateEntries = [
    path.join(WORKSPACE_ROOT, 'packages', 'gateway', 'src', 'index.mjs'),
    path.join(WORKSPACE_ROOT, 'packages', 'gateway', 'src', 'server.mjs')
  ];

  for (const entry of candidateEntries) {
    if (!fs.existsSync(entry)) continue;
    try {
      const mod = await import(pathToFileURL(entry).href);
      const starter =
        mod.startGateway ||
        mod.startGatewayServer ||
        mod.startServer ||
        mod.createGatewayServer ||
        mod.default;

      if (typeof starter === 'function') {
        const result = await starter({
          host: GATEWAY_HOST,
          port: GATEWAY_PORT,
          repoRoot: WORKSPACE_ROOT,
          rootDir: WORKSPACE_ROOT
        });
        const alreadyStarted = Boolean(result && (result.info || result.httpServer?.listening || result.listening));
        if (!alreadyStarted && result && typeof result.start === 'function') {
          await result.start();
        } else if (!alreadyStarted && result && typeof result.listen === 'function') {
          await new Promise((resolve) => result.listen(GATEWAY_PORT, GATEWAY_HOST, resolve));
        }
        embeddedGateway = result || null;
        if (await pingGateway(2000)) {
          return true;
        }
      }
    } catch (err) {
      console.error(`[harley-desktop] Gateway import attempt failed (${entry}):`, err.message);
    }
  }

  return false;
}

/**
 * Harden the default session and the isolated built-in browser partition.
 */
function configureSecuritySessions() {
  const cspHeader = [
    "default-src 'self' http://127.0.0.1:4789 ws://127.0.0.1:4789",
    `connect-src 'self' ${GATEWAY_URL} ws://${GATEWAY_HOST}:${GATEWAY_PORT} http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:*`,
    "img-src 'self' data: blob: https: http:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "font-src 'self' data:",
    "frame-src 'self' https: http: about:blank",
    "object-src 'none'",
    "base-uri 'self'"
  ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isLocalApp =
      details.url.startsWith(GATEWAY_URL) || details.url.startsWith('file://');
    if (!isLocalApp) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const headers = { ...(details.responseHeaders || {}) };
    headers['Content-Security-Policy'] = [cspHeader];
    callback({ responseHeaders: headers });
  });

  // Harden Harley's isolated Built-In Browser partition
  const browserSession = session.fromPartition(BROWSER_PARTITION);
  browserSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowedPermissions = new Set(['clipboard-read', 'fullscreen']);
    callback(allowedPermissions.has(permission));
  });

  browserSession.webRequest.onBeforeRequest((details, callback) => {
    if (!isSafeNavigationUrl(details.url) && !details.url.startsWith('data:image/') && !details.url.startsWith('blob:')) {
      callback({ cancel: true });
      return;
    }
    callback({ cancel: false });
  });
}

/**
 * Guard every created WebContents (main window AND <webview> guests).
 */
function registerWebContentsGuards() {
  app.on('web-contents-created', (_event, contents) => {
    // Prevent unsafe navigations
    contents.on('will-navigate', (event, navigationUrl) => {
      if (contents.getType() === 'webview') {
        if (!isSafeNavigationUrl(navigationUrl)) {
          event.preventDefault();
          console.warn(`[harley-desktop] Blocked unsafe webview navigation: ${navigationUrl}`);
        }
        return;
      }

      // Main renderer must stay on local Harley Gateway or local renderer
      const allowedMainOrigin = navigationUrl.startsWith(GATEWAY_URL);
      if (!allowedMainOrigin) {
        event.preventDefault();
        if (isSafeNavigationUrl(navigationUrl)) {
          shell.openExternal(navigationUrl).catch(() => {});
        }
      }
    });

    // Guard <webview> attachment parameters (strip nodeIntegration, enforce partition)
    contents.on('will-attach-webview', (event, webPreferences, params) => {
      delete webPreferences.preload;
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      webPreferences.webSecurity = true;
      webPreferences.allowRunningInsecureContent = false;
      params.partition = BROWSER_PARTITION;

      if (params.src && !isSafeNavigationUrl(params.src)) {
        event.preventDefault();
        console.warn(`[harley-desktop] Blocked unsafe webview src: ${params.src}`);
      }
    });

    // Prevent arbitrary popup windows from untrusted sites
    contents.setWindowOpenHandler(({ url }) => {
      if (contents.getType() === 'webview' && mainWindow && !mainWindow.isDestroyed()) {
        if (isSafeNavigationUrl(url)) {
          mainWindow.webContents.send('harley:browser-open-tab', { url });
        }
      }
      return { action: 'deny' };
    });
  });
}

function registerIpcHandlers() {
  ipcMain.handle('harley:get-config', () => ({
    gatewayUrl: GATEWAY_URL,
    wsUrl: `ws://${GATEWAY_HOST}:${GATEWAY_PORT}/ws/desktop`,
    platform: process.platform,
    arch: process.arch,
    partition: BROWSER_PARTITION,
    appVersion: app.getVersion() || '2.0.0',
    harleyVersion: '2.0.0',
    upgradedFrom: '1.0.0'
  }));

  ipcMain.handle('harley:window-minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('harley:window-maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  });

  ipcMain.handle('harley:window-close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('harley:window-is-maximized', () => {
    return Boolean(mainWindow?.isMaximized());
  });

  ipcMain.handle('harley:browser-clear-partition', async () => {
    const browserSession = session.fromPartition(BROWSER_PARTITION);
    await browserSession.clearStorageData();
    await browserSession.clearCache();
    return { cleared: true };
  });

  ipcMain.handle('harley:open-external', async (_event, targetUrl) => {
    if (!isSafeNavigationUrl(targetUrl)) {
      return { ok: false, error: 'Blocked unsafe URL scheme' };
    }
    await shell.openExternal(targetUrl);
    return { ok: true };
  });

  /**
   * AgentHarley v2.0 Safe Electron <webview> DOM Injection Helper.
   * Executes validated automation scripts ONLY inside isolated guest <webview>
   * WebContents belonging to persist:harley-browser (never the main shell).
   */
  ipcMain.handle('harley:execute-in-browser-view', async (_event, payload = {}) => {
    const { webContentsId, script } = payload || {};
    if (!Number.isInteger(webContentsId) || webContentsId <= 0) {
      return { ok: false, error: 'Invalid webContentsId' };
    }
    if (typeof script !== 'string' || !script.trim() || script.length > 65536) {
      return { ok: false, error: 'Invalid script payload' };
    }

    const guest = webContents.fromId(webContentsId);
    if (!guest || guest.isDestroyed()) {
      return { ok: false, error: 'Target browser webview is no longer active' };
    }
    if (guest.getType() !== 'webview') {
      return { ok: false, error: 'Refused execution on non-webview target' };
    }

    const currentUrl = guest.getURL() || '';
    if (currentUrl && currentUrl !== 'about:blank' && !isSafeNavigationUrl(currentUrl)) {
      return { ok: false, error: 'Refused execution on unsafe URL scheme' };
    }

    try {
      const value = await guest.executeJavaScript(script, true);
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: err?.message || 'Webview script execution failed' };
    }
  });
}

async function createMainWindow() {
  const gatewayOnline = await ensureGatewayRunning();

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0C0D10',
    show: false,
    title: 'AgentHarley v2.0 — Autonomous AI Studio',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('harley:maximize-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('harley:maximize-changed', false);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (gatewayOnline) {
    await mainWindow.loadURL(`${GATEWAY_URL}/`);
  } else {
    await mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  }
}

app.whenReady().then(async () => {
  configureSecuritySessions();
  registerWebContentsGuards();
  registerIpcHandlers();
  await createMainWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (embeddedGateway) {
    try {
      await (embeddedGateway.stop?.() ?? embeddedGateway.close?.());
    } catch {
      // Ignore shutdown errors
    }
  }
});
