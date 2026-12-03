import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_MEMORY_TEMPLATE = `# Harley Persistent Memory

> Human-editable preferences & non-sensitive profile used by AgentHarley v2.0.
> **Security Notice:** Never store passwords, API keys, payment cards, or secret tokens here — Harley's Firewall DLP guard blocks secret writes automatically.

## Preferences
- tone: concise
- browser_target: auto
- confirm_before_submit: true

## Form Fill Profile (Non-Sensitive Only)
- name:
- company:
- role:
- timezone: UTC
- preferred_format: markdown

## Research Defaults
- export_format: markdown
- include_sources: true
- max_table_rows: 100

## Notes
- Add standing instructions, recurring context, or project notes here.
`;

const SENSITIVE_FIELD_KEY_RE =
  /password|passwd|passcode|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|ssn|social[_-]?security|cvv|cvc|credit[_-]?card|card[_-]?number|routing[_-]?number|account[_-]?number|seed[_-]?phrase|mnemonic/i;

function safeChmod(filePath, mode) {
  try {
    if (fs.existsSync(filePath)) {
      fs.chmodSync(filePath, mode);
    }
  } catch {
    // Ignore on platforms/filesystems without POSIX chmod.
  }
}

/**
 * Parse `## <Section>` blocks from a Markdown document.
 * @param {string} markdown
 * @returns {Record<string, string>}
 */
export function parseMemorySections(markdown = '') {
  const sections = {};
  const lines = String(markdown || '').split(/\r?\n/);
  let currentHeading = null;
  let buffer = [];

  const flush = () => {
    if (currentHeading !== null) {
      sections[currentHeading] = buffer.join('\n').trim();
    }
  };

  for (const line of lines) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      flush();
      currentHeading = match[1].trim();
      buffer = [];
    } else if (currentHeading !== null) {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

/**
 * Normalize a profile key into a clean snake_case identifier.
 * @param {string} rawKey
 * @returns {string}
 */
function normalizeProfileKey(rawKey) {
  return String(rawKey || '')
    .trim()
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Extract a key/value map of safe, non-sensitive form fill fields from the
 * `## Form Fill Profile (Non-Sensitive Only)` section of `memory.md`.
 * @param {string} markdown
 * @returns {Record<string, string>}
 */
export function parseFormProfile(markdown = '') {
  const sections = parseMemorySections(markdown);
  const profileHeading = Object.keys(sections).find((h) => /^form\s+fill\s+profile/i.test(h));
  if (!profileHeading) {
    return {};
  }

  const profile = {};
  const lines = sections[profileHeading].split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('>') || trimmed.startsWith('#') || trimmed.startsWith('<!--')) {
      continue;
    }
    // Accept `- key: value`, `* key: value`, or `key: value`
    const match = trimmed.match(/^(?:[-*]\s+)?([^:]+?)\s*:\s*(.*)$/);
    if (!match) continue;

    const key = normalizeProfileKey(match[1]);
    const value = match[2].trim();
    if (!key || !value) continue;
    if (SENSITIVE_FIELD_KEY_RE.test(key)) continue;

    profile[key] = value;
  }

  return profile;
}

/**
 * MemoryStore — Manages human-editable `.harley-data/memory.md` with atomic
 * 0o600 writes and Firewall DLP secret-save blocking.
 */
export class MemoryStore {
  constructor(options = {}) {
    this.dataDir = path.resolve(options.dataDir || path.resolve(process.cwd(), '.harley-data'));
    this.filePath = path.resolve(options.filePath || path.join(this.dataDir, 'memory.md'));
    this.defaultDlpGuard = typeof options.dlpGuard === 'function' ? options.dlpGuard : null;
    this.maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : 256 * 1024; // 256 KiB

    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    safeChmod(path.dirname(this.filePath), 0o700);

    if (options.autoInit !== false) {
      this._ensureInitialized();
    }
  }

  _ensureInitialized() {
    if (!fs.existsSync(this.filePath)) {
      this._atomicWrite(DEFAULT_MEMORY_TEMPLATE);
    }
  }

  _atomicWrite(content) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmpPath = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
    safeChmod(this.filePath, 0o600);
  }

  parseFormProfile(markdown) {
    return parseFormProfile(markdown);
  }

  parseSections(markdown) {
    return parseMemorySections(markdown);
  }

  /**
   * Read `.harley-data/memory.md` and return parsed sections & safe form profile.
   */
  readMemory() {
    this._ensureInitialized();
    const content = fs.readFileSync(this.filePath, 'utf8');
    let updatedAt = new Date().toISOString();
    try {
      updatedAt = fs.statSync(this.filePath).mtime.toISOString();
    } catch {
      // Fallback to current timestamp
    }
    const sections = parseMemorySections(content);
    const formProfile = parseFormProfile(content);
    return {
      content,
      sections,
      formProfile,
      updatedAt,
      filePath: this.filePath,
    };
  }

  /**
   * Write `.harley-data/memory.md` atomically with `0o600` permissions.
   * If `dlpGuard` is provided (or configured on constructor), blocks saving
   * whenever secrets, API keys, credit cards, or passwords are detected.
   */
  writeMemory(content, { dlpGuard } = {}) {
    if (typeof content !== 'string') {
      return {
        ok: false,
        blocked: true,
        findings: [{ type: 'invalid_content', message: 'Memory content must be a UTF-8 string' }],
        reason: 'Memory content must be a string',
        filePath: this.filePath,
      };
    }

    if (Buffer.byteLength(content, 'utf8') > this.maxBytes) {
      return {
        ok: false,
        blocked: true,
        findings: [{ type: 'size_limit', message: `Memory content exceeds ${this.maxBytes} bytes limit` }],
        reason: `Memory content exceeds ${this.maxBytes} bytes limit`,
        filePath: this.filePath,
      };
    }

    const guardFn = typeof dlpGuard === 'function' ? dlpGuard : this.defaultDlpGuard;
    if (guardFn) {
      const scan = guardFn(content);
      const findings = Array.isArray(scan?.findings) ? scan.findings : [];
      const isBlocked =
        scan === false ||
        scan?.allowed === false ||
        scan?.blocked === true ||
        scan?.ok === false ||
        findings.length > 0;

      if (isBlocked) {
        return {
          ok: false,
          blocked: true,
          findings,
          reason:
            scan?.reason ||
            'Sensitive data (secrets, API keys, payment cards, or passwords) detected by Firewall DLP guard; memory write blocked.',
          filePath: this.filePath,
        };
      }
    }

    this._atomicWrite(content);
    const readBack = this.readMemory();
    return {
      ok: true,
      blocked: false,
      findings: [],
      ...readBack,
    };
  }
}

export function createMemoryStore(options = {}) {
  return new MemoryStore(options);
}
