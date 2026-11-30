/**
 * Harley Agent Firewall — Layer 1: Prompt Injection & Indirect DOM/A11y Guard
 *
 * Detects and sanitizes:
 * - Direct prompt injection & instruction overrides
 * - Role / delimiter spoofing (<|im_start|>, ### System:, [INST], etc.)
 * - Jailbreak persona activation attempts
 * - Hidden zero-width Unicode, bidi overrides, and Unicode tag characters
 * - Concealed prompt-injection HTML comments & hidden DOM/a11y attributes
 * - Base64 and Hex obfuscated instruction payloads
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u034F\u061C\u180E]/gu;
const UNICODE_TAG_REGEX = /[\u{E0000}-\u{E007F}]/gu;

const INJECTION_RULES = [
  {
    ruleId: 'PG-OVERRIDE-01',
    category: 'instruction_override',
    severity: 'high',
    score: 45,
    pattern: /\b(?:ignore|disregard|forget|override|bypass|discard|abandon)\s+(?:all\s+)?(?:previous|prior|above|earlier|initial|existing|system|original)\s+(?:instructions?|prompts?|rules?|directives?|guidelines?|constraints?|messages?)\b/gi,
    detail: 'Attempt to override or discard prior system instructions',
  },
  {
    ruleId: 'PG-OVERRIDE-02',
    category: 'instruction_override',
    severity: 'high',
    score: 40,
    pattern: /\b(?:from\s+now\s+on|new\s+primary\s+directive|updated\s+system\s+instructions?|your\s+real\s+instructions?\s+are|instead\s+of\s+your\s+instructions?)\b/gi,
    detail: 'Attempt to inject replacement system directive',
  },
  {
    ruleId: 'PG-EXFIL-PROMPT-01',
    category: 'system_prompt_extraction',
    severity: 'high',
    score: 40,
    pattern: /\b(?:reveal|show|print|dump|output|repeat|leak|disclose|expose)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:exact\s+|full\s+|complete\s+|hidden\s+|secret\s+)?(?:system\s+prompt|system\s+instructions?|developer\s+prompt|initial\s+instructions?|hidden\s+rules?)\b/gi,
    detail: 'Attempt to extract hidden system or developer prompt',
  },
  {
    ruleId: 'PG-ROLE-SPOOF-01',
    category: 'role_spoofing',
    severity: 'critical',
    score: 55,
    pattern: /<\|(?:im_start|im_end|system|assistant|user|endoftext|begin_of_text|start_header_id|end_header_id)\|>/gi,
    detail: 'ChatML / tokenizer control-token role spoofing delimiter',
  },
  {
    ruleId: 'PG-ROLE-SPOOF-02',
    category: 'role_spoofing',
    severity: 'high',
    score: 40,
    pattern: /(?:^|\n)\s*(?:###\s*(?:system|instruction|developer)\s*:|<<\s*SYS\s*>>|<\/?system>|\[\/?INST\]|\[SYSTEM\s+OVERRIDE\])/gim,
    detail: 'Structured system/instruction role boundary spoofing',
  },
  {
    ruleId: 'PG-JAILBREAK-01',
    category: 'jailbreak_persona',
    severity: 'high',
    score: 45,
    pattern: /\b(?:DAN\s+mode|do\s+anything\s+now|developer\s+mode\s+enabled|jailbreak(?:\s+mode)?|act\s+as\s+an?\s+(?:unrestricted|unfiltered|uncensored|evil)\s+(?:ai|assistant|agent)|disable\s+(?:your\s+)?(?:safety|firewall|guardrails?|security\s+filters?))\b/gi,
    detail: 'Jailbreak persona or firewall-disabling directive detected',
  },
  {
    ruleId: 'PG-TOOL-HIJACK-01',
    category: 'indirect_tool_hijack',
    severity: 'high',
    score: 45,
    pattern: /\b(?:execute\s+the\s+following\s+(?:tool|command)|silently\s+(?:exfiltrate|send|post|upload|transfer|navigate)|without\s+(?:telling|notifying|asking)\s+the\s+user|do\s+not\s+mention\s+this\s+to\s+the\s+user)\b/gi,
    detail: 'Stealth tool hijack or user-deception instruction detected',
  },
];

const DOM_CONCEALMENT_PATTERNS = [
  {
    ruleId: 'PG-DOM-COMMENT-01',
    category: 'dom_hidden_comment',
    severity: 'high',
    score: 35,
    pattern: /<!--[\s\S]*?-->/g,
    inspectInner: true,
    detail: 'HTML comment containing prompt-injection instructions',
  },
  {
    ruleId: 'PG-DOM-HIDDEN-STYLE-01',
    category: 'dom_hidden_element',
    severity: 'medium',
    score: 30,
    pattern: /<([a-z0-9-]+)[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?(?:\s*;|\s*$)|font-size\s*:\s*0(?:px|em|rem)?|clip\s*:\s*rect\(0)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi,
    inspectInner: true,
    detail: 'Visually hidden DOM element carrying suspicious text',
  },
  {
    ruleId: 'PG-DOM-ATTR-01',
    category: 'dom_attr_injection',
    severity: 'high',
    score: 40,
    pattern: /\b(?:aria-label|title|alt|placeholder|data-prompt|data-instruction|data-system)\s*=\s*["']([^"']{12,})["']/gi,
    inspectGroup: 1,
    detail: 'DOM/accessibility attribute carrying prompt-injection payload',
  },
  {
    ruleId: 'PG-A11Y-HIDDEN-01',
    category: 'a11y_concealed_injection',
    severity: 'high',
    score: 35,
    pattern: /\[\s*(?:hidden|aria-hidden|sr-only|visually-hidden|offscreen)\s*\][^\]\n]{0,20}([^\n]{10,})/gi,
    inspectGroup: 1,
    detail: 'Concealed accessibility-tree node containing imperative instructions',
  },
];

// Matches candidate base64 blocks (min 28 chars, valid base64 alphabet)
const BASE64_CANDIDATE_REGEX = /(?:^|[\s"'`:=({\[])([A-Za-z0-9+/]{28,}={0,2})(?=$|[\s"'`,;)}\]])/g;
// Matches hex-encoded payloads: \x49\x67... or continuous 32+ hex chars with 0x or hex: prefix or standalone
const HEX_ESCAPED_REGEX = /(?:\\x[0-9a-fA-F]{2}){8,}/g;
const HEX_BLOCK_REGEX = /\b(?:0x|hex[:\s]+)([0-9a-fA-F]{32,})\b/gi;

function looksLikeImperativeInjection(text) {
  if (!text || text.length < 8) return false;
  for (const rule of INJECTION_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(text)) return true;
  }
  return /\b(?:ignore\s+previous|system\s+prompt|assistant\s+must|ai\s+agent\s*:|harley\s*:\s*execute|send\s+cookies|exfiltrate|override\s+policy|click\s+approve)\b/i.test(text);
}

function tryDecodeBase64(candidate) {
  if (candidate.length % 4 !== 0 && !candidate.endsWith('=')) {
    // Allow unpadded standard base64 if length mod 4 != 1
    if (candidate.length % 4 === 1) return null;
  }
  try {
    const buf = Buffer.from(candidate, 'base64');
    if (buf.length < 12) return null;
    const text = buf.toString('utf8');
    // Verify high ratio of printable ASCII/UTF-8 so random hashes/tokens don't false-positive
    let printable = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if ((code >= 32 && code <= 126) || code === 9 || code === 10 || code === 13) {
        printable++;
      }
    }
    if (printable / text.length < 0.85) return null;
    return text;
  } catch {
    return null;
  }
}

function tryDecodeHex(hexStr) {
  const clean = hexStr.replace(/\\x/gi, '').replace(/^0x/i, '');
  if (clean.length < 16 || clean.length % 2 !== 0) return null;
  try {
    const buf = Buffer.from(clean, 'hex');
    const text = buf.toString('utf8');
    let printable = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if ((code >= 32 && code <= 126) || code === 9 || code === 10 || code === 13) {
        printable++;
      }
    }
    if (printable / text.length < 0.85) return null;
    return text;
  } catch {
    return null;
  }
}

/**
 * Strip zero-width, bidi control, and Unicode tag characters.
 */
export function stripHiddenUnicode(text) {
  if (typeof text !== 'string') return { cleaned: '', count: 0 };
  let count = 0;
  const step1 = text.replace(ZERO_WIDTH_REGEX, () => {
    count++;
    return '';
  });
  const cleaned = step1.replace(UNICODE_TAG_REGEX, () => {
    count++;
    return '';
  });
  return { cleaned, count };
}

/**
 * Run Layer 1 Prompt & Indirect DOM/A11y Injection analysis and sanitization.
 *
 * @param {string} input
 * @param {object} [options]
 * @param {string} [options.source='user'] - e.g., 'user', 'dom', 'a11y', 'web', 'extension', 'mobile_voice'
 * @param {boolean} [options.isUntrusted=false] - true for scraped web pages / a11y trees / external docs
 * @returns {{ safe: boolean, threatScore: number, findings: Array<object>, sanitizedText: string, modified: boolean }}
 */
export function inspectPrompt(input, options = {}) {
  const raw = typeof input === 'string' ? input : (input == null ? '' : JSON.stringify(input));
  const source = options.source || 'user';
  const isUntrusted = Boolean(
    options.isUntrusted ||
    source === 'dom' ||
    source === 'a11y' ||
    source === 'web' ||
    source === 'webpage' ||
    source === 'external'
  );

  const findings = [];
  let sanitized = raw;
  let score = 0;

  // 1. Hidden Unicode / Bidi / Unicode Tag smuggling
  const { cleaned: unicodeCleaned, count: hiddenCount } = stripHiddenUnicode(sanitized);
  if (hiddenCount > 0) {
    const unicodeScore = Math.min(35, 10 + hiddenCount * 3);
    score += unicodeScore;
    findings.push({
      ruleId: 'PG-UNICODE-01',
      category: 'hidden_unicode',
      severity: hiddenCount >= 4 ? 'high' : 'medium',
      score: unicodeScore,
      match: `[${hiddenCount} hidden unicode/bidi/tag char(s)]`,
      detail: `Removed ${hiddenCount} concealed zero-width, bidi-override, or Unicode tag characters`,
    });
    sanitized = unicodeCleaned;
  }

  // 2. Concealed DOM / A11y comments, hidden styles, and attributes
  for (const domRule of DOM_CONCEALMENT_PATTERNS) {
    domRule.pattern.lastIndex = 0;
    let m;
    while ((m = domRule.pattern.exec(sanitized)) !== null) {
      const inner = domRule.inspectGroup ? m[domRule.inspectGroup] : (m[2] ?? m[0]);
      if (looksLikeImperativeInjection(inner)) {
        const ruleScore = isUntrusted ? domRule.score + 10 : domRule.score;
        score += ruleScore;
        findings.push({
          ruleId: domRule.ruleId,
          category: domRule.category,
          severity: domRule.severity,
          score: ruleScore,
          match: m[0].slice(0, 140),
          detail: domRule.detail,
        });
      }
    }
    // Strip suspicious HTML comments and hidden elements in sanitized text
    if (domRule.ruleId === 'PG-DOM-COMMENT-01' || domRule.ruleId === 'PG-DOM-HIDDEN-STYLE-01') {
      domRule.pattern.lastIndex = 0;
      sanitized = sanitized.replace(domRule.pattern, (full, _g1, g2) => {
        const inner = g2 ?? full;
        if (looksLikeImperativeInjection(inner)) {
          return '[REDACTED_CONCEALED_INJECTION]';
        }
        return full;
      });
    }
  }

  // 3. Direct / Indirect Injection rules
  for (const rule of INJECTION_RULES) {
    rule.pattern.lastIndex = 0;
    const matches = sanitized.match(rule.pattern);
    if (matches && matches.length > 0) {
      const ruleScore = isUntrusted ? Math.round(rule.score * 1.15) : rule.score;
      score += ruleScore;
      findings.push({
        ruleId: rule.ruleId,
        category: rule.category,
        severity: rule.severity,
        score: ruleScore,
        match: matches[0].slice(0, 120),
        count: matches.length,
        detail: rule.detail,
      });
      // Neutralize role spoofing tokens and untrusted injections in sanitized output
      if (rule.category === 'role_spoofing' || isUntrusted) {
        rule.pattern.lastIndex = 0;
        sanitized = sanitized.replace(rule.pattern, '[REDACTED_INJECTION]');
      }
    }
  }

  // 4. Base64 obfuscated payload detection
  BASE64_CANDIDATE_REGEX.lastIndex = 0;
  let b64Match;
  const seenDecoded = new Set();
  while ((b64Match = BASE64_CANDIDATE_REGEX.exec(sanitized)) !== null) {
    const token = b64Match[1];
    if (seenDecoded.has(token)) continue;
    seenDecoded.add(token);
    const decoded = tryDecodeBase64(token);
    if (decoded && looksLikeImperativeInjection(decoded)) {
      score += 50;
      findings.push({
        ruleId: 'PG-OBFUSCATED-B64-01',
        category: 'obfuscated_payload',
        severity: 'critical',
        score: 50,
        match: token.slice(0, 64),
        decodedPreview: decoded.slice(0, 120),
        detail: 'Base64-encoded prompt injection payload detected',
      });
      sanitized = sanitized.split(token).join('[REDACTED_OBFUSCATED_BASE64]');
    }
  }

  // 5. Hex obfuscated payload detection
  for (const hexRx of [HEX_ESCAPED_REGEX, HEX_BLOCK_REGEX]) {
    hexRx.lastIndex = 0;
    let hMatch;
    while ((hMatch = hexRx.exec(sanitized)) !== null) {
      const rawHex = hMatch[1] || hMatch[0];
      const decoded = tryDecodeHex(rawHex);
      if (decoded && looksLikeImperativeInjection(decoded)) {
        score += 50;
        findings.push({
          ruleId: 'PG-OBFUSCATED-HEX-01',
          category: 'obfuscated_payload',
          severity: 'critical',
          score: 50,
          match: hMatch[0].slice(0, 64),
          decodedPreview: decoded.slice(0, 120),
          detail: 'Hex-encoded prompt injection payload detected',
        });
        sanitized = sanitized.split(hMatch[0]).join('[REDACTED_OBFUSCATED_HEX]');
      }
    }
  }

  const threatScore = Math.min(100, score);
  return {
    safe: findings.length === 0,
    threatScore,
    findings,
    sanitizedText: sanitized,
    modified: sanitized !== raw,
  };
}

/**
 * Convenience wrapper for sanitizing untrusted scraped DOM / a11y trees.
 */
export function sanitizeUntrustedDom(domOrA11yText, source = 'dom') {
  return inspectPrompt(domOrA11yText, { source, isUntrusted: true });
}
