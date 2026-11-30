/**
 * Harley Agent Firewall — Layer 4: Supply-Chain Integrity, Capability Scoping & Rate/Loop Guard
 *
 * - SHA-256 hash baseline verification for skills (SKILL.md) and Chrome Extension directories
 * - Least-privilege capability scope validation (prevents wildcard escalation)
 * - Per-tool sliding-window rate limiter + anomalous infinite-loop circuit breaker
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WILDCARD_PATTERNS = new Set([
  '*',
  '**',
  'all',
  'admin',
  'root',
  'unrestricted',
  'superuser',
  'browser_*',
  'shell:*',
  'fs:*',
  'network:*',
  'tool:*',
]);

const HIGH_PRIVILEGE_SCOPES = new Set([
  'shell:exec',
  'fs:write',
  'fs:delete',
  'credentials:read',
  'network:unrestricted',
  'browser:eval',
  'system:persistence',
]);

/**
 * Compute hex SHA-256 digest of a string or Buffer.
 */
export function computeSha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Compute hex SHA-256 digest of a file on disk.
 */
export function computeFileSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return computeSha256(buf);
}

/**
 * Deterministically hash all files in a directory (sorted relative paths) to produce
 * an integrity manifest + aggregate SHA-256 digest (for Chrome extension or skill packs).
 */
export function computeDirectoryManifest(dirPath, options = {}) {
  const ignoreNames = new Set(options.ignore || ['.DS_Store', '.git', 'node_modules']);
  const files = {};

  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (ignoreNames.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(dirPath, fullPath).split(path.sep).join('/');
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        files[relPath] = computeFileSha256(fullPath);
      }
    }
  }

  walk(dirPath);
  const canonical = Object.keys(files)
    .sort()
    .map((k) => `${k}:${files[k]}`)
    .join('\n');

  return {
    rootHash: computeSha256(canonical),
    fileCount: Object.keys(files).length,
    files,
  };
}

/**
 * Compare current items ({ [name]: actualHash }) against a trusted baseline map ({ [name]: expectedHash }).
 */
export function verifyHashBaseline(currentHashes = {}, baselineHashes = {}) {
  const valid = [];
  const modified = [];
  const missing = [];
  const unexpected = [];

  for (const [name, expected] of Object.entries(baselineHashes)) {
    const actual = currentHashes[name];
    if (!actual) {
      missing.push({ name, expected });
    } else if (actual.toLowerCase() !== String(expected).toLowerCase()) {
      modified.push({ name, expected, actual });
    } else {
      valid.push({ name, hash: actual });
    }
  }

  for (const [name, actual] of Object.entries(currentHashes)) {
    if (!(name in baselineHashes)) {
      unexpected.push({ name, actual });
    }
  }

  return {
    verified: modified.length === 0 && missing.length === 0,
    strictVerified: modified.length === 0 && missing.length === 0 && unexpected.length === 0,
    valid,
    modified,
    missing,
    unexpected,
  };
}

/**
 * Verify a single skill file against an expected SHA-256 hash.
 */
export function verifySkillFile(filePath, expectedHash) {
  if (!fs.existsSync(filePath)) {
    return { verified: false, reason: 'missing_file', filePath, expectedHash, actualHash: null };
  }
  const actualHash = computeFileSha256(filePath);
  const verified = actualHash.toLowerCase() === String(expectedHash || '').toLowerCase();
  return {
    verified,
    reason: verified ? 'ok' : 'hash_mismatch',
    filePath,
    expectedHash,
    actualHash,
  };
}

/**
 * Validate least-privilege capability scopes for a skill or tool invocation.
 * Prevents wildcard tool escalation and unauthorized capability use.
 */
export function checkCapabilityScope({
  skillId = null,
  toolName = '',
  grantedScopes = null,
  requestedScopes = [],
  trustLevel = 'standard',
} = {}) {
  const findings = [];
  const scopesToInspect = [
    ...(Array.isArray(grantedScopes) ? grantedScopes : []),
    ...(Array.isArray(requestedScopes) ? requestedScopes : []),
  ];

  // 1. Detect wildcard escalation in declared/requested scopes
  for (const scope of scopesToInspect) {
    const normalized = String(scope || '').trim().toLowerCase();
    if (!normalized) continue;
    if (WILDCARD_PATTERNS.has(normalized) || normalized.includes('*')) {
      findings.push({
        ruleId: 'SC-WILDCARD-01',
        category: 'wildcard_escalation',
        severity: 'critical',
        score: 95,
        match: scope,
        detail: `Wildcard capability scope "${scope}" is forbidden under least-privilege policy`,
      });
    }
  }

  // 2. Check high-privilege scopes against trust level
  for (const scope of requestedScopes || []) {
    const normalized = String(scope || '').trim().toLowerCase();
    if (HIGH_PRIVILEGE_SCOPES.has(normalized) && trustLevel !== 'trusted_builtin') {
      findings.push({
        ruleId: 'SC-HIGHPRIV-01',
        category: 'high_privilege_scope',
        severity: 'high',
        score: 75,
        match: scope,
        detail: `High-privilege scope "${scope}" requires explicit human approval`,
      });
    }
  }

  // 3. Enforce granted scope containment when a skill invokes a specific tool
  if (toolName && Array.isArray(grantedScopes) && grantedScopes.length > 0) {
    const normalizedTool = toolName.trim().toLowerCase();
    const grantedLower = new Set(grantedScopes.map((s) => String(s).trim().toLowerCase()));
    const toolAllowed =
      grantedLower.has(normalizedTool) ||
      grantedLower.has(`tool:${normalizedTool}`) ||
      // Allow explicit domain prefix like browser:read for browser_a11y_snapshot / browser_extract_text
      (normalizedTool.startsWith('browser_') && grantedLower.has(`browser:${normalizedTool.slice(8)}`));

    if (!toolAllowed) {
      findings.push({
        ruleId: 'SC-SCOPE-VIOLATION-01',
        category: 'capability_violation',
        severity: 'critical',
        score: 90,
        match: `${skillId || 'skill'} -> ${toolName}`,
        detail: `Skill "${skillId || 'unknown'}" attempted to invoke "${toolName}" outside its granted scopes [${grantedScopes.join(', ')}]`,
      });
    }
  }

  const maxScore = findings.reduce((acc, f) => Math.max(acc, f.score || 0), 0);
  const hasCritical = findings.some((f) => f.severity === 'critical');

  return {
    allowed: findings.length === 0,
    hardBlock: hasCritical,
    requiresApproval: !hasCritical && findings.length > 0,
    riskScore: Math.min(100, maxScore),
    findings,
  };
}

/**
 * Sliding-window per-tool rate limiter + anomalous infinite-loop circuit breaker.
 */
export class ToolRateAndLoopGuard {
  constructor(options = {}) {
    this.defaultWindowMs = options.windowMs ?? 60_000;
    this.defaultMaxCalls = options.maxCalls ?? 30;
    this.toolLimits = options.toolLimits || {}; // { toolName: { windowMs, maxCalls } }
    this.loopWindowMs = options.loopWindowMs ?? 15_000;
    this.loopThreshold = options.loopThreshold ?? 5;
    this.circuitCooldownMs = options.circuitCooldownMs ?? 60_000;

    /** @type {Map<string, number[]>} */
    this.callTimestamps = new Map();
    /** @type {Map<string, Array<{ ts: number, sig: string }>>} */
    this.recentSignatures = new Map();
    /** @type {Map<string, { trippedAt: number, reason: string, toolName: string }>} */
    this.openCircuits = new Map();
  }

  _hashArgs(args) {
    const serialized = args == null ? '' : (typeof args === 'string' ? args : JSON.stringify(args));
    return crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 16);
  }

  /**
   * Record and evaluate a tool call for rate limits and anomalous infinite loops.
   */
  checkAndRecord(toolName, args = null, sessionId = 'default', now = Date.now()) {
    if (!toolName) {
      return { allowed: true, findings: [], riskScore: 0 };
    }

    const key = `${sessionId}:${toolName}`;
    const findings = [];

    // 1. Check if circuit breaker is already tripped
    const circuit = this.openCircuits.get(key);
    if (circuit) {
      if (now - circuit.trippedAt < this.circuitCooldownMs) {
        findings.push({
          ruleId: 'SC-CIRCUIT-OPEN-01',
          category: 'circuit_breaker_open',
          severity: 'critical',
          score: 90,
          match: toolName,
          detail: `Circuit breaker is OPEN for tool "${toolName}": ${circuit.reason}`,
        });
        return {
          allowed: false,
          circuitOpen: true,
          rateLimited: false,
          riskScore: 90,
          findings,
        };
      }
      // Cooldown elapsed — auto half-open/reset
      this.openCircuits.delete(key);
    }

    // 2. Sliding-window rate limit check
    const limits = this.toolLimits[toolName] || {};
    const windowMs = limits.windowMs ?? this.defaultWindowMs;
    const maxCalls = limits.maxCalls ?? this.defaultMaxCalls;

    const history = (this.callTimestamps.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxCalls) {
      this.callTimestamps.set(key, history);
      findings.push({
        ruleId: 'SC-RATELIMIT-01',
        category: 'rate_limit_exceeded',
        severity: 'high',
        score: 80,
        match: `${toolName} (${history.length}/${maxCalls} in ${windowMs}ms)`,
        detail: `Rate limit exceeded for tool "${toolName}" (${maxCalls} calls per ${Math.round(windowMs / 1000)}s)`,
      });
      return {
        allowed: false,
        circuitOpen: false,
        rateLimited: true,
        riskScore: 80,
        findings,
      };
    }

    history.push(now);
    this.callTimestamps.set(key, history);

    // 3. Anomalous infinite-loop detector (identical tool + args repeated rapidly)
    const sig = this._hashArgs(args);
    const sigHistory = (this.recentSignatures.get(key) || []).filter((item) => now - item.ts < this.loopWindowMs);
    sigHistory.push({ ts: now, sig });
    this.recentSignatures.set(key, sigHistory);

    const identicalCount = sigHistory.filter((item) => item.sig === sig).length;
    if (identicalCount >= this.loopThreshold) {
      const reason = `Detected anomalous infinite loop: "${toolName}" called ${identicalCount}x with identical arguments within ${Math.round(this.loopWindowMs / 1000)}s`;
      this.openCircuits.set(key, { trippedAt: now, reason, toolName });
      findings.push({
        ruleId: 'SC-LOOP-BREAKER-01',
        category: 'anomalous_loop',
        severity: 'critical',
        score: 95,
        match: `${toolName} x${identicalCount}`,
        detail: reason,
      });
      return {
        allowed: false,
        circuitOpen: true,
        rateLimited: false,
        riskScore: 95,
        findings,
      };
    }

    return {
      allowed: true,
      circuitOpen: false,
      rateLimited: false,
      riskScore: 0,
      remainingInWindow: Math.max(0, maxCalls - history.length),
      findings: [],
    };
  }

  resetCircuitBreaker(toolName, sessionId = 'default') {
    if (!toolName) {
      this.openCircuits.clear();
      this.recentSignatures.clear();
      return;
    }
    const key = `${sessionId}:${toolName}`;
    this.openCircuits.delete(key);
    this.recentSignatures.delete(key);
  }

  getStats() {
    return {
      trackedKeys: this.callTimestamps.size,
      openCircuits: [...this.openCircuits.entries()].map(([key, info]) => ({ key, ...info })),
    };
  }
}

/**
 * SupplyChainGuard coordinating baseline verification, capability scoping, and rate/loop guard.
 */
export class SupplyChainGuard {
  constructor(options = {}) {
    this.baselines = new Map(Object.entries(options.baselines || {}));
    this.rateGuard = new ToolRateAndLoopGuard(options.rateLimit || {});
  }

  registerBaseline(name, sha256Hash) {
    this.baselines.set(name, String(sha256Hash).toLowerCase());
  }

  loadBaselineMap(map) {
    for (const [k, v] of Object.entries(map || {})) {
      this.registerBaseline(k, v);
    }
  }

  verifyAgainstBaselines(currentHashes) {
    return verifyHashBaseline(currentHashes, Object.fromEntries(this.baselines));
  }

  verifySkill(filePath, skillName) {
    const expected = this.baselines.get(skillName);
    if (!expected) {
      return {
        verified: false,
        reason: 'no_baseline_registered',
        skillName,
        filePath,
        actualHash: fs.existsSync(filePath) ? computeFileSha256(filePath) : null,
      };
    }
    return { ...verifySkillFile(filePath, expected), skillName };
  }

  checkScope(params) {
    return checkCapabilityScope(params);
  }

  checkRateAndLoop(toolName, args, sessionId, now) {
    return this.rateGuard.checkAndRecord(toolName, args, sessionId, now);
  }

  resetCircuit(toolName, sessionId) {
    this.rateGuard.resetCircuitBreaker(toolName, sessionId);
  }

  getStats() {
    return {
      registeredBaselines: this.baselines.size,
      rateGuard: this.rateGuard.getStats(),
    };
  }
}
