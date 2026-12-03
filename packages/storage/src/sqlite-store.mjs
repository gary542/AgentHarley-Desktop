import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

let sqliteModule = null;
try {
  sqliteModule = await import('node:sqlite');
} catch {
  sqliteModule = null;
}

function makeId(prefix = 'rec') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function normalizeLimit(limit, fallback = 50, max = 1000) {
  if (limit === undefined || limit === null) return fallback;
  const n = Number(limit);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function safeChmod(filePath, mode) {
  try {
    if (fs.existsSync(filePath)) {
      fs.chmodSync(filePath, mode);
    }
  } catch {
    // Ignore chmod failures on filesystems that do not support POSIX permissions.
  }
}

function createEmptyStoreState() {
  return {
    version: 2,
    sessions: {},
    paired_devices: {},
    mobile_messages: {},
    playbooks: {},
    playbook_runs: {},
    research_exports: {},
  };
}

/**
 * HarleyStorage — Hybrid zero-dependency persistence engine for AgentHarley v2.0.
 *
 * Uses built-in `node:sqlite` (`DatabaseSync` with WAL mode & 0o600 permissions)
 * when available, and transparently falls back to an atomic JSON file store
 * (`.tmp` + `renameSync`) with the exact same API when `node:sqlite` is unavailable
 * (e.g. launched without `--experimental-sqlite`).
 */
export class HarleyStorage {
  constructor(options = {}) {
    this.dataDir = path.resolve(options.dataDir || path.resolve(process.cwd(), '.harley-data'));
    this.dbPath = path.resolve(options.dbPath || path.join(this.dataDir, 'harley.db'));
    this.jsonPath = path.resolve(options.jsonPath || path.join(this.dataDir, 'harley-store.json'));
    this._closed = false;
    this._db = null;
    this._state = null;
    this._seq = 0;

    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    safeChmod(this.dataDir, 0o700);

    const requestedBackend = options.forceBackend || options.backend || 'auto';
    const allowSqlite = !options.disableSqlite && requestedBackend !== 'jsonl';
    const canUseSqlite = Boolean(allowSqlite && sqliteModule && typeof sqliteModule.DatabaseSync === 'function');

    if (canUseSqlite) {
      try {
        this._initSqlite();
        this.backend = 'sqlite';
        this.storagePath = this.dbPath;
      } catch (err) {
        if (requestedBackend === 'sqlite') {
          throw err;
        }
        this._initJsonFallback();
        this.backend = 'jsonl';
        this.storagePath = this.jsonPath;
      }
    } else {
      this._initJsonFallback();
      this.backend = 'jsonl';
      this.storagePath = this.jsonPath;
    }
  }

  /**
   * Optional async hook for callers that prefer `await storage.init()`.
   */
  async init() {
    return this;
  }

  _initSqlite() {
    const { DatabaseSync } = sqliteModule;
    this._db = new DatabaseSync(this.dbPath);
    this._db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL DEFAULT 'desktop_chat',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);

      CREATE TABLE IF NOT EXISTS paired_devices (
        device_id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        platform TEXT NOT NULL DEFAULT 'android',
        paired_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mobile_messages (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'info',
        device_id TEXT,
        created_at TEXT NOT NULL,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mobile_messages_created ON mobile_messages(created_at DESC);

      CREATE TABLE IF NOT EXISTS playbooks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_run_at TEXT,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_playbooks_updated ON playbooks(updated_at DESC);

      CREATE TABLE IF NOT EXISTS playbook_runs (
        id TEXT PRIMARY KEY,
        playbook_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed',
        is_scheduled INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_playbook_runs_pb ON playbook_runs(playbook_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS research_exports (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        format TEXT NOT NULL DEFAULT 'markdown',
        file_path TEXT,
        created_at TEXT NOT NULL,
        data_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_research_exports_created ON research_exports(created_at DESC);
    `);

    safeChmod(this.dbPath, 0o600);
    safeChmod(`${this.dbPath}-wal`, 0o600);
    safeChmod(`${this.dbPath}-shm`, 0o600);
  }

  _initJsonFallback() {
    this._state = createEmptyStoreState();
    if (fs.existsSync(this.jsonPath)) {
      try {
        const raw = fs.readFileSync(this.jsonPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this._state = {
            ...createEmptyStoreState(),
            ...parsed,
            sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
            paired_devices:
              parsed.paired_devices && typeof parsed.paired_devices === 'object' ? parsed.paired_devices : {},
            mobile_messages:
              parsed.mobile_messages && typeof parsed.mobile_messages === 'object' ? parsed.mobile_messages : {},
            playbooks: parsed.playbooks && typeof parsed.playbooks === 'object' ? parsed.playbooks : {},
            playbook_runs:
              parsed.playbook_runs && typeof parsed.playbook_runs === 'object' ? parsed.playbook_runs : {},
            research_exports:
              parsed.research_exports && typeof parsed.research_exports === 'object' ? parsed.research_exports : {},
          };
        }
      } catch {
        this._state = createEmptyStoreState();
      }
    } else {
      this._flushJson();
    }
  }

  _flushJson() {
    if (this.backend !== 'jsonl' && this._db) return;
    fs.mkdirSync(path.dirname(this.jsonPath), { recursive: true, mode: 0o700 });
    const tmpPath = `${this.jsonPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const serialized = JSON.stringify(this._state, null, 2);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.jsonPath);
    safeChmod(this.jsonPath, 0o600);
  }

  _ensureOpen() {
    if (this._closed) {
      throw new Error('HarleyStorage is closed');
    }
  }

  _sortJsonRows(mapObj, dateField, limit) {
    const entries = Object.values(mapObj || {});
    entries.sort((a, b) => {
      const ta = Date.parse(a?.[dateField] || 0) || 0;
      const tb = Date.parse(b?.[dateField] || 0) || 0;
      if (tb !== ta) return tb - ta;
      return (b?._seq || 0) - (a?._seq || 0);
    });
    const sliced = limit !== undefined ? entries.slice(0, limit) : entries;
    return sliced.map((entry) => cloneJson(entry.data));
  }

  // ---------------------------------------------------------------------------
  // Sessions
  // ---------------------------------------------------------------------------

  saveSession(session) {
    this._ensureOpen();
    if (!session || typeof session !== 'object') {
      throw new TypeError('session must be an object');
    }
    const now = new Date().toISOString();
    const id = typeof session.id === 'string' && session.id.trim() ? session.id.trim() : makeId('sess');
    const record = cloneJson({
      ...session,
      id,
      source: session.source || 'desktop_chat',
      createdAt: session.createdAt || now,
      updatedAt: session.updatedAt || now,
      messages: Array.isArray(session.messages) ? session.messages : [],
      tasks: Array.isArray(session.tasks) ? session.tasks : [],
    });

    if (this.backend === 'sqlite') {
      const stmt = this._db.prepare(`
        INSERT OR REPLACE INTO sessions (id, source, created_at, updated_at, data_json)
        VALUES (?, ?, ?, ?, ?)
      `);
      stmt.run(record.id, record.source, record.createdAt, record.updatedAt, JSON.stringify(record));
    } else {
      this._state.sessions[record.id] = {
        updatedAt: record.updatedAt,
        _seq: ++this._seq,
        data: record,
      };
      this._flushJson();
    }
    return cloneJson(record);
  }

  getSession(id) {
    this._ensureOpen();
    if (!id) return null;
    if (this.backend === 'sqlite') {
      const row = this._db.prepare('SELECT data_json FROM sessions WHERE id = ?').get(String(id));
      return row ? JSON.parse(row.data_json) : null;
    }
    const entry = this._state.sessions[String(id)];
    return entry ? cloneJson(entry.data) : null;
  }

  listSessions(limit = 50) {
    this._ensureOpen();
    const max = normalizeLimit(limit, 50);
    if (this.backend === 'sqlite') {
      const rows = this._db
        .prepare('SELECT data_json FROM sessions ORDER BY updated_at DESC, rowid DESC LIMIT ?')
        .all(max);
      return rows.map((r) => JSON.parse(r.data_json));
    }
    return this._sortJsonRows(this._state.sessions, 'updatedAt', max);
  }

  deleteSession(id) {
    this._ensureOpen();
    if (!id) return false;
    const key = String(id);
    if (this.backend === 'sqlite') {
      const res = this._db.prepare('DELETE FROM sessions WHERE id = ?').run(key);
      return Number(res.changes || 0) > 0;
    }
    if (!Object.prototype.hasOwnProperty.call(this._state.sessions, key)) {
      return false;
    }
    delete this._state.sessions[key];
    this._flushJson();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Paired Devices
  // ---------------------------------------------------------------------------

  savePairedDevice(device) {
    this._ensureOpen();
    if (!device || typeof device !== 'object') {
      throw new TypeError('device must be an object');
    }
    const now = new Date().toISOString();
    const deviceId =
      typeof device.deviceId === 'string' && device.deviceId.trim()
        ? device.deviceId.trim()
        : typeof device.id === 'string' && device.id.trim()
          ? device.id.trim()
          : makeId('dev');

    const record = cloneJson({
      ...device,
      deviceId,
      name: String(device.name || device.deviceName || 'Mobile Device'),
      platform: String(device.platform || 'android'),
      pairedAt: device.pairedAt || now,
      lastSeenAt: device.lastSeenAt || now,
    });

    if (this.backend === 'sqlite') {
      const stmt = this._db.prepare(`
        INSERT OR REPLACE INTO paired_devices (device_id, name, platform, paired_at, last_seen_at, data_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        record.deviceId,
        record.name,
        record.platform,
        record.pairedAt,
        record.lastSeenAt,
        JSON.stringify(record)
      );
    } else {
      this._state.paired_devices[record.deviceId] = {
        pairedAt: record.pairedAt,
        _seq: ++this._seq,
        data: record,
      };
      this._flushJson();
    }
    return cloneJson(record);
  }

  getPairedDevice(deviceId) {
    this._ensureOpen();
    if (!deviceId) return null;
    const key = String(deviceId);
    if (this.backend === 'sqlite') {
      const row = this._db.prepare('SELECT data_json FROM paired_devices WHERE device_id = ?').get(key);
      return row ? JSON.parse(row.data_json) : null;
    }
    const entry = this._state.paired_devices[key];
    return entry ? cloneJson(entry.data) : null;
  }

  listPairedDevices() {
    this._ensureOpen();
    if (this.backend === 'sqlite') {
      const rows = this._db
        .prepare('SELECT data_json FROM paired_devices ORDER BY paired_at DESC, rowid DESC')
        .all();
      return rows.map((r) => JSON.parse(r.data_json));
    }
    return this._sortJsonRows(this._state.paired_devices, 'pairedAt');
  }

  deletePairedDevice(deviceId) {
    this._ensureOpen();
    if (!deviceId) return false;
    const key = String(deviceId);
    if (this.backend === 'sqlite') {
      const res = this._db.prepare('DELETE FROM paired_devices WHERE device_id = ?').run(key);
      return Number(res.changes || 0) > 0;
    }
    if (!Object.prototype.hasOwnProperty.call(this._state.paired_devices, key)) {
      return false;
    }
    delete this._state.paired_devices[key];
    this._flushJson();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Mobile Messages
  // ---------------------------------------------------------------------------

  saveMobileMessage(msg) {
    this._ensureOpen();
    if (!msg || typeof msg !== 'object') {
      throw new TypeError('mobile message must be an object');
    }
    const now = new Date().toISOString();
    const id = typeof msg.id === 'string' && msg.id.trim() ? msg.id.trim() : makeId('mmsg');
    const createdAt = msg.createdAt || msg.timestamp || now;
    const record = cloneJson({
      ...msg,
      id,
      type: String(msg.type || 'info'),
      deviceId: msg.deviceId || null,
      createdAt,
      timestamp: msg.timestamp || createdAt,
    });

    if (this.backend === 'sqlite') {
      const stmt = this._db.prepare(`
        INSERT OR REPLACE INTO mobile_messages (id, type, device_id, created_at, data_json)
        VALUES (?, ?, ?, ?, ?)
      `);
      stmt.run(record.id, record.type, record.deviceId, record.createdAt, JSON.stringify(record));
    } else {
      this._state.mobile_messages[record.id] = {
        createdAt: record.createdAt,
        _seq: ++this._seq,
        data: record,
      };
      this._flushJson();
    }
    return cloneJson(record);
  }

  listMobileMessages(limit = 100) {
    this._ensureOpen();
    const max = normalizeLimit(limit, 100);
    if (this.backend === 'sqlite') {
      const rows = this._db
        .prepare('SELECT data_json FROM mobile_messages ORDER BY created_at DESC, rowid DESC LIMIT ?')
        .all(max);
      return rows.map((r) => JSON.parse(r.data_json));
    }
    return this._sortJsonRows(this._state.mobile_messages, 'createdAt', max);
  }

  // ---------------------------------------------------------------------------
  // Playbooks
  // ---------------------------------------------------------------------------

  savePlaybook(playbook) {
    this._ensureOpen();
    if (!playbook || typeof playbook !== 'object') {
      throw new TypeError('playbook must be an object');
    }
    const now = new Date().toISOString();
    const id = typeof playbook.id === 'string' && playbook.id.trim() ? playbook.id.trim() : makeId('pb');
    const record = cloneJson({
      ...playbook,
      id,
      name: String(playbook.name || 'Untitled Playbook').trim(),
      enabled: Boolean(playbook.enabled),
      failSafePause: playbook.failSafePause !== undefined ? Boolean(playbook.failSafePause) : true,
      createdAt: playbook.createdAt || now,
      updatedAt: playbook.updatedAt || now,
      lastRunAt: playbook.lastRunAt || null,
    });

    if (this.backend === 'sqlite') {
      const stmt = this._db.prepare(`
        INSERT OR REPLACE INTO playbooks (id, name, enabled, created_at, updated_at, last_run_at, data_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        record.id,
        record.name,
        record.enabled ? 1 : 0,
        record.createdAt,
        record.updatedAt,
        record.lastRunAt,
        JSON.stringify(record)
      );
    } else {
      this._state.playbooks[record.id] = {
        updatedAt: record.updatedAt,
        _seq: ++this._seq,
        data: record,
      };
      this._flushJson();
    }
    return cloneJson(record);
  }

  getPlaybook(id) {
    this._ensureOpen();
    if (!id) return null;
    const key = String(id);
    if (this.backend === 'sqlite') {
      const row = this._db.prepare('SELECT data_json FROM playbooks WHERE id = ?').get(key);
      return row ? JSON.parse(row.data_json) : null;
    }
    const entry = this._state.playbooks[key];
    return entry ? cloneJson(entry.data) : null;
  }

  listPlaybooks() {
    this._ensureOpen();
    if (this.backend === 'sqlite') {
      const rows = this._db
        .prepare('SELECT data_json FROM playbooks ORDER BY updated_at DESC, rowid DESC')
        .all();
      return rows.map((r) => JSON.parse(r.data_json));
    }
    return this._sortJsonRows(this._state.playbooks, 'updatedAt');
  }

  deletePlaybook(id) {
    this._ensureOpen();
    if (!id) return false;
    const key = String(id);
    if (this.backend === 'sqlite') {
      const res = this._db.prepare('DELETE FROM playbooks WHERE id = ?').run(key);
      this._db.prepare('DELETE FROM playbook_runs WHERE playbook_id = ?').run(key);
      return Number(res.changes || 0) > 0;
    }
    if (!Object.prototype.hasOwnProperty.call(this._state.playbooks, key)) {
      return false;
    }
    delete this._state.playbooks[key];
    for (const [runId, entry] of Object.entries(this._state.playbook_runs)) {
      if (entry?.data?.playbookId === key) {
        delete this._state.playbook_runs[runId];
      }
    }
    this._flushJson();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Playbook Runs
  // ---------------------------------------------------------------------------

  savePlaybookRun(run) {
    this._ensureOpen();
    if (!run || typeof run !== 'object') {
      throw new TypeError('playbook run must be an object');
    }
    const now = new Date().toISOString();
    const id = typeof run.id === 'string' && run.id.trim() ? run.id.trim() : makeId('pbrun');
    const playbookId = String(run.playbookId || '');
    const record = cloneJson({
      ...run,
      id,
      playbookId,
      status: String(run.status || 'completed'),
      isScheduled: Boolean(run.isScheduled),
      startedAt: run.startedAt || now,
      completedAt: run.completedAt || null,
    });

    if (this.backend === 'sqlite') {
      const stmt = this._db.prepare(`
        INSERT OR REPLACE INTO playbook_runs (id, playbook_id, status, is_scheduled, started_at, completed_at, data_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        record.id,
        record.playbookId,
        record.status,
        record.isScheduled ? 1 : 0,
        record.startedAt,
        record.completedAt,
        JSON.stringify(record)
      );
    } else {
      this._state.playbook_runs[record.id] = {
        startedAt: record.startedAt,
        playbookId: record.playbookId,
        _seq: ++this._seq,
        data: record,
      };
      this._flushJson();
    }
    return cloneJson(record);
  }

  listPlaybookRuns(playbookId = null, limit = 50) {
    this._ensureOpen();
    const max = normalizeLimit(limit, 50);
    if (this.backend === 'sqlite') {
      if (playbookId) {
        const rows = this._db
          .prepare(
            'SELECT data_json FROM playbook_runs WHERE playbook_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?'
          )
          .all(String(playbookId), max);
        return rows.map((r) => JSON.parse(r.data_json));
      }
      const rows = this._db
        .prepare('SELECT data_json FROM playbook_runs ORDER BY started_at DESC, rowid DESC LIMIT ?')
        .all(max);
      return rows.map((r) => JSON.parse(r.data_json));
    }

    const filtered = {};
    for (const [k, v] of Object.entries(this._state.playbook_runs)) {
      if (!playbookId || v?.data?.playbookId === String(playbookId)) {
        filtered[k] = v;
      }
    }
    return this._sortJsonRows(filtered, 'startedAt', max);
  }

  // ---------------------------------------------------------------------------
  // Research Exports
  // ---------------------------------------------------------------------------

  saveExport(exp) {
    this._ensureOpen();
    if (!exp || typeof exp !== 'object') {
      throw new TypeError('export record must be an object');
    }
    const now = new Date().toISOString();
    const id = typeof exp.id === 'string' && exp.id.trim() ? exp.id.trim() : makeId('exp');
    const record = cloneJson({
      ...exp,
      id,
      title: String(exp.title || 'Untitled Research Export').trim(),
      format: String(exp.format || 'markdown').toLowerCase(),
      filePath: exp.filePath || null,
      createdAt: exp.createdAt || now,
    });

    if (this.backend === 'sqlite') {
      const stmt = this._db.prepare(`
        INSERT OR REPLACE INTO research_exports (id, title, format, file_path, created_at, data_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      stmt.run(record.id, record.title, record.format, record.filePath, record.createdAt, JSON.stringify(record));
    } else {
      this._state.research_exports[record.id] = {
        createdAt: record.createdAt,
        _seq: ++this._seq,
        data: record,
      };
      this._flushJson();
    }
    return cloneJson(record);
  }

  getExport(id) {
    this._ensureOpen();
    if (!id) return null;
    const key = String(id);
    if (this.backend === 'sqlite') {
      const row = this._db.prepare('SELECT data_json FROM research_exports WHERE id = ?').get(key);
      return row ? JSON.parse(row.data_json) : null;
    }
    const entry = this._state.research_exports[key];
    return entry ? cloneJson(entry.data) : null;
  }

  listExports(limit = 50) {
    this._ensureOpen();
    const max = normalizeLimit(limit, 50);
    if (this.backend === 'sqlite') {
      const rows = this._db
        .prepare('SELECT data_json FROM research_exports ORDER BY created_at DESC, rowid DESC LIMIT ?')
        .all(max);
      return rows.map((r) => JSON.parse(r.data_json));
    }
    return this._sortJsonRows(this._state.research_exports, 'createdAt', max);
  }

  // ---------------------------------------------------------------------------
  // Diagnostics & Lifecycle
  // ---------------------------------------------------------------------------

  getStats() {
    this._ensureOpen();
    if (this.backend === 'sqlite') {
      const count = (table) => Number(this._db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()?.c || 0);
      const counts = {
        sessions: count('sessions'),
        pairedDevices: count('paired_devices'),
        mobileMessages: count('mobile_messages'),
        playbooks: count('playbooks'),
        playbookRuns: count('playbook_runs'),
        exports: count('research_exports'),
      };
      return {
        backend: this.backend,
        storagePath: this.storagePath,
        dataDir: this.dataDir,
        closed: this._closed,
        counts,
      };
    }

    const counts = {
      sessions: Object.keys(this._state.sessions).length,
      pairedDevices: Object.keys(this._state.paired_devices).length,
      mobileMessages: Object.keys(this._state.mobile_messages).length,
      playbooks: Object.keys(this._state.playbooks).length,
      playbookRuns: Object.keys(this._state.playbook_runs).length,
      exports: Object.keys(this._state.research_exports).length,
    };
    return {
      backend: this.backend,
      storagePath: this.storagePath,
      dataDir: this.dataDir,
      closed: this._closed,
      counts,
    };
  }

  close() {
    if (this._closed) return;
    if (this._db) {
      try {
        this._db.close();
      } catch {
        // Ignore close error if already closed
      }
      this._db = null;
    }
    this._closed = true;
  }
}

export function createStorage(options = {}) {
  return new HarleyStorage(options);
}
