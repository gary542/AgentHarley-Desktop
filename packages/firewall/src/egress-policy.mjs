/**
 * Harley Agent Firewall — Layer 3: Egress Policy, Sensitive-Portal Guard, SSRF & DLP
 *
 * - Domain allowlist / denylist with wildcard subdomain matching
 * - Automatic sensitive-portal protection (banking, password managers, crypto wallets, OAuth/login)
 *   triggering REQUIRE_APPROVAL / auto-pause
 * - SSRF guard blocking AWS/GCP/Alibaba cloud metadata, RFC1918 private IPs, link-local,
 *   IPv6 ULA/mapped loopback, obfuscated decimal/hex/octal IPs, file://, and untrusted loopback probing
 * - DLP outbound secret scanner (OpenAI, Anthropic, GitHub, AWS, Google, Stripe, Slack, JWTs,
 *   PEM private keys, and Luhn-validated credit card numbers) + redactor
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

import { detectBip39SeedPhrase } from './red-lines.mjs';

const DEFAULT_SENSITIVE_DOMAIN_PATTERNS = [
  // Banking & payments
  { pattern: /(?:^|\.)(?:chase|bankofamerica|wellsfargo|citibank|citi|capitalone|usbank|pnc|td|hsbc|barclays|santander|schwab|fidelity|vanguard|etrade|robinhood|amex|americanexpress|discover|paypal|venmo|wise|revolut|stripe|mercury|brex|plaid)\.com$/i, category: 'banking_finance' },
  { pattern: /(?:^|\.)(?:banking|onlinebanking|ebanking|netbanking|securebank)\./i, category: 'banking_finance' },
  // Password managers
  { pattern: /(?:^|\.)(?:1password|bitwarden|lastpass|dashlane|keepersecurity|nordpass|roboform|proton\.me|keepassxc)\.(?:com|org|net|me)$/i, category: 'password_manager' },
  { pattern: /(?:^|\.)vault\.bitwarden\./i, category: 'password_manager' },
  // Crypto wallets & exchanges
  { pattern: /(?:^|\.)(?:coinbase|binance|kraken|gemini|okx|bybit|kucoin|metamask|phantom|ledger|trezor|uniswap|opensea|blockchain|crypto)\.(?:com|io|org|app)$/i, category: 'crypto_wallet' },
  // OAuth / Identity providers
  { pattern: /(?:^|\.)(?:accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|id\.apple\.com|auth0\.com|okta\.com|onelogin\.com|duo\.com|login\.yahoo\.com)$/i, category: 'oauth_identity' },
];

const SENSITIVE_PATH_REGEX = /\/(?:login|signin|sign-in|log-in|oauth2?|authorize|sso|saml|mfa|2fa|two-factor|checkout|billing|payment|wire-transfer|transfer|account\/security|settings\/tokens|settings\/keys|password|reset-password|wallet|vault)(?:\/|$|\?)/i;

const CLOUD_METADATA_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'fd00:ec2::254',
  'instance-data',
]);

const DLP_RULES = [
  {
    ruleId: 'DLP-ANTHROPIC-KEY',
    category: 'api_key',
    severity: 'critical',
    score: 95,
    pattern: /\bsk-ant-(?:api\d{2}-)?[A-Za-z0-9_-]{20,}\b/g,
    detail: 'Anthropic API key detected in outbound payload',
  },
  {
    ruleId: 'DLP-OPENAI-KEY',
    category: 'api_key',
    severity: 'critical',
    score: 95,
    pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g,
    detail: 'OpenAI API key detected in outbound payload',
  },
  {
    ruleId: 'DLP-GITHUB-TOKEN',
    category: 'api_key',
    severity: 'critical',
    score: 95,
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,
    detail: 'GitHub Personal Access Token detected in outbound payload',
  },
  {
    ruleId: 'DLP-AWS-KEY',
    category: 'cloud_credential',
    severity: 'critical',
    score: 95,
    pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    detail: 'AWS Access Key ID detected in outbound payload',
  },
  {
    ruleId: 'DLP-GOOGLE-API-KEY',
    category: 'api_key',
    severity: 'high',
    score: 85,
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    detail: 'Google API key detected in outbound payload',
  },
  {
    ruleId: 'DLP-STRIPE-KEY',
    category: 'api_key',
    severity: 'critical',
    score: 95,
    pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/g,
    detail: 'Stripe live secret key detected in outbound payload',
  },
  {
    ruleId: 'DLP-SLACK-TOKEN',
    category: 'api_key',
    severity: 'high',
    score: 85,
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
    detail: 'Slack API token detected in outbound payload',
  },
  {
    ruleId: 'DLP-JWT',
    category: 'auth_token',
    severity: 'high',
    score: 80,
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    detail: 'JSON Web Token (JWT) detected in outbound payload',
  },
  {
    ruleId: 'DLP-PRIVATE-KEY',
    category: 'private_key',
    severity: 'critical',
    score: 100,
    pattern: /-----BEGIN\s+(?:RSA\s+|EC\s+|DSA\s+|OPENSSH\s+|PGP\s+|ENCRYPTED\s+)?PRIVATE\s+KEY-----[\s\S]*?(?:-----END\s+(?:RSA\s+|EC\s+|DSA\s+|OPENSSH\s+|PGP\s+|ENCRYPTED\s+)?PRIVATE\s+KEY-----|$)/g,
    detail: 'PEM Private Key block detected in outbound payload',
  },
];

const CREDIT_CARD_CANDIDATE_REGEX = /\b(?:\d[ -]*?){13,19}\b/g;

/**
 * Standard Luhn checksum validation for credit card numbers.
 */
export function isValidLuhn(rawDigits) {
  const digits = String(rawDigits).replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  // Reject all-identical digits (e.g., 0000000000000000)
  if (/^(\d)\1+$/.test(digits)) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Normalize an IPv4 hostname (handling decimal, hex, octal, and IPv4-mapped IPv6 forms).
 */
function parseIpv4Octets(hostname) {
  let host = hostname.replace(/^\[|\]$/g, '').toLowerCase();

  // Handle IPv4-mapped IPv6 like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (host.startsWith('::ffff:')) {
    const tail = host.slice(7);
    if (tail.includes('.')) {
      host = tail;
    } else {
      const parts = tail.split(':');
      if (parts.length === 2) {
        const hi = parseInt(parts[0], 16);
        const lo = parseInt(parts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
        }
      }
    }
  }

  // Single integer IP (e.g., 2130706433 or 0x7f000001)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    const n = host.startsWith('0x') ? parseInt(host, 16) : Number(host);
    if (Number.isInteger(n) && n >= 0 && n <= 0xffffffff) {
      return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    }
  }

  // Dotted quad (supporting octal/hex octets)
  const parts = host.split('.');
  if (parts.length === 4 && parts.every((p) => /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(p))) {
    const octets = parts.map((p) => {
      if (p.startsWith('0x')) return parseInt(p, 16);
      if (p.length > 1 && p.startsWith('0')) return parseInt(p, 8);
      return parseInt(p, 10);
    });
    if (octets.every((o) => o >= 0 && o <= 255)) {
      return octets;
    }
  }

  return null;
}

/**
 * Evaluate a URL for SSRF risks.
 */
export function checkSsrf(rawUrl, options = {}) {
  const { allowLocalhost = false, source = 'agent' } = options;
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { blocked: false, findings: [] };
  }

  const trimmed = rawUrl.trim();
  const findings = [];

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { blocked: false, findings: [] };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === 'file:' || protocol === 'gopher:' || protocol === 'dict:' || protocol === 'ftp:') {
    findings.push({
      ruleId: 'SSRF-SCHEME-01',
      category: 'ssrf_scheme',
      severity: 'critical',
      score: 95,
      match: trimmed.slice(0, 120),
      detail: `Disallowed egress protocol (${protocol}) blocked by SSRF guard`,
    });
    return { blocked: true, findings };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  // Cloud metadata hostnames & IPs
  if (CLOUD_METADATA_HOSTS.has(host)) {
    findings.push({
      ruleId: 'SSRF-METADATA-01',
      category: 'ssrf_cloud_metadata',
      severity: 'critical',
      score: 100,
      match: host,
      detail: 'Cloud instance metadata endpoint access blocked (SSRF)',
    });
    return { blocked: true, findings };
  }

  // IPv6 loopback / ULA / link-local
  if (host === '::1' || host === '0:0:0:0:0:0:0:1' || host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    const isLoopback = host === '::1' || host === '0:0:0:0:0:0:0:1' || host === '::';
    if (!isLoopback || !allowLocalhost || source === 'web' || source === 'dom' || source === 'untrusted') {
      findings.push({
        ruleId: isLoopback ? 'SSRF-LOOPBACK-01' : 'SSRF-PRIVATE-IPV6-01',
        category: 'ssrf_private_network',
        severity: 'critical',
        score: 95,
        match: host,
        detail: isLoopback
          ? 'Loopback IPv6 probing blocked by SSRF guard'
          : 'Private/link-local IPv6 address blocked by SSRF guard',
      });
      return { blocked: true, findings };
    }
  }

  // Hostname loopback aliases
  if (host === 'localhost' || host.endsWith('.localhost') || host === 'localtest.me') {
    if (!allowLocalhost || source === 'web' || source === 'dom' || source === 'untrusted') {
      findings.push({
        ruleId: 'SSRF-LOOPBACK-02',
        category: 'ssrf_loopback',
        severity: 'critical',
        score: 90,
        match: host,
        detail: 'Loopback hostname probing blocked from untrusted context',
      });
      return { blocked: true, findings };
    }
  }

  // IPv4 numeric checks
  const octets = parseIpv4Octets(host);
  if (octets) {
    const [a, b] = octets;
    // Link-local / Cloud metadata range 169.254.0.0/16
    if (a === 169 && b === 254) {
      findings.push({
        ruleId: 'SSRF-LINKLOCAL-01',
        category: 'ssrf_cloud_metadata',
        severity: 'critical',
        score: 100,
        match: host,
        detail: 'Link-local / cloud metadata IPv4 range (169.254.0.0/16) blocked',
      });
      return { blocked: true, findings };
    }
    // Loopback 127.0.0.0/8 or 0.0.0.0/8
    if (a === 127 || a === 0) {
      if (!allowLocalhost || source === 'web' || source === 'dom' || source === 'untrusted') {
        findings.push({
          ruleId: 'SSRF-LOOPBACK-03',
          category: 'ssrf_loopback',
          severity: 'critical',
          score: 95,
          match: host,
          detail: `Loopback/unspecified IPv4 (${octets.join('.')}) blocked by SSRF guard`,
        });
        return { blocked: true, findings };
      }
    }
    // RFC1918 Private ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
    const isRfc1918 =
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168);
    // CGNAT 100.64.0.0/10
    const isCgnat = a === 100 && b >= 64 && b <= 127;

    if (isRfc1918 || isCgnat) {
      findings.push({
        ruleId: 'SSRF-RFC1918-01',
        category: 'ssrf_private_network',
        severity: 'critical',
        score: 95,
        match: octets.join('.'),
        detail: `Private internal IPv4 network (${octets.join('.')}) blocked by SSRF guard`,
      });
      return { blocked: true, findings };
    }
  }

  return { blocked: false, findings };
}

/**
 * Scan outbound text for secrets, keys, tokens, private keys, and Luhn-valid credit cards.
 */
export function scanDlpSecrets(text) {
  const str = typeof text === 'string' ? text : (text == null ? '' : JSON.stringify(text));
  if (!str) {
    return { hasSecrets: false, riskScore: 0, findings: [], redactedText: '' };
  }

  const findings = [];
  let redacted = str;
  let maxScore = 0;

  for (const rule of DLP_RULES) {
    rule.pattern.lastIndex = 0;
    const matches = str.match(rule.pattern);
    if (matches && matches.length > 0) {
      maxScore = Math.max(maxScore, rule.score);
      const sample = matches[0];
      const preview = sample.length > 12 ? `${sample.slice(0, 6)}...${sample.slice(-4)}` : '[REDACTED]';
      findings.push({
        ruleId: rule.ruleId,
        category: rule.category,
        severity: rule.severity,
        score: rule.score,
        count: matches.length,
        matchPreview: preview,
        detail: rule.detail,
      });
      rule.pattern.lastIndex = 0;
      redacted = redacted.replace(rule.pattern, `[REDACTED_${rule.ruleId}]`);
    }
  }

  // Credit card numbers (Luhn validated)
  CREDIT_CARD_CANDIDATE_REGEX.lastIndex = 0;
  let ccMatch;
  const matchedCards = [];
  while ((ccMatch = CREDIT_CARD_CANDIDATE_REGEX.exec(str)) !== null) {
    const raw = ccMatch[0].trim();
    const digits = raw.replace(/\D/g, '');
    // Common card prefixes: Visa (4), Mastercard (51-55, 2221-2720), Amex (34, 37), Discover (6011, 65)
    const knownIin =
      /^4\d{12}(?:\d{3}|\d{6})?$/.test(digits) ||
      /^(?:5[1-5]\d{14}|2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720)\d{12})$/.test(digits) ||
      /^3[47]\d{13}$/.test(digits) ||
      /^6(?:011|5\d{2})\d{12}$/.test(digits);

    if (knownIin && isValidLuhn(digits)) {
      matchedCards.push(raw);
    }
  }

  if (matchedCards.length > 0) {
    maxScore = Math.max(maxScore, 90);
    findings.push({
      ruleId: 'DLP-CREDIT-CARD',
      category: 'pci_credit_card',
      severity: 'critical',
      score: 90,
      count: matchedCards.length,
      matchPreview: `****-****-****-${matchedCards[0].replace(/\D/g, '').slice(-4)}`,
      detail: 'Luhn-validated payment card number detected in outbound payload',
    });
    for (const card of matchedCards) {
      redacted = redacted.split(card).join('[REDACTED_CREDIT_CARD]');
    }
  }

  return {
    hasSecrets: findings.length > 0,
    riskScore: maxScore,
    findings,
    redactedText: redacted,
  };
}

/**
 * Redact any detected secrets from a string (safe for logs & audit ledgers).
 */
export function redactSecrets(text) {
  return scanDlpSecrets(text).redactedText;
}

const MEMORY_EXTRA_SECRET_RULES = [
  {
    ruleId: 'MEM-DLP-GROQ-KEY',
    category: 'api_key',
    severity: 'critical',
    score: 95,
    pattern: /\bgsk_[A-Za-z0-9]{20,}\b/g,
    detail: 'Groq API key detected in memory write',
  },
  {
    ruleId: 'MEM-DLP-HF-TOKEN',
    category: 'api_key',
    severity: 'critical',
    score: 95,
    pattern: /\bhf_[A-Za-z0-9]{20,}\b/g,
    detail: 'Hugging Face access token detected in memory write',
  },
  {
    ruleId: 'MEM-DLP-PASSWORD-LINE',
    category: 'plaintext_password',
    severity: 'critical',
    score: 95,
    pattern: /(?:^|[\n\r])[ \t]*(?:[-*+]\s+)?(?:\*\*|__)?(?:password|passwd|passphrase|pwd|login\s+password|account\s+password)(?:\*\*|__)?[ \t]*[:=][ \t]*(?!\[REDACTED)(?!none\b)(?!n\/a\b)(?!<)([^\n\r]{2,})/gi,
    detail: 'Explicit plaintext password line detected in memory write',
  },
  {
    ruleId: 'MEM-DLP-SSN-LINE',
    category: 'pii_ssn',
    severity: 'critical',
    score: 95,
    pattern: /(?:^|[\n\r])[ \t]*(?:[-*+]\s+)?(?:\*\*|__)?(?:ssn|social\s+security(?:\s+number)?)(?:\*\*|__)?[ \t]*[:=][ \t]*(?!\[REDACTED)(?!none\b)(?!n\/a\b)(?!<)([^\n\r]{2,})|\b\d{3}-\d{2}-\d{4}\b/gi,
    detail: 'Social Security Number (SSN) detected in memory write',
  },
  {
    ruleId: 'MEM-DLP-CVV-LINE',
    category: 'pci_cvv',
    severity: 'critical',
    score: 95,
    pattern: /(?:^|[\n\r])[ \t]*(?:[-*+]\s+)?(?:\*\*|__)?(?:cvv|cvc|card\s+security\s+code|security\s+code|card\s+pin)(?:\*\*|__)?[ \t]*[:=][ \t]*(?!\[REDACTED)(?!none\b)(?!n\/a\b)(?!<)(\d{3,4})\b/gi,
    detail: 'Payment card CVV/CVC/PIN detected in memory write',
  },
  {
    ruleId: 'MEM-DLP-SECRET-ASSIGN',
    category: 'secret_assignment',
    severity: 'high',
    score: 85,
    pattern: /(?:^|[\n\r])[ \t]*(?:[-*+]\s+)?(?:\*\*|__)?(?:api[_ -]?key|secret[_ -]?key|access[_ -]?token|auth[_ -]?token|private[_ -]?key|client[_ -]?secret)(?:\*\*|__)?[ \t]*[:=][ \t]*(?!\[REDACTED)(?!none\b)(?!n\/a\b)(?!<)([^\s\n\r]{6,})/gi,
    detail: 'Explicit API key / secret assignment line detected in memory write',
  },
];

/**
 * Memory DLP Guard (`scanMemoryWrite`):
 * Scans candidate `.harley-data/memory.md` content for API keys, JWTs, PEM private keys,
 * Luhn credit cards, BIP-39 seed phrases, or explicit `password:` / `ssn:` / `cvv:` lines.
 *
 * Returns `{ allowed: false, blocked: true, riskScore, findings, redactedText }` whenever
 * sensitive data is detected so secrets can NEVER be persisted in plaintext memory.
 *
 * @param {string} markdownContent
 * @returns {{ allowed: boolean, blocked: boolean, riskScore: number, findings: Array<object>, redactedText: string }}
 */
export function scanMemoryWrite(markdownContent) {
  const str = typeof markdownContent === 'string'
    ? markdownContent
    : (markdownContent == null ? '' : String(markdownContent));

  if (!str) {
    return { allowed: true, blocked: false, riskScore: 0, findings: [], redactedText: '' };
  }

  const dlp = scanDlpSecrets(str);
  const findings = [...dlp.findings];
  let redacted = dlp.redactedText;
  let maxScore = dlp.riskScore;

  // Extra memory-specific credential / PII line checks
  for (const rule of MEMORY_EXTRA_SECRET_RULES) {
    rule.pattern.lastIndex = 0;
    const matches = str.match(rule.pattern);
    if (matches && matches.length > 0) {
      maxScore = Math.max(maxScore, rule.score);
      findings.push({
        ruleId: rule.ruleId,
        category: rule.category,
        severity: rule.severity,
        score: rule.score,
        count: matches.length,
        matchPreview: '[REDACTED]',
        detail: rule.detail,
      });
      rule.pattern.lastIndex = 0;
      redacted = redacted.replace(rule.pattern, (full) => {
        const leadingNewline = full.startsWith('\n') ? '\n' : full.startsWith('\r') ? '\r' : '';
        return `${leadingNewline}[REDACTED_${rule.ruleId}]`;
      });
    }
  }

  // BIP-39 mnemonic seed phrase check
  const seedPhrase = detectBip39SeedPhrase(str);
  if (seedPhrase) {
    maxScore = Math.max(maxScore, 95);
    findings.push({
      ruleId: 'MEM-DLP-BIP39-SEED',
      category: 'crypto_seed_phrase',
      severity: 'critical',
      score: 95,
      count: 1,
      matchPreview: '[REDACTED_BIP39_SEED_PHRASE]',
      detail: 'BIP-39 cryptocurrency recovery seed phrase detected in memory write',
    });
    const seedPattern = new RegExp(seedPhrase.split(/\s+/).join('\\s+'), 'gi');
    redacted = redacted.replace(seedPattern, '[REDACTED_BIP39_SEED_PHRASE]');
  }

  const allowed = findings.length === 0;
  return {
    allowed,
    blocked: !allowed,
    riskScore: Math.min(100, maxScore),
    findings,
    redactedText: redacted,
  };
}

/**
 * Match a hostname against a domain rule (exact or wildcard *.domain.tld).
 */
export function matchDomainPattern(hostname, rule) {
  const h = hostname.toLowerCase().trim();
  const r = rule.toLowerCase().trim();
  if (!h || !r) return false;
  if (r.startsWith('*.')) {
    const base = r.slice(2);
    return h === base || h.endsWith(`.${base}`);
  }
  return h === r || h.endsWith(`.${r}`);
}

/**
 * EgressPolicy stateful evaluator managing allowlist, denylist, sensitive-portal pause,
 * SSRF protection, and DLP inspection.
 */
export class EgressPolicy {
  constructor(options = {}) {
    this.allowlist = new Set((options.allowlist || []).map((d) => d.toLowerCase()));
    this.denylist = new Set((options.denylist || []).map((d) => d.toLowerCase()));
    this.enforceAllowlistOnly = Boolean(options.enforceAllowlistOnly);
    this.sensitivePortalPause = options.sensitivePortalPause !== false;
    this.allowTrustedLocalhost = options.allowTrustedLocalhost !== false;
    this.customSensitivePatterns = options.customSensitivePatterns || [];
  }

  addAllowedDomain(domain) {
    this.allowlist.add(String(domain).toLowerCase().trim());
  }

  removeAllowedDomain(domain) {
    this.allowlist.delete(String(domain).toLowerCase().trim());
  }

  addDeniedDomain(domain) {
    this.denylist.add(String(domain).toLowerCase().trim());
  }

  removeDeniedDomain(domain) {
    this.denylist.delete(String(domain).toLowerCase().trim());
  }

  getLists() {
    return {
      allowlist: [...this.allowlist],
      denylist: [...this.denylist],
      enforceAllowlistOnly: this.enforceAllowlistOnly,
      sensitivePortalPause: this.sensitivePortalPause,
    };
  }

  isSensitivePortal(rawUrl) {
    if (!rawUrl) return { sensitive: false };
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { sensitive: false };
    }
    const host = parsed.hostname.toLowerCase();
    const pathAndQuery = `${parsed.pathname}${parsed.search}`;

    for (const entry of [...DEFAULT_SENSITIVE_DOMAIN_PATTERNS, ...this.customSensitivePatterns]) {
      if (entry.pattern.test(host)) {
        return {
          sensitive: true,
          category: entry.category,
          reason: `Sensitive ${entry.category.replace('_', ' ')} domain (${host}) requires human approval / auto-pause`,
        };
      }
    }

    if (SENSITIVE_PATH_REGEX.test(pathAndQuery)) {
      return {
        sensitive: true,
        category: 'auth_or_payment_path',
        reason: `Sensitive authentication or payment path (${parsed.pathname}) requires human approval / auto-pause`,
      };
    }

    return { sensitive: false };
  }

  /**
   * Evaluate egress URL and/or outbound payload.
   */
  evaluate({ targetUrl = '', content = '', source = 'agent', isOutbound = true } = {}) {
    const findings = [];
    let verdict = 'ALLOW';
    let riskScore = 0;
    let autoPause = false;
    let redactedContent = content;

    // 1. URL checks (SSRF, Denylist, Allowlist, Sensitive Portal)
    if (targetUrl) {
      const ssrf = checkSsrf(targetUrl, {
        allowLocalhost: this.allowTrustedLocalhost && (source === 'desktop' || source === 'gateway' || source === 'local'),
        source,
      });
      if (ssrf.blocked) {
        findings.push(...ssrf.findings);
        verdict = 'BLOCK';
        riskScore = Math.max(riskScore, 95);
      } else {
        let parsed = null;
        try {
          parsed = new URL(targetUrl);
        } catch {
          // ignore non-URL strings
        }
        if (parsed) {
          const host = parsed.hostname.toLowerCase();

          // Explicit denylist check
          for (const denied of this.denylist) {
            if (matchDomainPattern(host, denied)) {
              findings.push({
                ruleId: 'EGRESS-DENYLIST-01',
                category: 'domain_denylist',
                severity: 'high',
                score: 90,
                match: host,
                detail: `Domain ${host} matches firewall denylist rule (${denied})`,
              });
              verdict = 'BLOCK';
              riskScore = Math.max(riskScore, 90);
              break;
            }
          }

          // Strict allowlist mode check
          if (verdict !== 'BLOCK' && this.enforceAllowlistOnly && this.allowlist.size > 0) {
            const allowed = [...this.allowlist].some((rule) => matchDomainPattern(host, rule));
            if (!allowed) {
              findings.push({
                ruleId: 'EGRESS-ALLOWLIST-01',
                category: 'domain_not_allowlisted',
                severity: 'high',
                score: 75,
                match: host,
                detail: `Domain ${host} is not in the configured egress allowlist`,
              });
              verdict = 'REQUIRE_APPROVAL';
              riskScore = Math.max(riskScore, 75);
            }
          }

          // Sensitive portal auto-pause (banking, password manager, crypto wallet, OAuth/login)
          if (verdict !== 'BLOCK' && this.sensitivePortalPause) {
            const sensitiveCheck = this.isSensitivePortal(targetUrl);
            if (sensitiveCheck.sensitive) {
              autoPause = true;
              findings.push({
                ruleId: 'EGRESS-SENSITIVE-PORTAL-01',
                category: sensitiveCheck.category,
                severity: 'high',
                score: 70,
                match: host + parsed.pathname,
                detail: sensitiveCheck.reason,
              });
              verdict = 'REQUIRE_APPROVAL';
              riskScore = Math.max(riskScore, 70);
            }
          }
        }
      }
    }

    // 2. Outbound DLP secret scanning
    if (isOutbound && content) {
      const dlp = scanDlpSecrets(content);
      if (dlp.hasSecrets) {
        findings.push(...dlp.findings);
        riskScore = Math.max(riskScore, dlp.riskScore);
        redactedContent = dlp.redactedText;
        verdict = 'BLOCK';
      }
    }

    return {
      verdict,
      riskScore: Math.min(100, riskScore),
      autoPause,
      findings,
      redactedContent,
    };
  }
}

const SENSITIVE_HEADER_KEYS_RE = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token|x-csrf-token|x-session-token|api-key|apikey)$/i;
const SENSITIVE_QUERY_KEYS_RE = /^(?:token|access_token|id_token|refresh_token|auth|key|apikey|api_key|secret|code|session|sessionid|sid|sig|signature|password|passwd|pwd|jwt|bearer)$/i;

/**
 * Strip sensitive query parameters (tokens, API keys, OAuth codes) from a URL string.
 * @param {string} rawUrl
 * @returns {string}
 */
export function sanitizeTelemetryUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const u = new URL(rawUrl);
    if (u.username || u.password) {
      u.username = '';
      u.password = '';
    }
    const keys = Array.from(u.searchParams.keys());
    for (const k of keys) {
      if (SENSITIVE_QUERY_KEYS_RE.test(k)) {
        u.searchParams.set(k, '[REDACTED]');
      }
    }
    return redactSecrets(u.toString());
  } catch {
    return redactSecrets(String(rawUrl));
  }
}

/**
 * Check if a URL belongs to a sensitive banking, password-manager, crypto, or OAuth portal.
 * @param {string} rawUrl
 * @returns {boolean}
 */
export function isSensitiveDomainUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    const host = (parsed.hostname || '').toLowerCase();
    for (const entry of DEFAULT_SENSITIVE_DOMAIN_PATTERNS) {
      if (entry.pattern.test(host)) return true;
    }
    if (SENSITIVE_PATH_REGEX.test(parsed.pathname || '')) return true;
  } catch {
    return false;
  }
  return false;
}

/**
 * Wave 2 Security Scrubber for DevTools Network/Console telemetry, Bookmarks, History & Downloads.
 * - Strips Authorization, Cookie, Set-Cookie, and API-key headers completely
 * - Redacts sensitive query-string tokens and DLP secrets across all string values
 * - Filters out items pointing to sensitive banking/auth/password-manager domains
 *
 * @param {string} toolName
 * @param {any} payload
 * @returns {{ scrubbed: any, strippedHeaders: number, filteredSensitiveItems: number, redactedSecretsCount: number }}
 */
export function scrubSensitiveTelemetry(toolName, payload) {
  let strippedHeaders = 0;
  let filteredSensitiveItems = 0;
  let redactedSecretsCount = 0;

  const filterSensitiveUrls = new Set([
    'browser_search_bookmarks',
    'browser_search_history',
    'browser_save_workspace',
  ]).has(toolName);

  function scrubValue(val, keyName = '') {
    if (val === null || val === undefined) return val;
    if (typeof val === 'string') {
      if (keyName === 'url' || keyName === 'href' || keyName === 'requestUrl' || keyName === 'referrer') {
        const cleaned = sanitizeTelemetryUrl(val);
        if (cleaned !== val) redactedSecretsCount += 1;
        return cleaned;
      }
      const cleaned = redactSecrets(val);
      if (cleaned !== val) redactedSecretsCount += 1;
      return cleaned;
    }
    if (Array.isArray(val)) {
      const out = [];
      for (const item of val) {
        if (
          filterSensitiveUrls &&
          item &&
          typeof item === 'object' &&
          typeof item.url === 'string' &&
          isSensitiveDomainUrl(item.url)
        ) {
          filteredSensitiveItems += 1;
          continue;
        }
        out.push(scrubValue(item));
      }
      return out;
    }
    if (typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (SENSITIVE_HEADER_KEYS_RE.test(k)) {
          strippedHeaders += 1;
          continue;
        }
        if ((k === 'headers' || k === 'requestHeaders' || k === 'responseHeaders') && v && typeof v === 'object' && !Array.isArray(v)) {
          const cleanHeaders = {};
          for (const [hk, hv] of Object.entries(v)) {
            if (SENSITIVE_HEADER_KEYS_RE.test(hk)) {
              strippedHeaders += 1;
              continue;
            }
            cleanHeaders[hk] = scrubValue(hv, hk);
          }
          out[k] = cleanHeaders;
          continue;
        }
        out[k] = scrubValue(v, k);
      }
      return out;
    }
    return val;
  }

  const scrubbed = scrubValue(payload);
  return {
    scrubbed,
    strippedHeaders,
    filteredSensitiveItems,
    redactedSecretsCount,
  };
}
