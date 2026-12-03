/**
 * AgentHarley v2.2 (Wave 2) — Chrome Extension Packs 5, 7 Extended & 9 E2E Suite
 *
 * Boots a live Gateway server on an ephemeral localhost port with an isolated
 * temp dataDir and connects a mock Chrome Extension v2.2 WebSocket client
 * advertising all 9 tool packs (38 tools). Verifies end-to-end:
 *  1. 8th verified skill `workspace-devtools-inspector` loaded (8/8) & >= 38 browser tools
 *  2. Pack 5 Workspace Orchestrator: group_tabs, dedupe_tabs (dryRun + close),
 *     save_workspace, restore_workspace, search_bookmarks, search_history (filtering banking
 *     domains and redacting URL query tokens at Gateway BridgeHub)
 *  3. Pack 7 Extended: browser_export_page_pdf auto-persists a real downloadable .pdf
 *     under .harley-data/exports/ served by GET /api/exports/:id/download with application/pdf;
 *     browser_list_downloads returns metadata only
 *  4. Pack 9 DevTools Inspector: browser_capture_console (DLP-redacted), browser_capture_network
 *     (Authorization/Cookie/Set-Cookie stripped by BridgeHub), browser_inspect_a11y_audit,
 *     and browser_fullpage_screenshot (ALLOW on safe page, REQUIRE_APPROVAL on sensitive portal)
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGatewayServer } from '../packages/gateway/src/index.mjs';
import { connectWebSocket, BROWSER_TOOL_NAMES } from '../packages/shared/src/index.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function connectMockExtensionV22(wsUrl, onRpc) {
  return new Promise((resolve, reject) => {
    const ws = connectWebSocket(wsUrl);
    ws.once('open', () => {
      ws.send(
        JSON.stringify({
          type: 'bridge.register',
          clientType: 'chrome-extension',
          name: 'Harley Chrome MV3 Mock v2.2',
          version: '2.2.0',
          allowedTabIds: [201, 202],
          tabs: [
            { id: 201, title: 'Docs Home', url: 'https://docs.example.com/guide' },
            { id: 202, title: 'Docs Duplicate', url: 'https://docs.example.com/guide#top' },
          ],
          toolPacks: {
            navigator: true,
            a11yVision: true,
            domAction: true,
            researchClipper: true,
            researchIntelligence: true,
            formCopilot: true,
            macroRecorder: true,
            workspaceOrchestrator: true,
            devtoolsInspector: true,
          },
          tools: Array.from(BROWSER_TOOL_NAMES),
        })
      );
      setTimeout(() => resolve(ws), 80);
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch {
        return;
      }
      if (msg.jsonrpc === '2.0' && msg.id && msg.method) {
        const result = onRpc(msg.method, msg.params || {});
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
      }
    });

    ws.once('error', reject);
  });
}

describe('AgentHarley Wave 2 (v2.2) Extension Packs 5, 7 Extended & 9 E2E Suite', () => {
  let tempDataDir;
  let gw;
  let baseUrl;
  let wsBase;
  let extWs;
  const fakeKey = ['sk', 'proj', 'Wave2E2ERedact999999999999999'].join('-');

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-wave2-e2e-'));
    gw = createGatewayServer({
      host: '127.0.0.1',
      port: 0,
      repoRoot: REPO_ROOT,
      dataDir: tempDataDir,
      enableScheduler: false,
    });
    const info = await gw.start();
    baseUrl = info.url;
    wsBase = `ws://${info.host}:${info.port}`;

    const bridgeStatus = await (await fetch(`${baseUrl}/api/bridge/status`)).json();
    const wsUrl = `${wsBase}/ws/bridge?token=${encodeURIComponent(bridgeStatus.pairingToken)}`;

    extWs = await connectMockExtensionV22(wsUrl, (method, params) => {
      switch (method) {
        case 'browser_group_tabs':
          return { ok: true, groupId: 17, title: params.title || 'Amber · Research', color: params.color || 'orange', tabIds: [201, 202] };
        case 'browser_dedupe_tabs':
          return {
            ok: true,
            dryRun: params.dryRun !== false,
            duplicateCount: 1,
            duplicates: [{ tabId: 202, keptTabId: 201, url: 'https://docs.example.com/guide' }],
            closedTabIds: params.dryRun === false ? [202] : [],
          };
        case 'browser_save_workspace':
          return {
            ok: true,
            saved: true,
            name: params.name,
            tabCount: 1,
            tabs: [
              { title: 'Docs Home', url: 'https://docs.example.com/guide' },
              { title: 'Sensitive Bank', url: 'https://secure.chase.com/accounts' },
            ],
          };
        case 'browser_restore_workspace':
          return { ok: true, restored: true, name: params.name, openedCount: 1, tabIds: [205], groupId: 18 };
        case 'browser_search_bookmarks':
          return {
            ok: true,
            query: params.query,
            items: [
              { title: 'API Guide', url: 'https://docs.example.com/api?api_key=leakme123' },
              { title: '1Password Vault', url: 'https://my.1password.com/vaults' },
            ],
          };
        case 'browser_search_history':
          return {
            ok: true,
            query: params.query,
            items: [
              { title: 'RFC 6455', url: 'https://datatracker.ietf.org/doc/rfc6455/?token=abc999' },
              { title: 'Chase Login', url: 'https://secure.chase.com/login' },
            ],
          };
        case 'browser_export_page_pdf': {
          const minimalPdf = '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n';
          return {
            ok: true,
            url: 'https://docs.example.com/report',
            title: params.title || 'Quarterly Research Report',
            mimeType: 'application/pdf',
            pdfBase64: Buffer.from(minimalPdf, 'utf8').toString('base64'),
          };
        }
        case 'browser_list_downloads':
          return {
            ok: true,
            metadataOnly: true,
            count: 1,
            downloads: [{ id: 9, filename: 'benchmarks-2026.csv', mime: 'text/csv', state: 'complete', fileSize: 4096 }],
          };
        case 'browser_capture_console':
          return {
            ok: true,
            totalCaptured: 1,
            errorCount: 1,
            entries: [{ level: 'error', message: `Failed to initialize client with ${fakeKey}` }],
          };
        case 'browser_capture_network':
          return {
            ok: true,
            onlyErrors: true,
            count: 1,
            requests: [
              {
                method: 'POST',
                url: 'https://api.example.com/v1/submit?access_token=topsecret456',
                status: 502,
                headers: {
                  Authorization: 'Bearer super-secret-bearer',
                  Cookie: 'sid=99999',
                  'Set-Cookie': 'sid=88888',
                  Accept: 'application/json',
                },
              },
            ],
          };
        case 'browser_inspect_a11y_audit':
          return {
            ok: true,
            a11yScore: 85,
            issueCount: 1,
            issues: [{ severity: 'high', rule: 'img-alt', count: 1, message: '1 <img> element missing alt.' }],
            vitals: { fcpMs: 320, domNodeCount: 184 },
          };
        case 'browser_fullpage_screenshot':
          return {
            ok: true,
            format: 'png',
            captureMode: 'cdp_fullpage',
            dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          };
        default:
          return { ok: true, echoed: method };
      }
    });
  });

  after(async () => {
    try { extWs?.close(); } catch { /* noop */ }
    if (gw) {
      await gw.stop();
      gw = null;
    }
    if (tempDataDir && fs.existsSync(tempDataDir)) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  it('registers 8th verified skill workspace-devtools-inspector and >=38 browser tools', async () => {
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.skills.total, 8);
    assert.equal(status.skills.verified, 8);
    assert.equal(status.skills.allVerified, true);

    const skills = await (await fetch(`${baseUrl}/api/skills`)).json();
    const w2 = skills.skills.find((s) => s.name === 'workspace-devtools-inspector');
    assert.ok(w2, 'Expected workspace-devtools-inspector skill');
    assert.equal(w2.verified, true);
    assert.ok(BROWSER_TOOL_NAMES.length >= 38, `Expected >=38 browser tools, got ${BROWSER_TOOL_NAMES.length}`);
  });

  it('executes Pack 5 Workspace Orchestrator tools and scrubs sensitive domains/tokens at Gateway', async () => {
    const post = async (tool, params = {}) =>
      (await fetch(`${baseUrl}/api/bridge/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, params, target: 'extension' }),
      })).json();

    const grp = await post('browser_group_tabs', { title: 'Amber · Research', color: 'orange' });
    assert.equal(grp.ok, true);
    assert.equal(grp.result.title, 'Amber · Research');

    const dedupeDry = await post('browser_dedupe_tabs', { dryRun: true });
    assert.equal(dedupeDry.ok, true);
    assert.equal(dedupeDry.result.duplicateCount, 1);
    assert.equal(dedupeDry.result.closedTabIds.length, 0);

    const savedWs = await post('browser_save_workspace', { name: 'Sprint Research' });
    assert.equal(savedWs.ok, true);
    // BridgeHub scrubber filters out secure.chase.com even if extension sent it!
    assert.equal(savedWs.result.tabs.length, 1);
    assert.equal(savedWs.telemetryScrubbed.filteredSensitiveItems, 1);

    const restoredWs = await post('browser_restore_workspace', { name: 'Sprint Research' });
    assert.equal(restoredWs.ok, true);
    assert.equal(restoredWs.result.openedCount, 1);

    const bm = await post('browser_search_bookmarks', { query: 'API' });
    assert.equal(bm.ok, true);
    assert.equal(bm.result.items.length, 1); // 1Password filtered out
    assert.ok(bm.result.items[0].url.includes('REDACTED'));

    const hist = await post('browser_search_history', { query: 'RFC' });
    assert.equal(hist.ok, true);
    assert.equal(hist.result.items.length, 1); // Chase filtered out
    assert.ok(hist.result.items[0].url.includes('REDACTED'));
  });

  it('auto-persists browser_export_page_pdf to .harley-data/exports/ and serves downloadable application/pdf + lists downloads metadata', async () => {
    const pdfRes = await (
      await fetch(`${baseUrl}/api/bridge/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: 'browser_export_page_pdf',
          params: { tabId: 201, title: 'Quarterly Research Report' },
          target: 'extension',
        }),
      })
    ).json();
    assert.equal(pdfRes.ok, true);
    assert.ok(pdfRes.savedExport?.id, 'Expected savedExport record');
    assert.equal(pdfRes.savedExport.format, 'pdf');
    assert.equal(pdfRes.savedExport.mimeType, 'application/pdf');

    // Download persisted PDF via /api/exports/:id/download
    const dlResp = await fetch(`${baseUrl}${pdfRes.savedExport.downloadUrl}`);
    assert.equal(dlResp.status, 200);
    assert.equal(dlResp.headers.get('content-type'), 'application/pdf');
    const pdfText = await dlResp.text();
    assert.ok(pdfText.startsWith('%PDF-1.4'));

    // Metadata-only downloads list
    const dls = await (
      await fetch(`${baseUrl}/api/bridge/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: 'browser_list_downloads', params: { limit: 10 }, target: 'extension' }),
      })
    ).json();
    assert.equal(dls.ok, true);
    assert.equal(dls.result.metadataOnly, true);
    assert.equal(dls.result.downloads[0].filename, 'benchmarks-2026.csv');
  });

  it('executes Pack 9 DevTools Inspector tools with strict auth-header/DLP scrubbing and sensitive portal gating', async () => {
    const post = async (tool, params = {}) =>
      (await fetch(`${baseUrl}/api/bridge/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, params, target: 'extension' }),
      })).json();

    const con = await post('browser_capture_console', { tabId: 201 });
    assert.equal(con.ok, true);
    assert.ok(!con.result.entries[0].message.includes(fakeKey), 'Console secret must be redacted');

    const net = await post('browser_capture_network', { tabId: 201 });
    assert.equal(net.ok, true);
    assert.equal(net.result.requests[0].headers.Authorization, undefined);
    assert.equal(net.result.requests[0].headers.Cookie, undefined);
    assert.equal(net.result.requests[0].headers['Set-Cookie'], undefined);
    assert.equal(net.result.requests[0].headers.Accept, 'application/json');
    assert.ok(net.result.requests[0].url.includes('REDACTED'));
    assert.equal(net.telemetryScrubbed.strippedHeaders, 3);

    const a11y = await post('browser_inspect_a11y_audit', { tabId: 201 });
    assert.equal(a11y.ok, true);
    assert.equal(a11y.result.a11yScore, 85);

    const fullShot = await post('browser_fullpage_screenshot', { tabId: 201, format: 'png' });
    assert.equal(fullShot.ok, true);
    assert.equal(fullShot.result.captureMode, 'cdp_fullpage');

    // Sensitive portal fullpage screenshot -> REQUIRE_APPROVAL
    const bankShot = await post('browser_fullpage_screenshot', {
      tabId: 201,
      url: 'https://secure.chase.com/statements',
    });
    assert.equal(bankShot.ok, false);
    assert.equal(bankShot.requiresApproval, true);
    assert.equal(bankShot.verdict, 'REQUIRE_APPROVAL');
  });
});
