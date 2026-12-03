/**
 * @harley/firewall — Public Entrypoint
 *
 * Exports the unified 5-layer Harley Agent Firewall Engine plus individual
 * layer modules for granular inspection and testing.
 */

export {
  inspectPrompt,
  sanitizeUntrustedDom,
  stripHiddenUnicode,
} from './prompt-guard.mjs';

export { checkRedLines, detectBip39SeedPhrase } from './red-lines.mjs';

export {
  EgressPolicy,
  checkSsrf,
  scanDlpSecrets,
  scanMemoryWrite,
  redactSecrets,
  sanitizeTelemetryUrl,
  isSensitiveDomainUrl,
  scrubSensitiveTelemetry,
  isValidLuhn,
  matchDomainPattern,
} from './egress-policy.mjs';

export {
  MUTATION_INTENT_KEYWORDS,
  AUTONOMOUS_READ_TOOLS,
  MUTATION_GUARDED_TOOLS,
  sanitizeFilledFields,
  isMutationIntent,
  evaluateMutationGate,
} from './mutation-guard.mjs';

export {
  SupplyChainGuard,
  ToolRateAndLoopGuard,
  computeSha256,
  computeFileSha256,
  computeDirectoryManifest,
  verifyHashBaseline,
  verifySkillFile,
  checkCapabilityScope,
} from './supply-chain.mjs';

export {
  AuditLedger,
  GENESIS_HASH,
  computeEntryHash,
} from './audit-ledger.mjs';

export {
  FirewallEngine,
  createFirewall,
  VERDICTS,
  POLICY_PRESETS,
} from './firewall-engine.mjs';
