/* Harley v2.0 Mobile Companion PWA Client
 * - Browser MediaRecorder + live canvas amber waveform visualizer
 * - 1-tap Quick Playbooks strip (GET /api/playbooks & POST /api/playbooks/:id/run)
 * - Demo voice note fallback for browsers without mic permission or automated tests
 * - Live WebSocket (/ws/mobile) + automatic SSE (/api/mobile/events) fallback
 * - Native Notification API alerts + floating molten-amber toast cards
 * - Smart Two-Tier HITL Mutation Preview & Scheduled Run Fail-Safe Approve/Deny cards
 */

(() => {
  'use strict';

  const STORAGE_KEY = 'harley_mobile_pwa_config_v1';

  const state = {
    config: loadConfig(),
    messages: [],
    approvals: [],
    playbooks: [],
    runningPlaybookId: null,
    activeTab: 'voice',
    transport: 'NONE',
    ws: null,
    sse: null,
    reconnectTimer: null,
    reconnectAttempt: 0,
    mediaRecorder: null,
    mediaStream: null,
    audioChunks: [],
    audioCtx: null,
    analyser: null,
    waveFrameId: null,
    recordStartedAt: 0,
    recordTimerId: null,
    discardOnStop: false,
    swRegistration: null
  };

  // DOM References
  const dom = {
    headerSubtitle: document.getElementById('headerSubtitle'),
    connectionPill: document.getElementById('connectionPill'),
    connectionLabel: document.getElementById('connectionLabel'),
    notifPermBtn: document.getElementById('notifPermBtn'),
    toastStack: document.getElementById('toastStack'),
    unpairedBanner: document.getElementById('unpairedBanner'),
    goPairBtn: document.getElementById('goPairBtn'),
    voiceStage: document.querySelector('.voice-stage'),
    voiceStageTitle: document.getElementById('voiceStageTitle'),
    voiceTimer: document.getElementById('voiceTimer'),
    micOrbBtn: document.getElementById('micOrbBtn'),
    micIcon: document.getElementById('micIcon'),
    stopIcon: document.getElementById('stopIcon'),
    waveformCanvas: document.getElementById('waveformCanvas'),
    voiceHint: document.getElementById('voiceHint'),
    cancelRecordBtn: document.getElementById('cancelRecordBtn'),
    demoVoiceBtn: document.getElementById('demoVoiceBtn'),
    quickPlaybooksStrip: document.getElementById('quickPlaybooksStrip'),
    refreshPlaybooksBtn: document.getElementById('refreshPlaybooksBtn'),
    streamCount: document.getElementById('streamCount'),
    timelineList: document.getElementById('timelineList'),
    quickCommandForm: document.getElementById('quickCommandForm'),
    quickCommandInput: document.getElementById('quickCommandInput'),
    approvalsSubtitle: document.getElementById('approvalsSubtitle'),
    approvalsList: document.getElementById('approvalsList'),
    approvalsNavBadge: document.getElementById('approvalsNavBadge'),
    refreshApprovalsBtn: document.getElementById('refreshApprovalsBtn'),
    pairStateBadge: document.getElementById('pairStateBadge'),
    pairForm: document.getElementById('pairForm'),
    gatewayOriginInput: document.getElementById('gatewayOriginInput'),
    pairingCodeInput: document.getElementById('pairingCodeInput'),
    deviceNameInput: document.getElementById('deviceNameInput'),
    autoFetchCodeBtn: document.getElementById('autoFetchCodeBtn'),
    pairFeedback: document.getElementById('pairFeedback'),
    diagTransport: document.getElementById('diagTransport'),
    diagHealth: document.getElementById('diagHealth'),
    diagNotif: document.getElementById('diagNotif'),
    diagFingerprint: document.getElementById('diagFingerprint'),
    pingGatewayBtn: document.getElementById('pingGatewayBtn'),
    testPushBtn: document.getElementById('testPushBtn'),
    unpairBtn: document.getElementById('unpairBtn'),
    navItems: Array.from(document.querySelectorAll('.nav-item')),
    views: {
      voice: document.getElementById('view-voice'),
      approvals: document.getElementById('view-approvals'),
      pairing: document.getElementById('view-pairing')
    }
  };

  function loadConfig() {
    const fallbackOrigin = window.location.origin || 'http://127.0.0.1:4789';
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        origin: saved.origin || fallbackOrigin,
        token: saved.token || '',
        hmacSecret: saved.hmacSecret || '',
        deviceId: saved.deviceId || `pwa_${Math.random().toString(36).slice(2, 10)}`,
        deviceName: saved.deviceName || 'Harley Mobile PWA',
        fingerprint: saved.fingerprint || ''
      };
    } catch {
      return {
        origin: fallbackOrigin,
        token: '',
        hmacSecret: '',
        deviceId: `pwa_${Math.random().toString(36).slice(2, 10)}`,
        deviceName: 'Harley Mobile PWA',
        fingerprint: ''
      };
    }
  }

  function saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.config));
    } catch {
      // Ignore storage quota errors
    }
    syncPairingUI();
  }

  function isPaired() {
    return Boolean(state.config.token);
  }

  function cleanOrigin(raw) {
    const trimmed = (raw || window.location.origin).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(trimmed)) {
      return `http://${trimmed}`;
    }
    return trimmed;
  }

  // Optional HMAC-SHA256 signing when WebCrypto SubtleCrypto is available (HTTPS / localhost)
  async function buildAuthHeaders(method, path, bodyText) {
    const ts = String(Date.now());
    const headers = {
      'Content-Type': 'application/json',
      'X-Harley-Timestamp': ts,
      'X-Harley-Device-Id': state.config.deviceId,
      'X-Harley-Client': 'harley-mobile-pwa/2.0.0'
    };
    if (state.config.token) {
      headers.Authorization = `Bearer ${state.config.token}`;
    }
    const secret = state.config.hmacSecret || state.config.token;
    if (secret && window.crypto && window.crypto.subtle) {
      try {
        const enc = new TextEncoder();
        const bodyHashBuf = await crypto.subtle.digest('SHA-256', enc.encode(bodyText || ''));
        const bodyHash = bufToHex(bodyHashBuf);
        const canonical = `${ts}.${method.toUpperCase()}.${path}.${bodyHash}`;
        const key = await crypto.subtle.importKey(
          'raw',
          enc.encode(secret),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign']
        );
        const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(canonical));
        headers['X-Harley-Signature'] = bufToHex(sigBuf);
      } catch {
        // Fallback to Bearer auth only on restricted origins
      }
    }
    return headers;
  }

  function bufToHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function apiFetch(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const bodyText = typeof options.body === 'string'
      ? options.body
      : options.body
        ? JSON.stringify(options.body)
        : '';
    const headers = await buildAuthHeaders(method, path, bodyText);
    const origin = cleanOrigin(options.origin || state.config.origin);

    const res = await fetch(`${origin}${path}`, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : bodyText
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    if (!res.ok) {
      const errMsg = parsed?.error || parsed?.message || `HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return parsed;
  }

  // Navigation with smooth CSS opacity fade
  function switchTab(tab) {
    if (!dom.views[tab]) return;
    state.activeTab = tab;
    dom.navItems.forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    Object.entries(dom.views).forEach(([key, el]) => {
      el.classList.toggle('active', key === tab);
    });
  }

  // Connection Pill & Diagnostics UI
  function setConnectionStatus(mode, label) {
    dom.connectionPill.classList.remove('online', 'offline', 'reconnecting');
    dom.connectionPill.classList.add(mode);
    dom.connectionLabel.textContent = label;
    dom.diagTransport.textContent = state.transport;
  }

  function syncPairingUI() {
    dom.gatewayOriginInput.value = state.config.origin;
    dom.deviceNameInput.value = state.config.deviceName;
    const paired = isPaired();
    dom.unpairedBanner.classList.toggle('hidden', paired);
    dom.unpairBtn.classList.toggle('hidden', !paired);
    dom.pairStateBadge.textContent = paired ? 'PAIRED' : 'UNPAIRED';
    dom.pairStateBadge.classList.toggle('paired', paired);
    dom.diagFingerprint.textContent = state.config.fingerprint || (paired ? 'ACTIVE TOKEN' : 'UNPAIRED');
    dom.headerSubtitle.textContent = paired
      ? `v2.0 · ${cleanOrigin(state.config.origin).replace(/^https?:\/\//, '')} · Smart HITL`
      : 'Upgraded from v1.0 · Smart HITL & Playbooks';
  }

  // Notifications Permission & Display
  function syncNotificationUI() {
    if (!('Notification' in window)) {
      dom.diagNotif.textContent = 'UNSUPPORTED';
      dom.notifPermBtn.classList.add('hidden');
      return;
    }
    const perm = Notification.permission;
    dom.diagNotif.textContent = perm.toUpperCase();
    dom.notifPermBtn.classList.toggle('hidden', perm === 'granted');
  }

  async function requestNotifications() {
    if (!('Notification' in window)) return;
    try {
      await Notification.requestPermission();
    } catch {
      // Ignore permission rejection
    }
    syncNotificationUI();
  }

  function triggerNativeNotification(msg) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const body = getDisplayBody(msg) || 'New update from Harley';

    if (state.swRegistration && state.swRegistration.active) {
      state.swRegistration.active.postMessage({
        type: 'HARLEY_SHOW_NOTIFICATION',
        payload: {
          id: msg.id,
          eventType: msg.type,
          title: msg.title || 'Harley',
          body,
          approvalId: msg.approvalId || null,
          origin: cleanOrigin(state.config.origin),
          token: state.config.token
        }
      });
      return;
    }

    try {
      new Notification(msg.title || 'Harley', {
        body,
        icon: '/mobile/harley-icon.svg',
        tag: msg.id || `harley-${Date.now()}`
      });
    } catch {
      // Some mobile browsers require ServiceWorkerRegistration.showNotification
    }
  }

  function showToast(title, body, variant = 'amber', onClick = null) {
    const card = document.createElement('div');
    card.className = `toast-card${variant === 'danger' ? ' danger' : ''}`;
    card.innerHTML = `
      <div class="toast-title">${escapeHtml(title)}</div>
      <div class="toast-body">${escapeHtml(body)}</div>
    `;
    if (onClick) {
      card.style.cursor = 'pointer';
      card.addEventListener('click', () => {
        onClick();
        card.remove();
      });
    }
    dom.toastStack.prepend(card);
    setTimeout(() => {
      card.style.opacity = '0';
      card.style.transition = 'opacity 240ms ease';
      setTimeout(() => card.remove(), 260);
    }, 5200);
  }

  function parseTimestampMs(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      const numeric = Number(val);
      if (Number.isFinite(numeric)) return numeric;
      const parsed = Date.parse(val);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.now();
  }

  function extractDomainSafe(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      return new URL(url).hostname || '';
    } catch {
      return '';
    }
  }

  function normalizeFilledFields(rawFields) {
    if (!rawFields) return [];
    if (Array.isArray(rawFields)) {
      return rawFields
        .map((entry, idx) => {
          if (Array.isArray(entry) && entry.length >= 2) {
            return { key: String(entry[0] || `Field ${idx + 1}`), value: String(entry[1] ?? '') };
          }
          if (entry && typeof entry === 'object') {
            const key = entry.label || entry.name || entry.field || entry.key || entry.selector || `Field ${idx + 1}`;
            const val = entry.value ?? entry.text ?? entry.selected ?? '';
            return { key: String(key), value: String(val) };
          }
          return { key: `Field ${idx + 1}`, value: String(entry ?? '') };
        })
        .filter((f) => f.key || f.value);
    }
    if (typeof rawFields === 'object') {
      return Object.entries(rawFields).map(([k, v]) => ({
        key: String(k),
        value: typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '')
      }));
    }
    return [];
  }

  function extractMutationPreview(raw, fallbackTarget = '') {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw.mutationPreview
      || raw.payload?.mutationPreview
      || raw.data?.mutationPreview
      || raw.metadata?.mutationPreview
      || (raw.action && typeof raw.action === 'object' ? raw.action.mutationPreview : null)
      || null;
    const isScheduled = Boolean(
      candidate?.isScheduled
      || raw.isScheduled
      || raw.metadata?.isScheduled
      || raw.payload?.isScheduled
      || raw.data?.isScheduled
    );
    if (!candidate && !isScheduled) return null;

    const targetUrl = candidate?.targetUrl || candidate?.url || fallbackTarget || '';
    const domain = candidate?.domain || extractDomainSafe(targetUrl);
    const filledFields = normalizeFilledFields(candidate?.filledFields || candidate?.fields);
    const buttonLabel = candidate?.buttonLabel || candidate?.label || candidate?.actionLabel || '';
    const summary = candidate?.summary || '';

    if (!buttonLabel && !domain && filledFields.length === 0 && !isScheduled && !summary) {
      return null;
    }

    return {
      buttonLabel,
      targetUrl,
      domain,
      filledFields,
      isScheduled,
      summary
    };
  }

  function renderMutationPreviewHtml(mp, fallbackTarget = '') {
    if (!mp) return '';
    const buttonLabel = mp.buttonLabel || 'State-Mutating Action';
    const domain = mp.domain || extractDomainSafe(mp.targetUrl || fallbackTarget);
    const fields = Array.isArray(mp.filledFields) ? mp.filledFields : [];

    const fieldsHtml = fields.length > 0
      ? `<table class="mutation-fields-table" aria-label="Filled form fields preview">
           <thead>
             <tr><th>Field</th><th>Value</th></tr>
           </thead>
           <tbody>
             ${fields.map((f) => `
               <tr class="mutation-field-row">
                 <td class="mutation-field-key">${escapeHtml(f.key)}</td>
                 <td class="mutation-field-val">${escapeHtml(f.value)}</td>
               </tr>
             `).join('')}
           </tbody>
         </table>`
      : '';

    return `
      <div class="mutation-preview">
        <div class="mutation-preview-head">
          <span class="mutation-action-pill">TARGET: ${escapeHtml(buttonLabel)}</span>
          ${mp.isScheduled ? '<span class="scheduled-badge">SCHEDULED RUN</span>' : ''}
        </div>
        ${domain ? `<div class="mutation-domain">Domain: <strong>${escapeHtml(domain)}</strong></div>` : ''}
        ${fieldsHtml}
      </div>
    `;
  }

  // Push Event Normalization & Rendering
  function normalizePushEvent(raw) {
    const nested = raw?.payload || raw?.data || {};
    const type = raw?.type || raw?.event || nested.type || 'info';
    const title = raw?.title || nested.title || ({
      approval_required: 'Harley Firewall Alert',
      firewall_alert: 'Harley Firewall Alert',
      task_completed: 'Task Completed',
      task_started: 'Harley Started Task',
      task_progress: 'Task Progress',
      voice_received: 'Voice Note Received'
    }[type] || 'Harley Update');
    const target = raw?.target || raw?.targetUrl || nested.target || nested.targetUrl || '';
    const mutationPreview = extractMutationPreview(raw, target);

    return {
      id: raw?.id || nested.id || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      title,
      body: raw?.body || raw?.text || nested.body || nested.text || '',
      message: raw?.message || nested.message || '',
      summary: raw?.summary || nested.summary || '',
      reason: raw?.reason || nested.reason || '',
      action: raw?.action || raw?.tool || nested.action || nested.tool || '',
      target,
      mutationPreview,
      approvalId: raw?.approvalId || nested.approvalId || (type === 'approval_required' ? (raw?.id || nested.id) : null),
      threatScore: raw?.threatScore ?? nested.threatScore ?? raw?.riskScore ?? nested.riskScore ?? null,
      timestamp: parseTimestampMs(raw?.timestamp ?? nested.timestamp),
      fromUser: Boolean(raw?.fromUser || raw?.direction === 'inbound' || raw?.role === 'user')
    };
  }

  function getDisplayBody(msg) {
    return msg.body || msg.message || msg.summary || msg.reason || '';
  }

  function ingestPushEvent(raw, notify = true) {
    const msg = normalizePushEvent(raw);
    if (msg.type === 'ping' || msg.type === 'pong' || msg.type === 'connected') return;

    state.messages = [msg, ...state.messages.filter((m) => m.id !== msg.id)]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 120);
    renderTimeline();

    const isApproval = msg.type === 'approval_required' || (msg.type === 'firewall_alert' && Boolean(msg.approvalId));
    if (isApproval) {
      const approvalId = msg.approvalId || msg.id;
      upsertApproval({
        id: approvalId,
        action: msg.action || msg.title,
        target: msg.target,
        reason: getDisplayBody(msg),
        mutationPreview: msg.mutationPreview,
        isScheduled: Boolean(msg.mutationPreview?.isScheduled),
        threatScore: msg.threatScore ?? 65,
        severity: (msg.threatScore ?? 65) >= 80 ? 'CRITICAL' : 'HIGH',
        status: 'pending',
        requestedAt: msg.timestamp
      });
    }

    if (notify && !msg.fromUser) {
      showToast(
        msg.title,
        getDisplayBody(msg) || 'Harley pushed an update.',
        isApproval ? 'danger' : 'amber',
        isApproval ? () => switchTab('approvals') : null
      );
      triggerNativeNotification(msg);
    }
  }

  function renderTimeline() {
    dom.streamCount.textContent = `${state.messages.length} event${state.messages.length === 1 ? '' : 's'}`;
    if (state.messages.length === 0) {
      dom.timelineList.innerHTML = `
        <div class="empty-state">
          <div class="empty-title">Harley is standing by</div>
          <div class="empty-sub">Record a voice note, run a Quick Playbook, or type a command below.</div>
        </div>
      `;
      return;
    }

    dom.timelineList.innerHTML = state.messages.map((msg) => {
      const isDanger = msg.type === 'approval_required' || msg.type === 'firewall_alert';
      const isCompleted = msg.type === 'task_completed';
      const cls = msg.fromUser ? 'user' : isDanger ? 'danger' : isCompleted ? 'completed' : '';
      const badge = msg.fromUser
        ? 'YOU'
        : msg.type === 'approval_required'
          ? 'FIREWALL HITL'
          : msg.type === 'firewall_alert'
            ? 'SECURITY ALERT'
            : msg.type === 'task_completed'
              ? 'COMPLETED'
              : msg.type === 'task_progress'
                ? 'IN PROGRESS'
                : msg.type === 'task_started'
                  ? 'STARTED'
                  : 'HARLEY';
      const timeStr = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const body = getDisplayBody(msg);
      const previewHtml = msg.type === 'approval_required' && msg.mutationPreview
        ? renderMutationPreviewHtml(msg.mutationPreview, msg.target)
        : '';

      const inlineBtns = msg.type === 'approval_required' && msg.approvalId
        ? `<div class="approval-actions">
             <button class="btn btn-allow" data-decide="approve" data-id="${escapeAttr(msg.approvalId)}">Approve</button>
             <button class="btn btn-danger-outline" data-decide="deny" data-id="${escapeAttr(msg.approvalId)}">Deny</button>
           </div>`
        : '';

      return `
        <article class="event-card ${cls}">
          <div class="event-top">
            <span class="event-badge">${badge}</span>
            <span class="mono-muted">${timeStr}</span>
          </div>
          <div class="event-title">${escapeHtml(msg.title)}</div>
          ${body ? `<div class="event-body">${escapeHtml(body)}</div>` : ''}
          ${previewHtml}
          ${inlineBtns}
        </article>
      `;
    }).join('');
  }

  // Firewall Approvals Management
  function normalizeApproval(item) {
    if (!item || typeof item !== 'object') return null;
    const id = item.id || item.approvalId || '';
    if (!id) return null;
    const actionObj = item.action && typeof item.action === 'object' ? item.action : null;
    const actionTitle = (typeof item.action === 'string' && item.action.trim())
      ? item.action.trim()
      : (item.toolName || item.tool || actionObj?.toolName || actionObj?.type || 'Sensitive Agent Action');
    const target = item.target || item.targetUrl || item.url || actionObj?.targetUrl || item.mutationPreview?.targetUrl || '';
    const reason = item.reason
      || (Array.isArray(item.reasons) ? item.reasons.filter(Boolean).join('; ') : '')
      || item.summary
      || '';
    const score = Number(item.threatScore ?? item.riskScore ?? 65);
    const severity = item.severity || (score >= 80 ? 'CRITICAL' : score >= 50 ? 'HIGH' : 'MEDIUM');
    const mutationPreview = extractMutationPreview(item, target);
    return {
      ...item,
      id,
      actionTitle,
      target,
      reason,
      mutationPreview,
      threatScore: Number.isFinite(score) ? score : 65,
      severity,
      status: item.status || 'pending',
      requestedAt: parseTimestampMs(item.requestedAt ?? item.createdAt ?? item.timestamp)
    };
  }

  function upsertApproval(rawItem) {
    const item = normalizeApproval(rawItem);
    if (!item) return;
    state.approvals = [item, ...state.approvals.filter((a) => a.id !== item.id)]
      .sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));
    renderApprovals();
  }

  function renderApprovals() {
    const pending = state.approvals.filter((a) => String(a.status || 'pending').toLowerCase() === 'pending');
    dom.approvalsSubtitle.textContent = `${pending.length} pending security decision${pending.length === 1 ? '' : 's'}`;
    dom.approvalsNavBadge.textContent = String(pending.length);
    dom.approvalsNavBadge.classList.toggle('hidden', pending.length === 0);

    if (state.approvals.length === 0) {
      dom.approvalsList.innerHTML = `
        <div class="empty-state">
          <div class="empty-title">All Clear — Firewall Guard Active</div>
          <div class="empty-sub">Sensitive actions, Two-Tier Form Submits, and Scheduled Playbook pauses will appear here.</div>
        </div>
      `;
      return;
    }

    dom.approvalsList.innerHTML = state.approvals.map((raw) => {
      const item = normalizeApproval(raw) || raw;
      const score = Number(item.threatScore ?? item.riskScore ?? 65);
      const isPending = String(item.status || 'pending').toLowerCase() === 'pending';
      const actionTitle = item.actionTitle
        || (typeof item.action === 'string' ? item.action : (item.action?.toolName || item.action?.type))
        || item.toolName
        || item.tool
        || 'Sensitive Agent Action';
      const target = item.target || item.targetUrl || item.action?.targetUrl || item.url || '';
      const reason = item.reason
        || (Array.isArray(item.reasons) ? item.reasons.filter(Boolean).join('; ') : '')
        || item.summary
        || '';
      const riskClass = score >= 80 ? '' : 'medium';
      const previewHtml = renderMutationPreviewHtml(item.mutationPreview, target);

      return `
        <article class="approval-card ${isPending ? '' : 'resolved'}">
          <div class="event-top">
            <span class="event-badge">${escapeHtml(String(item.severity || 'HIGH').toUpperCase())}</span>
            <span class="risk-pill ${riskClass}">RISK ${score}/100</span>
          </div>
          <div class="event-title">${escapeHtml(actionTitle)}</div>
          ${target ? `<div class="approval-target">${escapeHtml(target)}</div>` : ''}
          ${reason ? `<div class="event-body">${escapeHtml(reason)}</div>` : ''}
          ${previewHtml}
          <div class="approval-actions">
            ${isPending ? `
              <button class="btn btn-allow" data-decide="approve" data-id="${escapeAttr(item.id)}">Approve</button>
              <button class="btn btn-danger-outline" data-decide="deny" data-id="${escapeAttr(item.id)}">Deny</button>
            ` : `<span class="badge ${item.status === 'approved' ? 'paired' : ''}">${escapeHtml(String(item.status).toUpperCase())}</span>`}
          </div>
        </article>
      `;
    }).join('');
  }

  async function submitDecision(approvalId, approved) {
    try {
      await apiFetch(`/api/firewall/approvals/${encodeURIComponent(approvalId)}/decision`, {
        method: 'POST',
        body: {
          decision: approved ? 'approve' : 'deny',
          approved,
          reason: approved ? 'Approved via Harley Mobile PWA' : 'Denied via Harley Mobile PWA',
          decidedBy: 'mobile-pwa'
        }
      });
      state.approvals = state.approvals.map((a) =>
        a.id === approvalId ? { ...a, status: approved ? 'approved' : 'denied' } : a
      );
      renderApprovals();
      showToast(
        approved ? 'Action Approved' : 'Action Denied',
        `Firewall decision sent for request ${approvalId.slice(0, 10)}.`,
        approved ? 'amber' : 'danger'
      );
    } catch (err) {
      showToast('Decision Failed', err.message, 'danger');
    }
  }

  // Live Push Transport: WebSocket (/ws/mobile) + SSE (/api/mobile/events) fallback
  function disconnectLiveTransports() {
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    if (state.ws) {
      try { state.ws.close(1000, 'client_reset'); } catch { /* noop */ }
      state.ws = null;
    }
    if (state.sse) {
      try { state.sse.close(); } catch { /* noop */ }
      state.sse = null;
    }
  }

  function connectLiveChannel() {
    disconnectLiveTransports();
    if (!isPaired()) {
      state.transport = 'UNPAIRED';
      setConnectionStatus('offline', 'UNPAIRED');
      return;
    }

    const origin = cleanOrigin(state.config.origin);
    const wsOrigin = origin.replace(/^http/i, 'ws');
    const wsUrl = `${wsOrigin}/ws/mobile?token=${encodeURIComponent(state.config.token)}&deviceId=${encodeURIComponent(state.config.deviceId)}`;

    state.transport = 'WS_CONNECTING';
    setConnectionStatus('reconnecting', 'LINKING');

    let opened = false;
    try {
      const ws = new WebSocket(wsUrl);
      state.ws = ws;

      ws.addEventListener('open', () => {
        opened = true;
        state.reconnectAttempt = 0;
        state.transport = 'WEBSOCKET';
        setConnectionStatus('online', 'LIVE WS');
        syncHistoryAndApprovals();
      });

      ws.addEventListener('message', (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          ingestPushEvent(parsed, true);
        } catch {
          ingestPushEvent({ type: 'info', title: 'Harley', body: String(ev.data) }, true);
        }
      });

      ws.addEventListener('close', () => {
        state.ws = null;
        if (!opened) {
          connectSseFallback();
        } else {
          scheduleReconnect();
        }
      });

      ws.addEventListener('error', () => {
        if (!opened) {
          try { ws.close(); } catch { /* noop */ }
          connectSseFallback();
        }
      });
    } catch {
      connectSseFallback();
    }
  }

  function connectSseFallback() {
    if (state.sse || !isPaired()) return;
    if (typeof EventSource === 'undefined') {
      scheduleReconnect();
      return;
    }

    const origin = cleanOrigin(state.config.origin);
    const sseUrl = `${origin}/api/mobile/events?token=${encodeURIComponent(state.config.token)}&deviceId=${encodeURIComponent(state.config.deviceId)}`;
    try {
      const es = new EventSource(sseUrl);
      state.sse = es;

      es.onopen = () => {
        state.reconnectAttempt = 0;
        state.transport = 'SSE_FALLBACK';
        setConnectionStatus('online', 'LIVE SSE');
        syncHistoryAndApprovals();
      };

      const handleSsePayload = (ev) => {
        try {
          ingestPushEvent(JSON.parse(ev.data), true);
        } catch {
          ingestPushEvent({ type: 'info', title: 'Harley', body: ev.data }, true);
        }
      };

      // Gateway SSE sends named `event: push` frames as well as default message frames
      es.addEventListener('push', handleSsePayload);
      es.onmessage = handleSsePayload;

      es.onerror = () => {
        try { es.close(); } catch { /* noop */ }
        state.sse = null;
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    if (!isPaired()) return;
    state.transport = 'RECONNECTING';
    setConnectionStatus('reconnecting', 'RETRYING');
    const delayMs = Math.min(20000, 1500 * Math.pow(2, Math.min(state.reconnectAttempt, 4)));
    state.reconnectAttempt += 1;
    state.reconnectTimer = setTimeout(() => connectLiveChannel(), delayMs);
  }

  // Quick Playbooks Strip (v2.0)
  async function loadPlaybooks() {
    if (!dom.quickPlaybooksStrip) return;
    try {
      const res = await apiFetch('/api/playbooks');
      const list = Array.isArray(res) ? res : (res.playbooks || res.items || []);
      state.playbooks = list.filter((p) => p && (p.id || p.playbookId));
      renderPlaybooks();
    } catch {
      renderPlaybooks();
    }
  }

  function renderPlaybooks() {
    if (!dom.quickPlaybooksStrip) return;
    if (!state.playbooks || state.playbooks.length === 0) {
      dom.quickPlaybooksStrip.innerHTML = '<div class="playbook-empty">No saved playbooks yet — create one in Desktop Studio</div>';
      return;
    }

    dom.quickPlaybooksStrip.innerHTML = state.playbooks.map((pb) => {
      const id = String(pb.id || pb.playbookId);
      const name = pb.name || pb.title || `Playbook ${id.slice(0, 6)}`;
      const isRunning = state.runningPlaybookId === id;
      const isScheduled = Boolean(
        pb.scheduleEnabled
        || (pb.enabled && (Number(pb.scheduleIntervalMs) > 0 || pb.scheduleCron || pb.nextRunAt))
      );
      return `
        <button
          type="button"
          class="playbook-chip${isRunning ? ' running' : ''}"
          data-run-playbook="${escapeAttr(id)}"
          ${isRunning ? 'disabled' : ''}
          title="${escapeAttr(pb.description || pb.prompt || name)}"
        >
          <span class="playbook-play-icon" aria-hidden="true">${isRunning ? '…' : '▶'}</span>
          <span>${escapeHtml(isRunning ? `Running ${name}` : name)}</span>
          ${isScheduled ? '<span class="playbook-sched-tag">AUTO</span>' : ''}
        </button>
      `;
    }).join('');
  }

  async function triggerPlaybook(playbookId) {
    const pb = state.playbooks.find((p) => String(p.id || p.playbookId) === String(playbookId));
    const name = pb?.name || pb?.title || playbookId;
    state.runningPlaybookId = String(playbookId);
    renderPlaybooks();

    ingestPushEvent({
      type: 'info',
      title: `Playbook Triggered: ${name}`,
      body: pb?.description || pb?.prompt || 'Running saved workflow from Mobile Companion.',
      fromUser: true,
      timestamp: Date.now()
    }, false);

    try {
      const res = await apiFetch(`/api/playbooks/${encodeURIComponent(playbookId)}/run`, {
        method: 'POST',
        body: { source: 'mobile-pwa', isScheduled: false }
      });
      const runStatus = res?.taskResult?.status || res?.run?.status || res?.status || '';
      const isPaused = runStatus === 'pending_approval'
        || runStatus === 'paused_for_approval'
        || Boolean(res?.taskResult?.requiresApproval || res?.requiresApproval);
      const statusText = isPaused
        ? 'Paused for Firewall HITL approval — check Approvals tab.'
        : (res?.taskResult?.reply || res?.run?.summary || res?.reply || res?.summary || res?.message || `Playbook "${name}" executed.`);
      showToast(
        `Playbook: ${name}`,
        statusText,
        isPaused ? 'danger' : 'amber',
        isPaused ? () => switchTab('approvals') : null
      );
      dom.voiceHint.textContent = isPaused
        ? `Playbook "${name}" paused for approval.`
        : `Ran playbook: ${name}`;
      await syncHistoryAndApprovals();
    } catch (err) {
      showToast('Playbook Failed', err.message, 'danger');
      dom.voiceHint.textContent = `Playbook failed: ${err.message}`;
    } finally {
      state.runningPlaybookId = null;
      renderPlaybooks();
    }
  }

  async function syncHistoryAndApprovals() {
    loadPlaybooks();
    if (!isPaired()) return;
    try {
      const msgRes = await apiFetch('/api/mobile/messages');
      const items = Array.isArray(msgRes) ? msgRes : (msgRes.messages || msgRes.items || []);
      items.forEach((raw) => ingestPushEvent(raw, false));
    } catch {
      // Ignore transient history sync failure
    }
    try {
      const appRes = await apiFetch('/api/firewall/approvals');
      const list = Array.isArray(appRes) ? appRes : (appRes.approvals || appRes.pending || []);
      state.approvals = list.map(normalizeApproval).filter(Boolean).sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));
      renderApprovals();
    } catch {
      // Ignore transient approval sync failure
    }
  }

  // Voice Note Recording + Live Canvas Amber Waveform
  function drawIdleWaveform() {
    const canvas = dom.waveformCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    const bars = 32;
    const gap = 4;
    const barW = (width - gap * (bars - 1)) / bars;
    const midY = height / 2;

    for (let i = 0; i < bars; i++) {
      const h = 6 + Math.sin(i * 0.45) * 4;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      roundRect(ctx, i * (barW + gap), midY - h / 2, barW, h, 3);
    }
  }

  function startWaveformLoop() {
    const canvas = dom.waveformCanvas;
    const ctx = canvas.getContext('2d');
    const analyser = state.analyser;
    const data = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    function frame() {
      if (!state.mediaRecorder || state.mediaRecorder.state !== 'recording') {
        drawIdleWaveform();
        return;
      }
      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);
      if (analyser && data) {
        analyser.getByteFrequencyData(data);
      }

      const bars = 32;
      const gap = 4;
      const barW = (width - gap * (bars - 1)) / bars;
      const midY = height / 2;
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#FBBF24');
      grad.addColorStop(0.5, '#F59E0B');
      grad.addColorStop(1, '#D97706');
      ctx.fillStyle = grad;

      for (let i = 0; i < bars; i++) {
        const idx = data ? Math.floor((i / bars) * data.length * 0.65) : 0;
        const amp = data ? data[idx] / 255 : 0.25 + Math.random() * 0.4;
        const h = Math.max(6, amp * height * 0.92);
        roundRect(ctx, i * (barW + gap), midY - h / 2, barW, h, 3);
      }
      state.waveFrameId = requestAnimationFrame(frame);
    }

    state.waveFrameId = requestAnimationFrame(frame);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }

  async function toggleVoiceRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
      state.discardOnStop = false;
      state.mediaRecorder.stop();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      dom.voiceHint.textContent = 'Microphone API unavailable here — use Demo Voice Note or Quick Command.';
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.mediaStream = stream;
      state.audioChunks = [];
      state.discardOnStop = false;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      state.mediaRecorder = recorder;

      // Live Web Audio Analyser for canvas waveform
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        state.audioCtx = new AudioCtx();
        const src = state.audioCtx.createMediaStreamSource(stream);
        state.analyser = state.audioCtx.createAnalyser();
        state.analyser.fftSize = 128;
        src.connect(state.analyser);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) state.audioChunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const durationMs = Math.max(300, Date.now() - state.recordStartedAt);
        cleanupRecordingUI();
        if (state.discardOnStop) {
          dom.voiceHint.textContent = 'Voice note discarded.';
          return;
        }
        const blob = new Blob(state.audioChunks, { type: recorder.mimeType || 'audio/webm' });
        await uploadVoiceBlob(blob, durationMs);
      };

      recorder.start(150);
      state.recordStartedAt = Date.now();
      dom.voiceStage.classList.add('recording');
      dom.voiceStageTitle.textContent = 'CAPTURING VOICE NOTE';
      dom.micIcon.classList.add('hidden');
      dom.stopIcon.classList.remove('hidden');
      dom.cancelRecordBtn.classList.remove('hidden');
      dom.voiceHint.textContent = 'Tap orb again to send to Harley';

      state.recordTimerId = setInterval(() => {
        const sec = Math.floor((Date.now() - state.recordStartedAt) / 1000);
        const m = String(Math.floor(sec / 60)).padStart(2, '0');
        const s = String(sec % 60).padStart(2, '0');
        dom.voiceTimer.textContent = `${m}:${s}`;
      }, 200);

      startWaveformLoop();
    } catch (err) {
      dom.voiceHint.textContent = `Mic permission denied (${err.message}). Use Demo Voice Note or Quick Command.`;
    }
  }

  function cleanupRecordingUI() {
    if (state.recordTimerId) {
      clearInterval(state.recordTimerId);
      state.recordTimerId = null;
    }
    if (state.waveFrameId) {
      cancelAnimationFrame(state.waveFrameId);
      state.waveFrameId = null;
    }
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach((t) => t.stop());
      state.mediaStream = null;
    }
    if (state.audioCtx) {
      try { state.audioCtx.close(); } catch { /* noop */ }
      state.audioCtx = null;
      state.analyser = null;
    }
    state.mediaRecorder = null;
    dom.voiceStage.classList.remove('recording');
    dom.voiceStageTitle.textContent = 'VOICE CONSOLE';
    dom.voiceTimer.textContent = 'READY';
    dom.micIcon.classList.remove('hidden');
    dom.stopIcon.classList.add('hidden');
    dom.cancelRecordBtn.classList.add('hidden');
    drawIdleWaveform();
  }

  async function uploadVoiceBlob(blob, durationMs) {
    dom.voiceHint.textContent = 'Uploading voice note to Harley Gateway...';
    const base64 = await blobToBase64(blob);
    await dispatchVoicePayload({
      audioBase64: base64,
      mimeType: blob.type || 'audio/webm',
      durationMs,
      deviceId: state.config.deviceId
    }, `Voice clip (${(durationMs / 1000).toFixed(1)}s) sent to Harley.`);
  }

  async function sendDemoVoiceNote() {
    // Minimal 44-byte silent WAV header encoded in base64 + realistic transcript fallback
    const silentWavBase64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
    const sampleTranscript = 'Harley, check my open browser tabs and summarize the latest status.';
    await dispatchVoicePayload({
      audioBase64: silentWavBase64,
      mimeType: 'audio/wav',
      durationMs: 1800,
      transcript: sampleTranscript,
      deviceId: state.config.deviceId
    }, `Demo voice note: "${sampleTranscript}"`);
  }

  async function dispatchVoicePayload(payload, localSummary) {
    ingestPushEvent({
      type: 'info',
      title: payload.audioBase64 ? 'Voice Note Sent' : 'Quick Command',
      body: localSummary,
      fromUser: true,
      timestamp: Date.now()
    }, false);

    try {
      const resp = await apiFetch('/api/mobile/voice-note', {
        method: 'POST',
        body: payload
      });
      dom.voiceHint.textContent = resp.transcript
        ? `Transcribed: "${resp.transcript}"`
        : (resp.message || 'Task queued by Harley.');
      await syncHistoryAndApprovals();
    } catch (err) {
      dom.voiceHint.textContent = `Upload failed: ${err.message}`;
      showToast('Voice Dispatch Failed', err.message, 'danger');
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const idx = result.indexOf(',');
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to encode audio blob'));
      reader.readAsDataURL(blob);
    });
  }

  // Pairing & Diagnostics
  async function handlePairSubmit(event) {
    event.preventDefault();
    const origin = cleanOrigin(dom.gatewayOriginInput.value);
    const code = dom.pairingCodeInput.value.trim();
    const deviceName = dom.deviceNameInput.value.trim() || 'Harley Mobile PWA';

    if (!code || code.length < 4) {
      dom.pairFeedback.textContent = 'Enter the 6-digit pairing code shown in Harley Desktop.';
      return;
    }

    dom.pairFeedback.textContent = `Pairing with ${origin}...`;
    try {
      const res = await apiFetch('/api/mobile/pair', {
        origin,
        method: 'POST',
        body: {
          code,
          deviceId: state.config.deviceId,
          deviceName,
          platform: 'mobile-pwa'
        }
      });

      const token = res.token || res.deviceToken || '';
      if (!token) throw new Error(res.message || 'Gateway did not return a pairing token');

      state.config = {
        ...state.config,
        origin,
        token,
        hmacSecret: res.hmacSecret || res.secret || token,
        deviceId: res.deviceId || state.config.deviceId,
        deviceName,
        fingerprint: res.fingerprint || res.securityFingerprint || `SHA256:${token.slice(0, 12).toUpperCase()}`
      };
      saveConfig();
      dom.pairingCodeInput.value = '';
      dom.pairFeedback.textContent = 'Paired successfully! Connecting live push channel...';
      connectLiveChannel();
      await pingGateway();
    } catch (err) {
      dom.pairFeedback.textContent = `Pairing failed: ${err.message}`;
    }
  }

  async function fetchLocalPairingInfo() {
    const origin = cleanOrigin(dom.gatewayOriginInput.value);
    dom.pairFeedback.textContent = 'Querying gateway pairing info...';
    try {
      const info = await apiFetch('/api/mobile/pairing-info', { origin });
      const code = info.pairingCode || info.code || '';
      if (code) {
        dom.pairingCodeInput.value = String(code);
        dom.pairFeedback.textContent = `Loaded pairing code (${code}). Tap Pair Device to link.`;
      } else {
        dom.pairFeedback.textContent = 'Gateway reachable. Enter the 6-digit code shown on Desktop.';
      }
    } catch (err) {
      dom.pairFeedback.textContent = `Could not fetch pairing info: ${err.message}`;
    }
  }

  async function pingGateway() {
    const origin = cleanOrigin(dom.gatewayOriginInput.value || state.config.origin);
    const started = performance.now();
    try {
      const res = await apiFetch('/api/health', { origin });
      const ms = Math.round(performance.now() - started);
      dom.diagHealth.textContent = `ONLINE (${ms}ms)`;
      dom.pairFeedback.textContent = `Gateway v${res.version || '2.0.0'} healthy (${ms}ms).`;
    } catch (err) {
      dom.diagHealth.textContent = 'OFFLINE';
      dom.pairFeedback.textContent = `Health check failed: ${err.message}`;
    }
  }

  async function sendTestPush() {
    try {
      await apiFetch('/api/mobile/push-test', {
        method: 'POST',
        body: { deviceId: state.config.deviceId, source: 'mobile-pwa' }
      });
      dom.pairFeedback.textContent = 'Test push notification dispatched by Gateway.';
    } catch (err) {
      dom.pairFeedback.textContent = `Push test failed: ${err.message}`;
    }
  }

  function unpairDevice() {
    disconnectLiveTransports();
    state.config = {
      ...state.config,
      token: '',
      hmacSecret: '',
      fingerprint: ''
    };
    saveConfig();
    state.transport = 'UNPAIRED';
    setConnectionStatus('offline', 'UNPAIRED');
    dom.pairFeedback.textContent = 'Unpaired and cleared local device token.';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  // Wire Event Listeners
  function bindEvents() {
    dom.navItems.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    dom.goPairBtn.addEventListener('click', () => switchTab('pairing'));
    dom.notifPermBtn.addEventListener('click', requestNotifications);
    dom.micOrbBtn.addEventListener('click', toggleVoiceRecording);
    dom.cancelRecordBtn.addEventListener('click', () => {
      if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
        state.discardOnStop = true;
        state.mediaRecorder.stop();
      }
    });
    dom.demoVoiceBtn.addEventListener('click', sendDemoVoiceNote);

    dom.quickCommandForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const text = dom.quickCommandInput.value.trim();
      if (!text) return;
      dom.quickCommandInput.value = '';
      await dispatchVoicePayload({
        audioBase64: null,
        mimeType: 'text/plain',
        durationMs: 0,
        transcript: text,
        deviceId: state.config.deviceId
      }, text);
    });

    // Event delegation for inline & Approvals tab Approve/Deny buttons + Quick Playbooks chips
    document.addEventListener('click', (ev) => {
      const decideBtn = ev.target.closest('button[data-decide]');
      if (decideBtn) {
        const approvalId = decideBtn.getAttribute('data-id');
        const approved = decideBtn.getAttribute('data-decide') === 'approve';
        if (approvalId) {
          submitDecision(approvalId, approved);
        }
        return;
      }

      const playbookBtn = ev.target.closest('button[data-run-playbook]');
      if (playbookBtn) {
        const playbookId = playbookBtn.getAttribute('data-run-playbook');
        if (playbookId) {
          triggerPlaybook(playbookId);
        }
      }
    });

    if (dom.refreshPlaybooksBtn) {
      dom.refreshPlaybooksBtn.addEventListener('click', loadPlaybooks);
    }
    dom.refreshApprovalsBtn.addEventListener('click', syncHistoryAndApprovals);
    dom.pairForm.addEventListener('submit', handlePairSubmit);
    dom.autoFetchCodeBtn.addEventListener('click', fetchLocalPairingInfo);
    dom.pingGatewayBtn.addEventListener('click', pingGateway);
    dom.testPushBtn.addEventListener('click', sendTestPush);
    dom.unpairBtn.addEventListener('click', unpairDevice);
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      state.swRegistration = await navigator.serviceWorker.register('/mobile/sw.js', { scope: '/mobile/' });
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data?.type === 'HARLEY_NAVIGATE' && ev.data.route) {
          switchTab(ev.data.route);
        } else if (ev.data?.type === 'HARLEY_APPROVAL_DECIDED') {
          const { approvalId, approved } = ev.data;
          state.approvals = state.approvals.map((a) =>
            a.id === approvalId ? { ...a, status: approved ? 'approved' : 'denied' } : a
          );
          renderApprovals();
        }
      });
    } catch {
      // SW registration may be skipped on plain HTTP non-localhost IPs; native Notification fallback still works
    }
  }

  // Bootstrap
  function init() {
    bindEvents();
    syncPairingUI();
    syncNotificationUI();
    drawIdleWaveform();
    registerServiceWorker();
    pingGateway();
    loadPlaybooks();
    if (isPaired()) {
      connectLiveChannel();
    } else {
      setConnectionStatus('offline', 'UNPAIRED');
    }
  }

  init();
})();
