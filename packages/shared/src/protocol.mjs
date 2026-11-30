import crypto from 'node:crypto';

export const HARLEY_VERSION = '1.0.0';
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 4789;
export const JSONRPC_VERSION = '2.0';
export const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024; // 16 MiB

export const WS_PATHS = Object.freeze({
  BRIDGE: '/ws/bridge',
  DESKTOP: '/ws/desktop',
  MOBILE: '/ws/mobile',
});

export const FIREWALL_VERDICTS = Object.freeze({
  ALLOW: 'ALLOW',
  SANITIZE: 'SANITIZE',
  REQUIRE_APPROVAL: 'REQUIRE_APPROVAL',
  BLOCK: 'BLOCK',
});

export const FIREWALL_POLICIES = Object.freeze({
  STRICT: 'strict',
  BALANCED: 'balanced',
  AUDIT_ONLY: 'audit-only',
});

export const BRIDGE_METHODS = Object.freeze({
  BRIDGE_REGISTER: 'bridge.register',
  BRIDGE_HEARTBEAT: 'bridge.heartbeat',
  BRIDGE_PAUSE: 'bridge.pause',
  BRIDGE_TAB_SCOPE_UPDATE: 'bridge.tab_scope_update',

  BROWSER_A11Y_SNAPSHOT: 'browser_a11y_snapshot',
  BROWSER_NAVIGATE: 'browser_navigate',
  BROWSER_CLICK: 'browser_click',
  BROWSER_TYPE: 'browser_type',
  BROWSER_SCROLL: 'browser_scroll',
  BROWSER_EXTRACT_TEXT: 'browser_extract_text',
  BROWSER_EXTRACT_LINKS: 'browser_extract_links',
  BROWSER_PAGE_METADATA: 'browser_page_metadata',
  BROWSER_SCREENSHOT: 'browser_screenshot',
  BROWSER_LIST_TABS: 'browser_list_tabs',
  BROWSER_SWITCH_TAB: 'browser_switch_tab',
  BROWSER_EVAL_SAFE: 'browser_eval_safe',
});

export const BROWSER_TOOL_NAMES = Object.freeze([
  BRIDGE_METHODS.BROWSER_A11Y_SNAPSHOT,
  BRIDGE_METHODS.BROWSER_NAVIGATE,
  BRIDGE_METHODS.BROWSER_CLICK,
  BRIDGE_METHODS.BROWSER_TYPE,
  BRIDGE_METHODS.BROWSER_SCROLL,
  BRIDGE_METHODS.BROWSER_EXTRACT_TEXT,
  BRIDGE_METHODS.BROWSER_EXTRACT_LINKS,
  BRIDGE_METHODS.BROWSER_PAGE_METADATA,
  BRIDGE_METHODS.BROWSER_SCREENSHOT,
  BRIDGE_METHODS.BROWSER_LIST_TABS,
  BRIDGE_METHODS.BROWSER_SWITCH_TAB,
  BRIDGE_METHODS.BROWSER_EVAL_SAFE,
]);

export const BROWSER_TOOL_SCHEMAS = Object.freeze({
  [BRIDGE_METHODS.BROWSER_A11Y_SNAPSHOT]: {
    description: 'Capture a compact, sanitized accessibility (a11y) tree snapshot of an authorized tab.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID (defaults to active allowed tab).' },
      maxNodes: { type: 'number', description: 'Maximum a11y nodes to return (default 250).' },
      includeText: { type: 'boolean', description: 'Include truncated visible text content.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_NAVIGATE]: {
    description: 'Navigate an authorized browser tab to an http/https URL.',
    required: ['url'],
    properties: {
      url: { type: 'string', description: 'Destination http(s) URL.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      waitUntil: { type: 'string', description: 'Load state hint: load | domcontentloaded.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_CLICK]: {
    description: 'Click an interactive element by a11y ref (e.g. e12) or CSS selector.',
    required: [],
    properties: {
      ref: { type: 'string', description: 'Accessibility ref handle from browser_a11y_snapshot.' },
      selector: { type: 'string', description: 'Fallback CSS selector.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_TYPE]: {
    description: 'Type text into an input or editable element.',
    required: ['text'],
    properties: {
      text: { type: 'string', description: 'Text to type.' },
      ref: { type: 'string', description: 'Accessibility ref handle.' },
      selector: { type: 'string', description: 'Fallback CSS selector.' },
      clearFirst: { type: 'boolean', description: 'Clear existing value before typing.' },
      submit: { type: 'boolean', description: 'Press Enter after typing.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SCROLL]: {
    description: 'Scroll the active viewport smoothly by pixel delta or direction.',
    required: [],
    properties: {
      direction: { type: 'string', description: 'up | down | top | bottom' },
      amount: { type: 'number', description: 'Pixel distance (default 500).' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_TEXT]: {
    description: 'Extract clean visible text from the page or a specific element.',
    required: [],
    properties: {
      selector: { type: 'string', description: 'Optional CSS selector to scope extraction.' },
      maxLength: { type: 'number', description: 'Maximum character count (default 12000).' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_LINKS]: {
    description: 'Extract visible hyperlinks with labels and hrefs from the current page.',
    required: [],
    properties: {
      maxLinks: { type: 'number', description: 'Maximum links to return (default 100).' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_PAGE_METADATA]: {
    description: 'Extract title, canonical URL, description, and OpenGraph metadata.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SCREENSHOT]: {
    description: 'Capture a PNG/JPEG viewport screenshot of an authorized tab.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      format: { type: 'string', description: 'png | jpeg' },
      quality: { type: 'number', description: 'JPEG quality 1-100.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_LIST_TABS]: {
    description: 'List currently open tabs and whether each tab is authorized for Harley.',
    required: [],
    properties: {
      onlyAllowed: { type: 'boolean', description: 'Return only user-authorized tabs.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SWITCH_TAB]: {
    description: 'Activate a specific authorized tab by tabId.',
    required: ['tabId'],
    properties: {
      tabId: { type: 'number', description: 'Target tab ID to activate.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EVAL_SAFE]: {
    description: 'Run a strictly read-only, firewall-vetted DOM query expression (no mutation/network).',
    required: ['expression'],
    properties: {
      expression: { type: 'string', description: 'Read-only inspection expression.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
});

export const DESKTOP_EVENTS = Object.freeze({
  CONNECTED: 'desktop.connected',
  AGENT_STEP: 'agent.step',
  AGENT_MESSAGE: 'agent.message',
  AGENT_COMPLETE: 'agent.complete',
  AGENT_ERROR: 'agent.error',
  BROWSER_COMMAND: 'desktop.browser.command',
  BROWSER_RESULT: 'desktop.browser.result',
  BRIDGE_STATUS: 'bridge.status',
  FIREWALL_EVENT: 'firewall.event',
  APPROVAL_REQUIRED: 'firewall.approval_required',
  APPROVAL_RESOLVED: 'firewall.approval_resolved',
  MOBILE_VOICE_RECEIVED: 'mobile.voice_received',
  MOBILE_PUSH_SENT: 'mobile.push_sent',
  MODEL_STATUS: 'models.status',
  SKILL_UPDATED: 'skills.updated',
});

export const MOBILE_PUSH_TYPES = Object.freeze({
  TASK_STARTED: 'task_started',
  TASK_PROGRESS: 'task_progress',
  APPROVAL_REQUIRED: 'approval_required',
  TASK_COMPLETED: 'task_completed',
  FIREWALL_ALERT: 'firewall_alert',
  VOICE_RECEIVED: 'voice_received',
  INFO: 'info',
});

export const RPC_ERRORS = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  FIREWALL_BLOCKED: -32001,
  APPROVAL_REQUIRED: -32002,
  UNAUTHORIZED: -32003,
  TAB_NOT_ALLOWED: -32004,
  BRIDGE_PAUSED: -32005,
  TIMEOUT: -32006,
});

export function isValidFirewallVerdict(verdict) {
  return Object.values(FIREWALL_VERDICTS).includes(verdict);
}

export function createRpcRequest(method, params = {}, id = crypto.randomUUID()) {
  if (typeof method !== 'string' || method.trim().length === 0) {
    throw new TypeError('JSON-RPC method must be a non-empty string');
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    id,
    method,
    params: params && typeof params === 'object' ? params : {},
  };
}

export function createRpcNotification(method, params = {}) {
  if (typeof method !== 'string' || method.trim().length === 0) {
    throw new TypeError('JSON-RPC method must be a non-empty string');
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    method,
    params: params && typeof params === 'object' ? params : {},
  };
}

export function createRpcResponse(id, result) {
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    result: result === undefined ? null : result,
  };
}

export function createRpcError(id, code, message, data) {
  const errObj = {
    code: typeof code === 'number' ? code : RPC_ERRORS.INTERNAL_ERROR,
    message: String(message || 'Internal error'),
  };
  if (data !== undefined) {
    errObj.data = data;
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    error: errObj,
  };
}

/**
 * Validate a JSON-RPC 2.0 message object.
 */
export function validateRpcMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { valid: false, type: null, error: 'Message must be a JSON object' };
  }
  if (msg.jsonrpc !== JSONRPC_VERSION) {
    return { valid: false, type: null, error: 'Invalid jsonrpc version (expected "2.0")' };
  }

  const hasMethod = typeof msg.method === 'string' && msg.method.length > 0;
  const hasId = msg.id !== undefined;
  const hasResult = Object.prototype.hasOwnProperty.call(msg, 'result');
  const hasError = Object.prototype.hasOwnProperty.call(msg, 'error');

  if (hasMethod) {
    if (msg.params !== undefined && (typeof msg.params !== 'object' || msg.params === null)) {
      return { valid: false, type: null, error: 'JSON-RPC params must be an object or array' };
    }
    return { valid: true, type: hasId ? 'request' : 'notification' };
  }

  if (hasResult && hasError) {
    return { valid: false, type: null, error: 'Response cannot contain both result and error' };
  }

  if (hasResult && hasId) {
    return { valid: true, type: 'response' };
  }

  if (hasError && hasId) {
    if (!msg.error || typeof msg.error.code !== 'number' || typeof msg.error.message !== 'string') {
      return { valid: false, type: null, error: 'Invalid JSON-RPC error object' };
    }
    return { valid: true, type: 'error' };
  }

  return { valid: false, type: null, error: 'Unrecognized JSON-RPC 2.0 frame shape' };
}

/**
 * Build a standardized Desktop WebSocket event envelope.
 */
export function createDesktopEvent(event, payload = {}, meta = {}) {
  if (typeof event !== 'string' || event.length === 0) {
    throw new TypeError('Desktop event name must be a non-empty string');
  }
  return {
    channel: 'desktop',
    id: crypto.randomUUID(),
    event,
    timestamp: new Date().toISOString(),
    payload,
    meta,
  };
}

export function validateDesktopEvent(msg) {
  if (!msg || typeof msg !== 'object') {
    return { valid: false, error: 'Desktop event must be an object' };
  }
  if (typeof msg.event !== 'string' || msg.event.length === 0) {
    return { valid: false, error: 'Missing event name' };
  }
  return { valid: true };
}

/**
 * Build a standardized Mobile Push Notification payload (delivered over /ws/mobile & SSE).
 */
export function createMobilePushPayload({
  id = crypto.randomUUID(),
  type = MOBILE_PUSH_TYPES.INFO,
  title = 'Harley',
  body = '',
  taskId = null,
  approvalId = null,
  riskScore = null,
  priority = 'normal',
  actions = [],
  data = {},
} = {}) {
  return {
    channel: 'mobile',
    id,
    type,
    title: String(title),
    body: String(body),
    taskId,
    approvalId,
    riskScore,
    priority,
    actions: Array.isArray(actions) ? actions : [],
    data: data && typeof data === 'object' ? data : {},
    timestamp: new Date().toISOString(),
  };
}

export function validateMobilePushPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Push payload must be an object' };
  }
  if (!Object.values(MOBILE_PUSH_TYPES).includes(payload.type)) {
    return { valid: false, error: `Unknown push type: ${payload.type}` };
  }
  if (typeof payload.title !== 'string' || payload.title.trim().length === 0) {
    return { valid: false, error: 'Push title must be a non-empty string' };
  }
  if (typeof payload.body !== 'string') {
    return { valid: false, error: 'Push body must be a string' };
  }
  return { valid: true };
}

/**
 * Build a standardized Mobile Voice Note payload.
 */
export function createVoiceNotePayload({
  id = crypto.randomUUID(),
  audioBase64 = '',
  mimeType = 'audio/mp4',
  durationMs = 0,
  transcript = '',
  deviceId = 'mobile-companion',
  language = 'en',
} = {}) {
  return {
    id,
    audioBase64: String(audioBase64 || ''),
    mimeType: String(mimeType || 'audio/mp4'),
    durationMs: Number(durationMs) || 0,
    transcript: String(transcript || ''),
    deviceId: String(deviceId || 'mobile-companion'),
    language: String(language || 'en'),
    receivedAt: new Date().toISOString(),
  };
}

export function validateVoiceNotePayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Voice note payload must be an object' };
  }
  const hasAudio = typeof payload.audioBase64 === 'string' && payload.audioBase64.length > 0;
  const hasTranscript = typeof payload.transcript === 'string' && payload.transcript.trim().length > 0;
  if (!hasAudio && !hasTranscript) {
    return { valid: false, error: 'Voice note must include audioBase64 or transcript' };
  }
  if (hasAudio && Buffer.byteLength(payload.audioBase64, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
    return { valid: false, error: 'Audio payload exceeds 16 MiB limit' };
  }
  return { valid: true };
}
