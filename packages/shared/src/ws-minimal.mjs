import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import tls from 'node:tls';
import { MAX_WS_PAYLOAD_BYTES } from './protocol.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export const WS_READY_STATE = Object.freeze({
  CONNECTING: 0,
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
});

export const WS_OPCODES = Object.freeze({
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
});

export function computeAcceptKey(secWebSocketKey) {
  return crypto
    .createHash('sha1')
    .update(`${String(secWebSocketKey).trim()}${WS_GUID}`)
    .digest('base64');
}

/**
 * Extract authentication token from an HTTP upgrade request.
 * Checks `?token=...`, `Authorization: Bearer ...`, `X-Harley-Token`, and `Sec-WebSocket-Protocol`.
 */
export function extractAuthToken(req) {
  if (!req) return null;

  try {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const queryToken = parsed.searchParams.get('token');
    if (queryToken && queryToken.trim().length > 0) {
      return queryToken.trim();
    }
  } catch {
    // ignore malformed URL
  }

  const headers = req.headers || {};
  const auth = headers.authorization || headers.Authorization;
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }

  const customHeader = headers['x-harley-token'] || headers['X-Harley-Token'];
  if (typeof customHeader === 'string' && customHeader.trim().length > 0) {
    return customHeader.trim();
  }

  const proto = headers['sec-websocket-protocol'];
  if (typeof proto === 'string') {
    const parts = proto.split(',').map((s) => s.trim());
    for (const part of parts) {
      if (part.startsWith('bearer.')) return part.slice(7);
      if (part.startsWith('harley-token.')) return part.slice(13);
    }
  }

  return null;
}

/**
 * Encode a single RFC 6455 WebSocket frame.
 */
export function encodeFrame(payload, { opcode = WS_OPCODES.TEXT, fin = true, mask = false } = {}) {
  const data = Buffer.isBuffer(payload)
    ? payload
    : payload instanceof Uint8Array
      ? Buffer.from(payload)
      : Buffer.from(String(payload ?? ''), 'utf8');

  const length = data.length;
  let headerLen = 2;
  if (length >= 126 && length <= 0xffff) {
    headerLen += 2;
  } else if (length > 0xffff) {
    headerLen += 8;
  }

  const maskLen = mask ? 4 : 0;
  const frame = Buffer.allocUnsafe(headerLen + maskLen + length);

  frame[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);

  let offset = 2;
  const maskBit = mask ? 0x80 : 0x00;

  if (length < 126) {
    frame[1] = maskBit | length;
  } else if (length <= 0xffff) {
    frame[1] = maskBit | 126;
    frame.writeUInt16BE(length, 2);
    offset = 4;
  } else {
    frame[1] = maskBit | 127;
    frame.writeBigUInt64BE(BigInt(length), 2);
    offset = 10;
  }

  if (mask) {
    const maskKey = crypto.randomBytes(4);
    maskKey.copy(frame, offset);
    offset += 4;
    for (let i = 0; i < length; i += 1) {
      frame[offset + i] = data[i] ^ maskKey[i & 3];
    }
  } else {
    data.copy(frame, offset);
  }

  return frame;
}

/**
 * Incremental RFC 6455 frame parser supporting arbitrary TCP chunk splits,
 * masking, 16-bit & 64-bit extended payload lengths, fragmented frames,
 * and interleaved control frames.
 */
export class WsFrameParser {
  constructor({ maxPayloadBytes = MAX_WS_PAYLOAD_BYTES, requireMask = false } = {}) {
    this.maxPayloadBytes = maxPayloadBytes;
    this.requireMask = requireMask;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragmentChunks = [];
    this.fragmentTotalLength = 0;
  }

  /**
   * Feed raw bytes and return an array of parsed messages/control events:
   * `{ type: 'text'|'binary'|'ping'|'pong'|'close'|'error', ... }`
   */
  feed(chunk) {
    if (chunk && chunk.length > 0) {
      this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
    }

    const events = [];

    while (this.buffer.length >= 2) {
      const byte0 = this.buffer[0];
      const byte1 = this.buffer[1];

      const fin = (byte0 & 0x80) !== 0;
      const rsv = byte0 & 0x70;
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let payloadLen = byte1 & 0x7f;
      let offset = 2;

      if (rsv !== 0) {
        events.push({ type: 'error', code: 1002, message: 'Non-zero RSV bits not supported' });
        this.buffer = Buffer.alloc(0);
        return events;
      }

      if (this.requireMask && !masked) {
        events.push({ type: 'error', code: 1002, message: 'Client frames must be masked per RFC 6455' });
        this.buffer = Buffer.alloc(0);
        return events;
      }

      if (payloadLen === 126) {
        if (this.buffer.length < offset + 2) break;
        payloadLen = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this.buffer.length < offset + 8) break;
        const bigLen = this.buffer.readBigUInt64BE(offset);
        offset += 8;
        if (bigLen > BigInt(this.maxPayloadBytes)) {
          events.push({
            type: 'error',
            code: 1009,
            message: `Payload exceeds maximum allowed size (${this.maxPayloadBytes} bytes)`,
          });
          this.buffer = Buffer.alloc(0);
          return events;
        }
        payloadLen = Number(bigLen);
      }

      if (payloadLen > this.maxPayloadBytes) {
        events.push({
          type: 'error',
          code: 1009,
          message: `Payload exceeds maximum allowed size (${this.maxPayloadBytes} bytes)`,
        });
        this.buffer = Buffer.alloc(0);
        return events;
      }

      const isControl = (opcode & 0x08) !== 0;
      if (isControl && (!fin || payloadLen > 125)) {
        events.push({ type: 'error', code: 1002, message: 'Invalid fragmented or oversized control frame' });
        this.buffer = Buffer.alloc(0);
        return events;
      }

      const maskLen = masked ? 4 : 0;
      const totalFrameLen = offset + maskLen + payloadLen;
      if (this.buffer.length < totalFrameLen) break;

      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const rawPayload = this.buffer.subarray(offset, offset + payloadLen);
      let payload;
      if (masked) {
        payload = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i += 1) {
          payload[i] = rawPayload[i] ^ maskKey[i & 3];
        }
      } else {
        payload = Buffer.from(rawPayload);
      }

      this.buffer = this.buffer.subarray(totalFrameLen);

      // Control frames may be interleaved between fragmented data frames
      if (opcode === WS_OPCODES.PING) {
        events.push({ type: 'ping', data: payload });
        continue;
      }
      if (opcode === WS_OPCODES.PONG) {
        events.push({ type: 'pong', data: payload });
        continue;
      }
      if (opcode === WS_OPCODES.CLOSE) {
        let code = 1005;
        let reason = '';
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          reason = payload.subarray(2).toString('utf8');
        }
        events.push({ type: 'close', code, reason });
        continue;
      }

      // Data & continuation frames
      if (opcode === WS_OPCODES.TEXT || opcode === WS_OPCODES.BINARY) {
        if (this.fragmentOpcode !== null) {
          events.push({ type: 'error', code: 1002, message: 'Unexpected data frame while fragment in progress' });
          this.buffer = Buffer.alloc(0);
          return events;
        }
        if (fin) {
          events.push({
            type: opcode === WS_OPCODES.TEXT ? 'text' : 'binary',
            data: opcode === WS_OPCODES.TEXT ? payload.toString('utf8') : payload,
          });
        } else {
          this.fragmentOpcode = opcode;
          this.fragmentChunks = [payload];
          this.fragmentTotalLength = payload.length;
        }
        continue;
      }

      if (opcode === WS_OPCODES.CONTINUATION) {
        if (this.fragmentOpcode === null) {
          events.push({ type: 'error', code: 1002, message: 'Unexpected continuation frame' });
          this.buffer = Buffer.alloc(0);
          return events;
        }
        this.fragmentTotalLength += payload.length;
        if (this.fragmentTotalLength > this.maxPayloadBytes) {
          events.push({
            type: 'error',
            code: 1009,
            message: `Fragmented message exceeds max payload (${this.maxPayloadBytes} bytes)`,
          });
          this.fragmentOpcode = null;
          this.fragmentChunks = [];
          this.fragmentTotalLength = 0;
          this.buffer = Buffer.alloc(0);
          return events;
        }
        this.fragmentChunks.push(payload);
        if (fin) {
          const combined = Buffer.concat(this.fragmentChunks, this.fragmentTotalLength);
          const finalOpcode = this.fragmentOpcode;
          this.fragmentOpcode = null;
          this.fragmentChunks = [];
          this.fragmentTotalLength = 0;
          events.push({
            type: finalOpcode === WS_OPCODES.TEXT ? 'text' : 'binary',
            data: finalOpcode === WS_OPCODES.TEXT ? combined.toString('utf8') : combined,
          });
        }
        continue;
      }

      events.push({ type: 'error', code: 1002, message: `Unsupported opcode: 0x${opcode.toString(16)}` });
      this.buffer = Buffer.alloc(0);
      return events;
    }

    return events;
  }
}

/**
 * RFC 6455 WebSocket connection wrapper (used on both server and client sides).
 */
export class MinimalWebSocket extends EventEmitter {
  constructor(socket, options = {}) {
    super();
    this.id = options.id || crypto.randomUUID();
    this.socket = socket;
    this.isClient = Boolean(options.isClient);
    this.path = options.path || '/';
    this.query = options.query || {};
    this.token = options.token || null;
    this.headers = options.headers || {};
    this.meta = options.meta || {};
    this.maxPayloadBytes = options.maxPayloadBytes || MAX_WS_PAYLOAD_BYTES;
    this.readyState = options.initialReadyState ?? WS_READY_STATE.OPEN;
    this.closeSent = false;
    this.closedEmitted = false;

    this.parser = new WsFrameParser({
      maxPayloadBytes: this.maxPayloadBytes,
      requireMask: !this.isClient && options.requireMask !== false,
    });

    if (socket) {
      this._bindSocket(socket, options.head);
    }
  }

  _bindSocket(socket, head) {
    this.socket = socket;
    socket.setNoDelay?.(true);

    socket.on('data', (chunk) => {
      if (this.readyState === WS_READY_STATE.CLOSED) return;
      this._processChunk(chunk);
    });

    socket.on('error', (err) => {
      if (this.listenerCount('error') > 0) {
        this.emit('error', err);
      }
    });

    socket.on('close', () => {
      this._finalizeClose(1006, 'Connection closed');
    });

    socket.on('end', () => {
      this._finalizeClose(1000, '');
    });

    if (head && head.length > 0) {
      this._processChunk(head);
    }
  }

  _processChunk(chunk) {
    const events = this.parser.feed(chunk);
    for (const evt of events) {
      if (evt.type === 'text') {
        this.emit('message', evt.data, false);
      } else if (evt.type === 'binary') {
        this.emit('message', evt.data, true);
      } else if (evt.type === 'ping') {
        this.emit('ping', evt.data);
        if (this.readyState === WS_READY_STATE.OPEN) {
          this.pong(evt.data);
        }
      } else if (evt.type === 'pong') {
        this.emit('pong', evt.data);
      } else if (evt.type === 'close') {
        if (!this.closeSent && this.readyState === WS_READY_STATE.OPEN) {
          this.close(evt.code === 1005 ? 1000 : evt.code, evt.reason);
        }
        this._finalizeClose(evt.code, evt.reason);
        this.socket?.end();
      } else if (evt.type === 'error') {
        const err = new Error(evt.message);
        err.code = evt.code;
        if (this.listenerCount('error') > 0) {
          this.emit('error', err);
        }
        this.close(evt.code || 1002, evt.message);
      }
    }
  }

  _finalizeClose(code, reason) {
    if (this.closedEmitted) return;
    this.closedEmitted = true;
    this.readyState = WS_READY_STATE.CLOSED;
    this.emit('close', code, reason);
  }

  _writeFrame(payload, opcode) {
    if (this.readyState !== WS_READY_STATE.OPEN || !this.socket || this.socket.destroyed) {
      return false;
    }
    const frame = encodeFrame(payload, { opcode, fin: true, mask: this.isClient });
    return this.socket.write(frame);
  }

  send(data) {
    if (this.readyState !== WS_READY_STATE.OPEN) {
      throw new Error('Cannot send on a WebSocket that is not OPEN');
    }
    const isBinary = Buffer.isBuffer(data) || data instanceof Uint8Array;
    const payload = isBinary ? Buffer.from(data) : Buffer.from(String(data), 'utf8');
    if (payload.length > this.maxPayloadBytes) {
      throw new RangeError(`Payload exceeds max size (${this.maxPayloadBytes} bytes)`);
    }
    return this._writeFrame(payload, isBinary ? WS_OPCODES.BINARY : WS_OPCODES.TEXT);
  }

  sendJson(obj) {
    return this.send(JSON.stringify(obj));
  }

  ping(data = '') {
    return this._writeFrame(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'), WS_OPCODES.PING);
  }

  pong(data = '') {
    return this._writeFrame(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'), WS_OPCODES.PONG);
  }

  close(code = 1000, reason = '') {
    if (this.readyState === WS_READY_STATE.CLOSED || this.closeSent) return;
    this.closeSent = true;
    this.readyState = WS_READY_STATE.CLOSING;

    const reasonBuf = Buffer.from(String(reason || ''), 'utf8').subarray(0, 123);
    const body = Buffer.allocUnsafe(2 + reasonBuf.length);
    body.writeUInt16BE(code, 0);
    reasonBuf.copy(body, 2);

    if (this.socket && !this.socket.destroyed) {
      const frame = encodeFrame(body, { opcode: WS_OPCODES.CLOSE, fin: true, mask: this.isClient });
      this.socket.write(frame, () => {
        this.socket.end();
      });
    }
    this._finalizeClose(code, reason);
  }

  terminate() {
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this._finalizeClose(1006, 'Terminated');
  }
}

/**
 * Zero-dependency RFC 6455 WebSocket Server supporting path routing (`/ws/bridge`, `/ws/desktop`, `/ws/mobile`),
 * token extraction, and seamless attachment to Node's `http.Server`.
 */
export class MinimalWebSocketServer extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxPayloadBytes = options.maxPayloadBytes || MAX_WS_PAYLOAD_BYTES;
    this.allowedPaths = Array.isArray(options.paths) ? new Set(options.paths) : null;
    this.verifyClient = typeof options.verifyClient === 'function' ? options.verifyClient : null;
    this.requireMask = options.requireMask !== false;
    this.clients = new Set();
    this.pathHandlers = new Map();
    this._upgradeListener = null;
    this._attachedServer = null;

    if (options.server) {
      this.attach(options.server);
    }
  }

  onPath(pathname, handler) {
    if (!this.pathHandlers.has(pathname)) {
      this.pathHandlers.set(pathname, new Set());
    }
    this.pathHandlers.get(pathname).add(handler);
    return () => this.pathHandlers.get(pathname)?.delete(handler);
  }

  attach(httpServer) {
    if (this._attachedServer && this._upgradeListener) {
      this._attachedServer.off('upgrade', this._upgradeListener);
    }
    this._attachedServer = httpServer;
    this._upgradeListener = (req, socket, head) => {
      this.handleUpgrade(req, socket, head);
    };
    httpServer.on('upgrade', this._upgradeListener);
    return this;
  }

  _rejectUpgrade(socket, statusCode, message) {
    const body = `${statusCode} ${message}`;
    const response = [
      `HTTP/1.1 ${statusCode} ${message}`,
      'Connection: close',
      'Content-Type: text/plain; charset=utf-8',
      `Content-Length: ${Buffer.byteLength(body)}`,
      '',
      body,
    ].join('\r\n');
    try {
      socket.write(response);
    } finally {
      socket.destroy();
    }
  }

  async handleUpgrade(req, socket, head = Buffer.alloc(0)) {
    const upgradeHeader = String(req.headers?.upgrade || '').toLowerCase();
    const secKey = req.headers?.['sec-websocket-key'];
    const version = String(req.headers?.['sec-websocket-version'] || '');

    if (upgradeHeader !== 'websocket' || !secKey || version !== '13') {
      this._rejectUpgrade(socket, 400, 'Bad WebSocket Upgrade Request');
      return null;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://${req.headers?.host || '127.0.0.1'}`);
    } catch {
      this._rejectUpgrade(socket, 400, 'Invalid Request URL');
      return null;
    }

    const pathname = parsedUrl.pathname;
    if (this.allowedPaths && !this.allowedPaths.has(pathname)) {
      this._rejectUpgrade(socket, 404, 'WebSocket Path Not Found');
      return null;
    }

    const query = Object.fromEntries(parsedUrl.searchParams.entries());
    const token = extractAuthToken(req);
    const info = {
      req,
      path: pathname,
      query,
      token,
      headers: req.headers || {},
      remoteAddress: socket.remoteAddress || '',
    };

    if (this.verifyClient) {
      try {
        const verdict = await this.verifyClient(info);
        if (verdict === false || (verdict && verdict.allowed === false)) {
          const status = verdict?.statusCode || 401;
          const reason = verdict?.reason || 'Unauthorized';
          this._rejectUpgrade(socket, status, reason);
          return null;
        }
      } catch (err) {
        this._rejectUpgrade(socket, 500, err?.message || 'Verification Error');
        return null;
      }
    }

    const acceptKey = computeAcceptKey(secKey);
    const responseLines = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
    ];

    if (req.headers?.['sec-websocket-protocol']) {
      const firstProto = String(req.headers['sec-websocket-protocol']).split(',')[0].trim();
      if (firstProto) {
        responseLines.push(`Sec-WebSocket-Protocol: ${firstProto}`);
      }
    }

    responseLines.push('', '');
    socket.write(responseLines.join('\r\n'));

    const ws = new MinimalWebSocket(socket, {
      isClient: false,
      path: pathname,
      query,
      token,
      headers: req.headers || {},
      meta: { remoteAddress: info.remoteAddress, connectedAt: new Date().toISOString() },
      maxPayloadBytes: this.maxPayloadBytes,
      requireMask: this.requireMask,
      head,
    });

    this.clients.add(ws);
    ws.on('close', () => {
      this.clients.delete(ws);
    });

    const handlers = this.pathHandlers.get(pathname);
    if (handlers) {
      for (const handler of handlers) {
        handler(ws, req, info);
      }
    }
    this.emit('connection', ws, req, info);
    return ws;
  }

  getClientsByPath(pathname) {
    const matches = [];
    for (const client of this.clients) {
      if (client.readyState === WS_READY_STATE.OPEN && (!pathname || client.path === pathname)) {
        matches.push(client);
      }
    }
    return matches;
  }

  broadcast(pathname, data) {
    const payload = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
    const targets = this.getClientsByPath(pathname);
    for (const client of targets) {
      try {
        client.send(payload);
      } catch {
        // ignore broken peer during broadcast
      }
    }
    return targets.length;
  }

  close() {
    if (this._attachedServer && this._upgradeListener) {
      this._attachedServer.off('upgrade', this._upgradeListener);
      this._upgradeListener = null;
      this._attachedServer = null;
    }
    for (const client of Array.from(this.clients)) {
      client.close(1001, 'Server shutting down');
    }
    this.clients.clear();
  }
}

/**
 * Zero-dependency RFC 6455 WebSocket Client (for tests, bridge helpers, and inter-process links).
 */
export function connectWebSocket(urlString, options = {}) {
  const parsed = new URL(urlString);
  const isSecure = parsed.protocol === 'wss:';
  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : isSecure ? 443 : 80;
  const pathAndQuery = `${parsed.pathname || '/'}${parsed.search || ''}`;

  const ws = new MinimalWebSocket(null, {
    isClient: true,
    path: parsed.pathname || '/',
    query: Object.fromEntries(parsed.searchParams.entries()),
    token: options.token || parsed.searchParams.get('token') || null,
    maxPayloadBytes: options.maxPayloadBytes || MAX_WS_PAYLOAD_BYTES,
    initialReadyState: WS_READY_STATE.CONNECTING,
  });

  const secKey = crypto.randomBytes(16).toString('base64');
  const expectedAccept = computeAcceptKey(secKey);

  const socket = isSecure
    ? tls.connect({ host, port, servername: host, rejectUnauthorized: options.rejectUnauthorized ?? true })
    : net.createConnection({ host, port });

  ws.socket = socket;

  let handshakeBuf = Buffer.alloc(0);
  let upgraded = false;

  const onConnect = () => {
    const extraHeaders = { ...(options.headers || {}) };
    if (options.token && !extraHeaders.Authorization && !extraHeaders.authorization) {
      extraHeaders.Authorization = `Bearer ${options.token}`;
    }

    const lines = [
      `GET ${pathAndQuery} HTTP/1.1`,
      `Host: ${parsed.host}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${secKey}`,
      'Sec-WebSocket-Version: 13',
    ];

    for (const [k, v] of Object.entries(extraHeaders)) {
      lines.push(`${k}: ${v}`);
    }
    lines.push('', '');
    socket.write(lines.join('\r\n'));
  };

  socket.once(isSecure ? 'secureConnect' : 'connect', onConnect);

  const onHandshakeData = (chunk) => {
    if (upgraded) return;
    handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
    const headerEnd = handshakeBuf.indexOf('\r\n\r\n');
    if (headerEnd === -1) {
      if (handshakeBuf.length > 16384) {
        socket.destroy(new Error('WebSocket handshake response header too large'));
      }
      return;
    }

    const headerStr = handshakeBuf.subarray(0, headerEnd).toString('utf8');
    const leftover = handshakeBuf.subarray(headerEnd + 4);
    const lines = headerStr.split('\r\n');
    const statusLine = lines[0] || '';

    if (!statusLine.includes('101')) {
      const err = new Error(`WebSocket upgrade failed: ${statusLine}`);
      err.statusLine = statusLine;
      socket.destroy();
      ws.emit('error', err);
      ws._finalizeClose(1006, statusLine);
      return;
    }

    const respHeaders = {};
    for (let i = 1; i < lines.length; i += 1) {
      const idx = lines[i].indexOf(':');
      if (idx !== -1) {
        respHeaders[lines[i].slice(0, idx).trim().toLowerCase()] = lines[i].slice(idx + 1).trim();
      }
    }

    if (respHeaders['sec-websocket-accept'] !== expectedAccept) {
      const err = new Error('Invalid Sec-WebSocket-Accept header from server');
      socket.destroy();
      ws.emit('error', err);
      ws._finalizeClose(1002, 'Invalid accept key');
      return;
    }

    upgraded = true;
    socket.off('data', onHandshakeData);
    ws.readyState = WS_READY_STATE.OPEN;
    ws._bindSocket(socket, leftover);
    ws.emit('open');
  };

  socket.on('data', onHandshakeData);

  socket.on('error', (err) => {
    if (!upgraded) {
      ws.emit('error', err);
      ws._finalizeClose(1006, err.message);
    }
  });

  return ws;
}
