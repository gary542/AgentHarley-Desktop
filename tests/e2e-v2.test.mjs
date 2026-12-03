/**
 * AgentHarley v2.0 — Independent Cross-Component Contract & E2E Verification Suite
 *
 * Boots a live AgentHarley v2.0 Gateway on an ephemeral localhost port with an isolated
 * temp dataDir (SQLite WAL + memory.md) and verifies end-to-end:
 *  1. v2.0 Status, SQLite persistenceBackend, and 6/6 SHA-256 verified skills
 *  2. Persistent Memory (.harley-data/memory.md) CRUD + Firewall Memory DLP blocking
 *  3. True Multi-Step ReAct Loop (>1 autonomous turns) + Smart Two-Tier Form-Submit
 *     HITL Pause (mutationPreview on REST, /ws/desktop, and /ws/mobile) + Exact Mid-Loop Resume
 *  4. Multi-Step Research Extraction & Export (research_export -> .md/.csv/.json -> /api/exports/:id/download)
 *  5. Playbooks CRUD, from-task conversion, manual run, schedule configuration, and
 *     Scheduled Run Fail-Safe Pause + Mobile Push (isScheduled: true)
 *  6. All 6 new v2.0 Browser Tools (17 total) roundtrip cleanly through BridgeHub + SPA metadata
 *  7. Full Restart Durability across Gateway #1 -> stop -> Gateway #2 on the same dataDir
 *     (sessions, paired mobile device + existing bearer token auth, playbooks, exports, memory.md)
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGatewayServer } from '../packages/gateway/src/index.mjs';
import { connectWebSocket } from '../packages/shared/src/index.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function openWs(url, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const ws = connectWebSocket(url);
    const inbox = [];
    const waiters = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.close(); } catch { /* noop */ }
        reject(new Error(`Timed out connecting WebSocket: ${url}`));
      }
    }, timeoutMs);

    ws.on('message', (raw) => {
      let parsed;
      try {
        parsed = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch {
        return;
      }
      for (let i = 0; i < waiters.length; i++) {
        if (waiters[i].predicate(parsed)) {
          const [w] = waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(parsed);
          return;
        }
      }
      inbox.push(parsed);
    });

    ws._inbox = inbox;
    ws._waitForJson = (predicate, waitMs = 4500) => {
      const idx = inbox.findIndex(predicate);
      if (idx >= 0) {
        return Promise.resolve(inbox.splice(idx, 1)[0]);
      }
      return new Promise((resWait, rejWait) => {
        const entry = { predicate, resolve: resWait, timer: null };
        entry.timer = setTimeout(() => {
          const wIdx = waiters.indexOf(entry);
          if (wIdx >= 0) waiters.splice(wIdx, 1);
          rejWait(new Error('Timed out waiting for matching WebSocket JSON message'));
        }, waitMs);
        waiters.push(entry);
      });
    };

    ws.once('open', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(ws);
      }
    });

    ws.once('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

describe('AgentHarley v2.0 End-to-End & Cross-Surface Contract Suite', () => {
  let tempDataDir;
  let gw;
  let baseUrl;
  let wsBase;

  // Shared state persisted across Gateway #1 -> Gateway #2 restart verification
  let pairedMobileToken = '';
  let pairedDeviceId = '';
  let savedPlaybookId = '';
  let savedSessionId = 'v2-e2e-session-durable';
  let createdExportIds = [];

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-v2-e2e-'));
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
  });

  after(async () => {
    if (gw) {
      await gw.stop();
      gw = null;
    }
    if (tempDataDir && fs.existsSync(tempDataDir)) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  // =========================================================================
  // 1. STATUS, SQLITE PERSISTENCE & 6/6 VERIFIED SKILLS
  // =========================================================================
  describe('1. v2.0 Status, SQLite Persistence & 6/6 Verified Skills', () => {
    it('reports version 2.0.0, sqlite persistenceBackend, memoryLoaded, and 6/6 verified skills', async () => {
      const hRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(hRes.status, 200);
      const health = await hRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.version, '2.0.0');
      assert.equal(health.persistenceBackend, 'sqlite');

      const sRes = await fetch(`${baseUrl}/api/status`);
      assert.equal(sRes.status, 200);
      const status = await sRes.json();
      assert.equal(status.ok, true);
      assert.equal(status.version, '2.0.0');
      assert.equal(status.persistenceBackend, 'sqlite');
      assert.equal(status.memoryLoaded, true);
      assert.equal(typeof status.playbookCount, 'number');
      assert.equal(typeof status.exportsCount, 'number');
      assert.equal(status.skills.total, 9);
      assert.equal(status.skills.verified, 9);
      assert.equal(status.skills.allVerified, true);

      const skillsRes = await fetch(`${baseUrl}/api/skills`);
      const skillsJson = await skillsRes.json();
      assert.equal(skillsJson.skills.length, 9);
      assert.ok(
        skillsJson.skills.some((s) => s.name === 'playbook-automator' && s.verified === true),
        'playbook-automator v2.0 skill must be loaded and SHA-256 verified'
      );
    });
  });

  // =========================================================================
  // 2. MEMORY CRUD & FIREWALL MEMORY DLP PROTECTION
  // =========================================================================
  describe('2. Persistent Memory (.harley-data/memory.md) & DLP Guard', () => {
    it('reads default memory, saves benign profile with memory.updated WS event, and blocks secrets with HTTP 400', async () => {
      const desktopWs = await openWs(`${wsBase}/ws/desktop`);
      await desktopWs._waitForJson((m) => m.type === 'desktop.welcome');

      // GET /api/memory contract shape
      const getRes = await fetch(`${baseUrl}/api/memory`);
      assert.equal(getRes.status, 200);
      const initialMem = await getRes.json();
      assert.equal(initialMem.ok, true);
      assert.equal(typeof initialMem.content, 'string');
      assert.equal(typeof initialMem.formProfile, 'object');
      assert.equal(typeof initialMem.sections, 'object');
      assert.ok(initialMem.updatedAt);

      // PUT /api/memory benign preferences + form profile
      const benignMarkdown = [
        '# AgentHarley v2.0 Memory',
        '',
        '## Preferences',
        '- tone: concise',
        '- confirm_before_submit: true',
        '',
        '## Form Fill Profile (Non-Sensitive Only)',
        '- name: Ada Lovelace',
        '- email: ada@analytical.example',
        '- company: Analytical Engines',
        '- role: Chief Architect',
        '- timezone: UTC',
        '',
        '## Notes',
        '- Prioritize primary documentation and benchmark tables.',
      ].join('\n');

      const memUpdatedPromise = desktopWs._waitForJson((m) => m.type === 'memory.updated');
      const putOkRes = await fetch(`${baseUrl}/api/memory`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: benignMarkdown }),
      });
      assert.equal(putOkRes.status, 200);
      const putOk = await putOkRes.json();
      assert.equal(putOk.ok, true);
      assert.equal(putOk.formProfile.name, 'Ada Lovelace');
      assert.equal(putOk.formProfile.company, 'Analytical Engines');
      assert.ok(putOk.sections && typeof putOk.sections === 'object');
      assert.ok(putOk.updatedAt);

      const memEvent = await memUpdatedPromise;
      assert.equal(memEvent.type, 'memory.updated');
      assert.equal(memEvent.formProfile.name, 'Ada Lovelace');

      // PUT /api/memory rejecting dynamically assembled synthetic API key (zero literal secrets!)
      const syntheticApiKey = ['sk', 'proj', '9'.repeat(32)].join('-');
      const badKeyRes = await fetch(`${baseUrl}/api/memory`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `${benignMarkdown}\n- openai_key: ${syntheticApiKey}\n` }),
      });
      assert.equal(badKeyRes.status, 400);
      const badKeyBody = await badKeyRes.json();
      assert.equal(badKeyBody.ok, false);
      assert.equal(badKeyBody.blocked, true);
      assert.ok(Array.isArray(badKeyBody.findings) && badKeyBody.findings.length > 0);

      // PUT /api/memory rejecting plaintext password line
      const badPwdRes = await fetch(`${baseUrl}/api/memory`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `${benignMarkdown}\n- password: MySuperSecretPass123!\n` }),
      });
      assert.equal(badPwdRes.status, 400);
      const badPwdBody = await badPwdRes.json();
      assert.equal(badPwdBody.ok, false);
      assert.equal(badPwdBody.blocked, true);
      assert.ok(Array.isArray(badPwdBody.findings) && badPwdBody.findings.length > 0);

      // Confirm benign memory on disk remained untouched
      const verifyMem = await (await fetch(`${baseUrl}/api/memory`)).json();
      assert.equal(verifyMem.formProfile.name, 'Ada Lovelace');
      assert.ok(!verifyMem.content.includes(syntheticApiKey));
      assert.ok(!verifyMem.content.includes('MySuperSecretPass123'));

      desktopWs.close();
    });
  });

  // =========================================================================
  // 3. MULTI-STEP REACT LOOP + TWO-TIER SUBMIT HITL PAUSE & MID-LOOP RESUME
  // =========================================================================
  describe('3. Multi-Step ReAct Loop + Two-Tier Form-Submit HITL & Mid-Loop Resume', () => {
    it('executes >1 autonomous turns, pauses before Submit with mutationPreview on Desktop & Mobile, and resumes mid-loop', async () => {
      // Pair a Mobile client first so we also verify Mobile push delivery & reuse token after restart
      const pairInfo = await (await fetch(`${baseUrl}/api/mobile/pairing-info`)).json();
      const pairRes = await fetch(`${baseUrl}/api/mobile/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pairInfo.code,
          deviceName: 'Pixel 9 Pro E2E',
          platform: 'android',
        }),
      });
      assert.equal(pairRes.status, 200);
      const paired = await pairRes.json();
      assert.equal(paired.ok, true);
      pairedMobileToken = paired.deviceToken;
      pairedDeviceId = paired.deviceId;

      const mobileWs = await openWs(`${wsBase}/ws/mobile?token=${encodeURIComponent(pairedMobileToken)}`);
      await mobileWs._waitForJson((m) => m.event === 'connected');

      // Connect mock Built-In Desktop Browser on /ws/desktop
      const desktopWs = await openWs(`${wsBase}/ws/desktop`);
      await desktopWs._waitForJson((m) => m.type === 'desktop.welcome');

      const executedTools = [];
      const desktopEvents = [];

      desktopWs.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
        } catch {
          return;
        }
        if (msg.type) desktopEvents.push(msg);

        // Respond to JSON-RPC 2.0 browser commands from Gateway
        if (msg.jsonrpc === '2.0' && msg.id && typeof msg.method === 'string' && msg.method.startsWith('browser_')) {
          executedTools.push({ method: msg.method, params: msg.params || {} });
          let result = { ok: true, method: msg.method };
          if (msg.method === 'browser_navigate') {
            result = { ok: true, url: msg.params.url, title: 'Contact Portal' };
          } else if (msg.method === 'browser_a11y_snapshot') {
            result = {
              ok: true,
              url: 'https://example.com/contact',
              title: 'Contact Portal',
              nodes: [
                { ref: 'e1', role: 'textbox', name: 'Full Name' },
                { ref: 'e2', role: 'combobox', name: 'Category' },
                { ref: 'e3', role: 'button', name: 'Submit Form' },
              ],
            };
          } else if (msg.method === 'browser_type') {
            result = { ok: true, typed: msg.params.text, fieldLabel: msg.params.label || 'Full Name' };
          } else if (msg.method === 'browser_select_option') {
            result = { ok: true, selectedValue: msg.params.value || 'general' };
          } else if (msg.method === 'browser_click') {
            result = {
              ok: true,
              clicked: msg.params.selector || msg.params.ref || 'button[type="submit"]',
              isStateMutating: true,
              buttonLabel: msg.params.buttonLabel || 'Submit Form',
            };
          }
          desktopWs.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
        }
      });

      desktopWs.send(JSON.stringify({
        jsonrpc: '2.0',
        id: 'desk-reg-1',
        method: 'desktop.register',
        params: {
          name: 'Harley Built-In Browser v2.0',
          version: '2.0.0',
          tabs: [{ id: 'tab-1', url: 'https://example.com/contact', title: 'Contact Portal', active: true }],
        },
      }));
      await desktopWs._waitForJson((m) => m.id === 'desk-reg-1');

      const mobileApprovalPushPromise = mobileWs._waitForJson(
        (m) => m.event === 'push' && m.type === 'approval_required'
      );

      // Kick off multi-step form fill + submit task
      const chatRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Go to https://example.com/contact, fill out the contact form, select a category dropdown option, and submit the form.',
          sessionId: savedSessionId,
          target: 'desktop',
        }),
      });
      assert.equal(chatRes.status, 200);
      const chat = await chatRes.json();

      // Must pause at Tier-2 Submit AFTER executing autonomous Tier-1 steps (>1 tool turns!)
      assert.equal(chat.ok, true);
      assert.equal(chat.requiresApproval, true);
      assert.equal(chat.status, 'pending_approval');
      assert.equal(chat.verdict, 'REQUIRE_APPROVAL');
      assert.ok(chat.approvalId, 'Must return approvalId on Two-Tier Submit pause');

      const toolNamesBeforePause = executedTools.map((t) => t.method);
      assert.ok(toolNamesBeforePause.includes('browser_navigate'), 'Should navigate autonomously');
      assert.ok(toolNamesBeforePause.includes('browser_a11y_snapshot'), 'Should capture a11y snapshot autonomously');
      assert.ok(toolNamesBeforePause.includes('browser_type'), 'Should fill form fields autonomously');
      assert.ok(toolNamesBeforePause.includes('browser_select_option'), 'Should select dropdown autonomously');
      assert.ok(!toolNamesBeforePause.includes('browser_click'), 'Must NOT click Submit before HITL approval!');
      assert.ok(toolNamesBeforePause.length >= 4, 'Expected >=4 autonomous multi-step tool turns before pause');

      // Verify agent.step_progress streamed over /ws/desktop
      assert.ok(
        desktopEvents.some((e) => e.type === 'agent.step_progress'),
        'Expected live agent.step_progress telemetry on /ws/desktop'
      );

      // Verify firewall.approval_required event on /ws/desktop has mutationPreview & toolName
      const deskHitlEvt = desktopEvents.find((e) => e.type === 'firewall.approval_required' && e.approvalId === chat.approvalId);
      assert.ok(deskHitlEvt, 'Expected firewall.approval_required on /ws/desktop');
      assert.equal(deskHitlEvt.toolName, 'browser_click');
      assert.ok(deskHitlEvt.mutationPreview, 'Expected mutationPreview on /ws/desktop event');

      // Verify exact mutationPreview contract fields on chat response
      assert.ok(chat.mutationPreview, 'Expected mutationPreview in /api/chat paused response');
      assert.ok(chat.mutationPreview.buttonLabel.toLowerCase().includes('submit'));
      assert.equal(chat.mutationPreview.domain, 'example.com');
      assert.equal(chat.mutationPreview.isScheduled, false);
      assert.ok(Array.isArray(chat.mutationPreview.filledFields) && chat.mutationPreview.filledFields.length > 0);
      assert.ok(
        chat.mutationPreview.filledFields.some((f) => String(f.value).includes('Ada Lovelace')),
        'mutationPreview.filledFields should carry non-sensitive memory.md form profile value'
      );
      assert.equal(typeof chat.mutationPreview.summary, 'string');

      // Verify GET /api/firewall/approvals exposes enriched mutationPreview contract
      const approvalsRes = await (await fetch(`${baseUrl}/api/firewall/approvals`)).json();
      const pending = approvalsRes.pending.find((a) => a.id === chat.approvalId);
      assert.ok(pending, 'Pending approval must appear in GET /api/firewall/approvals');
      assert.ok(pending.mutationPreview);
      assert.equal(pending.mutationPreview.domain, 'example.com');
      assert.equal(pending.mutationPreview.isScheduled, false);
      assert.ok(pending.mutationPreview.buttonLabel);
      assert.ok(Array.isArray(pending.mutationPreview.filledFields));
      assert.ok(pending.mutationPreview.summary);

      // Verify Mobile push notification received mutationPreview
      const mobPush = await mobileApprovalPushPromise;
      assert.equal(mobPush.approvalId, chat.approvalId);
      assert.ok(mobPush.mutationPreview, 'Mobile push must carry mutationPreview');
      assert.equal(mobPush.mutationPreview.domain, 'example.com');
      assert.equal(mobPush.mutationPreview.isScheduled, false);

      // Resolve approval -> verify EXACT mid-loop resume executes browser_click and completes!
      const decideRes = await fetch(`${baseUrl}/api/firewall/approvals/${encodeURIComponent(chat.approvalId)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true, actor: 'desktop-operator' }),
      });
      assert.equal(decideRes.status, 200);
      const decided = await decideRes.json();
      assert.equal(decided.ok, true);
      assert.equal(decided.approved, true);
      assert.equal(decided.resumed, true);
      assert.ok(decided.taskResult, 'Approval decision must return resumed taskResult');
      assert.equal(decided.taskResult.status, 'completed');
      assert.ok(decided.taskResult.reply && decided.taskResult.reply.length > 0);

      // Confirm browser_click actually executed on resume!
      assert.ok(
        executedTools.some((t) => t.method === 'browser_click'),
        'Approved browser_click must execute on mid-loop resume'
      );

      desktopWs.close();
      mobileWs.close();
    });
  });

  // =========================================================================
  // 4. RESEARCH EXTRACTION & STRUCTURED EXPORTS (.csv / .md / .json)
  // =========================================================================
  describe('4. Multi-Step Research Extraction & Export Download', () => {
    it('runs research_export in a multi-step ReAct loop and serves .csv, .md, and .json downloads', async () => {
      const desktopWs = await openWs(`${wsBase}/ws/desktop`);
      await desktopWs._waitForJson((m) => m.type === 'desktop.welcome');

      desktopWs.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
        } catch {
          return;
        }
        if (msg.jsonrpc === '2.0' && msg.id && typeof msg.method === 'string' && msg.method.startsWith('browser_')) {
          let result = { ok: true };
          if (msg.method === 'browser_navigate') {
            result = { ok: true, url: msg.params.url, title: 'Agent Benchmarks' };
          } else if (msg.method === 'browser_a11y_snapshot') {
            result = { ok: true, url: 'https://example.com/benchmarks', title: 'Agent Benchmarks', nodes: [{ ref: 'e1', role: 'table', name: 'Benchmarks' }] };
          } else if (msg.method === 'browser_extract_table') {
            result = {
              ok: true,
              headers: ['Framework', 'MaxSteps', 'Persistence'],
              rows: [
                { Framework: 'AgentHarley v2.0', MaxSteps: 18, Persistence: 'SQLite WAL' },
                { Framework: 'Legacy Bot', MaxSteps: 1, Persistence: 'None' },
              ],
              rowCount: 2,
            };
          }
          desktopWs.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
        }
      });

      desktopWs.send(JSON.stringify({
        jsonrpc: '2.0',
        id: 'desk-reg-research',
        method: 'desktop.register',
        params: { name: 'Harley Research Browser', version: '2.0.0' },
      }));
      await desktopWs._waitForJson((m) => m.id === 'desk-reg-research');

      const exportWsPromise = desktopWs._waitForJson((m) => m.type === 'export.created');

      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Research https://example.com/benchmarks, extract the comparison table, and export the report as CSV.',
          sessionId: savedSessionId,
          target: 'desktop',
        }),
      });
      assert.equal(res.status, 200);
      const task = await res.json();
      assert.equal(task.ok, true);
      assert.equal(task.status, 'completed');
      assert.ok(task.steps.some((s) => s.tool === 'browser_extract_table'), 'Expected browser_extract_table step');
      assert.ok(task.steps.some((s) => s.tool === 'research_export'), 'Expected research_export step');

      const expEvt = await exportWsPromise;
      assert.equal(expEvt.type, 'export.created');
      assert.ok(expEvt.export && expEvt.export.id);
      assert.equal(expEvt.export.format, 'csv');
      assert.ok(expEvt.export.filename.endsWith('.csv'));
      assert.equal(expEvt.export.downloadUrl, `/api/exports/${expEvt.export.id}/download`);

      // Also test direct POST /api/exports for markdown and json formats
      const mdRes = await (await fetch(`${baseUrl}/api/exports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Security Brief',
          format: 'markdown',
          content: 'Verified 5-layer defense-in-depth.',
          rows: [{ Layer: 'L3b', Guard: 'MutationGate' }],
        }),
      })).json();
      assert.equal(mdRes.ok, true);
      assert.equal(mdRes.export.format, 'markdown');
      assert.ok(mdRes.export.filename.endsWith('.md'));

      const jsonRes = await (await fetch(`${baseUrl}/api/exports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Metrics Snapshot',
          format: 'json',
          rows: [{ metric: 'skills', verified: 6 }],
        }),
      })).json();
      assert.equal(jsonRes.ok, true);
      assert.equal(jsonRes.export.format, 'json');
      assert.ok(jsonRes.export.filename.endsWith('.json'));

      createdExportIds = [expEvt.export.id, mdRes.export.id, jsonRes.export.id];

      // GET /api/exports lists all 3 exports
      const listJson = await (await fetch(`${baseUrl}/api/exports`)).json();
      assert.equal(listJson.ok, true);
      assert.ok(listJson.exports.length >= 3);
      for (const id of createdExportIds) {
        assert.ok(listJson.exports.some((e) => e.id === id), `Export ${id} should be listed`);
      }

      // Download each export via GET /api/exports/:id/download
      const csvDl = await fetch(`${baseUrl}${expEvt.export.downloadUrl}`);
      assert.equal(csvDl.status, 200);
      assert.ok((csvDl.headers.get('content-type') || '').includes('text/csv'));
      assert.ok((csvDl.headers.get('content-disposition') || '').includes('attachment;'));
      const csvText = await csvDl.text();
      assert.ok(csvText.includes('AgentHarley v2.0'));

      const mdDl = await fetch(`${baseUrl}${mdRes.export.downloadUrl}`);
      assert.equal(mdDl.status, 200);
      assert.ok((mdDl.headers.get('content-type') || '').includes('text/markdown'));
      const mdText = await mdDl.text();
      assert.ok(mdText.includes('# Security Brief'));

      const jsonDl = await fetch(`${baseUrl}${jsonRes.export.downloadUrl}`);
      assert.equal(jsonDl.status, 200);
      assert.ok((jsonDl.headers.get('content-type') || '').includes('application/json'));
      const parsedJson = await jsonDl.json();
      assert.equal(parsedJson.title, 'Metrics Snapshot');
      assert.equal(parsedJson.rows[0].verified, 6);

      // Save this completed taskId for Playbook-from-task test in section 5
      gw._lastResearchTaskId = task.taskId;
      desktopWs.close();
    });
  });

  // =========================================================================
  // 5. PLAYBOOKS LIFECYCLE & SCHEDULED FAIL-SAFE PAUSE + MOBILE PUSH
  // =========================================================================
  describe('5. Playbooks CRUD, Scheduling & Scheduled Fail-Safe Pause + Mobile Push', () => {
    it('saves playbook from task, runs manually, schedules, and triggers Fail-Safe Pause on scheduled run', async () => {
      const desktopWs = await openWs(`${wsBase}/ws/desktop`);
      await desktopWs._waitForJson((m) => m.type === 'desktop.welcome');
      const mobileWs = await openWs(`${wsBase}/ws/mobile?token=${encodeURIComponent(pairedMobileToken)}`);
      await mobileWs._waitForJson((m) => m.event === 'connected');

      // Mock browser responder on desktopWs so manual & scheduled runs can execute browser tools
      desktopWs.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
        } catch {
          return;
        }
        if (msg.jsonrpc === '2.0' && msg.id && typeof msg.method === 'string' && msg.method.startsWith('browser_')) {
          desktopWs.send(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { ok: true, url: msg.params?.url || 'https://example.com', title: 'Playbook Target', rows: [] },
          }));
        }
      });

      const savedEvtPromise = desktopWs._waitForJson((m) => m.type === 'playbook.saved');

      // 1. Save Playbook from completed task
      const fromTaskRes = await fetch(`${baseUrl}/api/playbooks/from-task`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: gw._lastResearchTaskId,
          name: 'Daily Benchmarks Export',
        }),
      });
      assert.equal(fromTaskRes.status, 200);
      const fromTask = await fromTaskRes.json();
      assert.equal(fromTask.ok, true);
      assert.ok(fromTask.playbook && fromTask.playbook.id);
      assert.equal(fromTask.playbook.name, 'Daily Benchmarks Export');
      savedPlaybookId = fromTask.playbook.id;

      const savedEvt = await savedEvtPromise;
      assert.equal(savedEvt.type, 'playbook.saved');
      assert.equal(savedEvt.playbook.id, savedPlaybookId);

      // 2. Manual Playbook run -> emits playbook.run_started & playbook.run_completed
      const startedEvtPromise = desktopWs._waitForJson((m) => m.type === 'playbook.run_started');
      const completedEvtPromise = desktopWs._waitForJson((m) => m.type === 'playbook.run_completed');
      const manualRunRes = await fetch(`${baseUrl}/api/playbooks/${encodeURIComponent(savedPlaybookId)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isScheduled: false }),
      });
      assert.equal(manualRunRes.status, 200);
      const manualRun = await manualRunRes.json();
      assert.equal(manualRun.ok, true);
      assert.equal(manualRun.run.playbookId, savedPlaybookId);
      assert.equal(manualRun.run.isScheduled, false);

      await startedEvtPromise;
      await completedEvtPromise;

      // 3. Configure schedule via POST /api/playbooks/:id/schedule
      const schedRes = await fetch(`${baseUrl}/api/playbooks/${encodeURIComponent(savedPlaybookId)}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, scheduleIntervalMs: 3600000 }),
      });
      assert.equal(schedRes.status, 200);
      const schedJson = await schedRes.json();
      assert.equal(schedJson.ok, true);
      assert.equal(schedJson.playbook.enabled, true);
      assert.equal(schedJson.playbook.scheduleIntervalMs, 3600000);
      assert.ok(schedJson.playbook.nextRunAt);

      // 4. Create a sensitive/mutating Playbook and run with isScheduled: true -> MUST Fail-Safe Pause + Mobile Push!
      const mutPbRes = await (await fetch(`${baseUrl}/api/playbooks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Scheduled Form Submit',
          prompt: 'Open https://example.com/orders, fill the order form, and place order.',
          target: 'desktop',
          enabled: true,
          scheduleIntervalMs: 1800000,
        }),
      })).json();
      assert.equal(mutPbRes.ok, true);
      const mutPbId = mutPbRes.playbook.id;

      const mobileFailSafePushPromise = mobileWs._waitForJson(
        (m) => m.event === 'push' && m.type === 'approval_required' && m.mutationPreview?.isScheduled === true
      );

      const schedRunRes = await fetch(`${baseUrl}/api/playbooks/${encodeURIComponent(mutPbId)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isScheduled: true }),
      });
      assert.equal(schedRunRes.status, 200);
      const schedRun = await schedRunRes.json();
      assert.equal(schedRun.ok, true);
      assert.equal(schedRun.run.isScheduled, true);
      assert.equal(schedRun.run.status, 'pending_approval');
      assert.equal(schedRun.taskResult.requiresApproval, true);
      assert.equal(schedRun.taskResult.verdict, 'REQUIRE_APPROVAL');
      assert.ok(schedRun.taskResult.mutationPreview);
      assert.equal(schedRun.taskResult.mutationPreview.isScheduled, true);

      const failSafePush = await mobileFailSafePushPromise;
      assert.equal(failSafePush.mutationPreview.isScheduled, true);
      assert.ok(failSafePush.title.toLowerCase().includes('scheduled'));

      // 5. Verify GET /api/playbooks returns { playbooks, runs } & DELETE /api/playbooks/:id deletes cleanly
      const listPb = await (await fetch(`${baseUrl}/api/playbooks`)).json();
      assert.equal(listPb.ok, true);
      assert.ok(Array.isArray(listPb.playbooks) && listPb.playbooks.length >= 2);
      assert.ok(Array.isArray(listPb.runs) && listPb.runs.length >= 2);

      const delRes = await fetch(`${baseUrl}/api/playbooks/${encodeURIComponent(mutPbId)}`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);
      assert.equal((await delRes.json()).deleted, true);

      desktopWs.close();
      mobileWs.close();
    });
  });

  // =========================================================================
  // 6. 17 v2.0 BROWSER TOOLS & SPA METADATA ROUNDTRIP THROUGH BRIDGEHUB
  // =========================================================================
  describe('6. 17 v2.0 Browser Tools & SPA Metadata via BridgeHub', () => {
    it('roundtrips all 6 new v2.0 browser tools cleanly and enforces Two-Tier Enter-on-filled-form gate', async () => {
      const bridgeStatus = await (await fetch(`${baseUrl}/api/bridge/status`)).json();
      const token = bridgeStatus.pairingToken;
      const extWs = await openWs(`${wsBase}/ws/bridge?token=${encodeURIComponent(token)}`);
      await extWs._waitForJson((m) => m.method === 'bridge.welcome');

      const all17Tools = [
        'browser_navigate',
        'browser_list_tabs',
        'browser_switch_tab',
        'browser_open_tab',
        'browser_close_tab',
        'browser_a11y_snapshot',
        'browser_screenshot',
        'browser_wait_for',
        'browser_click',
        'browser_type',
        'browser_select_option',
        'browser_press_key',
        'browser_scroll',
        'browser_extract_text',
        'browser_extract_links',
        'browser_page_metadata',
        'browser_extract_table',
      ];

      extWs.send(JSON.stringify({
        jsonrpc: '2.0',
        id: 'ext-reg-v2',
        method: 'bridge.register',
        params: {
          name: 'harley-chrome-extension',
          version: '2.0.0',
          tools: all17Tools,
          allowedTabIds: [101],
          allowedTabs: [{ id: 101, tabId: 101, title: 'Docs', url: 'https://example.com/docs' }],
        },
      }));
      await extWs._waitForJson((m) => m.id === 'ext-reg-v2');

      extWs.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
        } catch {
          return;
        }
        if (msg.jsonrpc === '2.0' && msg.id && msg.method && msg.method.startsWith('browser_')) {
          const mockMap = {
            browser_select_option: { selectedValue: msg.params.value || 'csv', selectedLabel: 'CSV', filledFields: [{ label: 'Format', value: 'CSV' }] },
            browser_press_key: { pressed: msg.params.key, isStateMutating: false },
            browser_wait_for: { matched: 'selector', selector: msg.params.selector, elapsedMs: 12 },
            browser_open_tab: { opened: true, authorized: true, tabId: 102, url: msg.params.url },
            browser_close_tab: { closed: true, tabId: msg.params.tabId },
            browser_extract_table: { headers: ['ColA', 'ColB'], rows: [['v1', 'v2']], rowCount: 1 },
          };
          extWs.send(JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: mockMap[msg.method] || { ok: true, method: msg.method },
          }));
        }
      });

      const statusAfterReg = await (await fetch(`${baseUrl}/api/bridge/status`)).json();
      assert.equal(statusAfterReg.connectedExtensions, 1);
      for (const toolName of all17Tools) {
        assert.ok(statusAfterReg.tools.includes(toolName), `Bridge status missing tool ${toolName}`);
      }

      const v2Calls = [
        { tool: 'browser_select_option', params: { tabId: 101, selector: 'select#fmt', value: 'csv' } },
        { tool: 'browser_press_key', params: { tabId: 101, key: 'Escape' } },
        { tool: 'browser_wait_for', params: { tabId: 101, selector: '#results', timeoutMs: 2000 } },
        { tool: 'browser_open_tab', params: { url: 'https://example.com/pricing', active: true } },
        { tool: 'browser_close_tab', params: { tabId: 101 } },
        { tool: 'browser_extract_table', params: { tabId: 101, selector: 'table', maxRows: 25 } },
      ];

      for (const call of v2Calls) {
        const resp = await fetch(`${baseUrl}/api/bridge/command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: call.tool, params: call.params, target: 'extension' }),
        });
        assert.equal(resp.status, 200);
        const data = await resp.json();
        assert.equal(data.ok, true, `Tool ${call.tool} failed: ${JSON.stringify(data)}`);
      }

      // Verify Two-Tier Mutation Gate pauses browser_press_key Enter when filledFields are present
      const enterPauseRes = await (await fetch(`${baseUrl}/api/bridge/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: 'browser_press_key',
          params: {
            tabId: 101,
            key: 'Enter',
            targetUrl: 'https://example.com/checkout',
            filledFields: [{ label: 'Full Name', value: 'Ada Lovelace' }],
          },
          target: 'extension',
        }),
      })).json();
      assert.equal(enterPauseRes.requiresApproval, true);
      assert.equal(enterPauseRes.verdict, 'REQUIRE_APPROVAL');
      assert.ok(enterPauseRes.mutationPreview);

      extWs.close();
    });
  });

  // =========================================================================
  // 7. HYBRID PERSISTENCE & RESTART DURABILITY (GW #1 -> STOP -> GW #2)
  // =========================================================================
  describe('7. Hybrid SQLite Persistence & Full Restart Durability', () => {
    it('retains sessions, paired mobile devices + bearer token auth, playbooks, exports, and memory.md across restart', async () => {
      // Stop Gateway #1 cleanly
      await gw.stop();
      gw = null;

      // Boot Gateway #2 pointing at the EXACT SAME tempDataDir
      gw = createGatewayServer({
        host: '127.0.0.1',
        port: 0,
        repoRoot: REPO_ROOT,
        dataDir: tempDataDir,
        enableScheduler: false,
      });
      const info2 = await gw.start();
      baseUrl = info2.url;
      wsBase = `ws://${info2.host}:${info2.port}`;

      // 1. Status reflects v2.0 + sqlite + persisted counts
      const status2 = await (await fetch(`${baseUrl}/api/status`)).json();
      assert.equal(status2.version, '2.0.0');
      assert.equal(status2.persistenceBackend, 'sqlite');
      assert.equal(status2.memoryLoaded, true);
      assert.ok(status2.playbookCount >= 1, 'Playbooks must survive restart');
      assert.ok(status2.exportsCount >= 3, 'Exports must survive restart');

      // 2. Sessions survived
      const sessions2 = await (await fetch(`${baseUrl}/api/sessions`)).json();
      assert.ok(
        sessions2.sessions.some((s) => s.id === savedSessionId),
        'Saved chat session must survive Gateway restart'
      );

      // 3. Paired Android device survived AND existing bearer token still authenticates on /ws/mobile!
      const pairInfo2 = await (await fetch(`${baseUrl}/api/mobile/pairing-info`)).json();
      assert.ok(
        pairInfo2.pairedDevices.some((d) => d.deviceId === pairedDeviceId),
        'Paired Android device must survive Gateway restart'
      );
      const mobWs2 = await openWs(`${wsBase}/ws/mobile?token=${encodeURIComponent(pairedMobileToken)}`);
      const connectedEvt = await mobWs2._waitForJson((m) => m.event === 'connected');
      assert.equal(connectedEvt.deviceId, pairedDeviceId, 'Existing bearer token must stay valid after restart');
      mobWs2.close();

      // 4. Playbooks & runs survived
      const pb2 = await (await fetch(`${baseUrl}/api/playbooks`)).json();
      const restoredPb = pb2.playbooks.find((p) => p.id === savedPlaybookId);
      assert.ok(restoredPb, 'Saved Playbook must survive Gateway restart');
      assert.equal(restoredPb.name, 'Daily Benchmarks Export');
      assert.equal(restoredPb.enabled, true);
      assert.equal(restoredPb.scheduleIntervalMs, 3600000);
      assert.ok(pb2.runs.some((r) => r.playbookId === savedPlaybookId), 'Playbook run history must survive restart');

      // 5. Exports survived AND remain downloadable from disk
      const exp2 = await (await fetch(`${baseUrl}/api/exports`)).json();
      for (const id of createdExportIds) {
        assert.ok(exp2.exports.some((e) => e.id === id), `Export ${id} must survive restart`);
      }
      const dlAfterRestart = await fetch(`${baseUrl}/api/exports/${encodeURIComponent(createdExportIds[0])}/download`);
      assert.equal(dlAfterRestart.status, 200);
      assert.ok((await dlAfterRestart.text()).includes('AgentHarley v2.0'));

      // 6. .harley-data/memory.md survived intact
      const mem2 = await (await fetch(`${baseUrl}/api/memory`)).json();
      assert.equal(mem2.formProfile.name, 'Ada Lovelace');
      assert.equal(mem2.formProfile.company, 'Analytical Engines');
    });
  });
});
