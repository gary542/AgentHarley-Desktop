import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { scrubSensitiveTelemetry } from '../../firewall/src/index.mjs';

const DEFAULT_RPC_TIMEOUT_MS = 15000;

const TELEMETRY_SCRUB_TOOLS = new Set([
  'browser_capture_network',
  'browser_capture_console',
  'browser_search_bookmarks',
  'browser_search_history',
  'browser_save_workspace',
  'browser_list_downloads',
  'browser_webmail_triage',
]);

const BROWSER_SCOPE_TOOLS = new Set([
  'browser_list_tabs',
  'browser_group_tabs',
  'browser_dedupe_tabs',
  'browser_save_workspace',
  'browser_restore_workspace',
  'browser_search_bookmarks',
  'browser_search_history',
  'browser_list_downloads',
  'browser_compare_tabs_pricing',
]);

function makeId(prefix = 'rpc') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function generatePairingToken() {
  return `hly_br_${crypto.randomBytes(24).toString('hex')}`;
}

/**
 * BridgeHub manages authenticated JSON-RPC 2.0 WebSocket sessions for:
 *  - Chrome Extension Bridge clients (`/ws/bridge`)
 *  - Harley Desktop Built-In Browser clients (`/ws/desktop`)
 *
 * Every browser tool call is evaluated by the Harley Agent Firewall BEFORE
 * dispatch, and every untrusted response payload (a11y snapshots, extracted
 * text, metadata) is sanitized before returning to the AgentOrchestrator.
 */
export class BridgeHub extends EventEmitter {
  constructor(options = {}) {
    super();
    this.firewall = options.firewall || null;
    this.pairingToken = options.pairingToken || generatePairingToken();
    this.requireAuth = options.requireAuth !== false;
    this.defaultTimeoutMs = options.timeoutMs || DEFAULT_RPC_TIMEOUT_MS;

    /** @type {Map<string, object>} */
    this.extensionClients = new Map();
    /** @type {Map<string, object>} */
    this.desktopClients = new Map();
    /** @type {Map<string, { resolve: Function, reject: Function, timer: any, method: string, clientId: string, startedAt: number }>} */
    this.pendingRpc = new Map();
    /** @type {Array<object>} */
    this.recentExecutions = [];
  }

  getPairingToken() {
    return this.pairingToken;
  }

  rotatePairingToken() {
    this.pairingToken = generatePairingToken();
    this.emit('token_rotated', { token: this.pairingToken });
    return this.pairingToken;
  }

  verifyBridgeToken(token) {
    if (!this.requireAuth) return true;
    if (!token || typeof token !== 'string') return false;
    const expected = Buffer.from(this.pairingToken, 'utf8');
    const provided = Buffer.from(token.trim(), 'utf8');
    if (expected.length !== provided.length) return false;
    return crypto.timingSafeEqual(expected, provided);
  }

  /**
   * Register a newly connected Chrome Extension WebSocket client on `/ws/bridge`.
   */
  handleBridgeConnection(socket, meta = {}) {
    const token = meta.token || '';
    if (this.requireAuth && !this.verifyBridgeToken(token)) {
      this._safeSend(socket, {
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized bridge pairing token' },
      });
      if (typeof socket.close === 'function') {
        socket.close(4001, 'Unauthorized');
      }
      return null;
    }

    const clientId = meta.clientId || makeId('ext');
    const client = {
      id: clientId,
      type: 'chrome-extension',
      name: meta.name || 'Harley Chrome Extension',
      version: meta.version || '2.0.0',
      socket,
      connectedAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      paused: false,
      allowedTabIds: new Set(),
      tabs: [],
      toolPacks: [],
      tools: [
        'browser_navigate',
        'browser_a11y_snapshot',
        'browser_click',
        'browser_type',
        'browser_select_option',
        'browser_press_key',
        'browser_wait_for',
        'browser_scroll',
        'browser_extract_text',
        'browser_extract_links',
        'browser_extract_table',
        'browser_page_metadata',
        'browser_screenshot',
        'browser_list_tabs',
        'browser_switch_tab',
        'browser_open_tab',
        'browser_close_tab',
      ],
    };

    this.extensionClients.set(clientId, client);
    this._bindSocket(client, this.extensionClients, 'extension');

    this._safeSend(socket, {
      jsonrpc: '2.0',
      method: 'bridge.welcome',
      params: {
        clientId,
        gatewayVersion: '2.0.0',
        timestamp: new Date().toISOString(),
      },
    });

    this.emit('bridge_connected', this._serializeClient(client));
    this.broadcastToDesktop({
      type: 'bridge.connected',
      client: this._serializeClient(client),
      timestamp: new Date().toISOString(),
    });
    return clientId;
  }

  /**
   * Register a newly connected Desktop App / Built-In Browser client on `/ws/desktop`.
   */
  handleDesktopConnection(socket, meta = {}) {
    const clientId = meta.clientId || makeId('desk');
    const client = {
      id: clientId,
      type: 'desktop-browser',
      name: meta.name || 'Harley Built-In Browser',
      version: meta.version || '2.0.0',
      socket,
      connectedAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      paused: false,
      allowedTabIds: new Set(),
      tabs: [],
      toolPacks: ['builtin-browser'],
      tools: [
        'browser_navigate',
        'browser_a11y_snapshot',
        'browser_click',
        'browser_type',
        'browser_select_option',
        'browser_press_key',
        'browser_wait_for',
        'browser_scroll',
        'browser_extract_text',
        'browser_extract_links',
        'browser_extract_table',
        'browser_page_metadata',
        'browser_screenshot',
        'browser_list_tabs',
        'browser_switch_tab',
        'browser_open_tab',
        'browser_close_tab',
      ],
    };

    this.desktopClients.set(clientId, client);
    this._bindSocket(client, this.desktopClients, 'desktop');

    this._safeSend(socket, {
      type: 'desktop.welcome',
      clientId,
      bridgeStatus: this.getStatus(),
      timestamp: new Date().toISOString(),
    });

    this.emit('desktop_connected', this._serializeClient(client));
    return clientId;
  }

  _bindSocket(client, registryMap, kind) {
    const { socket, id } = client;

    const onMessage = (raw) => {
      client.lastSeenAt = new Date().toISOString();
      let msg;
      try {
        const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
        msg = JSON.parse(text);
      } catch {
        return;
      }
      this._handleIncomingMessage(client, msg, kind);
    };

    const onClose = () => {
      registryMap.delete(id);
      // Reject any in-flight RPC calls targeting this disconnected client
      for (const [rpcId, pending] of this.pendingRpc.entries()) {
        if (pending.clientId === id) {
          clearTimeout(pending.timer);
          this.pendingRpc.delete(rpcId);
          pending.reject(new Error(`Client "${id}" disconnected before responding to ${pending.method}`));
        }
      }
      if (kind === 'extension') {
        this.emit('bridge_disconnected', { clientId: id });
        this.broadcastToDesktop({
          type: 'bridge.disconnected',
          clientId: id,
          timestamp: new Date().toISOString(),
        });
      } else {
        this.emit('desktop_disconnected', { clientId: id });
      }
    };

    if (typeof socket.on === 'function') {
      socket.on('message', onMessage);
      socket.on('close', onClose);
      socket.on('error', () => {
        // Error is followed by close; avoid unhandled EventEmitter error crash
      });
    }
  }

  _handleIncomingMessage(client, msg, kind) {
    if (!msg || typeof msg !== 'object') return;

    // 1. JSON-RPC 2.0 response matching an in-flight call
    if (msg.id && this.pendingRpc.has(String(msg.id)) && ('result' in msg || 'error' in msg)) {
      const key = String(msg.id);
      const pending = this.pendingRpc.get(key);
      clearTimeout(pending.timer);
      this.pendingRpc.delete(key);

      if (msg.error) {
        const errMsg = typeof msg.error === 'string' ? msg.error : msg.error.message || 'Bridge RPC error';
        pending.reject(new Error(errMsg));
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // 2. JSON-RPC 2.0 method / notification from client
    const method = msg.method || msg.type;
    const params = msg.params || msg.payload || msg;

    if (method === 'ping' || method === 'bridge.heartbeat' || method === 'heartbeat') {
      if (msg.id) {
        this._safeSend(client.socket, {
          jsonrpc: '2.0',
          id: msg.id,
          result: { pong: true, timestamp: new Date().toISOString() },
        });
      } else {
        this._safeSend(client.socket, {
          jsonrpc: '2.0',
          method: 'pong',
          params: { timestamp: new Date().toISOString() },
        });
      }
      return;
    }

    const applyClientMetadata = (p) => {
      if (!p || typeof p !== 'object') return;
      if (p.name || p.client) client.name = String(p.name || p.client);
      if (p.version) client.version = String(p.version);
      if (Array.isArray(p.tools) && p.tools.length > 0) {
        client.tools = p.tools.map((t) => (typeof t === 'string' ? t : t?.name)).filter(Boolean);
      }
      if (Array.isArray(p.toolPacks)) {
        client.toolPacks = p.toolPacks;
      } else if (p.enabledPacks && typeof p.enabledPacks === 'object' && !Array.isArray(p.enabledPacks)) {
        client.toolPacks = Object.entries(p.enabledPacks)
          .filter(([, enabled]) => Boolean(enabled))
          .map(([packName]) => packName);
      }
      const tabsList = Array.isArray(p.tabs)
        ? p.tabs
        : Array.isArray(p.allowedTabs)
          ? p.allowedTabs
          : null;
      if (tabsList) {
        client.tabs = tabsList;
      }
      if (Array.isArray(p.allowedTabIds)) {
        client.allowedTabIds = new Set(p.allowedTabIds);
      } else if (Array.isArray(p.allowedTabs)) {
        const extractedIds = p.allowedTabs
          .map((t) => (typeof t === 'number' || typeof t === 'string' ? t : t?.id ?? t?.tabId))
          .filter((id) => id !== undefined && id !== null);
        client.allowedTabIds = new Set(extractedIds);
      }
      if (typeof p.paused === 'boolean') {
        client.paused = p.paused;
      }
    };

    if (method === 'bridge.register' || method === 'desktop.register' || method === 'register') {
      applyClientMetadata(params);

      if (msg.id) {
        this._safeSend(client.socket, {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            ok: true,
            clientId: client.id,
            registeredTools: client.tools,
          },
        });
      }

      this.broadcastToDesktop({
        type: 'bridge.updated',
        status: this.getStatus(),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (
      method === 'bridge.tabs_updated' ||
      method === 'bridge.tab_scope_update' ||
      method === 'tabs.updated' ||
      method === 'desktop.tabs_updated'
    ) {
      applyClientMetadata(params);
      this.broadcastToDesktop({
        type: 'bridge.updated',
        status: this.getStatus(),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (method === 'bridge.pause' || method === 'bridge.status') {
      applyClientMetadata(params);
      this.broadcastToDesktop({
        type: 'bridge.updated',
        status: this.getStatus(),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    this.emit('client_event', { kind, clientId: client.id, message: msg });
  }

  /**
   * Broadcast a live event/telemetry message to all connected Desktop UI clients.
   */
  broadcastToDesktop(event) {
    const payload = typeof event === 'string' ? event : JSON.stringify(event);
    for (const client of this.desktopClients.values()) {
      this._safeSendRaw(client.socket, payload);
    }
  }

  /**
   * Select target browser client ('extension' | 'desktop' | 'auto').
   */
  selectTargetClient(target = 'auto', explicitClientId = null) {
    if (explicitClientId) {
      return this.extensionClients.get(explicitClientId) || this.desktopClients.get(explicitClientId) || null;
    }

    const activeExt = Array.from(this.extensionClients.values()).find((c) => !c.paused);
    const activeDesktop = Array.from(this.desktopClients.values()).find((c) => !c.paused);

    if (target === 'extension' || target === 'chrome' || target === 'bridge') {
      return activeExt || Array.from(this.extensionClients.values())[0] || null;
    }
    if (target === 'desktop' || target === 'builtin') {
      return activeDesktop || Array.from(this.desktopClients.values())[0] || null;
    }
    // Auto mode: prefer active Chrome Extension Bridge if connected, otherwise Built-In Desktop Browser
    return activeExt || activeDesktop || null;
  }

  /**
   * Dispatch a browser tool command through the Harley Agent Firewall BEFORE execution,
   * enforce tab scoping & pause state, execute over JSON-RPC 2.0, and sanitize untrusted outputs.
   */
  async executeTool(toolName, params = {}, options = {}) {
    const startedAt = Date.now();
    const target = options.target || params.target || 'auto';
    const source = options.source || 'agent';
    const skillId = options.skillId || (target === 'desktop' ? 'builtin-browser-ops' : 'chrome-bridge-navigator');
    const targetUrl = params.url || params.targetUrl || options.targetUrl || undefined;
    const isScheduled = Boolean(options.isScheduled || source === 'playbook_scheduler');

    // 1. Mandatory Harley Agent Firewall check BEFORE executing any browser tool
    let firewallResult = { verdict: 'ALLOW', riskScore: 0, reasons: [] };
    if (this.firewall && typeof this.firewall.evaluateAction === 'function') {
      firewallResult = this.firewall.evaluateAction({
        source,
        type: 'tool_call',
        toolName,
        args: params,
        targetUrl,
        content: typeof params.text === 'string' ? params.text : JSON.stringify(params),
        skillId,
        approvalId: options.bypassApprovalId || null,
        sessionId: options.sessionId || null,
        isScheduled,
      });

      if (firewallResult.verdict === 'BLOCK') {
        this._recordExecution({
          toolName,
          target,
          status: 'blocked',
          verdict: 'BLOCK',
          riskScore: firewallResult.riskScore,
          reasons: firewallResult.reasons,
          durationMs: Date.now() - startedAt,
        });
        return {
          ok: false,
          blocked: true,
          verdict: 'BLOCK',
          riskScore: firewallResult.riskScore,
          reasons: firewallResult.reasons,
          firewall: firewallResult,
        };
      }

      if (firewallResult.verdict === 'REQUIRE_APPROVAL' && !options.bypassApprovalId) {
        const mutationPreview = firewallResult.mutationPreview || null;
        this._recordExecution({
          toolName,
          target,
          status: 'pending_approval',
          verdict: 'REQUIRE_APPROVAL',
          riskScore: firewallResult.riskScore,
          approvalId: firewallResult.approvalId,
          reasons: firewallResult.reasons,
          mutationPreview,
          durationMs: Date.now() - startedAt,
        });
        return {
          ok: false,
          requiresApproval: true,
          verdict: 'REQUIRE_APPROVAL',
          approvalId: firewallResult.approvalId,
          riskScore: firewallResult.riskScore,
          reasons: firewallResult.reasons,
          mutationPreview,
          firewall: firewallResult,
        };
      }
    }

    // 2. Locate target browser client
    const client = this.selectTargetClient(target, options.clientId);
    if (!client) {
      return {
        ok: false,
        verdict: firewallResult.verdict,
        error: `No ${target === 'auto' ? 'browser bridge or desktop browser' : target} client connected`,
        firewall: firewallResult,
      };
    }

    if (client.paused) {
      return {
        ok: false,
        paused: true,
        verdict: 'BLOCK',
        error: `Automation paused by user on "${client.name}"`,
        firewall: firewallResult,
      };
    }

    // 3. Enforce Chrome Extension tab-scope allowlist when tabId is specified and allowlist is active
    if (
      client.type === 'chrome-extension' &&
      params.tabId !== undefined &&
      client.allowedTabIds.size > 0 &&
      !BROWSER_SCOPE_TOOLS.has(toolName) &&
      !client.allowedTabIds.has(params.tabId) &&
      !client.allowedTabIds.has(Number(params.tabId))
    ) {
      return {
        ok: false,
        blocked: true,
        verdict: 'BLOCK',
        error: `Tab ${params.tabId} is not in the Chrome Extension user-authorized tab scope`,
        firewall: firewallResult,
      };
    }

    // 4. Send JSON-RPC 2.0 request and wait for correlated response
    const rpcId = makeId('rpc');
    const timeoutMs = options.timeoutMs || this.defaultTimeoutMs;
    const requestPayload = {
      jsonrpc: '2.0',
      id: rpcId,
      method: toolName,
      params,
    };

    // Notify Desktop UI that a tool is running
    this.broadcastToDesktop({
      type: 'bridge.tool_start',
      rpcId,
      toolName,
      target: client.type,
      clientId: client.id,
      params,
      timestamp: new Date().toISOString(),
    });

    try {
      const rawResult = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingRpc.delete(rpcId);
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for ${toolName} on ${client.name}`));
        }, timeoutMs);

        this.pendingRpc.set(rpcId, {
          resolve,
          reject,
          timer,
          method: toolName,
          clientId: client.id,
          startedAt,
        });

        this._safeSend(client.socket, requestPayload);
      });

      // 5. Scrub Wave 2 sensitive headers/tokens/domains BEFORE returning DevTools/Bookmarks/History/Downloads telemetry
      let sanitizedResult = rawResult;
      let telemetryScrubMeta = null;
      if (TELEMETRY_SCRUB_TOOLS.has(toolName) && sanitizedResult !== null && sanitizedResult !== undefined) {
        const scrubRes = scrubSensitiveTelemetry(toolName, sanitizedResult);
        sanitizedResult = scrubRes.scrubbed;
        if (scrubRes.strippedHeaders > 0 || scrubRes.filteredSensitiveItems > 0 || scrubRes.redactedSecretsCount > 0) {
          telemetryScrubMeta = {
            strippedHeaders: scrubRes.strippedHeaders,
            filteredSensitiveItems: scrubRes.filteredSensitiveItems,
            redactedSecretsCount: scrubRes.redactedSecretsCount,
          };
        }
      }

      // 5b. Sanitize untrusted web page content returned from browser tools (Indirect Prompt Injection defense!)
      let outputFirewall = null;
      if (this.firewall && typeof this.firewall.evaluateAction === 'function') {
        const serializedOutput = typeof sanitizedResult === 'string' ? sanitizedResult : JSON.stringify(sanitizedResult ?? '');
        if (serializedOutput.length > 0 && toolName !== 'browser_export_page_pdf' && toolName !== 'browser_fullpage_screenshot') {
          outputFirewall = this.firewall.evaluateAction({
            source: 'webpage',
            type: 'dom_snapshot',
            toolName,
            targetUrl: sanitizedResult?.url || targetUrl,
            content: serializedOutput,
            skillId,
          });

          if (outputFirewall.verdict === 'SANITIZE' && outputFirewall.sanitizedContent) {
            if (typeof sanitizedResult === 'string') {
              sanitizedResult = outputFirewall.sanitizedContent;
            } else if (sanitizedResult && typeof sanitizedResult === 'object') {
              sanitizedResult = this._applySanitizedText(sanitizedResult, outputFirewall);
            }
          }
        }
      }

      this._recordExecution({
        rpcId,
        toolName,
        target: client.type,
        clientId: client.id,
        status: 'ok',
        verdict: outputFirewall?.verdict || firewallResult.verdict,
        riskScore: Math.max(firewallResult.riskScore || 0, outputFirewall?.riskScore || 0),
        durationMs: Date.now() - startedAt,
      });

      this.broadcastToDesktop({
        type: 'bridge.tool_complete',
        rpcId,
        toolName,
        target: client.type,
        ok: true,
        verdict: outputFirewall?.verdict || firewallResult.verdict,
        durationMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      });

      return {
        ok: true,
        tool: toolName,
        target: client.type,
        clientId: client.id,
        verdict: outputFirewall?.verdict || firewallResult.verdict,
        result: sanitizedResult,
        telemetryScrubbed: telemetryScrubMeta || undefined,
        firewall: firewallResult,
        outputFirewall,
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      this._recordExecution({
        rpcId,
        toolName,
        target: client.type,
        clientId: client.id,
        status: 'error',
        error: err.message,
        verdict: firewallResult.verdict,
        durationMs: Date.now() - startedAt,
      });
      return {
        ok: false,
        tool: toolName,
        target: client.type,
        clientId: client.id,
        error: err.message,
        firewall: firewallResult,
      };
    }
  }

  _applySanitizedText(obj, outputFirewall) {
    // Try parsing sanitized JSON first; if sanitization altered JSON syntax, preserve structure and sanitize string fields
    try {
      return JSON.parse(outputFirewall.sanitizedContent);
    } catch {
      const clone = { ...obj, _firewallSanitized: true, _firewallReasons: outputFirewall.reasons || [] };
      const textFields = [
        'text',
        'content',
        'snapshot',
        'a11y',
        'title',
        'html',
        'markdown',
        'transcript',
        'excerpt',
        'summary',
        'description',
        'author',
        'byline',
        'note',
      ];
      for (const field of textFields) {
        if (typeof clone[field] === 'string' && typeof this.firewall.evaluateAction === 'function') {
          const fieldEval = this.firewall.evaluateAction({
            source: 'webpage',
            type: 'dom_snapshot',
            content: clone[field],
          });
          if (fieldEval.sanitizedContent) {
            clone[field] = fieldEval.sanitizedContent;
          }
        }
      }
      return clone;
    }
  }

  _recordExecution(entry) {
    this.recentExecutions.unshift({
      id: makeId('exec'),
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (this.recentExecutions.length > 100) {
      this.recentExecutions.length = 100;
    }
  }

  _serializeClient(client) {
    return {
      id: client.id,
      type: client.type,
      name: client.name,
      version: client.version,
      connectedAt: client.connectedAt,
      lastSeenAt: client.lastSeenAt,
      paused: client.paused,
      allowedTabIds: Array.from(client.allowedTabIds),
      tabs: client.tabs,
      toolPacks: client.toolPacks,
      tools: client.tools,
    };
  }

  getStatus(host = '127.0.0.1', port = 4789) {
    const extensionClients = Array.from(this.extensionClients.values()).map((c) => this._serializeClient(c));
    const desktopClients = Array.from(this.desktopClients.values()).map((c) => this._serializeClient(c));
    const allTools = new Set();
    for (const c of [...extensionClients, ...desktopClients]) {
      for (const t of c.tools) allTools.add(t);
    }

    return {
      connected: extensionClients.length > 0,
      desktopConnected: desktopClients.length > 0,
      extensionCount: extensionClients.length,
      connectedExtensions: extensionClients.length,
      desktopCount: desktopClients.length,
      wsUrl: `ws://${host}:${port}/ws/bridge`,
      desktopWsUrl: `ws://${host}:${port}/ws/desktop`,
      pairingToken: this.pairingToken,
      clients: extensionClients,
      desktopClients,
      authorizedTabs: extensionClients.flatMap((c) => c.tabs || []),
      tools: Array.from(allTools),
      recentExecutions: this.recentExecutions.slice(0, 25),
    };
  }

  _safeSend(socket, obj) {
    this._safeSendRaw(socket, JSON.stringify(obj));
  }

  _safeSendRaw(socket, text) {
    try {
      if (socket && typeof socket.send === 'function') {
        socket.send(text);
      }
    } catch {
      // Ignore closed socket send errors
    }
  }
}
