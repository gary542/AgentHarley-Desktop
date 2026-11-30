import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  parseSkillMarkdown as sharedParseSkillMarkdown,
  validateSkillDescriptor,
} from '../../shared/src/index.mjs';
import { verifySkillFile } from '../../firewall/src/index.mjs';

/**
 * Fallback YAML frontmatter parser used if shared parser is not injected.
 * Handles scalar strings, booleans, numbers, and simple dashed lists.
 */
function fallbackParseSkillMarkdown(markdown, filePath = '') {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  let body = normalized;

  if (match) {
    const yamlBlock = match[1];
    body = match[2].trim();
    let currentListKey = null;

    for (const rawLine of yamlBlock.split('\n')) {
      const line = rawLine.trimEnd();
      if (!line.trim() || line.trim().startsWith('#')) continue;

      const listMatch = line.match(/^\s*-\s+(.*)$/);
      if (listMatch && currentListKey) {
        if (!Array.isArray(meta[currentListKey])) {
          meta[currentListKey] = [];
        }
        meta[currentListKey].push(stripQuotes(listMatch[1].trim()));
        continue;
      }

      const kvMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (kvMatch) {
        const key = kvMatch[1].trim();
        const rawVal = kvMatch[2].trim();
        if (rawVal === '') {
          meta[key] = [];
          currentListKey = key;
        } else {
          currentListKey = null;
          meta[key] = parseScalar(rawVal);
        }
      }
    }
  }

  return {
    meta,
    frontmatter: meta,
    body,
    instructions: body,
    filePath,
  };
}

function stripQuotes(val) {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

function parseScalar(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (raw.startsWith('[') && raw.endsWith(']')) {
    return raw
      .slice(1, -1)
      .split(',')
      .map((s) => stripQuotes(s.trim()))
      .filter(Boolean);
  }
  return stripQuotes(raw);
}

function sha256Hex(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

/**
 * SkillRegistry loads built-in & user OpenClaw-style skills from `skills/*\/SKILL.md`,
 * verifies SHA-256 hashes against `skills/hashes.json` via the Harley Agent Firewall
 * supply-chain verifier, and enforces least-privilege capability scopes.
 */
export class SkillRegistry {
  constructor(options = {}) {
    this.skillsDir = options.skillsDir || path.resolve(process.cwd(), 'skills');
    this.hashesPath = options.hashesPath || path.join(this.skillsDir, 'hashes.json');
    this.firewall = options.firewall || null;
    this.parseSkillFn = options.parseSkillMarkdown || sharedParseSkillMarkdown || fallbackParseSkillMarkdown;
    this.skills = new Map();
    this.lastVerification = null;
  }

  /**
   * Load baseline hashes from `skills/hashes.json`.
   */
  loadBaselineHashes() {
    if (!fs.existsSync(this.hashesPath)) {
      return { schemaVersion: 1, algorithm: 'sha256', skills: {} };
    }
    try {
      const raw = fs.readFileSync(this.hashesPath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : { skills: {} };
    } catch {
      return { schemaVersion: 1, algorithm: 'sha256', skills: {} };
    }
  }

  /**
   * Discover and load all `skills/<name>/SKILL.md` packages, then verify integrity.
   */
  loadAll() {
    const previousEnabled = new Map();
    for (const [name, skill] of this.skills.entries()) {
      previousEnabled.set(name, skill.enabled);
    }

    this.skills.clear();

    if (!fs.existsSync(this.skillsDir)) {
      return [];
    }

    const entries = fs.readdirSync(this.skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(this.skillsDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;

      const rawBuffer = fs.readFileSync(skillFile);
      const rawText = rawBuffer.toString('utf8');
      const parsed = this.parseSkillFn(rawText, skillFile) || {};
      const meta = parsed.frontmatter || parsed.meta || parsed.metadata || {};
      const instructions = parsed.body || parsed.instructions || parsed.content || '';
      const name = String(meta.name || entry.name);
      const sha256 = sha256Hex(rawBuffer);

      const capabilities = Array.isArray(parsed.scopes) && parsed.scopes.length > 0
        ? parsed.scopes.map(String)
        : Array.isArray(meta.capabilities)
          ? meta.capabilities.map(String)
          : Array.isArray(meta.scopes)
            ? meta.scopes.map(String)
            : [];

      const rawTools = Array.isArray(parsed.tools) && parsed.tools.length > 0
        ? parsed.tools
        : Array.isArray(meta.tools)
          ? meta.tools
          : [];
      const tools = rawTools.map((t) => (typeof t === 'string' ? t : t?.name)).filter(Boolean);
      const descriptorValidation = parsed.frontmatter ? validateSkillDescriptor(parsed) : { valid: true, errors: [] };
      const requiresApprovalOn = Array.isArray(meta.requires_approval_on)
        ? meta.requires_approval_on.map(String)
        : [];

      const defaultEnabled = meta.enabled !== false;
      const enabled = previousEnabled.has(name) ? previousEnabled.get(name) : defaultEnabled;

      const skillRecord = {
        name,
        dirName: entry.name,
        version: String(meta.version || '1.0.0'),
        description: String(meta.description || ''),
        author: String(meta.author || 'Harley'),
        trustLevel: String(meta.trust_level || meta.trustLevel || 'builtin'),
        category: String(meta.category || 'general'),
        capabilities,
        tools,
        requiresApprovalOn,
        instructions,
        filePath: skillFile,
        relativePath: `skills/${entry.name}/SKILL.md`,
        sha256,
        expectedSha256: null,
        verified: false,
        tampered: false,
        verificationReason: 'pending',
        schemaValid: descriptorValidation.valid,
        schemaErrors: descriptorValidation.errors || [],
        enabled,
        bytes: rawBuffer.length,
      };

      this.skills.set(name, skillRecord);
    }

    this.verifyAll();
    return this.listSkills();
  }

  /**
   * Verify every loaded skill against `skills/hashes.json` and the Firewall supply-chain layer.
   */
  verifyAll() {
    const baseline = this.loadBaselineHashes();
    const baselineMap = baseline.skills || baseline.hashes || baseline || {};
    const results = [];
    const baselineFlat = {};
    const currentFlat = {};
    let allVerified = true;

    for (const skill of this.skills.values()) {
      const entry = baselineMap[skill.name] || baselineMap[skill.dirName] || baselineMap[skill.relativePath];
      const expectedHash = typeof entry === 'string' ? entry : entry?.sha256 || entry?.hash || null;
      skill.expectedSha256 = expectedHash;

      let verified = false;
      let reason = 'no_baseline_hash';
      let currentHash = skill.sha256;

      if (expectedHash) {
        baselineFlat[skill.name] = expectedHash;
        const fileCheck = verifySkillFile(skill.filePath, expectedHash);
        currentHash = fileCheck.actualHash || currentHash;
        skill.sha256 = currentHash;
        currentFlat[skill.name] = currentHash;
        verified = Boolean(fileCheck.verified);
        reason = verified ? 'sha256_verified' : fileCheck.reason || 'sha256_mismatch';
      } else if (fs.existsSync(skill.filePath)) {
        const currentBytes = fs.readFileSync(skill.filePath);
        currentHash = sha256Hex(currentBytes);
        skill.sha256 = currentHash;
        currentFlat[skill.name] = currentHash;
      }

      // Check for wildcard escalation (least-privilege rule)
      const hasWildcard =
        skill.capabilities.some((c) => c === '*' || c.includes('*')) ||
        skill.tools.some((t) => t === '*' || t.includes('*'));
      if (hasWildcard) {
        verified = false;
        reason = 'wildcard_scope_violation';
      }

      skill.verified = verified;
      skill.tampered = Boolean(expectedHash && currentHash !== expectedHash);
      skill.verificationReason = reason;

      if (skill.tampered || hasWildcard) {
        skill.enabled = false;
      }

      if (!verified) {
        allVerified = false;
      }

      results.push({
        name: skill.name,
        verified: skill.verified,
        tampered: skill.tampered,
        sha256: skill.sha256,
        expectedSha256: skill.expectedSha256,
        reason: skill.verificationReason,
        enabled: skill.enabled,
      });
    }

    // Sync baselines with FirewallEngine's Layer 4 SupplyChainGuard
    let supplyChainReport = null;
    if (this.firewall && typeof this.firewall.loadSkillBaselines === 'function') {
      this.firewall.loadSkillBaselines(baselineFlat);
      if (typeof this.firewall.verifySkills === 'function') {
        supplyChainReport = this.firewall.verifySkills(currentFlat);
      }
    }

    this.lastVerification = {
      ok: allVerified,
      allVerified,
      verifiedCount: results.filter((r) => r.verified).length,
      totalCount: results.length,
      checkedAt: new Date().toISOString(),
      supplyChain: supplyChainReport,
      results,
    };

    return this.lastVerification;
  }

  listSkills() {
    return Array.from(this.skills.values()).map((s) => ({
      name: s.name,
      version: s.version,
      description: s.description,
      author: s.author,
      trustLevel: s.trustLevel,
      category: s.category,
      capabilities: [...s.capabilities],
      tools: [...s.tools],
      requiresApprovalOn: [...s.requiresApprovalOn],
      relativePath: s.relativePath,
      sha256: s.sha256,
      expectedSha256: s.expectedSha256,
      verified: s.verified,
      tampered: s.tampered,
      verificationReason: s.verificationReason,
      enabled: s.enabled,
      bytes: s.bytes,
    }));
  }

  getSkill(name) {
    return this.skills.get(name) || null;
  }

  toggleSkill(name, enabled) {
    const skill = this.skills.get(name);
    if (!skill) {
      return null;
    }
    if (skill.tampered && enabled === true) {
      throw new Error(`Cannot enable tampered skill "${name}" — SHA-256 verification failed`);
    }
    skill.enabled = typeof enabled === 'boolean' ? enabled : !skill.enabled;
    return this.listSkills().find((s) => s.name === name);
  }

  /**
   * Check whether a tool is permitted by at least one active, verified skill.
   */
  findSkillForTool(toolName) {
    for (const skill of this.skills.values()) {
      if (skill.enabled && skill.tools.includes(toolName)) {
        return skill;
      }
    }
    return null;
  }

  /**
   * Build concise system prompt context summarizing enabled skills & operational rules.
   */
  buildPromptContext() {
    const active = Array.from(this.skills.values()).filter((s) => s.enabled);
    if (active.length === 0) {
      return 'No active Harley skills loaded.';
    }
    return active
      .map((s) => {
        const badge = s.verified ? 'SHA-256 verified' : 'unverified';
        return [
          `### Skill: ${s.name} (v${s.version}, ${badge})`,
          `Description: ${s.description}`,
          `Tools: ${s.tools.join(', ') || 'none'}`,
          `Capabilities: ${s.capabilities.join(', ') || 'none'}`,
        ].join('\n');
      })
      .join('\n\n');
  }
}
