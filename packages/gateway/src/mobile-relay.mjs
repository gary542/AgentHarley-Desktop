import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { EventEmitter } from 'node:events';

function makeId(prefix = 'mob') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function generateSixDigitCode() {
  const num = crypto.randomInt(100000, 999999);
  return String(num);
}

function getLocalLanIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function extensionForMime(mimeType = 'audio/m4a') {
  const lower = String(mimeType).toLowerCase();
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3';
  if (lower.includes('aac') || lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  return 'bin';
}

/**
 * MobileRelay manages the Android Companion APK & Mobile PWA channel:
 *  - 6-digit pairing code & QR payload -> HMAC-signed device tokens
 *  - Voice note ingestion (base64 JSON, raw audio, or multipart) -> saved to .harley-data/voice-notes/
 *  - Speech-to-text transcription via ModelRouter.transcribeAudio()
 *  - Firewall evaluation + AgentOrchestrator dispatch
 *  - Real-time push notification delivery over `/ws/mobile`, SSE `/api/mobile/events`,
 *    and durable in-memory + disk-backed message history for offline Android sync.
 */
export class MobileRelay extends EventEmitter {
  constructor(options = {}) {
    super();
    this.dataDir = options.dataDir || path.resolve(process.cwd(), '.harley-data');
    this.voiceNotesDir = path.join(this.dataDir, 'voice-notes');
    this.signingKeyPath = path.join(this.dataDir, '.mobile-signing.key');
    this.storage = options.storage || null;
    this.firewall = options.firewall || null;
    this.modelRouter = options.modelRouter || null;
    this.orchestrator = options.orchestrator || null;
    this.bridgeHub = options.bridgeHub || null;
    this.host = options.host || '127.0.0.1';
    this.port = options.port || 4789;

    fs.mkdirSync(this.voiceNotesDir, { recursive: true });

    this.signingSecret = options.signingSecret || this._loadOrCreateSigningSecret();
    this.pairingCode = generateSixDigitCode();
    this.pairingCodeExpiresAt = Date.now() + 30 * 60 * 1000; // 30 mins
    this.fingerprint = crypto
      .createHash('sha256')
      .update(this.signingSecret)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();

    /** @type {Map<string, object>} deviceId -> device info */
    this.pairedDevices = new Map();
    /** @type {Map<string, { id: string, deviceId: string, socket: any, connectedAt: string }>} */
    this.wsClients = new Map();
    /** @type {Set<{ res: any, deviceId: string }>} */
    this.sseClients = new Set();
    /** @type {Array<object>} */
    this.messages = [];
    /** @type {Array<object>} */
    this.voiceNotes = [];

    if (this.storage) {
      this.hydrateFromStorage(this.storage);
    }
  }

  _loadOrCreateSigningSecret() {
    try {
      if (fs.existsSync(this.signingKeyPath)) {
        const raw = fs.readFileSync(this.signingKeyPath, 'utf8').trim();
        if (raw.length >= 64 && /^[0-9a-f]+$/i.test(raw)) {
          return Buffer.from(raw, 'hex');
        }
      }
    } catch {
      // fall through to recreate key
    }

    const secret = crypto.randomBytes(32);
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.signingKeyPath, secret.toString('hex'), { mode: 0o600 });
      try {
        fs.chmodSync(this.signingKeyPath, 0o600);
      } catch {
        // ignore chmod failures on non-POSIX filesystems
      }
    } catch {
      // fallback to ephemeral key if disk write fails
    }
    return secret;
  }

  attachStorage(storage) {
    this.storage = storage || null;
    if (this.storage) {
      this.hydrateFromStorage(this.storage);
    }
  }

  hydrateFromStorage(storage = this.storage) {
    if (!storage) return;
    try {
      if (typeof storage.listPairedDevices === 'function') {
        const devices = storage.listPairedDevices() || [];
        for (const dev of devices) {
          if (dev?.deviceId) {
            this.pairedDevices.set(dev.deviceId, dev);
          }
        }
      }
      if (typeof storage.listMobileMessages === 'function') {
        const savedMsgs = storage.listMobileMessages(500) || [];
        const existingIds = new Set(this.messages.map((m) => m.id));
        const merged = [...this.messages];
        for (const m of savedMsgs) {
          if (m?.id && !existingIds.has(m.id)) {
            existingIds.add(m.id);
            merged.push(m);
          }
        }
        merged.sort((a, b) => Date.parse(a.timestamp || 0) - Date.parse(b.timestamp || 0));
        this.messages = merged.slice(-500);
      }
    } catch {
      // Do not crash startup on storage hydration error
    }
  }

  setOrchestrator(orchestrator) {
    this.orchestrator = orchestrator;
  }

  setPort(port) {
    this.port = port;
  }

  /**
   * Sign a compact device token using HMAC-SHA256.
   */
  issueDeviceToken(deviceId, deviceName) {
    const payload = Buffer.from(
      JSON.stringify({
        did: deviceId,
        name: deviceName,
        iat: Date.now(),
      }),
      'utf8'
    ).toString('base64url');

    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');

    return `hly_mob_${payload}.${sig}`;
  }

  verifyDeviceToken(token) {
    if (!token || typeof token !== 'string' || !token.startsWith('hly_mob_')) {
      return null;
    }
    const raw = token.slice('hly_mob_'.length);
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;

    const expected = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');

    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!decoded?.did || !this.pairedDevices.has(decoded.did)) {
        return null;
      }
      return decoded;
    } catch {
      return null;
    }
  }

  rotatePairingCode() {
    this.pairingCode = generateSixDigitCode();
    this.pairingCodeExpiresAt = Date.now() + 30 * 60 * 1000;
    return this.getPairingInfo();
  }

  getPairingInfo(requestHost) {
    if (Date.now() > this.pairingCodeExpiresAt) {
      this.pairingCode = generateSixDigitCode();
      this.pairingCodeExpiresAt = Date.now() + 30 * 60 * 1000;
    }
    const lanHost = requestHost || (this.host === '0.0.0.0' ? getLocalLanIp() : this.host);
    const displayHost = lanHost.includes(':') ? lanHost : `${lanHost}:${this.port}`;
    const httpUrl = `http://${displayHost}`;
    const wsUrl = `ws://${displayHost}/ws/mobile`;

    const qrPayload = JSON.stringify({
      type: 'harley-mobile-pair',
      version: 1,
      host: httpUrl,
      wsUrl,
      code: this.pairingCode,
      fingerprint: this.fingerprint,
    });

    return {
      code: this.pairingCode,
      pairingCode: this.pairingCode,
      expiresAt: new Date(this.pairingCodeExpiresAt).toISOString(),
      host: lanHost,
      port: this.port,
      httpUrl,
      wsUrl,
      mobileWebUrl: `${httpUrl}/mobile`,
      fingerprint: this.fingerprint,
      qrPayload,
      connectedClients: this.wsClients.size + this.sseClients.size,
      pairedDevices: Array.from(this.pairedDevices.values()).map((d) => ({
        deviceId: d.deviceId,
        deviceName: d.deviceName,
        platform: d.platform,
        pairedAt: d.pairedAt,
        lastSeenAt: d.lastSeenAt,
      })),
    };
  }

  /**
   * Pair an Android APK or Mobile PWA client using the 6-digit pairing code (or QR JSON payload).
   */
  pairDevice({ code, pairingCode, qrPayload, deviceName = 'Harley Android Companion', platform = 'android' } = {}) {
    let candidateCode = String(code || pairingCode || '').trim();
    if (!candidateCode && qrPayload) {
      try {
        const parsed = typeof qrPayload === 'string' ? JSON.parse(qrPayload) : qrPayload;
        candidateCode = String(parsed.code || parsed.pairingCode || '').trim();
      } catch {
        // invalid QR payload
      }
    }

    if (!candidateCode || candidateCode !== this.pairingCode) {
      return { ok: false, error: 'Invalid or expired 6-digit pairing code' };
    }
    if (Date.now() > this.pairingCodeExpiresAt) {
      return { ok: false, error: 'Pairing code expired; refresh pairing info on desktop' };
    }

    const deviceId = makeId('dev');
    const token = this.issueDeviceToken(deviceId, deviceName);
    const device = {
      deviceId,
      deviceName: String(deviceName).slice(0, 80),
      platform: String(platform).slice(0, 32),
      pairedAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      tokenHash: crypto.createHash('sha256').update(token).digest('hex').slice(0, 16),
    };

    this.pairedDevices.set(deviceId, device);
    if (this.storage && typeof this.storage.savePairedDevice === 'function') {
      try {
        this.storage.savePairedDevice(device);
      } catch {
        // non-fatal persistence error
      }
    }

    this.pushNotification({
      type: 'info',
      title: 'Harley Companion Paired',
      body: `${device.deviceName} is now linked to your Harley Desktop Gateway.`,
      metadata: { deviceId, platform: device.platform },
    });

    if (this.bridgeHub) {
      this.bridgeHub.broadcastToDesktop({
        type: 'mobile.paired',
        device: {
          deviceId: device.deviceId,
          deviceName: device.deviceName,
          platform: device.platform,
          pairedAt: device.pairedAt,
        },
        timestamp: new Date().toISOString(),
      });
    }

    return {
      ok: true,
      deviceId,
      deviceName: device.deviceName,
      platform: device.platform,
      deviceToken: token,
      token,
      fingerprint: this.fingerprint,
      wsUrl: `ws://${this.host}:${this.port}/ws/mobile?token=${encodeURIComponent(token)}`,
    };
  }

  /**
   * Handle an incoming Mobile WebSocket connection on `/ws/mobile`.
   */
  handleMobileWsConnection(socket, meta = {}) {
    const token = meta.token || '';
    const decoded = token ? this.verifyDeviceToken(token) : null;
    const isLoopback = meta.isLoopback !== false;

    // Require valid device token if provided or if connecting from non-loopback network
    if ((token && !decoded) || (!decoded && !isLoopback && this.pairedDevices.size > 0)) {
      this._safeSend(socket, {
        event: 'error',
        error: 'Invalid mobile device token',
      });
      if (typeof socket.close === 'function') {
        socket.close(4001, 'Unauthorized');
      }
      return null;
    }

    const clientId = makeId('mws');
    const deviceId = decoded?.did || 'local-pwa';
    const record = {
      id: clientId,
      deviceId,
      socket,
      connectedAt: new Date().toISOString(),
    };
    this.wsClients.set(clientId, record);

    if (decoded && this.pairedDevices.has(decoded.did)) {
      const dev = this.pairedDevices.get(decoded.did);
      dev.lastSeenAt = new Date().toISOString();
      if (this.storage && typeof this.storage.savePairedDevice === 'function') {
        try {
          this.storage.savePairedDevice(dev);
        } catch {
          // ignore
        }
      }
    }

    this._safeSend(socket, {
      event: 'connected',
      clientId,
      deviceId,
      fingerprint: this.fingerprint,
      recentMessages: this.messages.slice(-20),
      timestamp: new Date().toISOString(),
    });

    if (typeof socket.on === 'function') {
      socket.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
        } catch {
          return;
        }
        if (msg.type === 'ping' || msg.method === 'ping') {
          this._safeSend(socket, { event: 'pong', timestamp: new Date().toISOString() });
        } else if (msg.type === 'sync') {
          this._safeSend(socket, {
            event: 'sync',
            messages: this.getMessages({ since: msg.since, limit: msg.limit || 50 }),
          });
        } else if (msg.type === 'approval_decision' && msg.approvalId) {
          this.emit('approval_decision', {
            approvalId: msg.approvalId,
            approved: Boolean(msg.approved),
            actor: `mobile:${deviceId}`,
          });
        }
      });

      socket.on('close', () => {
        this.wsClients.delete(clientId);
      });

      socket.on('error', () => {});
    }

    return clientId;
  }

  /**
   * Register an HTTP Server-Sent Events (SSE) client on `GET /api/mobile/events`.
   */
  attachSseClient(req, res, deviceId = 'local-pwa') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const entry = { res, deviceId };
    this.sseClients.add(entry);

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, deviceId, timestamp: new Date().toISOString() })}\n\n`);

    const keepalive = setInterval(() => {
      try {
        res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepalive);
        this.sseClients.delete(entry);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepalive);
      this.sseClients.delete(entry);
    });
  }

  /**
   * Broadcast a structured push notification to all connected Android WS + SSE clients
   * AND persist in message history for offline sync.
   */
  pushNotification({
    type = 'info',
    title = 'Harley Update',
    body = '',
    taskId = null,
    approvalId = null,
    riskScore = null,
    mutationPreview = null,
    metadata = {},
  }) {
    const resolvedPreview = mutationPreview || metadata?.mutationPreview || null;
    const notification = {
      id: makeId('push'),
      event: 'push',
      type, // task_started | task_progress | approval_required | task_completed | firewall_alert | info
      title: String(title),
      body: String(body),
      taskId,
      approvalId,
      riskScore,
      ...(resolvedPreview ? { mutationPreview: resolvedPreview } : {}),
      metadata: resolvedPreview ? { ...metadata, mutationPreview: resolvedPreview } : metadata,
      timestamp: new Date().toISOString(),
    };

    this.messages.push(notification);
    if (this.messages.length > 500) {
      this.messages.splice(0, this.messages.length - 500);
    }

    if (this.storage && typeof this.storage.saveMobileMessage === 'function') {
      try {
        this.storage.saveMobileMessage(notification);
      } catch {
        // non-fatal persistence error
      }
    }

    const serialized = JSON.stringify(notification);

    // 1. Push over WebSocket (/ws/mobile)
    for (const client of this.wsClients.values()) {
      this._safeSendRaw(client.socket, serialized);
    }

    // 2. Push over SSE (/api/mobile/events)
    for (const client of this.sseClients) {
      try {
        client.res.write(`event: push\nid: ${notification.id}\ndata: ${serialized}\n\n`);
      } catch {
        this.sseClients.delete(client);
      }
    }

    // 3. Mirror to Desktop UI so the Mobile Channel view updates in real time
    if (this.bridgeHub) {
      this.bridgeHub.broadcastToDesktop({
        type: 'mobile.push_sent',
        notification,
        timestamp: notification.timestamp,
      });
    }

    this.emit('push', notification);
    return notification;
  }

  getMessages({ since, limit = 50 } = {}) {
    let list = this.messages;
    if (since) {
      const idx = list.findIndex((m) => m.id === since);
      if (idx >= 0) {
        list = list.slice(idx + 1);
      } else {
        const sinceTs = Date.parse(since);
        if (!Number.isNaN(sinceTs)) {
          list = list.filter((m) => Date.parse(m.timestamp) > sinceTs);
        }
      }
    }
    const max = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return list.slice(-max);
  }

  /**
   * Ingest a voice note from Android APK or Mobile PWA:
   * 1. Save audio safely to `.harley-data/voice-notes/`
   * 2. Transcribe via `ModelRouter.transcribeAudio()` (or use supplied transcript)
   * 3. Scan transcript through Harley Agent Firewall
   * 4. Submit task to AgentOrchestrator & push live notifications back to Android
   */
  async ingestVoiceNote({
    audioBuffer = null,
    audioBase64 = null,
    mimeType = 'audio/m4a',
    durationMs = 0,
    transcript = '',
    deviceId = 'mobile-device',
    sessionId = null,
    target = 'auto',
  } = {}) {
    const noteId = makeId('vn');
    let savedPath = null;
    let byteLength = 0;

    let buffer = audioBuffer;
    if (!buffer && typeof audioBase64 === 'string' && audioBase64.trim()) {
      const cleaned = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
      buffer = Buffer.from(cleaned, 'base64');
    }

    if (buffer && Buffer.isBuffer(buffer) && buffer.length > 0) {
      const ext = extensionForMime(mimeType);
      const safeFileName = `${noteId}.${ext}`;
      savedPath = path.join(this.voiceNotesDir, safeFileName);
      fs.writeFileSync(savedPath, buffer);
      byteLength = buffer.length;
    }

    // Run Speech-to-Text via ModelRouter if transcript not provided
    let finalTranscript = String(transcript || '').trim();
    let sttProvider = finalTranscript ? 'client-transcript' : 'local-fallback';

    if (!finalTranscript && buffer && buffer.length > 0 && this.modelRouter && typeof this.modelRouter.transcribeAudio === 'function') {
      try {
        const sttRes = await this.modelRouter.transcribeAudio({
          audioBuffer: buffer,
          base64Audio: buffer.toString('base64'),
          mimeType,
          filename: savedPath ? path.basename(savedPath) : undefined,
          transcriptHint: transcript || undefined,
        });
        if (sttRes && typeof sttRes.text === 'string' && sttRes.text.trim()) {
          finalTranscript = sttRes.text.trim();
          sttProvider = sttRes.provider || sttRes.model || sttRes.engine || 'model-router-stt';
        }
      } catch (err) {
        sttProvider = `stt-fallback (${err.message})`;
      }
    }

    if (!finalTranscript) {
      finalTranscript = '[Voice note received — no speech transcript detected; please check STT provider key or resend]';
    }

    const noteRecord = {
      id: noteId,
      deviceId,
      mimeType,
      durationMs: Number(durationMs) || 0,
      bytes: byteLength,
      savedPath: savedPath ? path.relative(process.cwd(), savedPath) : null,
      transcript: finalTranscript,
      sttProvider,
      createdAt: new Date().toISOString(),
    };
    this.voiceNotes.unshift(noteRecord);
    if (this.voiceNotes.length > 100) this.voiceNotes.length = 100;

    // Notify Desktop UI of incoming Android voice note
    if (this.bridgeHub) {
      this.bridgeHub.broadcastToDesktop({
        type: 'mobile.voice_note',
        voiceNote: noteRecord,
        timestamp: noteRecord.createdAt,
      });
    }

    // Push immediate acknowledgement to Android
    this.pushNotification({
      type: 'task_started',
      title: 'Voice Note Received',
      body: `"${finalTranscript.slice(0, 120)}${finalTranscript.length > 120 ? '...' : ''}"`,
      metadata: { voiceNoteId: noteId, sttProvider, durationMs: noteRecord.durationMs },
    });

    // Dispatch to AgentOrchestrator (which scans through Firewall, runs ReAct loop, and pushes progress/completion)
    if (!this.orchestrator) {
      return {
        ok: true,
        voiceNote: noteRecord,
        transcript: finalTranscript,
        status: 'recorded',
      };
    }

    const taskResult = await this.orchestrator.runTask({
      prompt: finalTranscript,
      source: 'android_voice',
      sessionId: sessionId || `mobile_${deviceId}`,
      target,
      metadata: {
        voiceNoteId: noteId,
        deviceId,
        durationMs: noteRecord.durationMs,
        sttProvider,
      },
    });

    return {
      ok: taskResult.ok,
      voiceNote: noteRecord,
      transcript: finalTranscript,
      taskId: taskResult.taskId,
      sessionId: taskResult.sessionId,
      status: taskResult.status,
      verdict: taskResult.verdict,
      riskScore: taskResult.riskScore,
      approvalId: taskResult.approvalId,
      reply: taskResult.reply,
      modelUsed: taskResult.modelUsed,
      steps: taskResult.steps,
      firewall: taskResult.firewall,
    };
  }

  getStatus() {
    return {
      pairingCode: this.pairingCode,
      fingerprint: this.fingerprint,
      pairedDeviceCount: this.pairedDevices.size,
      connectedWsClients: this.wsClients.size,
      connectedSseClients: this.sseClients.size,
      totalMessages: this.messages.length,
      recentVoiceNotes: this.voiceNotes.slice(0, 15),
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
      // Ignore closed socket errors
    }
  }
}
