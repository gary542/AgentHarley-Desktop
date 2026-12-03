#!/usr/bin/env node
/**
 * Harley Desktop — Standalone Web Preview & Gateway Launcher
 * Starts the Harley Gateway (if available) and serves desktop-app/renderer/
 * at http://127.0.0.1:4789/ so the full Harley Desktop App can be opened,
 * tested, and screenshotted immediately in any browser without downloading Electron.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(__dirname, 'renderer');
const ASSETS_DIR = path.join(WORKSPACE_ROOT, 'assets');
const MOBILE_DIR = path.join(WORKSPACE_ROOT, 'mobile-web');

const HOST = process.env.HARLEY_HOST || '127.0.0.1';
const PORT = Number(process.env.HARLEY_PORT || 4789);
const BASE_URL = `http://${HOST}:${PORT}`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function checkAlreadyRunning() {
  return new Promise((resolve) => {
    const req = http.get(`${BASE_URL}/api/health`, { timeout: 1000 }, (res) => {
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

function safeResolve(baseDir, requestPath) {
  const cleanPath = decodeURIComponent(requestPath.split('?')[0]);
  const normalized = path.normalize(cleanPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, normalized);
  if (!fullPath.startsWith(baseDir)) return null;
  return fullPath;
}

function sendFile(res, filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }
  const stat = fs.statSync(filePath);
  const target = stat.isDirectory() ? path.join(filePath, 'index.html') : filePath;
  if (!fs.existsSync(target)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(target).pipe(res);
}

/**
 * Fallback static server if packages/gateway is not yet built or unavailable.
 */
function startFallbackStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, version: '2.0.0', mode: 'desktop-preview-standalone', service: 'harley-desktop-launcher' }));
      return;
    }

    if (urlPath.startsWith('/assets/')) {
      sendFile(res, safeResolve(ASSETS_DIR, urlPath.slice('/assets/'.length)));
      return;
    }

    if (urlPath === '/mobile' || urlPath.startsWith('/mobile/')) {
      const sub = urlPath === '/mobile' ? 'index.html' : urlPath.slice('/mobile/'.length);
      sendFile(res, safeResolve(MOBILE_DIR, sub || 'index.html'));
      return;
    }

    if (urlPath.startsWith('/docs/')) {
      const docName = path.basename(urlPath);
      if (['bestpractices.md', 'security.md', 'skills.md'].includes(docName)) {
        sendFile(res, path.join(WORKSPACE_ROOT, docName));
        return;
      }
    }

    const desktopRel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/desktop\/?/, '');
    sendFile(res, safeResolve(RENDERER_DIR, desktopRel || 'index.html'));
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(PORT, HOST, () => resolve(server));
  });
}

async function tryStartGateway() {
  const candidates = [
    path.join(WORKSPACE_ROOT, 'packages', 'gateway', 'src', 'index.mjs'),
    path.join(WORKSPACE_ROOT, 'packages', 'gateway', 'src', 'server.mjs')
  ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const mod = await import(pathToFileURL(candidate).href);
      const factory =
        mod.startGateway ||
        mod.startGatewayServer ||
        mod.startServer ||
        mod.createGatewayServer ||
        mod.default;

      if (typeof factory !== 'function') continue;

      const instance = await factory({
        host: HOST,
        port: PORT,
        repoRoot: WORKSPACE_ROOT,
        rootDir: WORKSPACE_ROOT
      });

      const alreadyStarted = Boolean(instance && (instance.info || instance.httpServer?.listening || instance.listening));
      if (!alreadyStarted && instance && typeof instance.start === 'function') {
        await instance.start();
      } else if (!alreadyStarted && instance && typeof instance.listen === 'function') {
        await new Promise((resolve) => instance.listen(PORT, HOST, resolve));
      }

      return { started: true, instance, source: candidate };
    } catch (err) {
      console.warn(`[harley-launcher] Could not boot gateway from ${path.basename(candidate)}: ${err.message}`);
    }
  }
  return { started: false };
}

async function main() {
  if (await checkAlreadyRunning()) {
    console.log('');
    console.log('  ⚡ AgentHarley v2.0 Desktop Studio + Core Gateway already running!');
    console.log(`  🖥  Desktop Studio : ${BASE_URL}/`);
    console.log(`  📱 Mobile PWA     : ${BASE_URL}/mobile`);
    console.log('');
    return;
  }

  const gatewayResult = await tryStartGateway();
  if (gatewayResult.started) {
    console.log('');
    console.log('  ⚡ AgentHarley v2.0 Desktop Studio + Core Gateway Online (Upgraded from v1.0)');
    console.log(`  🖥  Desktop Studio : ${BASE_URL}/`);
    console.log(`  📱 Mobile PWA     : ${BASE_URL}/mobile`);
    console.log(`  🔌 Bridge WS      : ws://${HOST}:${PORT}/ws/bridge`);
    console.log(`  🛡  Firewall API   : ${BASE_URL}/api/firewall/status`);
    console.log(`  📚 Playbooks API  : ${BASE_URL}/api/playbooks`);
    console.log(`  🧠 Memory & Export: ${BASE_URL}/api/memory · ${BASE_URL}/api/exports`);
    console.log('');
    return;
  }

  await startFallbackStaticServer();
  console.log('');
  console.log('  ⚡ AgentHarley v2.0 Desktop Studio (Standalone UI Preview Mode · Upgraded from v1.0)');
  console.log(`  🖥  Desktop Studio : ${BASE_URL}/`);
  console.log('  ℹ  Core Gateway not detected yet — running v2.0 UI with interactive sandbox preview.');
  console.log('');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error('[harley-launcher] Fatal startup error:', err);
    process.exitCode = 1;
  });
}

export { main as launchDesktopWeb };
