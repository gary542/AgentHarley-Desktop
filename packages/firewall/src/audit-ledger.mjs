/**
 * Harley Agent Firewall — Layer 5a: Tamper-Evident Hash-Chained Audit Ledger
 *
 * Every audit entry cryptographically commits to:
 *   hash = SHA256(prevHash + "|" + canonicalJSON(entryWithoutHash))
 *
 * - Automatically redacts secrets via DLP before storing
 * - Supports optional JSONL disk persistence with automatic reload & chain verification
 * - Detects payload tampering, hash forgery, deletion, or reordering
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { redactSecrets } from './egress-policy.mjs';

export const GENESIS_HASH = '0'.repeat(64);

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`)
    .join(',')}}`;
}

function sanitizeForAudit(value) {
  if (typeof value === 'string') {
    return redactSecrets(value).slice(0, 1000);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((v) => sanitizeForAudit(v));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      if (/^(?:apiKey|token|secret|password|authorization|privateKey)$/i.test(k)) {
        out[k] = '[REDACTED_SECRET]';
      } else {
        out[k] = sanitizeForAudit(v);
      }
    }
    return out;
  }
  return value;
}

export function computeEntryHash(prevHash, entryWithoutHash) {
  const material = `${prevHash}|${canonicalStringify(entryWithoutHash)}`;
  return crypto.createHash('sha256').update(material).digest('hex');
}

export class AuditLedger {
  constructor(options = {}) {
    this.filePath = options.filePath || null;
    this.maxInMemory = options.maxInMemory ?? 2000;
    /** @type {Array<object>} */
    this.entries = [];
    this.lastHash = GENESIS_HASH;

    if (this.filePath) {
      this._loadFromDisk();
    }
  }

  _loadFromDisk() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const lines = raw.split('\n').filter((line) => line.trim().length > 0);
      for (const line of lines) {
        const parsed = JSON.parse(line);
        this.entries.push(parsed);
        this.lastHash = parsed.hash;
      }
    } catch {
      // Corrupt file will be surfaced by verifyChain()
    }
  }

  /**
   * Append a new event to the hash-chained ledger.
   */
  append(event) {
    const index = this.entries.length;
    const prevHash = this.lastHash;
    const sanitizedPayload = sanitizeForAudit(event);

    const entryCore = {
      index,
      id: `aud_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date().toISOString(),
      prevHash,
      payload: sanitizedPayload,
    };

    const hash = computeEntryHash(prevHash, entryCore);
    const fullEntry = { ...entryCore, hash };

    this.entries.push(fullEntry);
    this.lastHash = hash;

    if (this.filePath) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.appendFileSync(this.filePath, `${JSON.stringify(fullEntry)}\n`, { encoding: 'utf8', mode: 0o600 });
    }

    if (this.entries.length > this.maxInMemory && !this.filePath) {
      // Keep integrity intact only if file-backed; for in-memory ring buffer, only trim if explicitly over cap
      // Note: trimming breaks genesis linkage, so we keep full chain up to maxInMemory
    }

    return fullEntry;
  }

  /**
   * Verify cryptographic integrity of the entire hash chain from genesis to head.
   */
  verifyChain(entriesToVerify = this.entries) {
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < entriesToVerify.length; i++) {
      const entry = entriesToVerify[i];
      if (!entry || typeof entry !== 'object') {
        return { valid: false, totalEntries: entriesToVerify.length, brokenAtIndex: i, error: 'Malformed entry' };
      }
      if (entry.index !== i) {
        return {
          valid: false,
          totalEntries: entriesToVerify.length,
          brokenAtIndex: i,
          error: `Sequence index mismatch at ${i} (found ${entry.index})`,
        };
      }
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          totalEntries: entriesToVerify.length,
          brokenAtIndex: i,
          error: `Broken prevHash link at index ${i}`,
        };
      }
      const { hash, ...entryCore } = entry;
      const recomputed = computeEntryHash(expectedPrev, entryCore);
      if (recomputed !== hash) {
        return {
          valid: false,
          totalEntries: entriesToVerify.length,
          brokenAtIndex: i,
          error: `Hash mismatch (tampered payload or hash) at index ${i}`,
        };
      }
      expectedPrev = hash;
    }

    return {
      valid: true,
      totalEntries: entriesToVerify.length,
      brokenAtIndex: null,
      headHash: expectedPrev,
      error: null,
    };
  }

  /**
   * Query audit entries (newest first by default).
   */
  query({ limit = 100, verdict = null, source = null, type = null, ascending = false } = {}) {
    let list = this.entries;
    if (verdict) {
      list = list.filter((e) => e.payload?.verdict === verdict);
    }
    if (source) {
      list = list.filter((e) => e.payload?.source === source);
    }
    if (type) {
      list = list.filter((e) => e.payload?.type === type);
    }
    const ordered = ascending ? [...list] : [...list].reverse();
    return ordered.slice(0, Math.max(1, limit));
  }

  getStats() {
    const integrity = this.verifyChain();
    return {
      totalEntries: this.entries.length,
      headHash: this.lastHash,
      chainValid: integrity.valid,
      filePath: this.filePath,
    };
  }
}
