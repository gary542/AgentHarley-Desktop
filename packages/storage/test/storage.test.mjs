import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  HarleyStorage,
  createStorage,
  MemoryStore,
  createMemoryStore,
  parseFormProfile,
} from '../src/index.mjs';

import {
  HARLEY_VERSION,
  BRIDGE_METHODS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_SCHEMAS,
  DESKTOP_EVENTS,
  MUTATION_INTENT_KEYWORDS,
  createPlaybookSchema,
  validatePlaybook,
} from '../../shared/src/index.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STORAGE_INDEX_PATH = path.resolve(__dirname, '..', 'src', 'index.mjs');

function makeTempDir(prefix = 'harley-storage-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runCrudAndDurabilitySuite(label, factoryOpts) {
  test(`HarleyStorage (${label}): CRUD across all tables + restart durability`, () => {
    const dir = makeTempDir(`harley-${label}-`);
    try {
      const store = createStorage({ dataDir: dir, ...factoryOpts });
      assert.equal(store.backend, label);

      // Verify 0o600 file permissions on storage file
      const stat = fs.statSync(store.storagePath);
      assert.equal(stat.mode & 0o777, 0o600, `Expected 0o600 permissions on ${store.storagePath}`);

      // 1. Sessions
      const s1 = store.saveSession({
        id: 'sess_1',
        source: 'desktop_chat',
        createdAt: '2026-01-01T10:00:00.000Z',
        updatedAt: '2026-01-01T10:05:00.000Z',
        messages: [{ role: 'user', content: 'Hello Harley v2' }],
        tasks: ['task_1'],
      });
      const s2 = store.saveSession({
        id: 'sess_2',
        source: 'mobile_voice',
        createdAt: '2026-01-01T11:00:00.000Z',
        updatedAt: '2026-01-01T11:10:00.000Z',
        messages: [{ role: 'user', content: 'Run research playbook' }],
      });
      assert.equal(s1.id, 'sess_1');
      assert.equal(store.getSession('sess_1')?.messages[0].content, 'Hello Harley v2');
      const sessions = store.listSessions(10);
      assert.equal(sessions.length, 2);
      assert.equal(sessions[0].id, s2.id); // newest first
      assert.equal(store.listSessions(1).length, 1);

      // 2. Paired Devices
      store.savePairedDevice({
        deviceId: 'pixel_9_pro',
        name: 'Pixel 9 Pro',
        platform: 'android',
        token: 'hly_mob_test',
        pairedAt: '2026-01-01T10:00:00.000Z',
      });
      store.savePairedDevice({
        deviceId: 'pwa_safari',
        name: 'iPhone PWA',
        platform: 'pwa',
        pairedAt: '2026-01-01T12:00:00.000Z',
      });
      assert.equal(store.getPairedDevice('pixel_9_pro')?.name, 'Pixel 9 Pro');
      assert.equal(store.listPairedDevices().length, 2);
      assert.equal(store.listPairedDevices()[0].deviceId, 'pwa_safari');

      // 3. Mobile Messages
      store.saveMobileMessage({
        id: 'm1',
        type: 'task_started',
        deviceId: 'pixel_9_pro',
        title: 'Task started',
        body: 'Researching competitors',
        createdAt: '2026-01-01T12:01:00.000Z',
      });
      store.saveMobileMessage({
        id: 'm2',
        type: 'approval_required',
        deviceId: 'pixel_9_pro',
        title: 'Submit Form?',
        body: 'Paused before clicking Submit',
        createdAt: '2026-01-01T12:02:00.000Z',
      });
      const mobileMsgs = store.listMobileMessages(10);
      assert.equal(mobileMsgs.length, 2);
      assert.equal(mobileMsgs[0].id, 'm2');

      // 4. Playbooks
      const pb1 = store.savePlaybook(
        createPlaybookSchema({
          id: 'pb_pricing',
          name: 'Competitor Pricing Audit',
          description: 'Extract pricing table and export CSV',
          prompt: 'Open pricing page, extract table, export CSV',
          allowedDomains: ['example.com'],
          scheduleIntervalMs: 3600000,
          enabled: true,
        })
      );
      const pb2 = store.savePlaybook(
        createPlaybookSchema({
          id: 'pb_daily_brief',
          name: 'Daily News Brief',
          prompt: 'Summarize top 5 stories',
          enabled: false,
        })
      );
      assert.equal(store.getPlaybook('pb_pricing')?.name, pb1.name);
      assert.equal(store.listPlaybooks().length, 2);

      // 5. Playbook Runs
      store.savePlaybookRun({
        id: 'run_1',
        playbookId: 'pb_pricing',
        status: 'completed',
        isScheduled: false,
        startedAt: '2026-01-01T13:00:00.000Z',
        completedAt: '2026-01-01T13:00:15.000Z',
        stepCount: 4,
      });
      store.savePlaybookRun({
        id: 'run_2',
        playbookId: 'pb_pricing',
        status: 'awaiting_approval',
        isScheduled: true,
        startedAt: '2026-01-01T14:00:00.000Z',
        stepCount: 3,
      });
      store.savePlaybookRun({
        id: 'run_3',
        playbookId: pb2.id,
        status: 'completed',
        isScheduled: false,
        startedAt: '2026-01-01T15:00:00.000Z',
      });
      const pb1Runs = store.listPlaybookRuns('pb_pricing', 10);
      assert.equal(pb1Runs.length, 2);
      assert.equal(pb1Runs[0].id, 'run_2');
      assert.equal(pb1Runs[0].isScheduled, true);
      assert.equal(store.listPlaybookRuns(null, 10).length, 3);

      // 6. Research Exports
      store.saveExport({
        id: 'exp_1',
        title: 'Q1 SaaS Pricing',
        format: 'csv',
        filePath: path.join(dir, 'exports', 'q1-saas-pricing.csv'),
        sources: ['https://example.com/pricing'],
        createdAt: '2026-01-01T16:00:00.000Z',
      });
      store.saveExport({
        id: 'exp_2',
        title: 'AI Agent Comparison',
        format: 'markdown',
        content: '# Comparison\n| Tool | Score |',
        createdAt: '2026-01-01T17:00:00.000Z',
      });
      assert.equal(store.getExport('exp_1')?.format, 'csv');
      assert.equal(store.listExports(10)[0].id, 'exp_2');

      // 7. Stats check
      const stats = store.getStats();
      assert.equal(stats.backend, label);
      assert.deepEqual(stats.counts, {
        sessions: 2,
        pairedDevices: 2,
        mobileMessages: 2,
        playbooks: 2,
        playbookRuns: 3,
        exports: 2,
      });

      // 8. Close and re-open from disk (restart durability!)
      store.close();
      assert.throws(() => store.getStats(), /closed/i);

      const reopened = new HarleyStorage({ dataDir: dir, ...factoryOpts });
      assert.equal(reopened.backend, label);
      assert.equal(reopened.getSession('sess_1')?.messages[0].content, 'Hello Harley v2');
      assert.equal(reopened.getPairedDevice('pixel_9_pro')?.token, 'hly_mob_test');
      assert.equal(reopened.listMobileMessages(10).length, 2);
      assert.equal(reopened.getPlaybook('pb_pricing')?.scheduleIntervalMs, 3600000);
      assert.equal(reopened.listPlaybookRuns('pb_pricing', 10).length, 2);
      assert.equal(reopened.getExport('exp_1')?.title, 'Q1 SaaS Pricing');

      // 9. Deletes persist across restart
      assert.equal(reopened.deleteSession('sess_1'), true);
      assert.equal(reopened.deleteSession('sess_missing'), false);
      assert.equal(reopened.deletePairedDevice('pwa_safari'), true);
      assert.equal(reopened.deletePairedDevice('missing_dev'), false);
      assert.equal(reopened.deletePlaybook('pb_pricing'), true);
      assert.equal(reopened.deletePlaybook('pb_missing'), false);
      assert.equal(reopened.listPlaybookRuns('pb_pricing', 10).length, 0);
      reopened.close();

      const afterDelete = createStorage({ dataDir: dir, ...factoryOpts });
      assert.equal(afterDelete.getSession('sess_1'), null);
      assert.equal(afterDelete.listSessions(10).length, 1);
      assert.equal(afterDelete.listPairedDevices().length, 1);
      assert.equal(afterDelete.getPlaybook('pb_pricing'), null);
      assert.equal(afterDelete.listPlaybooks().length, 1);
      afterDelete.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

runCrudAndDurabilitySuite('sqlite', { forceBackend: 'sqlite' });
runCrudAndDurabilitySuite('jsonl', { forceBackend: 'jsonl' });

test('HarleyStorage: automatically falls back to jsonl when launched without --experimental-sqlite', () => {
  const dir = makeTempDir('harley-fallback-subproc-');
  try {
    const script = `
      import { createStorage } from ${JSON.stringify(STORAGE_INDEX_PATH)};
      const store = createStorage({ dataDir: ${JSON.stringify(dir)} });
      store.saveSession({ id: 'fallback_sess', messages: [{ role: 'user', content: 'survives restart' }] });
      const backend1 = store.backend;
      store.close();
      const store2 = createStorage({ dataDir: ${JSON.stringify(dir)} });
      const loaded = store2.getSession('fallback_sess');
      const backend2 = store2.backend;
      store2.close();
      console.log(JSON.stringify({ backend1, backend2, content: loaded?.messages?.[0]?.content }));
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
    }).trim();
    const parsed = JSON.parse(out);
    assert.equal(parsed.backend1, 'jsonl');
    assert.equal(parsed.backend2, 'jsonl');
    assert.equal(parsed.content, 'survives restart');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MemoryStore: initializes template, parses form profile, persists safe edits, and blocks DLP secrets', () => {
  const dir = makeTempDir('harley-memory-');
  try {
    const mem = createMemoryStore({ dataDir: dir });
    assert.ok(mem instanceof MemoryStore);

    const initial = mem.readMemory();
    assert.ok(initial.content.includes('## Preferences'));
    assert.ok(initial.content.includes('## Form Fill Profile (Non-Sensitive Only)'));
    assert.ok(initial.content.includes('## Research Defaults'));
    assert.ok(initial.content.includes('## Notes'));
    assert.equal(initial.formProfile.timezone, 'UTC');
    assert.equal(initial.formProfile.preferred_format, 'markdown');
    assert.equal(fs.statSync(initial.filePath).mode & 0o777, 0o600);

    // Simple mock DLP guard mimicking Firewall scanMemoryWrite()
    const dlpGuard = (text) => {
      const findings = [];
      if (/sk-[A-Za-z0-9]{16,}/.test(text)) {
        findings.push({ type: 'openai_api_key', severity: 'critical' });
      }
      if (/\b4\d{3}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/.test(text)) {
        findings.push({ type: 'credit_card', severity: 'critical' });
      }
      if (/password\s*:/i.test(text)) {
        findings.push({ type: 'password_field', severity: 'high' });
      }
      return { allowed: findings.length === 0, findings };
    };

    // Safe update succeeds and updates parsed formProfile
    const safeMarkdown = `# Harley Persistent Memory

## Preferences
- tone: technical

## Form Fill Profile (Non-Sensitive Only)
- Name: Ada Lovelace
- Company: Analytical Engines Inc.
- Role: Principal Architect
- Timezone: America/Los_Angeles
- Preferred Format: csv

## Research Defaults
- export_format: csv

## Notes
- Always cite source URLs.
`;
    const okRes = mem.writeMemory(safeMarkdown, { dlpGuard });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.blocked, false);
    assert.deepEqual(okRes.findings, []);
    assert.equal(okRes.formProfile.name, 'Ada Lovelace');
    assert.equal(okRes.formProfile.company, 'Analytical Engines Inc.');
    assert.equal(okRes.formProfile.role, 'Principal Architect');
    assert.equal(okRes.formProfile.timezone, 'America/Los_Angeles');
    assert.equal(okRes.formProfile.preferred_format, 'csv');

    // Secret save attempt is BLOCKED and disk content remains untouched
    const syntheticApiKey = ['sk', 'liveSecretKey1234567890abcd'].join('-');
    const secretMarkdown = `${safeMarkdown}\n## Notes\n- My key is ${syntheticApiKey}\n`;
    const blockedRes = mem.writeMemory(secretMarkdown, { dlpGuard });
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.blocked, true);
    assert.equal(blockedRes.findings.length, 1);
    assert.equal(blockedRes.findings[0].type, 'openai_api_key');

    // Verify original safe memory is still intact on disk
    const afterBlocked = mem.readMemory();
    assert.equal(afterBlocked.content.includes(syntheticApiKey), false);
    assert.equal(afterBlocked.formProfile.name, 'Ada Lovelace');

    // parseFormProfile also refuses sensitive keys even if manually edited on disk
    const syntheticShortKey = ['sk', '12345'].join('-');
    const manuallyTampered = `
## Form Fill Profile (Non-Sensitive Only)
- name: Grace Hopper
- password: super-secret-password
- api_key: ${syntheticShortKey}
- ssn: 123-45-6789
- company: US Navy
`;
    const parsed = parseFormProfile(manuallyTampered);
    assert.deepEqual(parsed, { name: 'Grace Hopper', company: 'US Navy' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('@harley/shared v2.0 protocol exports: tools, events, mutation keywords, playbook schema & validator', () => {
  assert.equal(HARLEY_VERSION, '2.0.0');

  const expectedNewTools = [
    'browser_select_option',
    'browser_press_key',
    'browser_wait_for',
    'browser_open_tab',
    'browser_close_tab',
    'browser_extract_table',
    'research_export',
  ];
  for (const tool of expectedNewTools) {
    assert.ok(BROWSER_TOOL_NAMES.includes(tool), `Missing ${tool} in BROWSER_TOOL_NAMES`);
    assert.ok(BROWSER_TOOL_SCHEMAS[tool], `Missing ${tool} in BROWSER_TOOL_SCHEMAS`);
  }
  assert.equal(BRIDGE_METHODS.RESEARCH_EXPORT, 'research_export');
  assert.deepEqual(BROWSER_TOOL_SCHEMAS.research_export.required, ['title', 'format']);
  assert.deepEqual(BROWSER_TOOL_SCHEMAS.browser_press_key.required, ['key']);
  assert.deepEqual(BROWSER_TOOL_SCHEMAS.browser_open_tab.required, ['url']);
  assert.deepEqual(BROWSER_TOOL_SCHEMAS.browser_close_tab.required, ['tabId']);

  assert.equal(DESKTOP_EVENTS.PLAYBOOK_SAVED, 'playbook.saved');
  assert.equal(DESKTOP_EVENTS.PLAYBOOK_RUN_STARTED, 'playbook.run_started');
  assert.equal(DESKTOP_EVENTS.PLAYBOOK_RUN_COMPLETED, 'playbook.run_completed');
  assert.equal(DESKTOP_EVENTS.MEMORY_UPDATED, 'memory.updated');
  assert.equal(DESKTOP_EVENTS.EXPORT_CREATED, 'export.created');
  assert.equal(DESKTOP_EVENTS.AGENT_STEP_PROGRESS, 'agent.step_progress');

  for (const kw of ['submit', 'send', 'post', 'publish', 'confirm', 'pay', 'purchase', 'checkout', 'delete', 'wire']) {
    assert.ok(MUTATION_INTENT_KEYWORDS.includes(kw), `Missing mutation keyword: ${kw}`);
  }

  const pb = createPlaybookSchema({
    name: 'Weekly Market Scan',
    prompt: 'Visit target sites and extract pricing tables',
    scheduleCronOrIntervalMs: 60000,
    allowedDomains: ['Example.COM'],
  });
  assert.equal(pb.scheduleIntervalMs, 60000);
  assert.equal(pb.enabled, true);
  assert.equal(pb.failSafePause, true);
  assert.deepEqual(pb.allowedDomains, ['example.com']);
  assert.equal(validatePlaybook(pb).valid, true);

  assert.equal(validatePlaybook({ name: '', prompt: 'x' }).valid, false);
  assert.equal(validatePlaybook({ name: 'No prompt or steps' }).valid, false);
  assert.equal(validatePlaybook({ name: 'Bad target', prompt: 'x', target: 'invalid' }).valid, false);
  assert.equal(validatePlaybook({ name: 'Bad interval', prompt: 'x', scheduleIntervalMs: -5 }).valid, false);
});
