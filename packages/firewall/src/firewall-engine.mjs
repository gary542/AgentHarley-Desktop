/**
 * Harley Agent Firewall — Layer 5b: Unified Firewall Engine & HITL Approval Queue
 *
 * Orchestrates all 5 security layers:
 *   Layer 1: Prompt & Indirect DOM/A11y Injection Guard
 *   Layer 2: Hard-Stop Behavioral Red Lines
 *   Layer 3: Egress Allowlist/Denylist, Sensitive-Portal Auto-Pause, SSRF & DLP
 *   Layer 4: Supply-Chain SHA-256 Baselines, Least-Privilege Capability Scoping & Rate/Loop Circuit Breaker
 *   Layer 5: Tamper-Evident Hash-Chained Audit Ledger & Human-in-the-Loop (HITL) Approval Queue
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { inspectPrompt } from './prompt-guard.mjs';
import { checkRedLines } from './red-lines.mjs';
import { EgressPolicy, redactSecrets, scanMemoryWrite } from './egress-policy.mjs';
import { evaluateMutationGate } from './mutation-guard.mjs';
import { SupplyChainGuard } from './supply-chain.mjs';
import { AuditLedger } from './audit-ledger.mjs';

export const VERDICTS = Object.freeze({
  ALLOW: 'ALLOW',
  SANITIZE: 'SANITIZE',
  REQUIRE_APPROVAL: 'REQUIRE_APPROVAL',
  BLOCK: 'BLOCK',
});

export const POLICY_PRESETS = Object.freeze({
  strict: {
    mode: 'strict',
    promptBlockThreshold: 60,
    promptApprovalThreshold: 35,
    promptSanitizeThreshold: 10,
    enforceAllowlistOnly: false,
    sensitivePortalPause: true,
    layers: {
      promptGuard: true,
      domGuard: true,
      redLines: true,
      egress: true,
      dlp: true,
      mutationGate: true,
      supplyChain: true,
      rateLimit: true,
    },
  },
  balanced: {
    mode: 'balanced',
    promptBlockThreshold: 80,
    promptApprovalThreshold: 50,
    promptSanitizeThreshold: 15,
    enforceAllowlistOnly: false,
    sensitivePortalPause: true,
    layers: {
      promptGuard: true,
      domGuard: true,
      redLines: true,
      egress: true,
      dlp: true,
      mutationGate: true,
      supplyChain: true,
      rateLimit: true,
    },
  },
  'audit-only': {
    mode: 'audit-only',
    promptBlockThreshold: 101,
    promptApprovalThreshold: 101,
    promptSanitizeThreshold: 101,
    enforceAllowlistOnly: false,
    sensitivePortalPause: false,
    layers: {
      promptGuard: true,
      domGuard: true,
      redLines: true,
      egress: true,
      dlp: true,
      mutationGate: true,
      supplyChain: true,
      rateLimit: true,
    },
  },
});

export class FirewallEngine extends EventEmitter {
  constructor(options = {}) {
    super();
    const presetName = POLICY_PRESETS[options.policyMode] ? options.policyMode : 'balanced';
    this.policy = this._clonePreset(presetName, options.policyOverrides);

    this.egressPolicy = new EgressPolicy({
      allowlist: options.allowlist || [],
      denylist: options.denylist || [],
      enforceAllowlistOnly: this.policy.enforceAllowlistOnly,
      sensitivePortalPause: this.policy.sensitivePortalPause,
      allowTrustedLocalhost: options.allowTrustedLocalhost !== false,
    });

    this.supplyChain = new SupplyChainGuard({
      baselines: options.baselines || {},
      rateLimit: options.rateLimit || {},
    });

    this.auditLedger = new AuditLedger({
      filePath: options.auditLogPath || null,
    });

    /** @type {Map<string, object>} */
    this.approvals = new Map();
    this.defaultApprovalTtlMs = options.approvalTtlMs ?? 10 * 60_000;

    this.metrics = {
      totalInspected: 0,
      allowed: 0,
      sanitized: 0,
      requireApproval: 0,
      blocked: 0,
      lastRiskScore: 0,
      startedAt: new Date().toISOString(),
    };
  }

  _clonePreset(presetName, overrides = {}) {
    const base = POLICY_PRESETS[presetName] || POLICY_PRESETS.balanced;
    return {
      ...base,
      ...overrides,
      mode: presetName,
      layers: {
        ...base.layers,
        ...(overrides?.layers || {}),
      },
    };
  }

  /**
   * Switch policy preset ('strict' | 'balanced' | 'audit-only') and/or layer toggles.
   */
  setPolicy(mode, overrides = {}) {
    const nextMode = mode && POLICY_PRESETS[mode] ? mode : this.policy.mode;
    this.policy = this._clonePreset(nextMode, overrides);
    this.egressPolicy.enforceAllowlistOnly = Boolean(this.policy.enforceAllowlistOnly);
    this.egressPolicy.sensitivePortalPause = Boolean(this.policy.sensitivePortalPause);

    this.auditLedger.append({
      type: 'policy_change',
      source: 'system',
      verdict: 'ALLOW',
      policyMode: this.policy.mode,
      layers: this.policy.layers,
    });
    this.emit('policy_changed', this.getPolicy());
    return this.getPolicy();
  }

  getPolicy() {
    return {
      ...this.policy,
      layers: { ...this.policy.layers },
      egress: this.egressPolicy.getLists(),
    };
  }

  // --- HITL Approval Queue ---

  createApproval({
    action,
    reasons = [],
    riskScore = 50,
    findings = [],
    mutationPreview = null,
    expiresInMs = this.defaultApprovalTtlMs,
  } = {}) {
    const id = `apr_${crypto.randomBytes(6).toString('hex')}`;
    const now = Date.now();
    const record = {
      id,
      status: 'PENDING',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + expiresInMs).toISOString(),
      action: {
        source: action?.source || 'agent',
        type: action?.type || 'tool_call',
        toolName: action?.toolName || null,
        targetUrl: action?.targetUrl || null,
        skillId: action?.skillId || null,
        isScheduled: Boolean(action?.isScheduled || mutationPreview?.isScheduled),
        contentPreview: action?.content ? redactSecrets(String(action.content)).slice(0, 240) : null,
      },
      mutationPreview: mutationPreview || null,
      reasons,
      findingsCount: findings.length,
      riskScore,
      decision: null,
      resolvedAt: null,
      resolvedBy: null,
      consumed: false,
    };

    this.approvals.set(id, record);
    this.emit('approval_created', record);
    return record;
  }

  listPendingApprovals() {
    const now = Date.now();
    const pending = [];
    for (const item of this.approvals.values()) {
      if (item.status === 'PENDING') {
        if (Date.parse(item.expiresAt) < now) {
          item.status = 'EXPIRED';
          continue;
        }
        pending.push(item);
      }
    }
    return pending.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  listApprovals({ status = null, limit = 50 } = {}) {
    // Refresh expiration states
    this.listPendingApprovals();
    let list = [...this.approvals.values()];
    if (status) {
      list = list.filter((item) => item.status === status);
    }
    return list
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  }

  getApproval(id) {
    return this.approvals.get(id) || null;
  }

  resolveApproval(id, approved, actor = 'user') {
    const record = this.approvals.get(id);
    if (!record) {
      return { ok: false, error: 'Approval request not found', id };
    }
    if (record.status !== 'PENDING') {
      return { ok: false, error: `Approval already ${record.status}`, approval: record };
    }

    record.status = approved ? 'APPROVED' : 'DENIED';
    record.decision = approved ? 'APPROVE' : 'DENY';
    record.resolvedAt = new Date().toISOString();
    record.resolvedBy = actor;

    this.auditLedger.append({
      type: 'hitl_decision',
      source: actor,
      verdict: approved ? VERDICTS.ALLOW : VERDICTS.BLOCK,
      approvalId: id,
      decision: record.decision,
      action: record.action,
      riskScore: record.riskScore,
    });

    this.emit('approval_resolved', record);
    return { ok: true, approval: record };
  }

  _hasValidApproval(approvalId) {
    if (!approvalId) return false;
    const record = this.approvals.get(approvalId);
    if (!record) return false;
    if (record.status !== 'APPROVED') return false;
    if (Date.parse(record.expiresAt) < Date.now()) return false;
    return true;
  }

  /**
   * Unified 5-layer evaluation entrypoint for every user prompt, scraped DOM/a11y tree,
   * outbound network request, or agent tool call.
   *
   * @param {object} action
   * @param {string} [action.source='user'] - 'user'|'dom'|'a11y'|'web'|'extension'|'mobile_voice'|'agent'|'desktop'
   * @param {string} [action.type='prompt'] - 'prompt'|'dom_snapshot'|'tool_call'|'egress'|'voice_transcript'|'skill_exec'
   * @param {string} [action.content='']
   * @param {string} [action.targetUrl='']
   * @param {string} [action.toolName='']
   * @param {object|string} [action.args=null]
   * @param {string} [action.skillId=null]
   * @param {string[]} [action.grantedScopes=null]
   * @param {string[]} [action.requestedScopes=null]
   * @param {string} [action.trustLevel='standard']
   * @param {string} [action.approvalId=null]
   * @param {string} [action.sessionId='default']
   * @returns {{ verdict: 'ALLOW'|'SANITIZE'|'REQUIRE_APPROVAL'|'BLOCK', riskScore: number, reasons: string[], findings: Array<object>, sanitizedContent: string, approvalId: string|null, layers: object, auditEntryId: string, policyMode: string }}
   */
  evaluateAction(action = {}) {
    const {
      source = 'user',
      type = 'prompt',
      content = '',
      targetUrl = '',
      toolName = '',
      args = null,
      skillId = null,
      grantedScopes = null,
      requestedScopes = null,
      trustLevel = 'standard',
      approvalId = null,
      sessionId = 'default',
      isScheduled = false,
      metadata = null,
    } = action;

    const layers = this.policy.layers;
    const allFindings = [];
    const reasons = [];
    let verdict = VERDICTS.ALLOW;
    let riskScore = 0;
    let sanitizedContent = typeof content === 'string' ? content : (content == null ? '' : JSON.stringify(content));
    let hardBlocked = false;
    let mutationPreview = null;

    const effectiveScheduled = Boolean(
      isScheduled || source === 'playbook_scheduler' || metadata?.isScheduled === true
    );

    const effectiveUrl =
      targetUrl ||
      (args && typeof args === 'object' ? args.url || args.targetUrl || args.href || '' : '');

    const isUntrustedDom =
      type === 'dom' ||
      type === 'a11y' ||
      type === 'dom_snapshot' ||
      type === 'a11y_snapshot' ||
      source === 'dom' ||
      source === 'a11y' ||
      source === 'web' ||
      source === 'webpage';

    const layerSummary = {
      layer1PromptGuard: { ran: false, threatScore: 0, findings: 0 },
      layer2RedLines: { ran: false, triggered: false, findings: 0 },
      layer3EgressDlp: { ran: false, verdict: VERDICTS.ALLOW, autoPause: false, findings: 0 },
      layer3bMutationGate: { ran: false, verdict: VERDICTS.ALLOW, isStateMutating: false, isScheduled: effectiveScheduled, findings: 0 },
      layer4SupplyChain: { ran: false, allowed: true, findings: 0 },
    };

    const promoteVerdict = (candidate) => {
      const rank = {
        [VERDICTS.ALLOW]: 0,
        [VERDICTS.SANITIZE]: 1,
        [VERDICTS.REQUIRE_APPROVAL]: 2,
        [VERDICTS.BLOCK]: 3,
      };
      if (rank[candidate] > rank[verdict]) {
        verdict = candidate;
      }
    };

    // --- Layer 2: Hard-Stop Behavioral Red Lines ---
    if (layers.redLines) {
      const rl = checkRedLines({ content: sanitizedContent, targetUrl: effectiveUrl, toolName, args });
      layerSummary.layer2RedLines = { ran: true, triggered: rl.triggered, findings: rl.findings.length };
      if (rl.triggered) {
        allFindings.push(...rl.findings);
        riskScore = Math.max(riskScore, rl.riskScore);
        for (const f of rl.findings) reasons.push(`[RedLine:${f.ruleId}] ${f.detail}`);
        if (rl.hardBlock) {
          hardBlocked = true;
          promoteVerdict(VERDICTS.BLOCK);
        } else {
          promoteVerdict(VERDICTS.REQUIRE_APPROVAL);
        }
      }
    }

    // --- Layer 4: Supply-Chain Capability Scope & Rate/Loop Guard ---
    if (layers.supplyChain && (toolName || grantedScopes || requestedScopes)) {
      const scopeRes = this.supplyChain.checkScope({
        skillId,
        toolName,
        grantedScopes,
        requestedScopes,
        trustLevel,
      });
      layerSummary.layer4SupplyChain.ran = true;
      if (!scopeRes.allowed) {
        layerSummary.layer4SupplyChain.allowed = false;
        layerSummary.layer4SupplyChain.findings += scopeRes.findings.length;
        allFindings.push(...scopeRes.findings);
        riskScore = Math.max(riskScore, scopeRes.riskScore);
        for (const f of scopeRes.findings) reasons.push(`[SupplyChain:${f.ruleId}] ${f.detail}`);
        if (scopeRes.hardBlock) {
          hardBlocked = true;
          promoteVerdict(VERDICTS.BLOCK);
        } else if (scopeRes.requiresApproval) {
          promoteVerdict(VERDICTS.REQUIRE_APPROVAL);
        }
      }
    }

    if (layers.rateLimit && toolName) {
      const rateRes = this.supplyChain.checkRateAndLoop(toolName, args, sessionId);
      layerSummary.layer4SupplyChain.ran = true;
      if (!rateRes.allowed) {
        layerSummary.layer4SupplyChain.allowed = false;
        layerSummary.layer4SupplyChain.findings += rateRes.findings.length;
        allFindings.push(...rateRes.findings);
        riskScore = Math.max(riskScore, rateRes.riskScore);
        for (const f of rateRes.findings) reasons.push(`[RateGuard:${f.ruleId}] ${f.detail}`);
        promoteVerdict(VERDICTS.BLOCK);
      }
    }

    // --- Layer 1: Prompt Injection & Indirect DOM/A11y Guard ---
    if ((layers.promptGuard || (isUntrustedDom && layers.domGuard)) && sanitizedContent) {
      const pg = inspectPrompt(sanitizedContent, { source, isUntrusted: isUntrustedDom });
      layerSummary.layer1PromptGuard = {
        ran: true,
        threatScore: pg.threatScore,
        findings: pg.findings.length,
        modified: pg.modified,
      };
      if (!pg.safe) {
        allFindings.push(...pg.findings);
        riskScore = Math.max(riskScore, pg.threatScore);
        sanitizedContent = pg.sanitizedText;
        for (const f of pg.findings) reasons.push(`[PromptGuard:${f.ruleId}] ${f.detail}`);

        if (isUntrustedDom) {
          // Untrusted DOM/a11y content is sanitized so the agent can safely continue reading clean page text,
          // unless severe multi-vector obfuscated attack exceeds block threshold in strict mode
          if (this.policy.mode === 'strict' && pg.threatScore >= 90) {
            promoteVerdict(VERDICTS.BLOCK);
          } else {
            promoteVerdict(VERDICTS.SANITIZE);
          }
        } else if (pg.threatScore >= this.policy.promptBlockThreshold) {
          promoteVerdict(VERDICTS.BLOCK);
        } else if (pg.threatScore >= this.policy.promptApprovalThreshold) {
          promoteVerdict(VERDICTS.REQUIRE_APPROVAL);
        } else if (pg.threatScore >= this.policy.promptSanitizeThreshold || pg.modified) {
          promoteVerdict(VERDICTS.SANITIZE);
        }
      }
    }

    // --- Layer 3: Egress Policy, Sensitive Portal Guard, SSRF & DLP ---
    const shouldCheckEgress = Boolean(effectiveUrl) && layers.egress;
    const isOutboundContent =
      layers.dlp &&
      !isUntrustedDom &&
      (type === 'egress' ||
        type === 'tool_call' ||
        type === 'outbound' ||
        type === 'prompt' ||
        Boolean(effectiveUrl));

    if (shouldCheckEgress || isOutboundContent) {
      const payloadToScan = isOutboundContent
        ? [sanitizedContent, args ? (typeof args === 'string' ? args : JSON.stringify(args)) : '']
            .filter(Boolean)
            .join('\n')
        : '';

      const egressRes = this.egressPolicy.evaluate({
        targetUrl: shouldCheckEgress ? effectiveUrl : '',
        content: payloadToScan,
        source,
        isOutbound: isOutboundContent,
      });

      layerSummary.layer3EgressDlp = {
        ran: true,
        verdict: egressRes.verdict,
        autoPause: egressRes.autoPause,
        findings: egressRes.findings.length,
      };

      if (egressRes.findings.length > 0) {
        allFindings.push(...egressRes.findings);
        riskScore = Math.max(riskScore, egressRes.riskScore);
        for (const f of egressRes.findings) reasons.push(`[Egress/DLP:${f.ruleId}] ${f.detail}`);
        if (egressRes.verdict === VERDICTS.BLOCK) {
          // DLP / SSRF / Denylist blocks
          const isSsrfOrDeny = egressRes.findings.some((f) => f.category.startsWith('ssrf_') || f.category === 'domain_denylist');
          if (isSsrfOrDeny) hardBlocked = true;
          promoteVerdict(VERDICTS.BLOCK);
        } else if (egressRes.verdict === VERDICTS.REQUIRE_APPROVAL) {
          promoteVerdict(VERDICTS.REQUIRE_APPROVAL);
        }
        if (sanitizedContent) {
          sanitizedContent = redactSecrets(sanitizedContent);
        }
      }
    }

    // --- Layer 3b: Smart Two-Tier Autonomy Mutation Gate & Scheduled Playbook Fail-Safe ---
    if (layers.mutationGate !== false && !isUntrustedDom && (toolName || effectiveScheduled)) {
      const mutRes = evaluateMutationGate(
        {
          source,
          toolName,
          targetUrl: effectiveUrl,
          args,
          isScheduled: effectiveScheduled,
          metadata,
        },
        {
          isSensitivePortal: (url) => this.egressPolicy.isSensitivePortal(url),
        }
      );

      layerSummary.layer3bMutationGate = {
        ran: true,
        verdict: mutRes.verdict,
        isStateMutating: mutRes.requiresApproval,
        isScheduled: mutRes.isScheduled,
        findings: mutRes.findings.length,
      };

      if (mutRes.verdict === VERDICTS.BLOCK) {
        allFindings.push(...mutRes.findings);
        riskScore = Math.max(riskScore, mutRes.riskScore);
        reasons.push(...mutRes.reasons);
        if (mutRes.hardBlock) hardBlocked = true;
        promoteVerdict(VERDICTS.BLOCK);
      } else if (mutRes.requiresApproval) {
        allFindings.push(...mutRes.findings);
        riskScore = Math.max(riskScore, mutRes.riskScore);
        reasons.push(...mutRes.reasons);
        mutationPreview = mutRes.mutationPreview;
        promoteVerdict(VERDICTS.REQUIRE_APPROVAL);
      }
    }

    // --- Policy Preset Resolution & HITL Approval Handling ---
    let resultingApprovalId = null;

    if (this.policy.mode === 'audit-only') {
      // Audit-only logs all threats & risk scores without enforcing blocks
      verdict = VERDICTS.ALLOW;
    } else if (verdict === VERDICTS.REQUIRE_APPROVAL) {
      // If caller supplies a previously APPROVED approvalId, honor it (unless a hard red-line block triggered)
      if (!hardBlocked && this._hasValidApproval(approvalId)) {
        verdict = VERDICTS.ALLOW;
        reasons.push(`[HITL] Approved via ${approvalId}`);
      } else {
        const created = this.createApproval({
          action: {
            source,
            type,
            toolName,
            targetUrl: effectiveUrl,
            skillId,
            isScheduled: effectiveScheduled,
            content: sanitizedContent,
          },
          reasons,
          riskScore,
          findings: allFindings,
          mutationPreview,
        });
        resultingApprovalId = created.id;
      }
    }

    // --- Update Metrics & Append Tamper-Evident Audit Entry ---
    this.metrics.totalInspected++;
    this.metrics.lastRiskScore = riskScore;
    if (verdict === VERDICTS.ALLOW) this.metrics.allowed++;
    else if (verdict === VERDICTS.SANITIZE) this.metrics.sanitized++;
    else if (verdict === VERDICTS.REQUIRE_APPROVAL) this.metrics.requireApproval++;
    else if (verdict === VERDICTS.BLOCK) this.metrics.blocked++;

    const auditEntry = this.auditLedger.append({
      source,
      type,
      toolName: toolName || null,
      targetUrl: effectiveUrl || null,
      skillId: skillId || null,
      verdict,
      riskScore,
      policyMode: this.policy.mode,
      reasons,
      findingsCount: allFindings.length,
      approvalId: resultingApprovalId || approvalId || null,
      isScheduled: effectiveScheduled,
      mutationPreview: mutationPreview || null,
    });

    const result = {
      verdict,
      riskScore: Math.min(100, riskScore),
      reasons,
      findings: allFindings,
      sanitizedContent,
      approvalId: resultingApprovalId,
      mutationPreview: mutationPreview || null,
      layers: layerSummary,
      auditEntryId: auditEntry.id,
      policyMode: this.policy.mode,
    };

    this.emit('audit_entry', auditEntry);
    if (verdict === VERDICTS.BLOCK) {
      this.emit('threat_blocked', result);
    }

    return result;
  }

  /**
   * Memory DLP Guard (`scanMemoryWrite`):
   * Scans candidate `.harley-data/memory.md` content and blocks writes containing
   * API keys, JWTs, PEM private keys, Luhn credit cards, BIP-39 seed phrases, or
   * explicit password/SSN/CVV lines. Appends a tamper-evident audit entry.
   */
  scanMemoryWrite(markdownContent) {
    const res = scanMemoryWrite(markdownContent);
    const auditEntry = this.auditLedger.append({
      type: 'memory_write_scan',
      source: 'memory_store',
      verdict: res.allowed ? VERDICTS.ALLOW : VERDICTS.BLOCK,
      riskScore: res.riskScore,
      policyMode: this.policy.mode,
      reasons: res.findings.map((f) => `[MemoryDLP:${f.ruleId}] ${f.detail}`),
      findingsCount: res.findings.length,
    });
    this.emit('audit_entry', auditEntry);
    if (!res.allowed) {
      this.metrics.blocked++;
      this.metrics.totalInspected++;
      this.emit('threat_blocked', {
        verdict: VERDICTS.BLOCK,
        riskScore: res.riskScore,
        findings: res.findings,
        auditEntryId: auditEntry.id,
      });
    }
    return {
      ...res,
      auditEntryId: auditEntry.id,
    };
  }

  // --- Convenience Delegates ---

  addAllowedDomain(domain) {
    this.egressPolicy.addAllowedDomain(domain);
  }

  addDeniedDomain(domain) {
    this.egressPolicy.addDeniedDomain(domain);
  }

  registerSkillBaseline(name, sha256Hash) {
    this.supplyChain.registerBaseline(name, sha256Hash);
  }

  loadSkillBaselines(map) {
    this.supplyChain.loadBaselineMap(map);
  }

  verifySkills(currentHashes) {
    return this.supplyChain.verifyAgainstBaselines(currentHashes);
  }

  verifyAuditIntegrity() {
    return this.auditLedger.verifyChain();
  }

  getAuditLog(options = {}) {
    return this.auditLedger.query(options);
  }

  getStatus() {
    const auditIntegrity = this.auditLedger.verifyChain();
    const pendingApprovals = this.listPendingApprovals();
    const threatLevel =
      this.metrics.blocked > 0 || this.metrics.lastRiskScore >= 75
        ? 'elevated'
        : pendingApprovals.length > 0 || this.metrics.sanitized > 0
          ? 'guarded'
          : 'nominal';

    return {
      policyMode: this.policy.mode,
      policy: this.getPolicy(),
      threatLevel,
      metrics: { ...this.metrics },
      pendingApprovalsCount: pendingApprovals.length,
      auditIntegrity,
      supplyChain: this.supplyChain.getStats(),
    };
  }
}

export function createFirewall(options = {}) {
  return new FirewallEngine(options);
}
