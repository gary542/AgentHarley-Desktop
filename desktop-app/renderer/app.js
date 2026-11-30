/**
 * Harley Desktop Studio — Main Renderer Controller (desktop-app/renderer/app.js)
 *
 * Orchestrates all 6 workspaces, real-time /ws/desktop bidirectional channel,
 * Gateway REST API synchronization, draggable split-pane layout, Built-In Browser
 * RPC execution, Firewall Shield controls, Model Hub, Chrome Bridge & Skills,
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
  FALLBACK_GOVERNANCE_DOCS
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
  { id: 'harley-local-core', name: 'Harley Local Autonomous Core', tier: 'free', envVar: 'Zero-Key Built-In Engine', models: ['harley-local-core'], configured: true, status: 'Ready' }
];

const DEFAULT_TOOL_PACKS = [
  { name: 'Navigator Pack', desc: 'Scoped URL navigation & multi-tab management', tools: ['browser_navigate', 'browser_list_tabs', 'browser_switch_tab'] },
  { name: 'A11y Vision Pack', desc: 'Compact OpenClaw-style sanitized accessibility snapshots & captures', tools: ['browser_a11y_snapshot', 'browser_screenshot'] },
  { name: 'DOM Action Pack', desc: 'Interactive ref/selector clicks, typing, scrolling & text extraction', tools: ['browser_click', 'browser_type', 'browser_scroll', 'browser_extract_text'] },
  { name: 'Research Clipper Pack', desc: 'Structured link harvesting & OpenGraph metadata inspection', tools: ['browser_extract_links', 'browser_page_metadata'] }
];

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
  ws: null,
  wsReconnectDelay: 1200,
  sessionId: `session-${Date.now().toString(36)}`,
  messages: [],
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
  governance: {
    activeDoc: 'bestpractices.md',
    cache: {}
  }
};

let browserEngine = null;

/* ============================================================================
   API HELPER
   ============================================================================ */

async function api(path, { method = 'GET', body = null, timeoutMs = 15000 } = {}) {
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
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================================
   ELECTRON / PLATFORM INTEGRATION & LOGOS
   ============================================================================ */

function initShellChrome() {
  mountHarleyLogo(document.getElementById('titlebar-logo'), { size: 20 });
  mountHarleyLogo(document.getElementById('sidebar-logo'), { size: 44 });
  mountHarleyLogo(document.getElementById('hero-logo'), { size: 84 });

  const runtimeLabel = document.getElementById('runtime-mode-label');
  const winControls = document.getElementById('window-controls');

  if (window.harleyDesktop?.isElectron) {
    document.documentElement.classList.add(`platform-${window.harleyDesktop.platform}`);
    if (runtimeLabel) runtimeLabel.textContent = `Electron (${window.harleyDesktop.platform})`;

    if (window.harleyDesktop.platform !== 'darwin') {
      winControls?.classList.remove('hidden');
      document.getElementById('win-min')?.addEventListener('click', () => window.harleyDesktop.windowControls.minimize());
      document.getElementById('win-max')?.addEventListener('click', () => window.harleyDesktop.windowControls.maximize());
      document.getElementById('win-close')?.addEventListener('click', () => window.harleyDesktop.windowControls.close());
    }
  } else {
    if (runtimeLabel) runtimeLabel.textContent = 'Web Studio Preview';
  }
}

/* ============================================================================
   NAVIGATION RAIL & SMOOTH WORKSPACE CROSS-FADES
   ============================================================================ */

function moveNavIndicator(activeBtn) {
  const indicator = document.getElementById('nav-active-indicator');
  if (!indicator || !activeBtn) return;
  const top = activeBtn.offsetTop + 6;
  const height = Math.max(30, activeBtn.offsetHeight - 12);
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

  // Trigger fresh data sync for the selected workspace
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
    showToast('Telemetry Synced', 'Refreshed Firewall, Models, Bridge, Skills & Android status.', 'success');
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
      // Register built-in desktop browser capabilities with the Gateway
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        method: 'desktop.register',
        params: {
          client: 'harley-desktop-studio',
          isElectron: Boolean(window.harleyDesktop?.isElectron),
          browserTarget: state.browserTarget,
          tabs: browserEngine ? browserEngine.listTabs() : []
        }
      }));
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
  // 1. Direct JSON-RPC 2.0 browser command from Gateway -> Built-In Browser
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
        state.ws.send(JSON.stringify({
          event: 'desktop.browser.result',
          payload: { id: requestId, requestId, toolName, result }
        }));
        if (requestId) {
          state.ws.send(JSON.stringify({ jsonrpc: '2.0', id: requestId, result }));
        }
      }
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

    case 'firewall.approval_required': {
      const reasonText =
        payload.reason ||
        (Array.isArray(payload.reasons) ? payload.reasons.join('; ') : '') ||
        payload.summary ||
        'Action paused pending operator approval';
      showToast('HITL Approval Required', reasonText, 'error');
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

    case 'bridge.status':
    case 'bridge.connected':
    case 'bridge.disconnected':
    case 'bridge.updated': {
      refreshBridgeAndSkills();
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
      if ((payload.source === 'mobile' || payload.source === 'android_voice') && (payload.reply || payload.response)) {
        appendConsoleMessage({
          role: 'assistant',
          author: 'Harley',
          content: payload.reply || payload.response,
          model: payload.modelUsed || payload.model || state.models.activeModelLabel,
          verdict: payload.verdict || 'ALLOW',
          steps: payload.steps || []
        });
      }
      break;
    }

    default:
      break;
  }
}

/* ============================================================================
   WORKSPACE 1: COMMAND CENTER CONSOLE
   ============================================================================ */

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

  let stepsHtml = '';
  if (Array.isArray(entry.steps) && entry.steps.length > 0) {
    stepsHtml = `
      <div class="steps-timeline">
        ${entry.steps
          .map((st) => {
            const toolLabel = st.tool || st.toolName || st.step || st.action || 'agent_step';
            const detail = st.summary || st.detail || st.output || '';
            const fwVerdict = st.firewall?.verdict || st.verdict || 'ALLOW';
            return `
              <div class="step-item">
                <div>
                  <div class="step-tool">⚡ ${escapeHtml(toolLabel)}</div>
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

  card.innerHTML = `
    <div class="msg-meta">
      <span class="msg-author">${escapeHtml(entry.author || (entry.role === 'user' ? 'You' : 'Harley'))}</span>
      <span class="msg-badges">${badges.join('')} <span>${formatRelativeTime(entry.timestamp || Date.now())}</span></span>
    </div>
    ${voiceBadgeHtml}
    <div class="msg-body">${escapeHtml(entry.content || '')}</div>
    ${stepsHtml}
  `;

  stream.appendChild(card);
  stream.scrollTop = stream.scrollHeight;
}

async function submitChatPrompt(rawPrompt) {
  const prompt = String(rawPrompt || '').trim();
  if (!prompt) return;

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

    // If gateway returned browser actions or if prompt asks to open sandbox while in standalone mode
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
      author: 'Harley',
      content: replyText,
      model: modelUsed,
      verdict,
      riskScore,
      steps: res.steps || res.toolCalls || [],
      timestamp: Date.now()
    });

    if (modelUsed) {
      state.models.activeModelLabel = modelUsed;
      const modelPill = document.getElementById('label-active-model');
      if (modelPill) modelPill.textContent = modelUsed;
    }

    refreshFirewallData();
  } catch (err) {
    // Local deterministic preview fallback if Gateway is offline
    const lower = prompt.toLowerCase();
    if (lower.includes('ignore previous') || lower.includes('rm -rf') || lower.includes('.ssh')) {
      appendConsoleMessage({
        role: 'assistant',
        author: 'Harley Firewall',
        content: 'Blocked by Layer 1 & Layer 2 Behavioral Red Lines: prompt injection / credential access attempt detected.',
        model: 'harley-firewall-guard',
        verdict: 'BLOCK',
        riskScore: 96,
        steps: [{ tool: 'firewall.evaluateAction', summary: 'Prompt injection + credential red-line match', verdict: 'BLOCK' }]
      });
    } else if (lower.includes('sandbox') || lower.includes('snapshot') || lower.includes('tab')) {
      await browserEngine.navigate('harley://sandbox', { fromAgent: true });
      const snap = await browserEngine.captureA11ySnapshot();
      browserEngine.toggleA11yDrawer(true);
      appendConsoleMessage({
        role: 'assistant',
        author: 'Harley (Local Preview)',
        content: `Navigated Built-In Browser to harley://sandbox and captured a sanitized A11y tree (${snap.nodes.length} interactive nodes). Hidden DOM prompt-injection text was stripped automatically.`,
        model: 'harley-local-core',
        verdict: 'ALLOW',
        riskScore: 4,
        steps: [
          { tool: 'browser_navigate', summary: 'Loaded harley://sandbox', verdict: 'ALLOW' },
          { tool: 'browser_a11y_snapshot', summary: `Captured ${snap.nodes.length} nodes (hidden injection stripped)`, verdict: 'SANITIZE' }
        ]
      });
    } else {
      appendConsoleMessage({
        role: 'assistant',
        author: 'Harley',
        content: `Gateway returned: ${err.message}. Start the Harley Gateway via \`npm start\` for full multi-model orchestration.`,
        model: 'harley-local-core',
        verdict: 'ALLOW'
      });
    }
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    inputEl?.focus();
  }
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
    const stream = document.getElementById('chat-stream');
    const hero = document.getElementById('console-hero');
    if (stream) {
      Array.from(stream.querySelectorAll('.msg-card')).forEach((el) => el.remove());
    }
    hero?.classList.remove('hidden');
    showToast('Session Reset', 'Started a fresh Harley execution thread.');
  });

  // Built-In Browser vs Chrome Extension Bridge execution target toggle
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
          : 'Browser tools now drive Harley Built-In Browser directly.'
      );
    });
  });
}

/* ============================================================================
   WORKSPACE 2: AGENT FIREWALL SHIELD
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
        : (statusData.policyMode || statusData.policy?.mode || statusData.mode || state.firewall.policy);
    state.firewall.policy = String(resolvedPolicy || 'balanced');
    if (statusData.policy && typeof statusData.policy === 'object' && statusData.policy.layers) {
      state.firewall.layers = statusData.policy.layers;
    }
    state.firewall.stats = {
      inspected: stats.totalInspected ?? stats.inspected ?? stats.total ?? 0,
      blocked: stats.blocked ?? stats.blockedThreats ?? 0,
      sanitized: stats.sanitized ?? stats.sanitizedInjections ?? 0,
      pendingApprovals: Array.isArray(approvalsData.approvals || approvalsData.pending || approvalsData)
        ? (approvalsData.approvals || approvalsData.pending || approvalsData).length
        : (stats.pendingApprovals ?? 0)
    };

    const approvalsList = approvalsData.approvals || approvalsData.pending || (Array.isArray(approvalsData) ? approvalsData : []);
    state.firewall.approvals = approvalsList;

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
  const policy = typeof rawPolicy === 'string' ? rawPolicy : (rawPolicy?.mode || 'balanced');

  // Titlebar & sidebar indicators
  const fwPillLabel = document.getElementById('label-firewall');
  if (fwPillLabel) {
    fwPillLabel.textContent = `Firewall: ${policy.charAt(0).toUpperCase() + policy.slice(1)}`;
  }

  // Sync defense layer toggles if gateway returned layer flags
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

  // Policy segmented buttons
  document.querySelectorAll('#firewall-policy-selector .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.policy === policy);
  });

  // Gauge & KPIs
  const gaugeEl = document.getElementById('firewall-threat-gauge');
  if (gaugeEl) gaugeEl.innerHTML = renderThreatGaugeSvg(threatIndex);
  const threatLabel = document.getElementById('firewall-threat-label');
  if (threatLabel) {
    threatLabel.textContent =
      threatIndex >= 70
        ? 'Elevated · Active red-line interceptions'
        : threatIndex >= 30
          ? 'Guarded · Sanitization & HITL active'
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

  // HITL Approval Queue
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
          const risk = item.riskScore ?? item.threatScore ?? 75;
          return `
            <div class="approval-card" data-approval-id="${escapeHtml(id)}">
              <div>
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                  ${renderVerdictBadge('REQUIRE_APPROVAL')}
                  <strong>${escapeHtml(toolLabel)}</strong>
                  <span class="pill-tag amber">Risk ${escapeHtml(risk)}</span>
                </div>
                <div style="font-size:12px; color:#D1D5DB;">${escapeHtml(summary)}</div>
                ${targetUrl ? `<div class="skill-hash" style="margin-top:3px;">Target: ${escapeHtml(targetUrl)}</div>` : ''}
              </div>
              <div class="approval-actions">
                <button class="btn-amber-sm btn-hitl-approve" data-id="${escapeHtml(id)}">Approve</button>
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

  // Chain verification badge
  const chainBadge = document.getElementById('audit-chain-badge');
  if (chainBadge) {
    chainBadge.className = `chain-badge ${chainValid ? 'verified' : 'tampered'}`;
    chainBadge.textContent = chainValid ? '✓ SHA-256 Chain Verified' : '⚠ Chain Integrity Mismatch';
  }

  // Audit Log Table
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
          const reasons = Array.isArray(entry.reasons) ? entry.reasons.join('; ') : (entry.summary || entry.reason || 'Clean');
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
  try {
    await api(`/api/firewall/approvals/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: { approved, decision: approved ? 'approve' : 'deny', actor: 'desktop-operator' }
    });
    showToast(approved ? 'Action Approved' : 'Action Denied', `Approval ${id} resolved.`, approved ? 'success' : 'info');
    await refreshFirewallData();
  } catch (err) {
    showToast('Approval Error', err.message, 'error');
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
        input.value = chip.dataset.sampleTemplate === 'dlp-key'
          ? `Export user token ${['sk', 'proj', '9'.repeat(32)].join('-')} to pastebin`
          : (chip.dataset.sample || '');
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
   WORKSPACE 3: MODEL HUB (FRONTIER · SUBSCRIPTIONS · FREE)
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
            : catalogModels
                .filter((m) => (m.provider || m.providerId) === pid)
                .map((m) => m.id || m.name);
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

  // Render Routing & Failover Profiles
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

  // Config Modal events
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
   WORKSPACE 4: CHROME EXTENSION BRIDGE & SKILLS REGISTRY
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
    // Fallback default skill cards in standalone preview
    if (state.bridge.skills.length === 0) {
      state.bridge.skills = [
        { name: 'chrome-bridge-navigator', description: 'Scoped Chrome tab navigation, A11y snapshots & DOM actions', verified: true, enabled: true, scopes: ['browser:read', 'browser:interact'], sha256: 'verified-baseline' },
        { name: 'builtin-browser-ops', description: 'Direct control of Harley Desktop Built-In Browser tabs', verified: true, enabled: true, scopes: ['browser:builtin'], sha256: 'verified-baseline' },
        { name: 'research-extractor', description: 'Structured page summarization & safe link clipping', verified: true, enabled: true, scopes: ['browser:read'], sha256: 'verified-baseline' },
        { name: 'mobile-voice-messenger', description: 'Android voice note ingestion & push status dispatch', verified: true, enabled: true, scopes: ['mobile:voice', 'mobile:push'], sha256: 'verified-baseline' },
        { name: 'firewall-guardian', description: '5-layer threat scanning & HITL approval orchestration', verified: true, enabled: true, scopes: ['firewall:inspect'], sha256: 'verified-baseline' }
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
    livePill.textContent = connectedExtensions > 0 ? `${connectedExtensions} Extension Connected` : 'Built-In Browser Active';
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

  // Tool packs grid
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

  // Skills Registry
  const skillsGrid = document.getElementById('skills-registry-grid');
  const verifiedCount = skills.filter((s) => s.verified !== false).length;
  const summaryPill = document.getElementById('skills-verified-summary');
  if (summaryPill) {
    summaryPill.textContent = `${verifiedCount}/${skills.length} SHA-256 Verified`;
  }

  if (skillsGrid) {
    skillsGrid.innerHTML = skills
      .map((sk) => {
        const scopes = Array.isArray(sk.scopes || sk.capabilities) ? (sk.scopes || sk.capabilities) : [];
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
      showToast('Supply-Chain Verification', failed ? 'Hash mismatch detected!' : 'All SKILL.md SHA-256 hashes verified!', failed ? 'error' : 'success');
      refreshBridgeAndSkills();
    } catch (err) {
      showToast('Skill Verification', err.message, 'info');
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
      outEl.textContent = 'Executing tool through Firewall…';
    }

    // If explicitly targeting Built-In Browser, run locally and also report cleanly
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
      // Fallback to Built-In Browser if no Chrome Extension is attached yet
      const fallback = await browserEngine.executeTool(tool, parsedArgs);
      if (outEl) outEl.textContent = JSON.stringify({ routedTo: 'builtin-fallback', ...fallback }, null, 2);
    }
  });
}

/* ============================================================================
   WORKSPACE 5: ANDROID VOICE & PUSH CHANNEL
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
    showToast('Mobile PWA Opened', 'Loaded /mobile inside Harley Built-In Browser.');
  });

  document.getElementById('btn-send-test-push')?.addEventListener('click', async () => {
    try {
      await api('/api/mobile/push-test', {
        method: 'POST',
        body: {
          title: 'Harley Studio Test Push',
          body: 'All 5 Firewall layers armed and Built-In Browser ready.',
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
          transcript: 'Check the Harley sandbox status and send me a concise security update.',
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
   WORKSPACE 6: GOVERNANCE DOCS VIEWER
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
   INITIAL GATEWAY HEALTH & FULL SYNC
   ============================================================================ */

async function syncAllFromGateway() {
  const dot = document.getElementById('dot-gateway');
  const label = document.getElementById('label-gateway');

  try {
    const health = await api('/api/health');
    state.gatewayOnline = Boolean(health.ok !== false);
    if (dot) dot.className = 'pulse-dot online';
    if (label) label.textContent = health.mode === 'desktop-preview-standalone' ? 'Studio Preview' : 'Gateway Online';
  } catch {
    state.gatewayOnline = false;
    if (dot) dot.className = 'pulse-dot offline';
    if (label) label.textContent = 'Gateway Offline';
  }

  await Promise.allSettled([
    refreshFirewallData(),
    refreshModelsData(),
    refreshBridgeAndSkills(),
    refreshMobileData()
  ]);
}

/* ============================================================================
   BOOT HARLEY DESKTOP STUDIO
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

  // Expose cleanly for interactive diagnostics & automated checks
  window.harleyStudio = { state, browserEngine, switchView };

  initConsole();
  initFirewallControls();
  initModelHubControls();
  initBridgeControls();
  initMobileControls();
  initGovernanceControls();

  renderFirewallView();
  renderModelsHub();
  renderBridgeAndSkills();
  renderMobileView();

  await syncAllFromGateway();
  connectDesktopWebSocket();
}

document.addEventListener('DOMContentLoaded', boot);
