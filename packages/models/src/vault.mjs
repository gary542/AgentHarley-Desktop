/**
 * Harley Model Hub — Encrypted Local Credential Vault (AES-256-GCM)
 *
 * - Encrypts provider API keys & tokens at rest in `.harley-data/vault.enc`
 * - Uses AES-256-GCM with random 12-byte IV, authenticated tag, and 32-byte key
 * - Transparently falls back to environment variables (OPENAI_API_KEY, ANTHROPIC_API_KEY,
 *   GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY,
 *   MISTRAL_API_KEY, PERPLEXITY_API_KEY, GITHUB_TOKEN, HF_TOKEN, CEREBRAS_API_KEY)
 * - NEVER logs or serializes raw secrets in `listConfigured()` / `toJSON()`
 *
 * Pure Node 23 ESM, zero third-party dependencies.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PROVIDER_ENV_MAP = Object.freeze({
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  'gemini-free': ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  groq: ['GROQ_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
  xai: ['XAI_API_KEY'],
  deepseek: ['DEEPSEEK_API_KEY'],
  mistral: ['MISTRAL_API_KEY'],
  perplexity: ['PERPLEXITY_API_KEY'],
  'github-models': ['GITHUB_TOKEN'],
  'github-copilot': ['GITHUB_TOKEN'],
  huggingface: ['HF_TOKEN', 'HUGGINGFACE_API_KEY'],
  cerebras: ['CEREBRAS_API_KEY'],
});

export function maskSecret(secret) {
  if (!secret || typeof secret !== 'string') return '';
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export class SecretVault {
  constructor(options = {}) {
    const dataDir = options.dataDir || path.resolve(process.cwd(), '.harley-data');
    this.vaultPath = options.vaultPath || path.join(dataDir, 'vault.enc');
    this.keyFilePath = options.keyFilePath || path.join(path.dirname(this.vaultPath), '.vault.key');
    this.env = options.env || process.env;
    this._masterKey = this._resolveMasterKey(options.masterKey);
    /** @type {Record<string, { secret: string, updatedAt: string, metadata?: object }>} */
    this._secrets = {};

    this._load();
  }

  _resolveMasterKey(explicitKey) {
    const raw = explicitKey || this.env?.HARLEY_VAULT_KEY;
    if (raw) {
      return crypto.createHash('sha256').update(String(raw)).digest();
    }
    try {
      if (fs.existsSync(this.keyFilePath)) {
        const hex = fs.readFileSync(this.keyFilePath, 'utf8').trim();
        const buf = Buffer.from(hex, 'hex');
        if (buf.length === 32) return buf;
      }
      const generated = crypto.randomBytes(32);
      fs.mkdirSync(path.dirname(this.keyFilePath), { recursive: true });
      fs.writeFileSync(this.keyFilePath, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
      return generated;
    } catch {
      // In-memory ephemeral fallback if filesystem is read-only
      return crypto.randomBytes(32);
    }
  }

  _encryptPayload(obj) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this._masterKey, iv);
    const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return JSON.stringify({
      version: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: authTag.toString('base64'),
      data: ciphertext.toString('base64'),
    });
  }

  _decryptPayload(rawJson) {
    const envelope = JSON.parse(rawJson);
    if (!envelope || envelope.alg !== 'aes-256-gcm') {
      throw new Error('Unsupported vault encryption format');
    }
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const data = Buffer.from(envelope.data, 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', this._masterKey, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8'));
  }

  _load() {
    try {
      if (!fs.existsSync(this.vaultPath)) return;
      const raw = fs.readFileSync(this.vaultPath, 'utf8');
      if (!raw.trim()) return;
      const decrypted = this._decryptPayload(raw);
      if (decrypted && typeof decrypted === 'object') {
        this._secrets = decrypted;
      }
    } catch {
      // Fail closed with empty in-memory map if vault was corrupted or key rotated
      this._secrets = {};
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
    const encrypted = this._encryptPayload(this._secrets);
    const tmpPath = `${this.vaultPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, encrypted, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.vaultPath);
  }

  /**
   * Store an API key or token encrypted at rest.
   */
  setKey(providerId, secret, metadata = {}) {
    const key = String(providerId || '').trim().toLowerCase();
    if (!key) throw new Error('Provider ID is required');
    const cleaned = String(secret || '').trim();
    if (!cleaned) {
      return this.deleteKey(key);
    }
    this._secrets[key] = {
      secret: cleaned,
      updatedAt: new Date().toISOString(),
      metadata,
    };
    this._save();
    return {
      provider: key,
      configured: true,
      source: 'vault',
      masked: maskSecret(cleaned),
      updatedAt: this._secrets[key].updatedAt,
    };
  }

  deleteKey(providerId) {
    const key = String(providerId || '').trim().toLowerCase();
    const existed = key in this._secrets;
    delete this._secrets[key];
    if (existed) {
      this._save();
    }
    return { provider: key, deleted: existed };
  }

  /**
   * Retrieve raw secret (vault takes precedence over env vars). Internal use only; never log.
   */
  getKey(providerId) {
    const key = String(providerId || '').trim().toLowerCase();
    if (this._secrets[key]?.secret) {
      return this._secrets[key].secret;
    }
    // Share gemini key between gemini and gemini-free if set in vault under either name
    if (key === 'gemini-free' && this._secrets.gemini?.secret) {
      return this._secrets.gemini.secret;
    }
    if (key === 'gemini' && this._secrets['gemini-free']?.secret) {
      return this._secrets['gemini-free'].secret;
    }
    if (key === 'github-copilot' && this._secrets['github-models']?.secret) {
      return this._secrets['github-models'].secret;
    }
    if (key === 'github-models' && this._secrets['github-copilot']?.secret) {
      return this._secrets['github-copilot'].secret;
    }

    // Environment variable fallback
    const envVars = PROVIDER_ENV_MAP[key] || [];
    for (const envName of envVars) {
      const val = this.env?.[envName];
      if (val && String(val).trim()) {
        return String(val).trim();
      }
    }
    return null;
  }

  hasKey(providerId) {
    return Boolean(this.getKey(providerId));
  }

  getKeyInfo(providerId) {
    const key = String(providerId || '').trim().toLowerCase();
    if (this._secrets[key]?.secret) {
      return {
        provider: key,
        configured: true,
        source: 'vault',
        masked: maskSecret(this._secrets[key].secret),
        updatedAt: this._secrets[key].updatedAt,
      };
    }
    const envVars = PROVIDER_ENV_MAP[key] || [];
    for (const envName of envVars) {
      const val = this.env?.[envName];
      if (val && String(val).trim()) {
        return {
          provider: key,
          configured: true,
          source: `env:${envName}`,
          masked: maskSecret(String(val)),
          updatedAt: null,
        };
      }
    }
    return {
      provider: key,
      configured: false,
      source: null,
      masked: '',
      updatedAt: null,
    };
  }

  /**
   * Safe summary of all configured providers (never exposes raw secrets).
   */
  listConfigured() {
    const providers = new Set([...Object.keys(PROVIDER_ENV_MAP), ...Object.keys(this._secrets)]);
    const result = [];
    for (const p of providers) {
      const info = this.getKeyInfo(p);
      if (info.configured) result.push(info);
    }
    return result;
  }

  toJSON() {
    return {
      vaultPath: this.vaultPath,
      configuredProviders: this.listConfigured(),
    };
  }
}
