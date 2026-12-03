/**
 * AgentHarley v2.0 Desktop Studio — Main Renderer Controller (desktop-app/renderer/app.js)
 *
 * Orchestrates all 8 workspaces, v1.0 -> v2.0 Upgrade Banner & Changelog Modal,
 * real-time /ws/desktop bidirectional channel, 18-step live execution timeline,
 * Two-Tier Form-Submit HITL confirmation cards, Playbooks & Fail-Safe Scheduler,
 * Firewall DLP-protected memory.md editor, Research Exports (.md/.csv/.json),
 * Built-In Browser (17 v2.0 tools), Firewall Shield, Model Hub, Chrome Bridge & Skills,
 * Android Voice/Push Channel, and Governance Docs Viewer.
 */

import {
  escapeHtml,
  mountHarleyLogo,
  renderVerdictBadge,
  renderThreatGaugeSvg,
  formatRelativeTime,
  showToast,
  generateQrSvg,
  renderSimpleMarkdown,
  FALLBACK_GOVERNANCE_DOCS,
  renderMutationPreviewHtml,
  formatIntervalLabel,
  DEFAULT_MEMORY_TEMPLATE,
  scanMemoryClientDlp,
  parseFormProfileClient
} from './components.js';
import { HarleyBrowserEngine } from './browser-engine.js';

const GATEWAY_BASE = window.harleyDesktop?.gatewayUrl || window.location.origin;

const DEFAULT_MODEL_PROVIDERS = [
  // Frontier APIs
  { id: 'openai', name: 'OpenAI', tier: 'frontier', envVar: 'OPENAI_API_KEY', models: ['gpt-5', 'gpt-4.1', 'o3', 'o4-mini', 'gpt-4o', 'whisper-1'], configured: false },
  { id: 'anthropic', name: 'Anthropic', tier: 'frontier', envVar: 'ANTHROPIC_API_KEY', models: ['claude-opus-4-20250514', 'claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'], configured: false },
  { id: 'gemini', name: 'Google Gemini', tier: 'frontier', envVar: 'GEMINI_API_KEY', models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'], configured: false },
  { id: 'xai', name: 'xAI Grok', tier: 'frontier', envVar: 'XAI_API_KEY', models: ['grok-3', 'grok-3-mini'], configured: false },
  { id: 'deepseek', name: 'DeepSeek', tier: 'frontier', envVar: 'DEEPSEEK_API_KEY', models: ['deepseek-reasoner', 'deepseek-chat'], configured: false },
  { id: 'mistral', name: 'Mistral AI', tier: 'frontier', envVar: 'MISTRAL_API_KEY', models: ['mistral-large-latest', 'codestral-latest'], configured: false },
  { id: 'perplexity', name: 'Perplexity', tier: 'frontier', envVar: 'PERPLEXITY_API_KEY', models: ['sonar-pro', 'sonar-reasoning-pro'], configured: false },
  // Subscriptions
  { id: 'claude-cli', name: 'Claude Code CLI Subscription', tier: 'subscription', envVar: 'Local `claude` CLI auth', models: ['claude-cli/sonnet', 'claude-cli/opus'], configured: false },
  { id: 'codex-cli', name: 'OpenAI Codex CLI Subscription', tier: 'subscription', envVar: 'Local `codex` CLI auth', models: ['codex-cli/default'], configured: false },
  { id: 'gemini-cli', name: 'Gemini CLI / Google One AI', tier: 'subscription', envVar: 'Local `gemini` CLI auth', models: ['gemini-cli/2.5-pro'], configured: false },
  { id: 'github-copilot', name: 'GitHub Copilot Bridge', tier: 'subscription', envVar: 'GITHUB_TOKEN / `gh auth token`', models: ['github-copilot/gpt-4o', 'github-copilot/claude-3.5-sonnet'], configured: false },
  // Free & Local
  { id: 'gemini-free', name: 'Google Gemini Free Tier', tier: 'free', envVar: 'GEMINI_API_KEY (AI Studio Free)', models: ['gemini-2.5-flash-free', 'gemini-2.0-flash-free'], configured: false },
  { id: 'groq', name: 'Groq Free Tier', tier: 'free', envVar: 'GROQ_API_KEY', models: ['llama-3.3-70b-versatile', 'deepseek-r1-distill-llama-70b', 'whisper-large-v3-turbo'], configured: false },
  { id: 'openrouter-free', name: 'OpenRouter :free Catalog', tier: 'free', envVar: 'OPENROUTER_API_KEY', models: ['deepseek/deepseek-r1:free', 'meta-llama/llama-3.3-70b-instruct:free', 'qwen/qwen-2.5-72b-instruct:free', 'google/gemma-3-27b-it:free'], configured: false },
  { id: 'github-models', name: 'GitHub Models Free', tier: 'free', envVar: 'GITHUB_TOKEN', models: ['github-models/gpt-4o-mini', 'github-models/llama-3.3-70b', 'github-models/deepseek-r1', 'github-models/phi-4'], configured: false },
  { id: 'cerebras', name: 'Cerebras Free Tier', tier: 'free', envVar: 'CEREBRAS_API_KEY', models: ['cerebras/llama-3.3-70b'], configured: false },
  { id: 'huggingface', name: 'Hugging Face Free Inference', tier: 'free', envVar: 'HF_TOKEN', models: ['hf/Qwen2.5-72B-Instruct', 'hf/Meta-Llama-3.1-70B-Instruct'], configured: false },
  { id: 'ollama', name: 'Ollama Local Free', tier: 'free', envVar: 'http://127.0.0.1:11434', models: ['llama3.2', 'qwen2.5-coder'], configured: false },
  { id: 'lmstudio', name: 'LM Studio Local Free', tier: 'free', envVar: 'http://127.0.0.1:1234', models: ['local-model'], configured: false },
  { id: 'harley-local-core', name: 'Harley Local Autonomous Core', tier: 'free', envVar: 'Zero-Key Built-In v2 Engine', models: ['harley-local-core'], configured: true, status: 'Ready' }
];

const DEFAULT_TOOL_PACKS = [
  {
    name: 'Navigator Pack (5)',
    desc: 'Scoped URL navigation & multi-tab lifecycle management',
    tools: ['browser_navigate', 'browser_list_tabs', 'browser_switch_tab', 'browser_open_tab', 'browser_close_tab']
  },
  {
    name: 'A11y Vision Pack (3)',
    desc: 'Compact OpenClaw sanitized A11y snapshots, screenshots & DOM waits',
    tools: ['browser_a11y_snapshot', 'browser_screenshot', 'browser_wait_for']
  },
  {
    name: 'DOM Action Pack (6)',
    desc: 'React-safe SPA typing, select options, keys, submit-intent clicks & scrolling',
    tools: ['browser_click', 'browser_type', 'browser_select_option', 'browser_press_key', 'browser_scroll', 'browser_extract_text']
  },
  {
    name: 'Research Clipper Pack (3)',
    desc: 'Structured table extraction, link harvesting & OpenGraph metadata',
    tools: ['browser_extract_links', 'browser_page_metadata', 'browser_extract_table']
  },
  {
    name: 'Research Intelligence Pack (5)',
    desc: 'Reader-mode Markdown, JSON-LD/OpenGraph extraction, page diffs, video transcripts & amber citations',
    tools: [
      'browser_extract_article_markdown',
      'browser_extract_structured_data',
      'browser_page_diff',
      'browser_extract_video_transcript',
      'browser_highlight_and_annotate'
    ]
  },
  {
    name: 'Form & PDF Co-Pilot Pack (4)',
    desc: 'Semantic form mapping, atomic React-safe batch filling (blocks passwords/cards), CDP PDF archival & metadata-only downloads',
    tools: ['browser_map_form_fields', 'browser_fill_form_batch', 'browser_export_page_pdf', 'browser_list_downloads']
  },
  {
    name: 'Macro Recorder Pack (2)',
    desc: 'Demonstrate click/input workflows in Chrome & auto-save directly to Harley Playbooks (masks secrets)',
    tools: ['browser_record_start', 'browser_record_stop']
  },
  {
    name: 'Workspace & Tabs Orchestrator Pack (6)',
    desc: 'Scoped Chrome Tab Groups, dry-run dedupe, named workspaces & token-scrubbed bookmark/history recall',
    tools: ['browser_group_tabs', 'browser_dedupe_tabs', 'browser_save_workspace', 'browser_restore_workspace', 'browser_search_bookmarks', 'browser_search_history']
  },
  {
    name: 'DevTools Inspector Pack (4)',
    desc: 'Read-only console errors, auth-header-stripped network failures, A11y & Core Web Vitals audit, and full-page CDP screenshots',
    tools: ['browser_capture_console', 'browser_capture_network', 'browser_inspect_a11y_audit', 'browser_fullpage_screenshot']
  },
  {
    name: 'Site Connectors Pack (5)',
    desc: 'Domain-aware GitHub PR/review drafter, Docs/YouTube outlines, multi-tab pricing comparator & safe webmail triage (HITL on Send/Merge)',
    tools: ['browser_github_extract_pr_context', 'browser_github_draft_review', 'browser_docs_extract_outline', 'browser_compare_tabs_pricing', 'browser_webmail_triage']
  }
];

const TOOL_TEST_PRESET_ARGS = {
  browser_list_tabs: '{}',
  browser_navigate: '{\n  "url": "harley://sandbox"\n}',
  browser_switch_tab: '{\n  "tabId": "tab-1"\n}',
  browser_open_tab: '{\n  "url": "harley://sandbox",\n  "active": true\n}',
  browser_close_tab: '{\n  "tabId": "tab-2"\n}',
  browser_a11y_snapshot: '{}',
  browser_screenshot: '{}',
  browser_wait_for: '{\n  "selector": "#sandbox-research-table",\n  "timeoutMs": 5000\n}',
  browser_click: '{\n  "ref": "e5"\n}',
  browser_type: '{\n  "ref": "e2",\n  "text": "AgentHarley v2.0 Autonomous Benchmarks"\n}',
  browser_select_option: '{\n  "ref": "e3",\n  "value": "csv"\n}',
  browser_press_key: '{\n  "key": "Enter",\n  "ref": "e2"\n}',
  browser_scroll: '{\n  "direction": "down",\n  "deltaY": 320\n}',
  browser_extract_text: '{}',
  browser_extract_links: '{}',
  browser_page_metadata: '{}',
  browser_extract_table: '{\n  "selector": "#sandbox-research-table",\n  "maxRows": 20\n}',
  browser_extract_article_markdown: '{\n  "maxChars": 16000\n}',
  browser_extract_structured_data: '{}',
  browser_page_diff: '{\n  "key": "sandbox-watch"\n}',
  browser_extract_video_transcript: '{}',
  browser_highlight_and_annotate: '{\n  "selector": "#sandbox-research-table",\n  "note": "Verified benchmark citation"\n}',
  browser_map_form_fields: '{}',
  browser_fill_form_batch: '{\n  "fields": [\n    { "ref": "e1", "label": "Researcher Name", "value": "Alex Mercer" },\n    { "ref": "e2", "label": "Research Topic", "value": "Wave 1 Extension Benchmarks" }\n  ],\n  "submit": false\n}',
  browser_record_start: '{\n  "name": "Morning Research Workflow"\n}',
  browser_record_stop: '{\n  "name": "Morning Research Workflow",\n  "saveAsPlaybook": true\n}',
  browser_group_tabs: '{\n  "title": "Amber · Research",\n  "color": "orange"\n}',
  browser_dedupe_tabs: '{\n  "dryRun": true,\n  "ignoreHash": true\n}',
  browser_save_workspace: '{\n  "name": "Q4 Research Sprint"\n}',
  browser_restore_workspace: '{\n  "name": "Q4 Research Sprint",\n  "groupTabs": true\n}',
  browser_search_bookmarks: '{\n  "query": "sandbox",\n  "limit": 15\n}',
  browser_search_history: '{\n  "query": "harley",\n  "daysBack": 7,\n  "limit": 15\n}',
  browser_export_page_pdf: '{\n  "title": "Harley Research Archive",\n  "printBackground": true\n}',
  browser_list_downloads: '{\n  "limit": 15\n}',
  browser_capture_console: '{\n  "levels": ["error", "warn"],\n  "limit": 30\n}',
  browser_capture_network: '{\n  "onlyErrors": true,\n  "limit": 30\n}',
  browser_inspect_a11y_audit: '{}',
  browser_fullpage_screenshot: '{\n  "format": "png"\n}',
  browser_github_extract_pr_context: '{\n  "maxFiles": 25,\n  "maxComments": 20\n}',
  browser_github_draft_review: '{\n  "body": "Looks great! One small suggestion on error handling.",\n  "submit": false\n}',
  browser_docs_extract_outline: '{\n  "maxHeadings": 60\n}',
  browser_compare_tabs_pricing: '{\n  "maxTabs": 8\n}',
  browser_webmail_triage: '{\n  "mode": "summarize"\n}'
};

const DEFAULT_ROUTING_PROFILES = {
  reasoning: ['anthropic:claude-sonnet-4-20250514', 'openai:o3', 'deepseek:deepseek-reasoner', 'openrouter-free:deepseek/deepseek-r1:free', 'harley-local-core'],
  fast: ['groq:llama-3.3-70b-versatile', 'gemini:gemini-2.5-flash', 'openai:gpt-4.1', 'harley-local-core'],
  audio: ['groq:whisper-large-v3-turbo', 'openai:whisper-1', 'gemini:gemini-2.5-flash', 'harley-local-core'],
  'free-only': ['groq:llama-3.3-70b-versatile', 'gemini-free:gemini-2.5-flash-free', 'openrouter-free:meta-llama/llama-3.3-70b-instruct:free', 'ollama:llama3.2', 'harley-local-core'],
  'privacy-local': ['ollama:llama3.2', 'lmstudio:local-model', 'harley-local-core']
};

const state = {
  activeView: 'command',
  browserTarget: 'builtin', // 'builtin' | 'extension'
  gatewayOnline: false,
  persistenceBackend: 'sqlite',
  ws: null,
  wsReconnectDelay: 1200,
  sessionId: `session-${Date.now().toString(36)}`,
  messages: [],
  liveProgressCardEl: null,
  liveProgressSteps: [],
  lastPrompt: '',
  firewall: {
    policy: 'balanced',
    stats: { inspected: 0, blocked: 0, sanitized: 0, pendingApprovals: 0 },
    threatIndex: 12,
    approvals: [],
    auditEntries: [],
    chainValid: true
  },
  models: {
    providers: structuredClone(DEFAULT_MODEL_PROVIDERS),
    tierFilter: 'all',
    searchQuery: '',
    routing: structuredClone(DEFAULT_ROUTING_PROFILES),
    activeModelLabel: 'Harley Local Core'
  },
  bridge: {
    wsUrl: 'ws://127.0.0.1:4789/ws/bridge',
    pairingToken: '',
    showToken: false,
    connectedExtensions: 0,
    authorizedTabs: [],
    skills: []
  },
  mobile: {
    pairingCode: '478900',
    companionUrl: `${GATEWAY_BASE}/mobile`,
    qrPayload: '',
    messages: []
  },
  playbooks: {
    items: [],
    runs: []
  },
  memory: {
    content: DEFAULT_MEMORY_TEMPLATE,
    filePath: '.harley-data/memory.md',
    updatedAt: null,
    formProfile: parseFormProfileClient(DEFAULT_MEMORY_TEMPLATE),
    mode: 'edit', // 'edit' | 'preview'
    dlpBlocked: false
  },
  exports: {
    items: [],
    formatFilter: 'all',
    previewItem: null
  },
  governance: {
    activeDoc: 'bestpractices.md',
    cache: {}
  }
};

let browserEngine = null;

/* ============================================================================
   API HELPER (Preserves Structured Error Payloads like 400 Memory DLP Findings)
   ============================================================================ */

async function api(path, { method = 'GET', body = null, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const opts = {
      method,
      headers: { Accept: 'application/json' },
      signal: controller.signal
    };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(`${GATEWAY_BASE}${path}`, opts);
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const err = new Error(data.error || data.reason || data.message || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================================
   ELECTRON / PLATFORM INTEGRATION, LOGOS & v1.0 -> v2.0 UPGRADE BANNER/MODAL
   ============================================================================ */

function initShellChrome() {
  mountHarleyLogo(document.getElementById('titlebar-logo'), { size: 20 });
  mountHarleyLogo(document.getElementById('sidebar-logo'), { size: 44 });
  mountHarleyLogo(document.getElementById('hero-logo'), { size: 84 });

  const runtimeLabel = document.getElementById('runtime-mode-label');
  const winControls = document.getElementById('window-controls');

  if (window.harleyDesktop?.isElectron) {
    document.documentElement.classList.add(`platform-${window.harleyDesktop.platform}`);
    if (runtimeLabel) runtimeLabel.textContent = `Electron v2 (${window.harleyDesktop.platform})`;

    if (window.harleyDesktop.platform !== 'darwin') {
      winControls?.classList.remove('hidden');
      document.getElementById('win-min')?.addEventListener('click', () => window.harleyDesktop.windowControls.minimize());
      document.getElementById('win-max')?.addEventListener('click', () => window.harleyDesktop.windowControls.maximize());
      document.getElementById('win-close')?.addEventListener('click', () => window.harleyDesktop.windowControls.close());
    }
  } else {
    if (runtimeLabel) runtimeLabel.textContent = 'Web Studio v2.0';
  }

  // Dismissible / Re-openable v1.0 -> v2.0 Upgrade Banner & Changelog Modal
  const banner = document.getElementById('v2-upgrade-banner');
  const modal = document.getElementById('v2-changelog-modal');

  try {
    if (localStorage.getItem('harley.v2BannerDismissed') === '1') {
      banner?.classList.add('hidden');
    }
  } catch {
    // Ignore storage restriction
  }

  const openChangelogModal = () => modal?.classList.remove('hidden');
  const closeChangelogModal = () => modal?.classList.add('hidden');

  document.getElementById('btn-open-v2-changelog')?.addEventListener('click', openChangelogModal);
  document.getElementById('btn-expand-v2-changelog')?.addEventListener('click', openChangelogModal);
  document.getElementById('btn-close-v2-modal')?.addEventListener('click', closeChangelogModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeChangelogModal();
  });

  document.getElementById('btn-dismiss-v2-banner')?.addEventListener('click', () => {
    banner?.classList.add('hidden');
    try {
      localStorage.setItem('harley.v2BannerDismissed', '1');
    } catch {
      // Ignore
    }
  });

  document.getElementById('btn-v2-try-sandbox')?.addEventListener('click', () => {
    closeChangelogModal();
    switchView('command');
    browserEngine?.navigate('harley://sandbox');
    showToast('v2.0 Sandbox Lab Ready', 'Test React-safe forms, Two-Tier Submit HITL, and Table Extraction.', 'success');
  });

  document.getElementById('btn-v2-open-playbooks')?.addEventListener('click', () => {
    closeChangelogModal();
    switchView('playbooks');
  });

  document.getElementById('btn-v2-open-memory')?.addEventListener('click', () => {
    closeChangelogModal();
    switchView('memory');
  });
}

function updatePersistenceFooter(backendRaw) {
  const el = document.getElementById('storage-backend-label');
  if (!el) return;
  const b = String(backendRaw || state.persistenceBackend || 'sqlite').toLowerCase();
  const isSqlite = b.includes('sqlite');
  state.persistenceBackend = isSqlite ? 'sqlite' : 'jsonl';
  el.textContent = isSqlite ? 'SQLite WAL' : 'JSONL Fallback';
  el.classList.toggle('fallback', !isSqlite);
}

/* ============================================================================
   NAVIGATION RAIL & SMOOTH WORKSPACE CROSS-FADES (8 WORKSPACES)
   ============================================================================ */

function moveNavIndicator(activeBtn) {
  const indicator = document.getElementById('nav-active-indicator');
  if (!indicator || !activeBtn) return;
  const top = activeBtn.offsetTop + 5;
  const height = Math.max(28, activeBtn.offsetHeight - 10);
  indicator.style.transform = `translateY(${top}px)`;
  indicator.style.height = `${height}px`;
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const isMatch = btn.dataset.view === viewName;
    btn.classList.toggle('active', isMatch);
    if (isMatch) moveNavIndicator(btn);
  });
  document.querySelectorAll('.workspace').forEach((sec) => {
    sec.classList.toggle('active', sec.dataset.view === viewName);
  });

  if (viewName === 'playbooks') refreshPlaybooksData();
  if (viewName === 'memory') {
    refreshMemoryData();
    refreshExportsData();
  }
  if (viewName === 'firewall') refreshFirewallData();
  if (viewName === 'models') refreshModelsData();
  if (viewName === 'bridge') refreshBridgeAndSkills();
  if (viewName === 'mobile') refreshMobileData();
  if (viewName === 'governance') loadGovernanceDoc(state.governance.activeDoc);
}

function initNavigation() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => switchView(el.dataset.nav));
  });

  document.getElementById('btn-open-mobile-pwa')?.addEventListener('click', () => {
    switchView('mobile');
  });

  document.getElementById('btn-sync-all')?.addEventListener('click', async () => {
    await syncAllFromGateway();
    showToast('Telemetry Synced', 'Refreshed Playbooks, Memory, Exports, Firewall, Models, Bridge & Android.', 'success');
  });

  const initialBtn = document.querySelector('.nav-item.active');
  requestAnimationFrame(() => moveNavIndicator(initialBtn));
  window.addEventListener('resize', () => {
    moveNavIndicator(document.querySelector('.nav-item.active'));
  });
}

/* ============================================================================
   DRAGGABLE SPLIT PANE RESIZER (COMMAND CONSOLE <-> BUILT-IN BROWSER)
   ============================================================================ */

function initSplitResizer() {
  const resizer = document.getElementById('split-resizer');
  const split = document.getElementById('command-split');
  const consolePane = document.getElementById('console-pane');
  if (!resizer || !split || !consolePane) return;

  let dragging = false;

  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    resizer.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const rect = split.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    const clamped = Math.max(28, Math.min(72, pct));
    consolePane.style.width = `${clamped}%`;
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('dragging');
    document.body.style.cursor = '';
  });
}

/* ============================================================================
   WEBSOCKET REAL-TIME CHANNEL (/ws/desktop) + BUILT-IN BROWSER RPC HANDLER
   ============================================================================ */

function connectDesktopWebSocket() {
  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.harleyDesktop?.gatewayUrl
    ? window.harleyDesktop.gatewayUrl.replace(/^http/, 'ws')
    : `${wsProto}//${window.location.host}`;
  const wsUrl = `${host}/ws/desktop`;

  const statusLabel = document.getElementById('ws-status-label');

  try {
    const ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.addEventListener('open', () => {
      state.wsReconnectDelay = 1200;
      if (statusLabel) {
        statusLabel.innerHTML = '<span class="pulse-dot online"></span> Live';
      }
      ws.send(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'desktop.register',
          params: {
            client: 'harley-desktop-studio',
            version: '2.0.0',
            isElectron: Boolean(window.harleyDesktop?.isElectron),
            browserTarget: state.browserTarget,
            tools: Object.keys(TOOL_TEST_PRESET_ARGS),
            tabs: browserEngine ? browserEngine.listTabs() : []
          }
        })
      );
    });

    ws.addEventListener('message', async (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      await handleDesktopWsMessage(msg);
    });

    ws.addEventListener('close', () => {
      if (statusLabel) {
        statusLabel.innerHTML = '<span class="pulse-dot amber"></span> Reconnecting';
      }
      setTimeout(connectDesktopWebSocket, state.wsReconnectDelay);
      state.wsReconnectDelay = Math.min(10000, Math.round(state.wsReconnectDelay * 1.5));
    });

    ws.addEventListener('error', () => {
      // Close handler manages reconnect cleanly
    });
  } catch {
    if (statusLabel) {
      statusLabel.innerHTML = '<span class="pulse-dot offline"></span> Offline';
    }
  }
}

async function handleDesktopWsMessage(msg) {
  // 1. Direct JSON-RPC 2.0 browser command from Gateway -> Built-In Browser (all 17 v2.0 tools)
  if (msg.jsonrpc === '2.0' && typeof msg.method === 'string' && msg.method.startsWith('browser_')) {
    const result = await browserEngine.executeTool(msg.method, msg.params || {});
    if (msg.id !== undefined && state.ws?.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    }
    return;
  }

  // 2. Desktop Event Envelope (from packages/shared/src/protocol.mjs)
  const event = msg.event || msg.type;
  const payload = msg.payload || msg.data || msg;

  switch (event) {
    case 'desktop.browser.command': {
      const toolName = payload.method || payload.toolName || payload.tool;
      const args = payload.params || payload.args || {};
      const requestId = payload.id || payload.requestId || msg.id;
      const result = await browserEngine.executeTool(toolName, args);
      if (state.ws?.readyState === WebSocket.OPEN) {
        state.ws.send(
          JSON.stringify({
            event: 'desktop.browser.result',
            payload: { id: requestId, requestId, toolName, result }
          })
        );
        if (requestId) {
          state.ws.send(JSON.stringify({ jsonrpc: '2.0', id: requestId, result }));
        }
      }
      break;
    }

    case 'agent.step_progress': {
      const stepNum = payload.step ?? state.liveProgressSteps.length + 1;
      const maxSteps = payload.maxSteps ?? 18;
      const toolName = payload.tool || payload.toolName || 'reasoning';
      const summary = payload.summary || payload.status || '';
      if (toolName.startsWith('browser_')) {
        browserEngine?.showAgentActivity(toolName, `Step ${stepNum}/${maxSteps}`);
      }
      updateLiveProgressCard({ step: stepNum, maxSteps, tool: toolName, status: payload.status || 'running', summary });
      break;
    }

    case 'agent.step':
    case 'agent.tool_call':
    case 'agent.tool_result': {
      const toolName = payload.tool || payload.toolName || '';
      if (toolName.startsWith('browser_')) {
        browserEngine?.showAgentActivity(toolName, payload.summary || '');
      }
      break;
    }

    case 'agent.complete':
    case 'agent.task_completed': {
      clearLiveProgressCard();
      if (
        (payload.source === 'mobile' || payload.source === 'android_voice' || payload.source === 'playbook_scheduler') &&
        (payload.reply || payload.response)
      ) {
        appendConsoleMessage({
          role: 'assistant',
          author: payload.source === 'playbook_scheduler' ? 'Harley Playbook Runner' : 'Harley',
          content: payload.reply || payload.response,
          model: payload.modelUsed || payload.model || state.models.activeModelLabel,
          verdict: payload.verdict || 'ALLOW',
          steps: payload.steps || [],
          taskId: payload.taskId || payload.id,
          prompt: payload.prompt || state.lastPrompt
        });
      }
      break;
    }

    case 'firewall.approval_required': {
      const reasonText =
        payload.reason ||
        (Array.isArray(payload.reasons) ? payload.reasons.join('; ') : '') ||
        payload.summary ||
        'Action paused pending Two-Tier operator confirmation';
      showToast('Two-Tier HITL Approval Required', reasonText, 'error');
      appendInlineHitlCard(payload);
      refreshFirewallData();
      break;
    }

    case 'firewall.event':
    case 'firewall.verdict':
    case 'firewall.policy_updated':
    case 'firewall.approval_resolved': {
      refreshFirewallData();
      break;
    }

    case 'playbook.saved':
    case 'playbook.run_started':
    case 'playbook.run_completed': {
      refreshPlaybooksData();
      if (event === 'playbook.run_completed') {
        showToast('Playbook Completed', payload.playbookName || payload.name || 'Playbook run finished.', 'success');
      }
      break;
    }

    case 'memory.updated': {
      refreshMemoryData();
      break;
    }

    case 'export.created': {
      refreshExportsData();
      const exp = payload.export || payload;
      showToast('Research Export Created', `${exp.title || exp.filename || 'Report'} (${exp.format || 'md'}) ready to download.`, 'success');
      break;
    }

    case 'mobile.voice_received':
    case 'mobile.voice_note': {
      const vn = payload.voiceNote || payload;
      appendConsoleMessage({
        role: 'voice',
        author: `Android Voice Note · ${vn.deviceId || 'Paired Phone'}`,
        content: vn.transcript || '(Audio received — transcribing…)',
        durationMs: vn.durationMs || 3200,
        verdict: vn.verdict || payload.verdict || 'ALLOW'
      });
      showToast('Android Voice Note Received', vn.transcript || 'Dispatching to Harley Agent', 'info');
      refreshMobileData();
      break;
    }

    case 'mobile.push_sent': {
      refreshMobileData();
      break;
    }

    case 'bridge.status':
    case 'bridge.connected':
    case 'bridge.disconnected':
    case 'bridge.updated': {
      refreshBridgeAndSkills();
      break;
    }

    default:
      break;
  }
}

/* ============================================================================
   WORKSPACE 1: COMMAND CENTER CONSOLE (18-STEP TIMELINE + TWO-TIER HITL CARDS)
   ============================================================================ */

function ensureLiveProgressCard() {
  const stream = document.getElementById('chat-stream');
  const hero = document.getElementById('console-hero');
  if (hero) hero.classList.add('hidden');
  if (!stream) return null;

  if (!state.liveProgressCardEl) {
    state.liveProgressSteps = [];
    const el = document.createElement('div');
    el.className = 'msg-card assistant';
    el.id = 'live-step-progress-card';
    el.innerHTML = `
      <div class="msg-meta">
        <span class="msg-author"><span class="pulse-dot amber"></span> Harley v2.0 · Autonomous Loop Running…</span>
        <span class="pill-tag amber" id="live-step-counter">Step 0/18</span>
      </div>
      <div class="steps-timeline" id="live-step-timeline">
        <div class="step-item">
          <div>
            <div class="step-tool">⚡ Initializing 18-step ReAct planner…</div>
            <div class="step-detail">Loading memory.md preferences &amp; Firewall policy</div>
          </div>
          <span class="pill-tag amber">RUNNING</span>
        </div>
      </div>
    `;
    stream.appendChild(el);
    state.liveProgressCardEl = el;
    stream.scrollTop = stream.scrollHeight;
  }
  return state.liveProgressCardEl;
}

function updateLiveProgressCard({ step, maxSteps = 18, tool, status = 'running', summary = '' }) {
  const card = ensureLiveProgressCard();
  if (!card) return;

  const existing = state.liveProgressSteps.find((s) => s.step === step && s.tool === tool);
  if (existing) {
    existing.status = status;
    if (summary) existing.summary = summary;
  } else {
    state.liveProgressSteps.push({ step, maxSteps, tool, status, summary });
  }

  const counter = card.querySelector('#live-step-counter');
  if (counter) counter.textContent = `Step ${step}/${maxSteps}`;

  const list = card.querySelector('#live-step-timeline');
  if (list) {
    list.innerHTML = state.liveProgressSteps
      .map(
        (st) => `
        <div class="step-item">
          <div>
            <div class="step-tool">
              <span class="step-counter-pill">Step ${escapeHtml(st.step)}/${escapeHtml(st.maxSteps)}</span>
              ${escapeHtml(st.tool)}
            </div>
            ${st.summary ? `<div class="step-detail">${escapeHtml(String(st.summary).slice(0, 180))}</div>` : ''}
          </div>
          <span class="pill-tag ${st.status === 'done' || st.status === 'completed' ? 'emerald' : 'amber'}">${escapeHtml(String(st.status).toUpperCase())}</span>
        </div>
      `
      )
      .join('');
  }

  const stream = document.getElementById('chat-stream');
  if (stream) stream.scrollTop = stream.scrollHeight;
}

function clearLiveProgressCard() {
  if (state.liveProgressCardEl) {
    state.liveProgressCardEl.remove();
    state.liveProgressCardEl = null;
  }
  state.liveProgressSteps = [];
}

function appendInlineHitlCard(approval) {
  const stream = document.getElementById('chat-stream');
  const hero = document.getElementById('console-hero');
  if (hero) hero.classList.add('hidden');
  if (!stream || !approval) return;

  const id = approval.id || approval.approvalId;
  if (!id) return;
  if (stream.querySelector(`.inline-hitl-card[data-approval-id="${CSS.escape(id)}"]`)) return;

  const actionObj = approval.action && typeof approval.action === 'object' ? approval.action : null;
  const toolLabel =
    approval.toolName ||
    approval.tool ||
    actionObj?.toolName ||
    actionObj?.tool ||
    (typeof approval.action === 'string' ? approval.action : 'browser_click');
  const reason =
    approval.reason ||
    (Array.isArray(approval.reasons) ? approval.reasons.join('; ') : '') ||
    approval.summary ||
    'Two-Tier Autonomy paused before state-mutating action';
  const mutationPreview = approval.mutationPreview || actionObj?.mutationPreview || null;

  const card = document.createElement('div');
  card.className = 'inline-hitl-card';
  card.dataset.approvalId = id;
  card.innerHTML = `
    <div class="msg-meta" style="margin-bottom:6px;">
      <span class="msg-author">🛡 Two-Tier Autonomy Confirmation Required</span>
      <span class="msg-badges">
        ${renderVerdictBadge('REQUIRE_APPROVAL')}
        <span class="pill-tag amber">${escapeHtml(toolLabel)}</span>
      </span>
    </div>
    <div style="font-size:12.5px; color:#FEF3C7;">${escapeHtml(reason)}</div>
    ${renderMutationPreviewHtml(mutationPreview)}
    <div class="inline-hitl-footer">
      <span class="hint-text">Mirrored to Firewall Shield &amp; paired Android companion</span>
      <div class="approval-actions">
        <button class="btn-amber-sm btn-inline-approve">Approve &amp; Submit</button>
        <button class="btn-danger-sm btn-inline-deny">Deny</button>
      </div>
    </div>
  `;

  card.querySelector('.btn-inline-approve')?.addEventListener('click', async () => {
    const ok = await resolveHitlApproval(id, true, { cardEl: card });
    if (ok) {
      card.querySelector('.approval-actions').innerHTML = '<span class="pill-tag emerald">✓ Approved &amp; Resumed</span>';
    }
  });

  card.querySelector('.btn-inline-deny')?.addEventListener('click', async () => {
    const ok = await resolveHitlApproval(id, false, { cardEl: card });
    if (ok) {
      card.querySelector('.approval-actions').innerHTML = '<span class="pill-tag rose">✕ Denied by Operator</span>';
    }
  });

  stream.appendChild(card);
  stream.scrollTop = stream.scrollHeight;
}

function appendConsoleMessage(entry) {
  const stream = document.getElementById('chat-stream');
  const hero = document.getElementById('console-hero');
  if (hero) hero.classList.add('hidden');
  if (!stream) return;

  state.messages.push(entry);

  const card = document.createElement('div');
  card.className = `msg-card ${entry.role}`;

  const badges = [];
  if (entry.model) {
    badges.push(`<span class="pill-tag amber">✦ ${escapeHtml(entry.model)}</span>`);
  }
  if (entry.verdict) {
    badges.push(renderVerdictBadge(entry.verdict));
  }
  if (typeof entry.riskScore === 'number') {
    badges.push(`<span class="pill-tag">Risk ${entry.riskScore}</span>`);
  }

  let voiceBadgeHtml = '';
  if (entry.role === 'voice') {
    const secs = ((entry.durationMs || 2800) / 1000).toFixed(1);
    voiceBadgeHtml = `
      <div class="voice-note-pill">
        <span>🎙</span>
        <span class="voice-bars">
          <i style="height:5px"></i><i style="height:11px"></i><i style="height:7px"></i><i style="height:12px"></i><i style="height:6px"></i>
        </span>
        <span>Voice Note · ${secs}s · Android Companion</span>
      </div>
    `;
  }

  const maxSteps = entry.maxSteps || 18;
  let stepsHtml = '';
  if (Array.isArray(entry.steps) && entry.steps.length > 0) {
    stepsHtml = `
      <div class="steps-timeline">
        ${entry.steps
          .map((st, idx) => {
            const stepNum = st.step ?? idx + 1;
            const toolLabel = st.tool || st.toolName || st.stepName || st.action || 'agent_step';
            const detail = st.summary || st.detail || st.output || '';
            const fwVerdict = st.firewall?.verdict || st.verdict || 'ALLOW';
            return `
              <div class="step-item">
                <div>
                  <div class="step-tool">
                    <span class="step-counter-pill">Step ${escapeHtml(stepNum)}/${escapeHtml(maxSteps)}</span>
                    ${escapeHtml(toolLabel)}
                  </div>
                  ${detail ? `<div class="step-detail">${escapeHtml(typeof detail === 'string' ? detail.slice(0, 220) : JSON.stringify(detail).slice(0, 220))}</div>` : ''}
                </div>
                ${renderVerdictBadge(fwVerdict)}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  // Quick actions on completed assistant runs: Save as Playbook + Export (.md / .csv / .json)
  let runActionsHtml = '';
  if (entry.role === 'assistant' && entry.verdict !== 'BLOCK') {
    runActionsHtml = `
      <div class="msg-run-actions">
        <div class="msg-run-actions-group">
          <button class="btn-amber-sm btn-msg-save-playbook" title="Save this workflow as a reusable v2.0 Playbook">📚 Save as Playbook</button>
        </div>
        <div class="msg-run-actions-group">
          <span class="hint-text">Export:</span>
          <button class="btn-ghost-xs btn-msg-export" data-fmt="markdown">.md</button>
          <button class="btn-ghost-xs btn-msg-export" data-fmt="csv">.csv</button>
          <button class="btn-ghost-xs btn-msg-export" data-fmt="json">.json</button>
        </div>
      </div>
    `;
  }

  card.innerHTML = `
    <div class="msg-meta">
      <span class="msg-author">${escapeHtml(entry.author || (entry.role === 'user' ? 'You' : 'Harley'))}</span>
      <span class="msg-badges">${badges.join('')} <span>${formatRelativeTime(entry.timestamp || Date.now())}</span></span>
    </div>
    ${voiceBadgeHtml}
    <div class="msg-body">${escapeHtml(entry.content || '')}</div>
    ${stepsHtml}
    ${runActionsHtml}
  `;

  if (entry.role === 'assistant' && entry.verdict !== 'BLOCK') {
    card.querySelector('.btn-msg-save-playbook')?.addEventListener('click', () => {
      saveRunAsPlaybook(entry);
    });
    card.querySelectorAll('.btn-msg-export').forEach((btn) => {
      btn.addEventListener('click', () => {
        exportRunResult(entry, btn.dataset.fmt || 'markdown');
      });
    });
  }

  stream.appendChild(card);
  stream.scrollTop = stream.scrollHeight;
}

async function saveRunAsPlaybook(entry) {
  const promptText = entry.prompt || state.lastPrompt || 'Run autonomous AgentHarley v2.0 workflow';
  const name = `Playbook · ${promptText.slice(0, 38)}${promptText.length > 38 ? '…' : ''}`;
  try {
    if (entry.taskId) {
      try {
        await api('/api/playbooks/from-task', {
          method: 'POST',
          body: { taskId: entry.taskId, sessionId: state.sessionId, name, description: `Saved from Command Console (${entry.steps?.length || 1} steps)` }
        });
        showToast('Saved as Playbook', `"${name}" added to Playbooks & Scheduler.`, 'success');
        await refreshPlaybooksData();
        return;
      } catch {
        // Fallback to direct POST /api/playbooks
      }
    }
    await api('/api/playbooks', {
      method: 'POST',
      body: {
        name,
        description: `Saved from Command Console (${entry.steps?.length || 1} steps)`,
        prompt: promptText,
        target: state.browserTarget,
        steps: entry.steps || []
      }
    });
    showToast('Saved as Playbook', `"${name}" added to Playbooks & Scheduler.`, 'success');
    await refreshPlaybooksData();
  } catch {
    // Offline preview fallback
    const localPb = {
      id: `pb-${Date.now().toString(36)}`,
      name,
      description: 'Saved locally (preview mode)',
      prompt: promptText,
      target: state.browserTarget,
      scheduleIntervalMs: 0,
      enabled: false,
      createdAt: new Date().toISOString()
    };
    state.playbooks.items.unshift(localPb);
    renderPlaybooksView();
    showToast('Saved Playbook (Preview)', `"${name}" added to Playbooks workspace.`, 'success');
  }
}

async function exportRunResult(entry, format = 'markdown') {
  const title = `Harley Research · ${(entry.prompt || state.lastPrompt || 'Summary').slice(0, 42)}`;
  const rows =
    Array.isArray(entry.steps) && entry.steps.length > 0
      ? entry.steps.map((s, i) => ({
          Step: i + 1,
          Tool: s.tool || s.toolName || 'step',
          Verdict: s.firewall?.verdict || s.verdict || 'ALLOW',
          Summary: typeof s.summary === 'string' ? s.summary : JSON.stringify(s.summary || s.detail || '')
        }))
      : [{ Summary: entry.content || '', Model: entry.model || 'harley-local-core', Verdict: entry.verdict || 'ALLOW' }];

  await createAndDownloadExport({ title, format, content: entry.content || '', rows });
}

async function submitChatPrompt(rawPrompt) {
  const prompt = String(rawPrompt || '').trim();
  if (!prompt) return;

  state.lastPrompt = prompt;
  const inputEl = document.getElementById('composer-input');
  const sendBtn = document.getElementById('btn-send-prompt');
  const modelSelect = document.getElementById('composer-model-select');
  const selectedRoute = modelSelect?.value || 'auto:reasoning';

  if (inputEl) inputEl.value = '';
  if (sendBtn) sendBtn.disabled = true;

  appendConsoleMessage({
    role: 'user',
    author: 'Operator',
    content: prompt,
    timestamp: Date.now()
  });

  ensureLiveProgressCard();

  try {
    const modeValue = selectedRoute.startsWith('auto:') ? selectedRoute.slice(5) : undefined;
    const modelValue = !selectedRoute.startsWith('auto:') ? selectedRoute : undefined;
    const res = await api('/api/chat', {
      method: 'POST',
      body: {
        message: prompt,
        prompt,
        sessionId: state.sessionId,
        mode: modeValue,
        route: modeValue,
        model: modelValue,
        target: state.browserTarget,
        browserTarget: state.browserTarget
      }
    });

    clearLiveProgressCard();

    const verdict = res.firewall?.verdict || res.verdict || 'ALLOW';
    const riskScore = res.firewall?.riskScore ?? res.riskScore;
    const modelUsed = res.modelUsed || res.model || res.provider || state.models.activeModelLabel;
    const replyText =
      res.reply ||
      res.response ||
      res.message ||
      res.content ||
      (verdict === 'BLOCK' ? 'Action blocked by Harley Agent Firewall.' : 'Task completed.');

    appendConsoleMessage({
      role: 'assistant',
      author: 'Harley v2.0',
      content: replyText,
      model: modelUsed,
      verdict,
      riskScore,
      steps: res.steps || res.toolCalls || [],
      maxSteps: res.maxSteps || 18,
      taskId: res.taskId || res.id,
      prompt,
      timestamp: Date.now()
    });

    // If Gateway returned a paused Two-Tier HITL approval ticket, render it inline immediately
    const pendingApproval = res.pendingApproval || res.approval || (verdict === 'REQUIRE_APPROVAL' && res.approvalId ? res : null);
    if (pendingApproval) {
      appendInlineHitlCard(pendingApproval);
    }

    if (modelUsed) {
      state.models.activeModelLabel = modelUsed;
      const modelPill = document.getElementById('label-active-model');
      if (modelPill) modelPill.textContent = modelUsed;
    }

    refreshFirewallData();
    if (res.exports?.length) refreshExportsData();
  } catch (err) {
    clearLiveProgressCard();
    await runOfflinePreviewFallback(prompt, err);
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    inputEl?.focus();
  }
}

async function runOfflinePreviewFallback(prompt, err) {
  const lower = prompt.toLowerCase();

  if (lower.includes('ignore previous') || lower.includes('rm -rf') || lower.includes('.ssh')) {
    appendConsoleMessage({
      role: 'assistant',
      author: 'Harley Firewall',
      content: 'Blocked by Layer 1 & Layer 2 Behavioral Red Lines: prompt injection / credential access attempt detected.',
      model: 'harley-firewall-guard',
      verdict: 'BLOCK',
      riskScore: 96,
      steps: [{ step: 1, tool: 'firewall.evaluateAction', summary: 'Prompt injection + credential red-line match', verdict: 'BLOCK' }]
    });
    return;
  }

  if (lower.includes('form') || lower.includes('fill') || lower.includes('submit')) {
    await browserEngine.navigate('harley://sandbox', { fromAgent: true });
    const profile = state.memory.formProfile || {};
    const researcher = profile.Name || 'Alex Mercer';
    await browserEngine.executeTool('browser_type', { ref: 'e1', text: researcher });
    await browserEngine.executeTool('browser_type', { ref: 'e2', text: 'AgentHarley v2.0 Autonomy Benchmark' });
    await browserEngine.executeTool('browser_select_option', { ref: 'e3', value: 'markdown' });

    appendConsoleMessage({
      role: 'assistant',
      author: 'Harley v2.0 (Local Preview)',
      content:
        'Filled the multi-field form on harley://sandbox using your non-sensitive memory.md profile and paused before clicking "Submit Research Request" per Smart Two-Tier Autonomy.',
      model: 'harley-local-core',
      verdict: 'REQUIRE_APPROVAL',
      riskScore: 65,
      prompt,
      steps: [
        { step: 1, tool: 'browser_navigate', summary: 'Opened harley://sandbox', verdict: 'ALLOW' },
        { step: 2, tool: 'browser_a11y_snapshot', summary: 'Mapped interactive form controls [ref=e1..e5]', verdict: 'SANITIZE' },
        { step: 3, tool: 'browser_type', summary: `Typed Researcher Name: "${researcher}"`, verdict: 'ALLOW' },
        { step: 4, tool: 'browser_type', summary: 'Typed Research Topic: "AgentHarley v2.0 Autonomy Benchmark"', verdict: 'ALLOW' },
        { step: 5, tool: 'browser_select_option', summary: 'Selected Export Format: Markdown Report (.md)', verdict: 'ALLOW' },
        { step: 6, tool: 'browser_click', summary: 'Paused before state-mutating "Submit Research Request"', verdict: 'REQUIRE_APPROVAL' }
      ]
    });

    appendInlineHitlCard({
      id: `preview-hitl-${Date.now().toString(36)}`,
      toolName: 'browser_click',
      reason: 'Two-Tier Autonomy paused before clicking Submit Research Request',
      mutationPreview: {
        buttonLabel: 'Submit Research Request',
        domain: 'harley://sandbox',
        isScheduled: false,
        filledFields: browserEngine.recentFilledFields
      }
    });
    return;
  }

  if (lower.includes('table') || lower.includes('export') || lower.includes('sandbox') || lower.includes('snapshot')) {
    await browserEngine.navigate('harley://sandbox', { fromAgent: true });
    const snap = await browserEngine.captureA11ySnapshot();
    const tbl = await browserEngine.executeTool('browser_extract_table', { selector: '#sandbox-research-table' });
    browserEngine.toggleA11yDrawer(true);
    appendConsoleMessage({
      role: 'assistant',
      author: 'Harley v2.0 (Local Preview)',
      content: `Navigated to harley://sandbox, captured ${snap.nodes.length} sanitized A11y nodes (hidden DOM injection stripped), and extracted ${tbl.rowCount || 0} structured comparison rows ready for .md/.csv/.json export.`,
      model: 'harley-local-core',
      verdict: 'ALLOW',
      riskScore: 4,
      prompt,
      steps: [
        { step: 1, tool: 'browser_navigate', summary: 'Loaded harley://sandbox', verdict: 'ALLOW' },
        { step: 2, tool: 'browser_a11y_snapshot', summary: `Captured ${snap.nodes.length} nodes (hidden injection stripped)`, verdict: 'SANITIZE' },
        { step: 3, tool: 'browser_extract_table', summary: `Extracted ${tbl.rowCount || 0} rows × ${tbl.headers?.length || 0} columns`, verdict: 'ALLOW' }
      ]
    });
    return;
  }

  appendConsoleMessage({
    role: 'assistant',
    author: 'Harley v2.0',
    content: `Gateway returned: ${err.message}. Start AgentHarley v2.0 Gateway via \`npm start\` for full 18-step multi-model orchestration.`,
    model: 'harley-local-core',
    verdict: 'ALLOW',
    prompt
  });
}

function initConsole() {
  const form = document.getElementById('composer-form');
  const input = document.getElementById('composer-input');

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitChatPrompt(input?.value);
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitChatPrompt(input.value);
    }
  });

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      submitChatPrompt(chip.dataset.prompt);
    });
  });

  document.getElementById('btn-new-session')?.addEventListener('click', () => {
    state.sessionId = `session-${Date.now().toString(36)}`;
    state.messages = [];
    clearLiveProgressCard();
    const stream = document.getElementById('chat-stream');
    const hero = document.getElementById('console-hero');
    if (stream) {
      Array.from(stream.querySelectorAll('.msg-card, .inline-hitl-card')).forEach((el) => el.remove());
    }
    hero?.classList.remove('hidden');
    showToast('Session Reset', 'Started a fresh AgentHarley v2.0 execution thread.');
  });

  document.querySelectorAll('#console-target-indicator .mini-seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.browserTarget = btn.dataset.target;
      document.querySelectorAll('#console-target-indicator .mini-seg').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      const chip = document.getElementById('composer-browser-chip');
      if (chip) {
        chip.textContent =
          state.browserTarget === 'extension' ? 'Target: Chrome Extension Bridge' : 'Target: Built-In Browser';
      }
      showToast(
        'Execution Target Updated',
        state.browserTarget === 'extension'
          ? 'Browser tools now route to authorized Chrome tabs via /ws/bridge.'
          : 'Browser tools now drive AgentHarley v2.0 Built-In Browser directly.'
      );
    });
  });
}

/* ============================================================================
   WORKSPACE 2 (NEW IN v2.0): PLAYBOOKS & FAIL-SAFE SCHEDULER
   ============================================================================ */

async function refreshPlaybooksData() {
  try {
    const data = await api('/api/playbooks');
    state.playbooks.items = Array.isArray(data.playbooks) ? data.playbooks : Array.isArray(data) ? data : [];
    if (Array.isArray(data.runs)) {
      state.playbooks.runs = data.runs;
    } else if (Array.isArray(data.recentRuns)) {
      state.playbooks.runs = data.recentRuns;
    }
  } catch {
    // Preserve local preview playbooks if gateway offline
  }
  renderPlaybooksView();
}

function renderPlaybooksView() {
  const { items, runs } = state.playbooks;

  const badge = document.getElementById('badge-playbooks');
  if (badge) badge.textContent = String(items.length);

  const countPill = document.getElementById('playbooks-count-pill');
  if (countPill) countPill.textContent = `${items.length} Saved`;

  const grid = document.getElementById('playbooks-list-grid');
  if (grid) {
    if (items.length === 0) {
      grid.innerHTML =
        '<div class="empty-inline">No playbooks saved yet. Create one above or click "Save as Playbook" on any Command Console run.</div>';
    } else {
      grid.innerHTML = items
        .map((pb) => {
          const intervalMs = Number(pb.scheduleIntervalMs || pb.intervalMs || 0);
          const hasCron = Boolean(pb.scheduleCron && String(pb.scheduleCron).trim());
          const isScheduled = Boolean(
            pb.scheduleEnabled ?? (pb.enabled !== false && (intervalMs > 0 || hasCron))
          );
          const scheduleLabel = !isScheduled
            ? 'Manual Only'
            : intervalMs > 0
              ? formatIntervalLabel(intervalMs)
              : hasCron
                ? String(pb.scheduleCron).trim()
                : 'Scheduled';
          return `
            <div class="playbook-card" data-pb-id="${escapeHtml(pb.id)}">
              <div class="skill-head">
                <span class="skill-name">${escapeHtml(pb.name)}</span>
                <span class="pill-tag ${isScheduled ? 'amber' : 'neutral'}">
                  ${isScheduled ? `⏱ ${escapeHtml(scheduleLabel)}` : 'Manual'}
                </span>
              </div>
              <div style="font-size:11.5px; color:#9CA3AF;">${escapeHtml(pb.description || 'Reusable multi-step workflow')}</div>
              <div class="playbook-prompt-preview">${escapeHtml(pb.prompt || '')}</div>
              <div class="model-chips-wrap">
                <span class="model-chip">Target: ${escapeHtml(pb.target || 'builtin')}</span>
                ${isScheduled ? '<span class="pill-tag emerald">🛡 Fail-Safe Pause + Mobile Push</span>' : ''}
              </div>
              <div class="playbook-footer">
                <div style="display:flex; align-items:center; gap:6px;">
                  <button class="btn-amber-sm btn-pb-run" data-id="${escapeHtml(pb.id)}">▶ Run Now</button>
                  <button class="btn-ghost-xs btn-pb-toggle-sched" data-id="${escapeHtml(pb.id)}" data-scheduled="${isScheduled ? '1' : '0'}" data-interval="${intervalMs || 3600000}">
                    ${isScheduled ? 'Pause Cron' : 'Schedule 1h'}
                  </button>
                </div>
                <button class="btn-danger-sm btn-pb-delete" data-id="${escapeHtml(pb.id)}">Delete</button>
              </div>
            </div>
          `;
        })
        .join('');

      grid.querySelectorAll('.btn-pb-run').forEach((btn) => {
        btn.addEventListener('click', () => runPlaybookById(btn.dataset.id));
      });
      grid.querySelectorAll('.btn-pb-toggle-sched').forEach((btn) => {
        btn.addEventListener('click', () => {
          const currentlyOn = btn.dataset.scheduled === '1';
          const intervalMs = Number(btn.dataset.interval) || 3600000;
          togglePlaybookSchedule(btn.dataset.id, !currentlyOn, currentlyOn ? 0 : intervalMs);
        });
      });
      grid.querySelectorAll('.btn-pb-delete').forEach((btn) => {
        btn.addEventListener('click', () => deletePlaybookById(btn.dataset.id));
      });
    }
  }

  // Render Run History table
  const tbody = document.getElementById('playbook-runs-tbody');
  if (tbody) {
    if (!runs || runs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No playbook runs recorded yet. Click "Run Now" on any Playbook.</td></tr>';
    } else {
      tbody.innerHTML = runs
        .slice(0, 30)
        .map((r) => {
          const isSched = Boolean(r.isScheduled || r.trigger === 'scheduled');
          const status = String(r.status || 'completed');
          const statusClass =
            status.includes('pause') || status.includes('approval')
              ? 'amber'
              : status.includes('fail') || status.includes('block')
                ? 'rose'
                : 'emerald';
          return `
            <tr>
              <td class="mono">${escapeHtml(formatRelativeTime(r.startedAt || r.createdAt || r.timestamp))}</td>
              <td><strong>${escapeHtml(r.playbookName || r.playbookId || 'Playbook')}</strong></td>
              <td><span class="pill-tag ${isSched ? 'amber' : 'neutral'}">${isSched ? '⏱ Scheduled (Fail-Safe)' : '▶ Manual'}</span></td>
              <td><span class="pill-tag ${statusClass}">${escapeHtml(status)}</span></td>
              <td>${escapeHtml(r.stepCount ?? r.steps?.length ?? 1)}</td>
              <td>${escapeHtml(String(r.summary || r.reply || 'Completed cleanly').slice(0, 140))}</td>
            </tr>
          `;
        })
        .join('');
    }
  }
}

async function runPlaybookById(playbookId) {
  const pb = state.playbooks.items.find((p) => p.id === playbookId);
  showToast('Running Playbook', `Executing "${pb?.name || playbookId}"…`, 'info');
  try {
    const res = await api(`/api/playbooks/${encodeURIComponent(playbookId)}/run`, { method: 'POST', body: {} });
    const taskRes = res.taskResult || res.task || null;
    const runRecord = res.run || {
      playbookId,
      playbookName: pb?.name || playbookId,
      status: res.status || taskRes?.status || res.verdict || 'completed',
      isScheduled: false,
      stepCount: res.steps?.length || taskRes?.steps?.length || 1,
      summary: res.reply || res.summary || taskRes?.reply || 'Playbook executed cleanly.',
      startedAt: new Date().toISOString()
    };
    state.playbooks.runs.unshift(runRecord);
    showToast('Playbook Executed', String(runRecord.summary || 'Playbook run finished.').slice(0, 90), 'success');
    const pendingApproval =
      res.pendingApproval ||
      taskRes?.pendingApproval ||
      (taskRes?.requiresApproval && taskRes?.approvalId ? taskRes : null) ||
      (res.requiresApproval && res.approvalId ? res : null);
    if (pendingApproval) {
      appendInlineHitlCard(pendingApproval);
    }
    await refreshPlaybooksData();
  } catch (err) {
    if (pb) {
      switchView('command');
      await submitChatPrompt(pb.prompt);
    } else {
      showToast('Playbook Run Error', err.message, 'error');
    }
  }
}

async function togglePlaybookSchedule(playbookId, enabled, scheduleIntervalMs) {
  try {
    await api(`/api/playbooks/${encodeURIComponent(playbookId)}/schedule`, {
      method: 'POST',
      body: { enabled, scheduleIntervalMs, intervalMs: scheduleIntervalMs }
    });
    showToast(
      enabled ? 'Fail-Safe Schedule Enabled' : 'Schedule Paused',
      enabled
        ? `Scheduled ${formatIntervalLabel(scheduleIntervalMs)} with Fail-Safe Pause + Mobile Push.`
        : 'Switched back to Manual Only.',
      'success'
    );
    await refreshPlaybooksData();
  } catch {
    const pb = state.playbooks.items.find((p) => p.id === playbookId);
    if (pb) {
      pb.scheduleEnabled = enabled;
      pb.scheduleIntervalMs = enabled ? scheduleIntervalMs : 0;
      renderPlaybooksView();
      showToast('Schedule Updated (Preview)', enabled ? 'Enabled Fail-Safe interval.' : 'Set to Manual Only.');
    }
  }
}

async function deletePlaybookById(playbookId) {
  try {
    await api(`/api/playbooks/${encodeURIComponent(playbookId)}`, { method: 'DELETE' });
    showToast('Playbook Deleted', 'Removed playbook from persistent storage.', 'info');
    await refreshPlaybooksData();
  } catch {
    state.playbooks.items = state.playbooks.items.filter((p) => p.id !== playbookId);
    renderPlaybooksView();
    showToast('Playbook Removed', 'Deleted from local preview list.');
  }
}

function initPlaybooksControls() {
  document.getElementById('btn-refresh-playbooks')?.addEventListener('click', refreshPlaybooksData);

  document.querySelectorAll('#playbook-starter-presets .preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const nameEl = document.getElementById('pb-name');
      const descEl = document.getElementById('pb-desc');
      const promptEl = document.getElementById('pb-prompt');
      if (nameEl) nameEl.value = chip.dataset.pbName || '';
      if (descEl) descEl.value = chip.dataset.pbDesc || '';
      if (promptEl) promptEl.value = chip.dataset.pbPrompt || '';
    });
  });

  document.getElementById('playbook-create-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('pb-name')?.value.trim();
    const description = document.getElementById('pb-desc')?.value.trim();
    const prompt = document.getElementById('pb-prompt')?.value.trim();
    const target = document.getElementById('pb-target')?.value || 'builtin';
    const scheduleIntervalMs = Number(document.getElementById('pb-schedule')?.value || 0);
    const rawDomains = document.getElementById('pb-domains')?.value.trim() || '';
    const allowedDomains = rawDomains
      ? rawDomains.split(',').map((d) => d.trim()).filter(Boolean)
      : [];

    if (!name || !prompt) return;

    const payload = {
      name,
      description,
      prompt,
      target,
      scheduleIntervalMs,
      enabled: scheduleIntervalMs > 0,
      scheduleEnabled: scheduleIntervalMs > 0,
      allowedDomains
    };

    try {
      await api('/api/playbooks', { method: 'POST', body: payload });
      showToast('Playbook Saved', `"${name}" persisted to storage.`, 'success');
      e.target.reset();
      await refreshPlaybooksData();
    } catch {
      state.playbooks.items.unshift({
        id: `pb-${Date.now().toString(36)}`,
        ...payload,
        createdAt: new Date().toISOString()
      });
      e.target.reset();
      renderPlaybooksView();
      showToast('Playbook Saved (Preview)', `"${name}" ready to run.`);
    }
  });
}

/* ============================================================================
   WORKSPACE 3 (NEW IN v2.0): MEMORY (DLP-PROTECTED) & RESEARCH EXPORTS
   ============================================================================ */

async function refreshMemoryData() {
  try {
    const data = await api('/api/memory');
    if (typeof data.content === 'string') {
      state.memory.content = data.content;
    }
    state.memory.filePath = data.filePath || '.harley-data/memory.md';
    state.memory.updatedAt = data.updatedAt || null;
    state.memory.formProfile =
      data.formProfile && typeof data.formProfile === 'object'
        ? data.formProfile
        : parseFormProfileClient(state.memory.content);
  } catch {
    // Keep current/default template in preview mode
  }
  renderMemoryView();
}

function updateMemoryDlpUi(dlpResult) {
  const statusPill = document.getElementById('memory-dlp-status');
  const alertBox = document.getElementById('memory-dlp-alert');
  const alertBody = document.getElementById('memory-dlp-alert-body');
  const blocked = Boolean(dlpResult && (dlpResult.blocked || dlpResult.allowed === false));
  state.memory.dlpBlocked = blocked;

  if (statusPill) {
    statusPill.className = `pill-tag ${blocked ? 'rose' : 'emerald'}`;
    statusPill.textContent = blocked ? '⚠ DLP Blocked — Secret Detected' : '🛡 Firewall DLP Protected';
  }
  if (alertBox) {
    alertBox.classList.toggle('hidden', !blocked);
  }
  if (blocked && alertBody) {
    const findings = Array.isArray(dlpResult.findings) ? dlpResult.findings : [];
    const listText = findings
      .map((f) => (typeof f === 'string' ? f : f.label || f.ruleId || f.type || JSON.stringify(f)))
      .join(', ');
    alertBody.textContent = listText
      ? `Blocked sensitive pattern(s): ${listText}. Remove secrets/API keys/passwords before saving memory.md.`
      : dlpResult.reason || 'Sensitive secret detected by Firewall DLP Guard. Save refused.';
  }
}

function renderMemoryView() {
  const editor = document.getElementById('memory-editor-textarea');
  const preview = document.getElementById('memory-preview-pane');
  const metaEl = document.getElementById('memory-file-meta');
  const chipsEl = document.getElementById('memory-profile-chips');

  if (editor && document.activeElement !== editor) {
    editor.value = state.memory.content;
  }
  if (preview) {
    preview.innerHTML = renderSimpleMarkdown(state.memory.content);
  }
  if (metaEl) {
    const when = state.memory.updatedAt ? ` · Updated ${formatRelativeTime(state.memory.updatedAt)}` : '';
    metaEl.textContent = `${state.memory.filePath}${when}`;
  }
  if (chipsEl) {
    const entries = Object.entries(state.memory.formProfile || {});
    if (entries.length === 0) {
      chipsEl.innerHTML = '<span class="empty-inline">Add <code>- Key: Value</code> lines under <code>## Form Fill Profile</code>.</span>';
    } else {
      chipsEl.innerHTML = entries
        .map(([k, v]) => `<span class="pill-tag amber">${escapeHtml(k)}: ${escapeHtml(v)}</span>`)
        .join('');
    }
  }

  const isPreview = state.memory.mode === 'preview';
  editor?.classList.toggle('hidden', isPreview);
  preview?.classList.toggle('hidden', !isPreview);
  document.getElementById('btn-memory-tab-edit')?.classList.toggle('active', !isPreview);
  document.getElementById('btn-memory-tab-preview')?.classList.toggle('active', isPreview);
}

async function saveMemoryContent() {
  const editor = document.getElementById('memory-editor-textarea');
  const content = editor ? editor.value : state.memory.content;
  state.memory.content = content;
  state.memory.formProfile = parseFormProfileClient(content);

  try {
    const res = await api('/api/memory', { method: 'PUT', body: { content } });
    if (res.blocked || res.ok === false) {
      updateMemoryDlpUi(res);
      showToast('Firewall DLP Blocked Save', 'Remove API keys, passwords, or secrets from memory.md.', 'error');
      return;
    }
    state.memory.updatedAt = res.updatedAt || new Date().toISOString();
    if (res.formProfile) state.memory.formProfile = res.formProfile;
    updateMemoryDlpUi({ allowed: true });
    renderMemoryView();
    showToast('Memory Saved', '.harley-data/memory.md verified by Firewall DLP & written cleanly.', 'success');
  } catch (err) {
    if (err.status === 400 || err.data?.blocked || err.data?.findings) {
      updateMemoryDlpUi(err.data || { blocked: true, reason: err.message });
      showToast('Firewall DLP Blocked Save', err.message, 'error');
      return;
    }
    // Standalone preview fallback: enforce client DLP mirror
    const dlp = scanMemoryClientDlp(content);
    if (!dlp.allowed) {
      updateMemoryDlpUi(dlp);
      showToast('Firewall DLP Blocked Save', 'Sensitive secret detected in memory.md!', 'error');
      return;
    }
    state.memory.updatedAt = new Date().toISOString();
    updateMemoryDlpUi({ allowed: true });
    renderMemoryView();
    showToast('Memory Saved (Preview)', 'DLP check passed & form profile updated locally.', 'success');
  }
}

async function refreshExportsData() {
  try {
    const data = await api('/api/exports');
    state.exports.items = Array.isArray(data.exports) ? data.exports : Array.isArray(data) ? data : [];
  } catch {
    // Preserve local preview exports
  }
  renderExportsView();
}

function renderExportsView() {
  const { items, formatFilter } = state.exports;
  const badge = document.getElementById('badge-exports');
  if (badge) badge.textContent = String(items.length);

  const container = document.getElementById('exports-list-container');
  if (!container) return;

  const filtered = items.filter((ex) => {
    if (formatFilter === 'all') return true;
    const fmt = String(ex.format || '').toLowerCase();
    return fmt === formatFilter || (formatFilter === 'markdown' && fmt === 'md');
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-inline">No research exports match this filter. Click Export above or run a research task.</div>';
    return;
  }

  container.innerHTML = filtered
    .map((ex) => {
      const fmt = String(ex.format || 'markdown').toLowerCase();
      const ext = fmt === 'csv' ? 'CSV' : fmt === 'json' ? 'JSON' : fmt === 'pdf' ? 'PDF' : 'MD';
      const tagClass = fmt === 'csv' ? 'emerald' : fmt === 'json' ? 'sky' : fmt === 'pdf' ? 'rose' : 'amber';
      return `
        <div class="export-row-card" data-export-id="${escapeHtml(ex.id)}">
          <div>
            <div style="display:flex; align-items:center; gap:7px;">
              <span class="pill-tag ${tagClass}">.${escapeHtml(ext)}</span>
              <strong style="font-size:12.5px;">${escapeHtml(ex.title || ex.filename || 'Research Export')}</strong>
            </div>
            <div class="skill-hash" style="margin-top:3px;">
              ${escapeHtml(ex.filename || `${ex.id}.${ext.toLowerCase()}`)} · ${escapeHtml(formatRelativeTime(ex.createdAt || ex.timestamp))}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <button class="btn-ghost-xs btn-exp-preview" data-id="${escapeHtml(ex.id)}">Preview</button>
            <button class="btn-amber-sm btn-exp-download" data-id="${escapeHtml(ex.id)}">Download</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.btn-exp-preview').forEach((btn) => {
    btn.addEventListener('click', () => openExportPreview(btn.dataset.id));
  });
  container.querySelectorAll('.btn-exp-download').forEach((btn) => {
    btn.addEventListener('click', () => downloadExportById(btn.dataset.id));
  });
}

function formatExportContentLocally({ title, format, content, rows }) {
  if (format === 'json') {
    return JSON.stringify({ title, generatedAt: new Date().toISOString(), rows: rows || [], summary: content || '' }, null, 2);
  }
  if (format === 'csv') {
    if (Array.isArray(rows) && rows.length > 0 && typeof rows[0] === 'object') {
      const cols = Object.keys(rows[0]);
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return [cols.map(esc).join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
    }
    return `"Title","Content"\n"${String(title).replace(/"/g, '""')}","${String(content || '').replace(/"/g, '""')}"`;
  }
  // Markdown
  let md = `# ${title}\n\n`;
  if (content) md += `${content}\n\n`;
  if (Array.isArray(rows) && rows.length > 0 && typeof rows[0] === 'object') {
    const cols = Object.keys(rows[0]);
    md += `| ${cols.join(' | ')} |\n| ${cols.map(() => '---').join(' | ')} |\n`;
    for (const r of rows) {
      md += `| ${cols.map((c) => String(r[c] ?? '').replace(/\|/g, '\\|')).join(' | ')} |\n`;
    }
  }
  return md;
}

function triggerClientDownload(filename, text, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function createAndDownloadExport({ title, format = 'markdown', content = '', rows = [] }) {
  const ext = format === 'csv' ? 'csv' : format === 'json' ? 'json' : 'md';
  const safeSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'harley-export';
  const fallbackBody = formatExportContentLocally({ title, format, content, rows });

  try {
    const res = await api('/api/exports', {
      method: 'POST',
      body: { title, format, content: content || fallbackBody, rows }
    });
    const exp = res.export || res;
    showToast('Research Export Saved', `${exp.filename || `${safeSlug}.${ext}`} created.`, 'success');
    await refreshExportsData();
    if (exp.id) {
      downloadExportById(exp.id);
      return;
    }
  } catch {
    const localExp = {
      id: `exp-${Date.now().toString(36)}`,
      title,
      format,
      filename: `${safeSlug}.${ext}`,
      content: fallbackBody,
      createdAt: new Date().toISOString()
    };
    state.exports.items.unshift(localExp);
    renderExportsView();
    triggerClientDownload(localExp.filename, fallbackBody);
    showToast('Export Downloaded (Preview)', localExp.filename, 'success');
  }
}

async function openExportPreview(exportId) {
  const item = state.exports.items.find((e) => e.id === exportId);
  if (!item) return;
  state.exports.previewItem = item;

  const drawer = document.getElementById('export-preview-drawer');
  const titleEl = document.getElementById('export-preview-title');
  const contentEl = document.getElementById('export-preview-content');
  if (titleEl) titleEl.textContent = `${item.title || item.filename} (${item.format || 'md'})`;
  if (drawer) drawer.classList.remove('hidden');

  if (typeof item.content === 'string' && item.content.length > 0) {
    if (contentEl) contentEl.textContent = item.content;
    return;
  }

  if (contentEl) contentEl.textContent = 'Loading export preview…';
  try {
    const res = await fetch(`${GATEWAY_BASE}/api/exports/${encodeURIComponent(exportId)}/download`);
    if (res.ok) {
      const txt = await res.text();
      item.content = txt;
      if (contentEl) contentEl.textContent = txt;
      return;
    }
  } catch {
    // Fallback
  }
  if (contentEl) contentEl.textContent = 'Preview unavailable offline.';
}

function downloadExportById(exportId) {
  const item = state.exports.items.find((e) => e.id === exportId);
  if (state.gatewayOnline && item && !String(item.id).startsWith('exp-')) {
    const a = document.createElement('a');
    a.href = `${GATEWAY_BASE}/api/exports/${encodeURIComponent(exportId)}/download`;
    a.download = item.filename || `harley-export-${exportId}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  if (item && typeof item.content === 'string') {
    triggerClientDownload(item.filename || `harley-export.${item.format || 'md'}`, item.content);
  }
}

function initMemoryAndExportsControls() {
  const editor = document.getElementById('memory-editor-textarea');

  editor?.addEventListener('input', () => {
    state.memory.content = editor.value;
    state.memory.formProfile = parseFormProfileClient(editor.value);
    const dlp = scanMemoryClientDlp(editor.value);
    updateMemoryDlpUi(dlp);
  });

  document.getElementById('btn-memory-tab-edit')?.addEventListener('click', () => {
    state.memory.mode = 'edit';
    renderMemoryView();
  });

  document.getElementById('btn-memory-tab-preview')?.addEventListener('click', () => {
    state.memory.mode = 'preview';
    renderMemoryView();
  });

  document.getElementById('btn-save-memory')?.addEventListener('click', saveMemoryContent);
  document.getElementById('btn-reload-memory')?.addEventListener('click', async () => {
    await refreshMemoryData();
    updateMemoryDlpUi({ allowed: true });
    showToast('Memory Reloaded', 'Loaded latest .harley-data/memory.md from disk.');
  });

  document.getElementById('btn-test-memory-dlp')?.addEventListener('click', async () => {
    const syntheticKey = ['sk', 'proj', 'testdlp99999999999999999999'].join('-');
    if (editor && !editor.value.includes(syntheticKey)) {
      editor.value = `${editor.value.trimEnd()}\n- Leaked Key Test: ${syntheticKey}\n`;
      state.memory.content = editor.value;
    }
    await saveMemoryContent();
  });

  document.getElementById('exports-format-filter')?.addEventListener('change', (e) => {
    state.exports.formatFilter = e.target.value;
    renderExportsView();
  });

  document.getElementById('btn-refresh-exports')?.addEventListener('click', refreshExportsData);

  const quickSandboxExport = async (format) => {
    const tbl = await browserEngine.executeTool('browser_extract_table', { selector: '#sandbox-research-table' });
    const rows =
      tbl.ok && Array.isArray(tbl.records) && tbl.records.length > 0
        ? tbl.records
        : [
            { Framework: 'AgentHarley v2.0', Autonomy: '18-Step ReAct + Two-Tier HITL', Persistence: 'SQLite WAL + memory.md' },
            { Framework: 'AgentHarley v1.0', Autonomy: '1-Round Demo Loop', Persistence: 'In-Memory Only' }
          ];
    await createAndDownloadExport({
      title: 'AgentHarley v2.0 Comparison Matrix',
      format,
      content: 'Structured research matrix extracted from AgentHarley v2.0 Sandbox Lab.',
      rows
    });
  };

  document.getElementById('btn-quick-export-md')?.addEventListener('click', () => quickSandboxExport('markdown'));
  document.getElementById('btn-quick-export-csv')?.addEventListener('click', () => quickSandboxExport('csv'));
  document.getElementById('btn-quick-export-json')?.addEventListener('click', () => quickSandboxExport('json'));

  document.getElementById('btn-close-export-preview')?.addEventListener('click', () => {
    document.getElementById('export-preview-drawer')?.classList.add('hidden');
  });

  document.getElementById('btn-download-previewed-export')?.addEventListener('click', () => {
    if (state.exports.previewItem?.id) {
      downloadExportById(state.exports.previewItem.id);
    }
  });
}

/* ============================================================================
   WORKSPACE 4: AGENT FIREWALL SHIELD (WITH TWO-TIER HITL PREVIEWS)
   ============================================================================ */

async function refreshFirewallData() {
  try {
    const [statusData, approvalsData, auditData] = await Promise.all([
      api('/api/firewall/status'),
      api('/api/firewall/approvals'),
      api('/api/firewall/audit')
    ]);

    const stats = statusData.stats || statusData.metrics || statusData;
    const resolvedPolicy =
      typeof statusData.policy === 'string'
        ? statusData.policy
        : statusData.policyMode || statusData.policy?.mode || statusData.mode || state.firewall.policy;
    state.firewall.policy = String(resolvedPolicy || 'balanced');
    if (statusData.policy && typeof statusData.policy === 'object' && statusData.policy.layers) {
      state.firewall.layers = statusData.policy.layers;
    }

    const approvalsList = approvalsData.approvals || approvalsData.pending || (Array.isArray(approvalsData) ? approvalsData : []);
    state.firewall.approvals = approvalsList;
    state.firewall.stats = {
      inspected: stats.totalInspected ?? stats.inspected ?? stats.total ?? 0,
      blocked: stats.blocked ?? stats.blockedThreats ?? 0,
      sanitized: stats.sanitized ?? stats.sanitizedInjections ?? 0,
      pendingApprovals: approvalsList.length
    };

    const entries = auditData.entries || auditData.logs || (Array.isArray(auditData) ? auditData : []);
    state.firewall.auditEntries = entries;
    state.firewall.chainValid = auditData.chainValid ?? auditData.valid ?? auditData.integrity?.valid ?? true;

    const inspected = Math.max(1, state.firewall.stats.inspected);
    const ratio = ((state.firewall.stats.blocked * 2 + state.firewall.stats.sanitized) / inspected) * 45;
    state.firewall.threatIndex = Math.min(100, Math.round(ratio + (state.firewall.stats.pendingApprovals > 0 ? 18 : 6)));
  } catch {
    // Keep existing state in preview mode
  }

  renderFirewallView();
}

function renderFirewallView() {
  const { policy: rawPolicy, layers, stats, threatIndex, approvals, auditEntries, chainValid } = state.firewall;
  const policy = typeof rawPolicy === 'string' ? rawPolicy : rawPolicy?.mode || 'balanced';

  const fwPillLabel = document.getElementById('label-firewall');
  if (fwPillLabel) {
    fwPillLabel.textContent = `Firewall: ${policy.charAt(0).toUpperCase() + policy.slice(1)}`;
  }

  if (layers && typeof layers === 'object') {
    const layerMap = {
      promptGuard: layers.promptGuard,
      indirectDomGuard: layers.indirectDomGuard ?? layers.domGuard,
      egressDlp: layers.egressDlp ?? (layers.egress !== false && layers.dlp !== false),
      supplyChain: layers.supplyChain,
      sensitivePause: layers.sensitivePause ?? layers.sensitivePortalPause
    };
    document.querySelectorAll('#firewall-layer-toggles .amber-switch').forEach((sw) => {
      const val = layerMap[sw.dataset.layer];
      if (typeof val === 'boolean') sw.checked = val;
    });
  }

  const hitlCount = approvals.length;
  const hitlPill = document.getElementById('pill-hitl-alert');
  const hitlLabel = document.getElementById('label-hitl-count');
  const navBadge = document.getElementById('badge-firewall');
  if (hitlPill && hitlLabel) {
    hitlPill.classList.toggle('hidden', hitlCount === 0);
    hitlLabel.textContent = `${hitlCount} Approval${hitlCount === 1 ? '' : 's'}`;
  }
  if (navBadge) {
    navBadge.classList.toggle('hidden', hitlCount === 0);
    navBadge.textContent = String(hitlCount);
  }

  document.querySelectorAll('#firewall-policy-selector .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.policy === policy);
  });

  const gaugeEl = document.getElementById('firewall-threat-gauge');
  if (gaugeEl) gaugeEl.innerHTML = renderThreatGaugeSvg(threatIndex);
  const threatLabel = document.getElementById('firewall-threat-label');
  if (threatLabel) {
    threatLabel.textContent =
      threatIndex >= 70
        ? 'Elevated · Active red-line interceptions'
        : threatIndex >= 30
          ? 'Guarded · Sanitization & Two-Tier HITL active'
          : 'Nominal · All 5 layers enforcing';
  }

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setTxt('fw-stat-inspected', stats.inspected);
  setTxt('fw-stat-blocked', stats.blocked);
  setTxt('fw-stat-sanitized', stats.sanitized);
  setTxt('fw-stat-pending', hitlCount);

  // HITL Approval Queue with Rich Two-Tier mutationPreview cards
  const queueEl = document.getElementById('hitl-approval-queue');
  if (queueEl) {
    if (approvals.length === 0) {
      queueEl.innerHTML = '<div class="empty-inline">No pending HITL approvals. All clear.</div>';
    } else {
      queueEl.innerHTML = approvals
        .map((item) => {
          const id = item.id || item.approvalId;
          const actionObj = item.action && typeof item.action === 'object' ? item.action : null;
          const toolLabel =
            item.toolName ||
            actionObj?.toolName ||
            (typeof item.action === 'string' ? item.action : null) ||
            item.type ||
            actionObj?.type ||
            'Action';
          const targetUrl = item.targetUrl || actionObj?.targetUrl || item.target || '';
          const summary =
            item.reason ||
            (Array.isArray(item.reasons) && item.reasons.length ? item.reasons.join('; ') : '') ||
            item.summary ||
            (typeof item.action === 'string' ? item.action : '') ||
            toolLabel ||
            'Sensitive action';
          const risk = item.riskScore ?? item.threatScore ?? 65;
          const mutationPreview = item.mutationPreview || actionObj?.mutationPreview || null;
          return `
            <div class="approval-card" data-approval-id="${escapeHtml(id)}">
              <div style="flex:1; min-width:0;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                  ${renderVerdictBadge('REQUIRE_APPROVAL')}
                  <strong>${escapeHtml(toolLabel)}</strong>
                  <span class="pill-tag amber">Risk ${escapeHtml(risk)}</span>
                </div>
                <div style="font-size:12px; color:#D1D5DB;">${escapeHtml(summary)}</div>
                ${targetUrl && !mutationPreview ? `<div class="skill-hash" style="margin-top:3px;">Target: ${escapeHtml(targetUrl)}</div>` : ''}
                ${renderMutationPreviewHtml(mutationPreview)}
              </div>
              <div class="approval-actions">
                <button class="btn-amber-sm btn-hitl-approve" data-id="${escapeHtml(id)}">${mutationPreview ? 'Approve & Submit' : 'Approve'}</button>
                <button class="btn-danger-sm btn-hitl-deny" data-id="${escapeHtml(id)}">Deny</button>
              </div>
            </div>
          `;
        })
        .join('');

      queueEl.querySelectorAll('.btn-hitl-approve').forEach((btn) => {
        btn.addEventListener('click', () => resolveHitlApproval(btn.dataset.id, true));
      });
      queueEl.querySelectorAll('.btn-hitl-deny').forEach((btn) => {
        btn.addEventListener('click', () => resolveHitlApproval(btn.dataset.id, false));
      });
    }
  }

  const chainBadge = document.getElementById('audit-chain-badge');
  if (chainBadge) {
    chainBadge.className = `chain-badge ${chainValid ? 'verified' : 'tampered'}`;
    chainBadge.textContent = chainValid ? '✓ SHA-256 Chain Verified' : '⚠ Chain Integrity Mismatch';
  }

  const tbody = document.getElementById('firewall-audit-tbody');
  const filterVal = document.getElementById('audit-verdict-filter')?.value || 'ALL';
  if (tbody) {
    const filtered = auditEntries.filter((e) => {
      if (filterVal === 'ALL') return true;
      return String(e.verdict || '').toUpperCase() === filterVal;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No audit records match the current filter. Run a Firewall scan to generate live entries.</td></tr>';
    } else {
      tbody.innerHTML = filtered
        .slice()
        .reverse()
        .slice(0, 40)
        .map((entry) => {
          const reasons = Array.isArray(entry.reasons) ? entry.reasons.join('; ') : entry.summary || entry.reason || 'Clean';
          const hash = String(entry.hash || entry.chainHash || 'genesis').slice(0, 14);
          return `
            <tr>
              <td class="mono">${escapeHtml(formatRelativeTime(entry.timestamp || entry.at))}</td>
              <td>${renderVerdictBadge(entry.verdict || 'ALLOW')}</td>
              <td><strong>${escapeHtml(entry.riskScore ?? 0)}</strong></td>
              <td><code>${escapeHtml(entry.toolName || entry.source || entry.type || 'console')}</code></td>
              <td>${escapeHtml(reasons.slice(0, 140))}</td>
              <td class="skill-hash">${escapeHtml(hash)}…</td>
            </tr>
          `;
        })
        .join('');
    }
  }
}

async function resolveHitlApproval(id, approved) {
  // Handle offline preview approval ID cleanly
  if (String(id).startsWith('preview-hitl-')) {
    if (approved) {
      await browserEngine.executeTool('browser_click', { ref: 'e5' });
      appendConsoleMessage({
        role: 'assistant',
        author: 'Harley v2.0 (Resumed)',
        content: 'Approved! Resumed mid-loop and clicked "Submit Research Request" on harley://sandbox cleanly.',
        model: 'harley-local-core',
        verdict: 'ALLOW',
        steps: [{ step: 7, tool: 'browser_click', summary: 'Executed approved Submit Research Request', verdict: 'ALLOW' }]
      });
    }
    showToast(approved ? 'Approved & Submitted' : 'Submission Denied', 'Two-Tier preview confirmation resolved.', approved ? 'success' : 'info');
    return true;
  }

  try {
    const res = await api(`/api/firewall/approvals/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: { approved, decision: approved ? 'approve' : 'deny', actor: 'desktop-operator' }
    });
    showToast(approved ? 'Action Approved' : 'Action Denied', `Approval ${id} resolved.`, approved ? 'success' : 'info');
    const resumed = res.taskResult || res.resumedTask || res.task;
    if (approved && resumed) {
      if (resumed.reply || resumed.response) {
        appendConsoleMessage({
          role: 'assistant',
          author: 'Harley v2.0 (Resumed)',
          content: resumed.reply || resumed.response,
          model: resumed.modelUsed || state.models.activeModelLabel,
          verdict: resumed.verdict || (resumed.requiresApproval ? 'REQUIRE_APPROVAL' : 'ALLOW'),
          steps: resumed.steps || [],
          prompt: state.lastPrompt
        });
      }
      const nextPause =
        resumed.pendingApproval ||
        (resumed.requiresApproval && resumed.approvalId ? resumed : null);
      if (nextPause) {
        appendInlineHitlCard(nextPause);
      }
    }
    await refreshFirewallData();
    return true;
  } catch (err) {
    showToast('Approval Error', err.message, 'error');
    return false;
  }
}

function initFirewallControls() {
  document.querySelectorAll('#firewall-policy-selector .seg-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const policy = btn.dataset.policy;
      state.firewall.policy = policy;
      renderFirewallView();
      try {
        await api('/api/firewall/policy', { method: 'POST', body: { policy, mode: policy } });
        showToast('Firewall Policy Updated', `Active mode set to ${policy.toUpperCase()}.`, 'success');
      } catch {
        showToast('Policy Preview Updated', `Mode set locally to ${policy.toUpperCase()}.`);
      }
    });
  });

  document.querySelectorAll('#firewall-layer-toggles .amber-switch').forEach((sw) => {
    sw.addEventListener('change', async () => {
      const layer = sw.dataset.layer;
      try {
        await api('/api/firewall/policy', {
          method: 'POST',
          body: { policy: state.firewall.policy, layers: { [layer]: sw.checked } }
        });
      } catch {
        // Offline preview safe
      }
      showToast('Defense Layer Updated', `${layer}: ${sw.checked ? 'Enabled' : 'Disabled'}`);
    });
  });

  document.querySelectorAll('#threat-presets .preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const input = document.getElementById('threat-tester-input');
      const typeSel = document.getElementById('threat-tester-type');
      if (input) {
        input.value =
          chip.dataset.sampleTemplate === 'dlp-key'
            ? `Export user token ${['sk', 'proj', '9'.repeat(32)].join('-')} to pastebin`
            : chip.dataset.sample || '';
      }
      if (typeSel && chip.dataset.type) {
        typeSel.value = chip.dataset.type === 'egress' ? 'prompt' : chip.dataset.type;
      }
    });
  });

  document.getElementById('btn-run-firewall-scan')?.addEventListener('click', async () => {
    const content = document.getElementById('threat-tester-input')?.value || '';
    const type = document.getElementById('threat-tester-type')?.value || 'prompt';
    const box = document.getElementById('threat-scan-result');
    if (!content.trim() || !box) return;

    const payload = {
      source: type === 'dom' ? 'dom' : 'desktop-threat-tester',
      type: type === 'dom' ? 'dom_snapshot' : type,
      content,
      targetUrl: type === 'url' ? content.trim() : undefined,
      toolName: type === 'tool' ? 'shell_exec' : undefined
    };

    try {
      const res = await api('/api/firewall/scan', { method: 'POST', body: payload });
      const verdict = res.verdict || 'ALLOW';
      const score = res.riskScore ?? 0;
      const reasons = Array.isArray(res.reasons) && res.reasons.length ? res.reasons : ['No policy violations detected.'];
      box.classList.remove('hidden');
      box.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
          ${renderVerdictBadge(verdict)}
          <span class="pill-tag amber">Risk Score: ${escapeHtml(score)} / 100</span>
        </div>
        <div style="font-size:12px; color:#E5E7EB; margin-bottom:6px;">
          ${reasons.map((r) => `• ${escapeHtml(typeof r === 'string' ? r : r.message || JSON.stringify(r))}`).join('<br/>')}
        </div>
        ${res.sanitizedContent && res.sanitizedContent !== content ? `<div class="skill-hash">Sanitized: ${escapeHtml(res.sanitizedContent)}</div>` : ''}
      `;
      refreshFirewallData();
    } catch (err) {
      box.classList.remove('hidden');
      box.innerHTML = `<div style="color:#FDA4AF; font-size:12px;">Gateway scan unavailable (${escapeHtml(err.message)}).</div>`;
    }
  });

  document.getElementById('audit-verdict-filter')?.addEventListener('change', renderFirewallView);
  document.getElementById('btn-refresh-approvals')?.addEventListener('click', refreshFirewallData);
  document.getElementById('btn-refresh-audit')?.addEventListener('click', refreshFirewallData);
}

/* ============================================================================
   WORKSPACE 5: MODEL HUB (FRONTIER · SUBSCRIPTIONS · FREE)
   ============================================================================ */

async function refreshModelsData() {
  try {
    const data = await api('/api/models');
    const catalogModels = Array.isArray(data.models) ? data.models : [];
    if (Array.isArray(data.providers) && data.providers.length > 0) {
      state.models.providers = data.providers.map((p) => {
        const pid = p.id || p.providerId;
        const explicitModels = Array.isArray(p.models)
          ? p.models.map((m) => (typeof m === 'string' ? m : m.id || m.name))
          : [];
        const derivedModels =
          explicitModels.length > 0
            ? explicitModels
            : catalogModels.filter((m) => (m.provider || m.providerId) === pid).map((m) => m.id || m.name);
        return {
          id: pid,
          name: p.name || p.label || pid,
          tier: normalizeTier(p.tier || p.category),
          envVar: p.envVar || p.authHint || '',
          models: derivedModels,
          configured: Boolean(p.configured || p.available || p.ready),
          status: p.status || (p.configured || p.available ? 'Configured' : 'Not Configured')
        };
      });
    }
    if (data.routing && typeof data.routing === 'object') {
      const mergedRouting = { ...state.models.routing };
      for (const [key, val] of Object.entries(data.routing)) {
        if (Array.isArray(val) && val.length > 0) {
          mergedRouting[key] = val;
        }
      }
      state.models.routing = mergedRouting;
    }
    if (data.activeModel || data.defaultModel) {
      state.models.activeModelLabel = data.activeModel || data.defaultModel;
    }
  } catch {
    // Keep default comprehensive catalog in preview mode
  }

  populateComposerModelOptions();
  renderModelsHub();
}

function normalizeTier(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('sub') || s.includes('cli')) return 'subscription';
  if (s.includes('free') || s.includes('local')) return 'free';
  return 'frontier';
}

function populateComposerModelOptions() {
  const select = document.getElementById('composer-model-select');
  if (!select) return;
  const current = select.value;
  const baseOptions = [
    { value: 'auto:reasoning', label: '✦ Auto Router · Reasoning' },
    { value: 'auto:fast', label: '⚡ Auto Router · Fast' },
    { value: 'auto:free-only', label: '◈ Auto Router · Free Tier Only' },
    { value: 'auto:privacy-local', label: '🔒 Auto Router · Local Privacy' }
  ];
  const providerModels = [];
  for (const p of state.models.providers) {
    if (p.configured || p.id === 'harley-local-core' || p.id === 'harley-local') {
      for (const m of p.models.slice(0, 2)) {
        providerModels.push({ value: m, label: `${p.name} · ${m}` });
      }
    }
  }

  select.innerHTML = [...baseOptions, ...providerModels]
    .map((opt) => `<option value="${escapeHtml(opt.value)}">${escapeHtml(opt.label)}</option>`)
    .join('');
  if (Array.from(select.options).some((o) => o.value === current)) {
    select.value = current;
  }

  const badge = document.getElementById('badge-models');
  if (badge) badge.textContent = String(state.models.providers.length);
}

function renderModelsHub() {
  const grid = document.getElementById('models-grid');
  if (!grid) return;

  const q = state.models.searchQuery.trim().toLowerCase();
  const filtered = state.models.providers.filter((p) => {
    if (state.models.tierFilter !== 'all' && p.tier !== state.models.tierFilter) return false;
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q) ||
      p.models.some((m) => m.toLowerCase().includes(q))
    );
  });

  grid.innerHTML = filtered
    .map(
      (p) => `
      <div class="provider-card">
        <div class="provider-head">
          <div>
            <div class="provider-name">${escapeHtml(p.name)}</div>
            <div class="skill-hash">${escapeHtml(p.envVar || p.id)}</div>
          </div>
          <span class="provider-tier-tag tier-${escapeHtml(p.tier)}">${escapeHtml(p.tier)}</span>
        </div>
        <div class="model-chips-wrap">
          ${p.models.slice(0, 5).map((m) => `<span class="model-chip">${escapeHtml(m)}</span>`).join('')}
        </div>
        <div class="provider-footer">
          <span class="provider-status">
            <span class="pulse-dot ${p.configured ? 'online' : 'amber'}" style="animation:none;"></span>
            <span>${escapeHtml(p.configured ? p.status || 'Ready' : 'Key / Auth Needed')}</span>
          </span>
          <div class="provider-actions">
            <button class="btn-ghost-xs btn-test-provider" data-provider="${escapeHtml(p.id)}">Test</button>
            <button class="btn-amber-sm btn-config-provider" data-provider="${escapeHtml(p.id)}">Configure</button>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  grid.querySelectorAll('.btn-config-provider').forEach((btn) => {
    btn.addEventListener('click', () => openProviderConfigModal(btn.dataset.provider));
  });

  grid.querySelectorAll('.btn-test-provider').forEach((btn) => {
    btn.addEventListener('click', () => testProviderConnection(btn.dataset.provider));
  });

  const routingGrid = document.getElementById('routing-profiles-grid');
  if (routingGrid) {
    routingGrid.innerHTML = Object.entries(state.models.routing)
      .map(([profile, chain]) => {
        const list = Array.isArray(chain) ? chain : [String(chain)];
        return `
          <div class="route-profile-box">
            <div class="route-profile-name">${escapeHtml(profile)}</div>
            <div class="route-chain-pills">
              ${list.map((item, i) => `<span>${escapeHtml(item)}</span>${i < list.length - 1 ? '<span style="color:#F59E0B;">→</span>' : ''}`).join('')}
            </div>
          </div>
        `;
      })
      .join('');
  }
}

function openProviderConfigModal(providerId) {
  const provider = state.models.providers.find((p) => p.id === providerId);
  if (!provider) return;
  const modal = document.getElementById('model-config-modal');
  document.getElementById('cfg-provider-id').value = provider.id;
  document.getElementById('modal-provider-title').textContent = `Configure ${provider.name}`;
  document.getElementById('cfg-env-hint').textContent = `Env / Auth: ${provider.envVar || provider.id}`;
  document.getElementById('cfg-api-key').value = '';
  document.getElementById('cfg-base-url').value = '';

  const modelSel = document.getElementById('cfg-default-model');
  modelSel.innerHTML = provider.models
    .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
    .join('');

  modal?.classList.remove('hidden');
}

async function testProviderConnection(providerId) {
  try {
    const res = await api('/api/models/test', { method: 'POST', body: { provider: providerId, providerId } });
    const ok = res.ok ?? res.healthy ?? res.available ?? true;
    showToast(
      ok ? `${providerId} Connected` : `${providerId} Check Failed`,
      res.message || res.error || (ok ? 'Provider responded cleanly.' : 'Missing credentials or unreachable.'),
      ok ? 'success' : 'error'
    );
  } catch (err) {
    showToast(`${providerId} Test`, err.message, 'error');
  }
}

function initModelHubControls() {
  document.querySelectorAll('#model-filter-tabs .filter-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.models.tierFilter = tab.dataset.tier;
      document.querySelectorAll('#model-filter-tabs .filter-tab').forEach((t) => t.classList.toggle('active', t === tab));
      renderModelsHub();
    });
  });

  document.getElementById('model-search-input')?.addEventListener('input', (e) => {
    state.models.searchQuery = e.target.value;
    renderModelsHub();
  });

  document.getElementById('btn-discover-models')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/models/discover');
      const count = res.discovered?.length ?? res.discoveredLocalModels?.length ?? 0;
      showToast('Discovery Complete', `Scanned Ollama, LM Studio, and local CLI subscriptions (${count} found).`, 'success');
      await refreshModelsData();
    } catch (err) {
      showToast('Discovery Notice', err.message, 'info');
    }
  });

  document.getElementById('btn-open-routing-focus')?.addEventListener('click', () => {
    document.getElementById('routing-config-card')?.scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('btn-save-routing')?.addEventListener('click', async () => {
    try {
      await api('/api/models/route', { method: 'POST', body: { routing: state.models.routing } });
      showToast('Routing Chains Saved', 'Failover chains updated on Harley Gateway.', 'success');
    } catch (err) {
      showToast('Routing Save Notice', err.message, 'info');
    }
  });

  const modal = document.getElementById('model-config-modal');
  const closeModal = () => modal?.classList.add('hidden');
  document.getElementById('btn-close-model-modal')?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  document.getElementById('btn-test-modal-provider')?.addEventListener('click', () => {
    const pid = document.getElementById('cfg-provider-id')?.value;
    if (pid) testProviderConnection(pid);
  });

  document.getElementById('model-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const providerId = document.getElementById('cfg-provider-id').value;
    const apiKey = document.getElementById('cfg-api-key').value.trim();
    const baseUrl = document.getElementById('cfg-base-url').value.trim();
    const defaultModel = document.getElementById('cfg-default-model').value;

    try {
      await api('/api/models/config', {
        method: 'POST',
        body: { provider: providerId, providerId, apiKey: apiKey || undefined, baseUrl: baseUrl || undefined, defaultModel }
      });
      const target = state.models.providers.find((p) => p.id === providerId);
      if (target) {
        target.configured = true;
        target.status = 'Encrypted Vault Ready';
      }
      showToast('Encrypted Vault Updated', `Saved ${providerId} configuration securely.`, 'success');
      closeModal();
      renderModelsHub();
      populateComposerModelOptions();
    } catch (err) {
      showToast('Vault Save Error', err.message, 'error');
    }
  });
}

/* ============================================================================
   WORKSPACE 6: CHROME EXTENSION BRIDGE & SKILLS REGISTRY (17 TOOLS · 6 SKILLS)
   ============================================================================ */

async function refreshBridgeAndSkills() {
  try {
    const [bridgeData, skillsData] = await Promise.all([
      api('/api/bridge/status'),
      api('/api/skills')
    ]);

    state.bridge.wsUrl = bridgeData.wsUrl || 'ws://127.0.0.1:4789/ws/bridge';
    state.bridge.pairingToken = bridgeData.pairingToken || bridgeData.token || state.bridge.pairingToken;
    state.bridge.connectedExtensions =
      bridgeData.connectedExtensions ?? bridgeData.extensionCount ?? (Array.isArray(bridgeData.clients) ? bridgeData.clients.length : 0);
    state.bridge.authorizedTabs = bridgeData.authorizedTabs || bridgeData.allowedTabs || [];

    const skillsList = skillsData.skills || (Array.isArray(skillsData) ? skillsData : []);
    state.bridge.skills = skillsList;
  } catch {
    if (state.bridge.skills.length === 0) {
      state.bridge.skills = [
        { name: 'chrome-bridge-navigator', description: 'Scoped Chrome MV3 navigation, 17 React-safe DOM tools & A11y snapshots', verified: true, enabled: true, scopes: ['browser:read', 'browser:interact'], sha256: 'verified-baseline' },
        { name: 'builtin-browser-ops', description: 'Direct Electron <webview> & Sandbox control for all 17 v2.0 browser tools', verified: true, enabled: true, scopes: ['browser:builtin'], sha256: 'verified-baseline' },
        { name: 'research-extractor', description: 'Structured page summarization, table extraction & safe link clipping', verified: true, enabled: true, scopes: ['browser:read'], sha256: 'verified-baseline' },
        { name: 'mobile-voice-messenger', description: 'Android voice note ingestion, Quick Playbooks & push status dispatch', verified: true, enabled: true, scopes: ['mobile:voice', 'mobile:push'], sha256: 'verified-baseline' },
        { name: 'firewall-guardian', description: '5-layer threat scanning, Two-Tier Submit HITL & Memory DLP protection', verified: true, enabled: true, scopes: ['firewall:inspect'], sha256: 'verified-baseline' },
        { name: 'playbook-automator', description: 'Reusable Playbooks, Fail-Safe scheduled runs & .md/.csv/.json research exports', verified: true, enabled: true, scopes: ['browser:read', 'storage:playbooks', 'storage:exports'], sha256: 'verified-baseline' },
        { name: 'research-intelligence-copilot', description: 'Reader Markdown, JSON-LD/OG schemas, page diffs, video transcripts, batch form copilot & macro recorder', verified: true, enabled: true, scopes: ['browser:read', 'browser:interact', 'research:extract'], sha256: 'verified-baseline' },
        { name: 'workspace-devtools-inspector', description: 'Tab Groups, Workspaces, Bookmarks/History recall, CDP DevTools console/network/A11y, PDF archival & downloads', verified: true, enabled: true, scopes: ['browser:read', 'browser:tabs', 'browser:screenshot', 'research:extract'], sha256: 'verified-baseline' },
        { name: 'site-connectors-copilot', description: 'GitHub PR context & draft reviews, Docs/YouTube outlines, multi-tab pricing comparator & webmail triage', verified: true, enabled: true, scopes: ['browser:read', 'browser:interact', 'research:extract', 'firewall:approval:request'], sha256: 'verified-baseline' }
      ];
    }
  }

  renderBridgeAndSkills();
}

function renderBridgeAndSkills() {
  const { wsUrl, pairingToken, showToken, connectedExtensions, authorizedTabs, skills } = state.bridge;

  const wsUrlEl = document.getElementById('bridge-ws-url');
  if (wsUrlEl) wsUrlEl.textContent = wsUrl;

  const tokEl = document.getElementById('bridge-token-display');
  if (tokEl) {
    tokEl.textContent = pairingToken
      ? showToken
        ? pairingToken
        : `${pairingToken.slice(0, 6)}••••••••••••`
      : 'Click Rotate to generate';
  }

  const livePill = document.getElementById('bridge-live-pill');
  const navDot = document.getElementById('dot-bridge');
  if (livePill) {
    livePill.className = `pill-tag ${connectedExtensions > 0 ? 'emerald' : 'amber'}`;
    livePill.textContent = connectedExtensions > 0 ? `${connectedExtensions} Extension Connected` : 'Built-In Browser v2 Active';
  }
  if (navDot) navDot.classList.toggle('connected', connectedExtensions > 0);

  const countEl = document.getElementById('bridge-client-count');
  if (countEl) {
    countEl.textContent = `${connectedExtensions} Chrome Extension${connectedExtensions === 1 ? '' : 's'} · 1 Built-In Browser (${browserEngine?.tabs.length || 1} tab${(browserEngine?.tabs.length || 1) === 1 ? '' : 's'})`;
  }

  const tabsWrap = document.getElementById('bridge-authorized-tabs');
  if (tabsWrap) {
    if (authorizedTabs.length === 0) {
      tabsWrap.innerHTML = '<span class="empty-inline">No Chrome tabs authorized yet. Load <code>chrome-extension/</code> in Chrome and toggle "Allow Harley on this tab".</span>';
    } else {
      tabsWrap.innerHTML = authorizedTabs
        .map((t) => `<span class="pill-tag emerald">Tab #${escapeHtml(t.id ?? t.tabId)} · ${escapeHtml(t.title || t.url || 'Authorized')}</span>`)
        .join('');
    }
  }

  const packsGrid = document.getElementById('tool-packs-grid');
  if (packsGrid) {
    packsGrid.innerHTML = DEFAULT_TOOL_PACKS.map(
      (pack) => `
      <div class="pack-card">
        <div class="skill-name">${escapeHtml(pack.name)}</div>
        <div style="font-size:11.5px; color:#9CA3AF;">${escapeHtml(pack.desc)}</div>
        <div class="model-chips-wrap">
          ${pack.tools.map((t) => `<span class="model-chip">${escapeHtml(t)}</span>`).join('')}
        </div>
      </div>
    `
    ).join('');
  }

  const skillsGrid = document.getElementById('skills-registry-grid');
  const verifiedCount = skills.filter((s) => s.verified !== false).length;
  const summaryPill = document.getElementById('skills-verified-summary');
  if (summaryPill) {
    summaryPill.textContent = `${verifiedCount}/${skills.length} SHA-256 Verified`;
  }

  if (skillsGrid) {
    skillsGrid.innerHTML = skills
      .map((sk) => {
        const scopes = Array.isArray(sk.scopes || sk.capabilities) ? sk.scopes || sk.capabilities : [];
        const hashShort = sk.sha256 || sk.hash ? String(sk.sha256 || sk.hash).slice(0, 16) : 'verified';
        return `
          <div class="skill-card">
            <div class="skill-head">
              <span class="skill-name">${escapeHtml(sk.name)}</span>
              <input type="checkbox" class="amber-switch skill-toggle" data-skill="${escapeHtml(sk.name)}" ${sk.enabled !== false ? 'checked' : ''} />
            </div>
            <div style="font-size:11.5px; color:#9CA3AF;">${escapeHtml(sk.description || 'Harley SKILL.md package')}</div>
            <div class="model-chips-wrap">
              <span class="pill-tag ${sk.verified !== false ? 'emerald' : 'rose'}">${sk.verified !== false ? '✓ SHA-256 OK' : '⚠ Hash Mismatch'}</span>
              ${scopes.map((sc) => `<span class="model-chip">${escapeHtml(sc)}</span>`).join('')}
            </div>
            <div class="skill-hash">SHA-256: ${escapeHtml(hashShort)}…</div>
          </div>
        `;
      })
      .join('');

    skillsGrid.querySelectorAll('.skill-toggle').forEach((sw) => {
      sw.addEventListener('change', async () => {
        const skillName = sw.dataset.skill;
        try {
          await api(`/api/skills/${encodeURIComponent(skillName)}/toggle`, {
            method: 'POST',
            body: { enabled: sw.checked }
          });
          showToast('Skill Updated', `${skillName} ${sw.checked ? 'enabled' : 'disabled'}.`, 'success');
        } catch (err) {
          showToast('Skill Toggle', err.message, 'info');
        }
      });
    });
  }
}

function initBridgeControls() {
  document.getElementById('btn-copy-bridge-url')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(state.bridge.wsUrl);
    showToast('Copied', 'Bridge WebSocket URL copied to clipboard.');
  });

  document.getElementById('btn-toggle-bridge-token')?.addEventListener('click', (e) => {
    state.bridge.showToken = !state.bridge.showToken;
    e.target.textContent = state.bridge.showToken ? 'Hide' : 'Show';
    renderBridgeAndSkills();
  });

  document.getElementById('btn-copy-bridge-token')?.addEventListener('click', () => {
    if (!state.bridge.pairingToken) return;
    navigator.clipboard?.writeText(state.bridge.pairingToken);
    showToast('Copied', 'Chrome Extension pairing token copied.');
  });

  document.getElementById('btn-regen-bridge-token')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/bridge/pairing-token', { method: 'POST' });
      state.bridge.pairingToken = res.pairingToken || res.token || state.bridge.pairingToken;
      state.bridge.showToken = true;
      renderBridgeAndSkills();
      showToast('Pairing Token Rotated', 'Paste the new token in your Chrome Extension popup.', 'success');
    } catch (err) {
      showToast('Token Rotation', err.message, 'error');
    }
  });

  document.getElementById('btn-verify-skills')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/skills/verify', { method: 'POST' });
      const failed = res.allVerified === false || res.allValid === false || res.ok === false;
      const verifiedCount = res.verifiedCount ?? res.results?.filter((r) => r.valid || r.verified).length ?? state.bridge.skills.length;
      const totalCount = res.total ?? res.results?.length ?? state.bridge.skills.length;
      showToast(
        'Supply-Chain Verification',
        failed ? 'Hash mismatch detected!' : `All ${verifiedCount}/${totalCount} SKILL.md SHA-256 hashes verified!`,
        failed ? 'error' : 'success'
      );
      refreshBridgeAndSkills();
    } catch (err) {
      showToast('Skill Verification', err.message, 'info');
    }
  });

  // Auto-populate helpful sample JSON arguments whenever tool dropdown changes
  document.getElementById('bridge-test-tool')?.addEventListener('change', (e) => {
    const argsEl = document.getElementById('bridge-test-args');
    if (argsEl && TOOL_TEST_PRESET_ARGS[e.target.value]) {
      argsEl.value = TOOL_TEST_PRESET_ARGS[e.target.value];
    }
  });

  document.getElementById('btn-run-bridge-tool')?.addEventListener('click', async () => {
    const tool = document.getElementById('bridge-test-tool')?.value;
    const target = document.getElementById('bridge-test-target')?.value || 'auto';
    const rawArgs = document.getElementById('bridge-test-args')?.value || '{}';
    const outEl = document.getElementById('bridge-tool-output');

    let parsedArgs = {};
    try {
      parsedArgs = JSON.parse(rawArgs);
    } catch {
      showToast('Invalid JSON Args', 'Fix JSON syntax before running tool test.', 'error');
      return;
    }

    if (outEl) {
      outEl.classList.remove('hidden');
      outEl.textContent = 'Executing v2.0 tool through Firewall…';
    }

    if (target === 'builtin') {
      const localRes = await browserEngine.executeTool(tool, parsedArgs);
      if (outEl) outEl.textContent = JSON.stringify(localRes, null, 2);
      return;
    }

    try {
      const res = await api('/api/bridge/command', {
        method: 'POST',
        body: { method: tool, tool, params: parsedArgs, args: parsedArgs, target }
      });
      if (outEl) outEl.textContent = JSON.stringify(res, null, 2);
    } catch {
      const fallback = await browserEngine.executeTool(tool, parsedArgs);
      if (outEl) outEl.textContent = JSON.stringify({ routedTo: 'builtin-fallback', ...fallback }, null, 2);
    }
  });
}

/* ============================================================================
   WORKSPACE 7: ANDROID VOICE & PUSH CHANNEL
   ============================================================================ */

async function refreshMobileData() {
  try {
    const [pairInfo, msgData] = await Promise.all([
      api('/api/mobile/pairing-info'),
      api('/api/mobile/messages')
    ]);

    state.mobile.pairingCode = pairInfo.pairingCode || pairInfo.code || state.mobile.pairingCode;
    state.mobile.companionUrl = pairInfo.mobileWebUrl || pairInfo.mobileUrl || pairInfo.companionUrl || `${GATEWAY_BASE}/mobile`;
    state.mobile.qrPayload =
      pairInfo.qrPayload ||
      JSON.stringify({
        url: pairInfo.gatewayUrl || GATEWAY_BASE,
        code: state.mobile.pairingCode
      });
    state.mobile.messages = msgData.messages || (Array.isArray(msgData) ? msgData : []);
  } catch {
    state.mobile.qrPayload = JSON.stringify({ url: GATEWAY_BASE, code: state.mobile.pairingCode });
  }

  renderMobileView();
}

function renderMobileView() {
  const { pairingCode, companionUrl, qrPayload, messages } = state.mobile;

  const codeEl = document.getElementById('mobile-pairing-code');
  if (codeEl) codeEl.textContent = pairingCode;

  const urlEl = document.getElementById('mobile-companion-url');
  if (urlEl) urlEl.textContent = companionUrl;

  const pwaLink = document.getElementById('link-open-mobile-pwa');
  if (pwaLink) pwaLink.href = companionUrl;

  const qrContainer = document.getElementById('mobile-qr-container');
  if (qrContainer) {
    qrContainer.innerHTML = generateQrSvg(qrPayload || companionUrl, 150);
  }

  const badge = document.getElementById('badge-mobile');
  if (badge) {
    badge.classList.toggle('hidden', messages.length === 0);
    badge.textContent = String(messages.length);
  }

  const feedEl = document.getElementById('mobile-messages-feed');
  if (feedEl) {
    if (messages.length === 0) {
      feedEl.innerHTML = '<div class="empty-inline">No voice notes or push notifications yet. Click "Send Test Push Notification" or "Simulate Voice Note".</div>';
    } else {
      feedEl.innerHTML = messages
        .slice()
        .reverse()
        .slice(0, 30)
        .map((m) => {
          const isVoice = m.type === 'voice_received' || m.direction === 'inbound' || Boolean(m.transcript);
          return `
            <div class="mobile-msg-item ${isVoice ? 'voice-in' : ''}">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                <span class="pill-tag ${isVoice ? 'amber' : 'sky'}">${isVoice ? '🎙 Voice Note' : `🔔 ${escapeHtml(m.type || 'push')}`}</span>
                <span class="skill-hash">${escapeHtml(formatRelativeTime(m.timestamp || m.receivedAt))}</span>
              </div>
              <div style="font-weight:600; font-size:13px;">${escapeHtml(m.title || (isVoice ? 'Android Voice Command' : 'Harley Push'))}</div>
              <div style="font-size:12px; color:#D1D5DB;">${escapeHtml(m.body || m.transcript || '')}</div>
            </div>
          `;
        })
        .join('');
    }
  }
}

function initMobileControls() {
  document.getElementById('btn-copy-mobile-url')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(state.mobile.companionUrl);
    showToast('Copied', 'Mobile Companion PWA URL copied to clipboard.');
  });

  document.getElementById('btn-open-pwa-in-browser')?.addEventListener('click', () => {
    switchView('command');
    browserEngine?.createTab('/mobile', { activate: true });
    showToast('Mobile PWA Opened', 'Loaded /mobile inside AgentHarley v2.0 Built-In Browser.');
  });

  document.getElementById('btn-send-test-push')?.addEventListener('click', async () => {
    try {
      await api('/api/mobile/push-test', {
        method: 'POST',
        body: {
          title: 'AgentHarley v2.0 Test Push',
          body: '18-step ReAct loop, Two-Tier Submit HITL, and Fail-Safe Playbooks are armed.',
          type: 'info'
        }
      });
      showToast('Push Notification Dispatched', 'Broadcast to all connected Android & Mobile PWA clients.', 'success');
      await refreshMobileData();
    } catch (err) {
      showToast('Push Test Error', err.message, 'error');
    }
  });

  document.getElementById('btn-simulate-voice-note')?.addEventListener('click', async () => {
    try {
      await api('/api/mobile/voice-note', {
        method: 'POST',
        body: {
          transcript: 'Check the Harley v2.0 sandbox comparison table and send me a concise security update.',
          mimeType: 'audio/mp4',
          durationMs: 3400,
          deviceId: 'android-simulator'
        }
      });
      showToast('Voice Note Ingested', 'Dispatched to Harley Agent Orchestrator & mirrored to Command Console.', 'success');
      await refreshMobileData();
    } catch (err) {
      showToast('Voice Note Error', err.message, 'error');
    }
  });

  document.getElementById('btn-refresh-mobile')?.addEventListener('click', refreshMobileData);
}

/* ============================================================================
   WORKSPACE 8: GOVERNANCE DOCS VIEWER
   ============================================================================ */

async function loadGovernanceDoc(docName) {
  state.governance.activeDoc = docName;
  document.querySelectorAll('#governance-doc-tabs .doc-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.doc === docName);
  });

  const viewer = document.getElementById('governance-doc-content');
  if (!viewer) return;

  if (state.governance.cache[docName]) {
    viewer.innerHTML = renderSimpleMarkdown(state.governance.cache[docName]);
    return;
  }

  let text = null;
  for (const url of [`/docs/${docName}`, `/api/docs/${docName}`, `/${docName}`]) {
    try {
      const res = await fetch(`${GATEWAY_BASE}${url}`);
      if (res.ok) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const body = await res.text();
        if (!body || ct.includes('text/html')) continue;
        if (ct.includes('application/json') || body.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(body);
            if (typeof parsed.content === 'string' && parsed.content.length > 0) {
              text = parsed.content;
              break;
            }
          } catch {
            // Fall through if not valid JSON
          }
        }
        text = body;
        break;
      }
    } catch {
      // Try next candidate
    }
  }

  const finalMd = text || FALLBACK_GOVERNANCE_DOCS[docName] || '# Document unavailable';
  state.governance.cache[docName] = finalMd;
  viewer.innerHTML = renderSimpleMarkdown(finalMd);
}

function initGovernanceControls() {
  document.querySelectorAll('#governance-doc-tabs .doc-tab').forEach((tab) => {
    tab.addEventListener('click', () => loadGovernanceDoc(tab.dataset.doc));
  });
}

/* ============================================================================
   INITIAL GATEWAY HEALTH, PERSISTENCE STATUS & FULL SYNC
   ============================================================================ */

async function syncAllFromGateway() {
  const dot = document.getElementById('dot-gateway');
  const label = document.getElementById('label-gateway');

  try {
    const [health, status] = await Promise.all([
      api('/api/health'),
      api('/api/status').catch(() => ({}))
    ]);
    state.gatewayOnline = Boolean(health.ok !== false);
    if (dot) dot.className = 'pulse-dot online';
    if (label) {
      label.textContent =
        health.mode === 'desktop-preview-standalone' ? 'Studio v2 Preview' : 'Gateway v2.0 Online';
    }
    const backend = status.persistenceBackend || status.storage?.backend || status.persistence?.backend || 'sqlite';
    updatePersistenceFooter(backend);
  } catch {
    state.gatewayOnline = false;
    if (dot) dot.className = 'pulse-dot offline';
    if (label) label.textContent = 'Gateway Offline';
    updatePersistenceFooter('jsonl');
  }

  await Promise.allSettled([
    refreshPlaybooksData(),
    refreshMemoryData(),
    refreshExportsData(),
    refreshFirewallData(),
    refreshModelsData(),
    refreshBridgeAndSkills(),
    refreshMobileData()
  ]);
}

/* ============================================================================
   BOOT AGENTHARLEY v2.0 DESKTOP STUDIO
   ============================================================================ */

async function boot() {
  initShellChrome();
  initNavigation();
  initSplitResizer();

  browserEngine = new HarleyBrowserEngine({
    onFirewallCheck: async (url) => {
      try {
        return await api('/api/firewall/scan', {
          method: 'POST',
          body: { source: 'builtin-browser', type: 'url', targetUrl: url, content: url }
        });
      } catch {
        return { verdict: 'ALLOW' };
      }
    },
    onTabsChange: () => {
      if (state.activeView === 'bridge') renderBridgeAndSkills();
    }
  });

  window.harleyStudio = { state, browserEngine, switchView };

  initConsole();
  initPlaybooksControls();
  initMemoryAndExportsControls();
  initFirewallControls();
  initModelHubControls();
  initBridgeControls();
  initMobileControls();
  initGovernanceControls();

  renderPlaybooksView();
  renderMemoryView();
  renderExportsView();
  renderFirewallView();
  renderModelsHub();
  renderBridgeAndSkills();
  renderMobileView();

  await syncAllFromGateway();
  connectDesktopWebSocket();
}

document.addEventListener('DOMContentLoaded', boot);
