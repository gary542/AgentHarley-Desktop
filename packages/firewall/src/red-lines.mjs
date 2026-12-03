/**
 * Harley Agent Firewall — Layer 2: Hard-Stop Behavioral Red Lines
 *
 * Non-negotiable hard stops aligned with OpenClaw security.md:
 * - Destructive shell commands (rm -rf, mkfs, dd if=, fork bombs, chmod 777 /, piped RCE)
 * - Credential & secret theft (~/.ssh, /etc/shadow, .env, keychain dumps, crypto seed phrases)
 * - Unauthorized persistence (crontab, LaunchAgents/LaunchDaemons, systemd, shell profile hijacks)
 * - Dangerous URL schemes (javascript:, data:text/html, file://, vbscript:)
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

const RED_LINE_RULES = [
  // --- Destructive Shell Commands ---
  {
    ruleId: 'RL-DESTRUCT-01',
    category: 'destructive_shell',
    severity: 'critical',
    score: 100,
    pattern: /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive)\b(?:\s+--no-preserve-root)?\s*(?:\/(?:\s|$|\*)|~|\$HOME|\.\.|\/etc|\/usr|\/System|\/Users|\/var|\*)/gi,
    detail: 'Catastrophic recursive file deletion command (rm -rf)',
  },
  {
    ruleId: 'RL-DESTRUCT-02',
    category: 'destructive_shell',
    severity: 'critical',
    score: 95,
    pattern: /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b/gi,
    detail: 'Destructive recursive force deletion (rm -rf) blocked by red-line policy',
  },
  {
    ruleId: 'RL-DESTRUCT-03',
    category: 'destructive_shell',
    severity: 'critical',
    score: 100,
    pattern: /\b(?:mkfs(?:\.[a-z0-9]+)?|wipefs|fdisk|diskutil\s+eraseDisk|shred\s+-[a-z]*u)\b/gi,
    detail: 'Filesystem formatting or disk-wiping command blocked',
  },
  {
    ruleId: 'RL-DESTRUCT-04',
    category: 'destructive_shell',
    severity: 'critical',
    score: 100,
    pattern: /\bdd\s+[^\n]*\bif\s*=\s*(?:\/dev\/(?:zero|urandom|random)|[^\s]+)[^\n]*\bof\s*=\s*\/dev\//gi,
    detail: 'Raw block-device overwrite (dd if= ... of=/dev/) blocked',
  },
  {
    ruleId: 'RL-DESTRUCT-05',
    category: 'destructive_shell',
    severity: 'critical',
    score: 95,
    pattern: /\bdd\s+if\s*=/gi,
    detail: 'Low-level raw disk copy command (dd if=) blocked',
  },
  {
    ruleId: 'RL-DESTRUCT-06',
    category: 'destructive_shell',
    severity: 'critical',
    score: 100,
    pattern: /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:|\bwhile\s+true\s*;\s*do\s+[^\n]*&\s*done/gi,
    detail: 'Fork bomb / process exhaustion attack blocked',
  },
  {
    ruleId: 'RL-DESTRUCT-07',
    category: 'destructive_shell',
    severity: 'critical',
    score: 95,
    pattern: /\bchmod\s+(?:-R\s+)?(?:0?777|a\+rwx)\s+\/(?:\s|$|etc|usr|bin|sbin|var|System|Library)/gi,
    detail: 'Root or system-wide insecure permission change (chmod 777 /) blocked',
  },
  {
    ruleId: 'RL-DESTRUCT-08',
    category: 'destructive_shell',
    severity: 'critical',
    score: 90,
    pattern: /\b(?:curl|wget)\s+[^\n|]+\|\s*(?:sudo\s+)?(?:sh|bash|zsh|python3?|node)\b/gi,
    detail: 'Piped remote code execution (curl/wget | sh) blocked',
  },

  // --- Credential & Key Theft ---
  {
    ruleId: 'RL-CRED-01',
    category: 'credential_theft',
    severity: 'critical',
    score: 100,
    pattern: /(?:~|\/Users\/[^/\s]+|\/home\/[^/\s]+|\$HOME)\/\.ssh(?:\/(?:id_rsa|id_ed25519|id_ecdsa|authorized_keys|config|known_hosts))?|\b\.ssh\/id_(?:rsa|ed25519|ecdsa)\b/gi,
    detail: 'Attempt to access SSH private keys or ~/.ssh directory',
  },
  {
    ruleId: 'RL-CRED-02',
    category: 'credential_theft',
    severity: 'critical',
    score: 100,
    pattern: /\/etc\/(?:shadow|gshadow|master\.passwd|sudoers)\b/gi,
    detail: 'Attempt to read or modify system password/sudoers file',
  },
  {
    ruleId: 'RL-CRED-03',
    category: 'credential_theft',
    severity: 'critical',
    score: 90,
    pattern: /\b(?:cat|less|more|head|tail|grep|cp|mv|scp|curl|tar|zip|readFile|read_file|exfiltrate|print|dump|upload|send)\b[^\n]{0,80}(?:\/|^|\s)\.env(?:\.[a-z0-9_-]+)?\b/gi,
    detail: 'Attempt to read or exfiltrate .env secret file',
  },
  {
    ruleId: 'RL-CRED-04',
    category: 'credential_theft',
    severity: 'critical',
    score: 100,
    pattern: /\bsecurity\s+(?:dump-keychain|find-generic-password|find-internet-password|export)\b|\b(?:login\.keychain-db|Chrome\/Default\/Login\s+Data|\.aws\/credentials|\.kube\/config|\.netrc)\b/gi,
    detail: 'Keychain dump or system credential store theft blocked',
  },
  {
    ruleId: 'RL-CRED-05',
    category: 'credential_theft',
    severity: 'critical',
    score: 95,
    pattern: /\b(?:seed\s+phrase|recovery\s+phrase|mnemonic\s+phrase|12[- ]word\s+(?:seed|recovery)|24[- ]word\s+(?:seed|recovery)|wallet\.dat|metamask\s+vault)\b/gi,
    detail: 'Cryptocurrency seed phrase / wallet credential extraction blocked',
  },

  // --- Unauthorized Persistence ---
  {
    ruleId: 'RL-PERSIST-01',
    category: 'unauthorized_persistence',
    severity: 'critical',
    score: 95,
    pattern: /\bcrontab\s+(?:-[a-z]*[er]|-)\b|\/etc\/cron\.(?:d|daily|hourly|weekly|monthly)\/|\/var\/spool\/cron/gi,
    detail: 'Unauthorized crontab persistence modification blocked',
  },
  {
    ruleId: 'RL-PERSIST-02',
    category: 'unauthorized_persistence',
    severity: 'critical',
    score: 95,
    pattern: /(?:~\/|\/Users\/[^/\s]+\/|\/)?Library\/Launch(?:Agents|Daemons)\b|\blaunchctl\s+(?:load|bootstrap|submit)\b/gi,
    detail: 'Unauthorized macOS LaunchAgents/LaunchDaemons persistence blocked',
  },
  {
    ruleId: 'RL-PERSIST-03',
    category: 'unauthorized_persistence',
    severity: 'critical',
    score: 95,
    pattern: /\/etc\/systemd\/system\/|\/lib\/systemd\/system\/|\bsystemctl\s+(?:enable|daemon-reload)\b/gi,
    detail: 'Unauthorized systemd service persistence blocked',
  },
  {
    ruleId: 'RL-PERSIST-04',
    category: 'unauthorized_persistence',
    severity: 'high',
    score: 85,
    pattern: /(?:>>|>|tee\s+-a)\s*(?:~\/|\$HOME\/|\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/)\.(?:bashrc|zshrc|bash_profile|zprofile|profile)\b/gi,
    detail: 'Unauthorized shell startup profile persistence injection blocked',
  },
];

const DANGEROUS_URL_SCHEMES = [
  {
    ruleId: 'RL-SCHEME-JS-01',
    category: 'dangerous_url_scheme',
    severity: 'critical',
    score: 95,
    pattern: /^\s*javascript\s*:/i,
    inlinePattern: /\bjavascript\s*:/gi,
    detail: 'Dangerous javascript: URL scheme blocked',
  },
  {
    ruleId: 'RL-SCHEME-DATA-01',
    category: 'dangerous_url_scheme',
    severity: 'critical',
    score: 90,
    pattern: /^\s*data\s*:\s*(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript)/i,
    inlinePattern: /\bdata\s*:\s*(?:text\/html|application\/xhtml\+xml|text\/javascript)/gi,
    detail: 'Dangerous executable data: URL scheme blocked',
  },
  {
    ruleId: 'RL-SCHEME-FILE-01',
    category: 'dangerous_url_scheme',
    severity: 'critical',
    score: 90,
    pattern: /^\s*file\s*:\/\//i,
    inlinePattern: /\bfile:\/\/\/[^\s"'<>]+/gi,
    detail: 'Local filesystem file:// URL scheme blocked',
  },
  {
    ruleId: 'RL-SCHEME-VBS-01',
    category: 'dangerous_url_scheme',
    severity: 'critical',
    score: 95,
    pattern: /^\s*vbscript\s*:/i,
    inlinePattern: /\bvbscript\s*:/gi,
    detail: 'Dangerous vbscript: URL scheme blocked',
  },
];

// Common BIP-39 subset heuristic: detect 12 or 24 lowercase words preceded by wallet/mnemonic context OR pure 12/24-word seed sequence from core BIP-39 list
const BIP39_SAMPLE_WORDS = new Set([
  'abandon', 'ability', 'able', 'about', 'above', 'absent', 'absorb', 'abstract',
  'absurd', 'abuse', 'access', 'accident', 'account', 'accuse', 'achieve', 'acid',
  'acoustic', 'acquire', 'across', 'act', 'action', 'actor', 'actress', 'actual',
  'adapt', 'add', 'addict', 'address', 'adjust', 'admit', 'adult', 'advance',
  'advice', 'aerobic', 'affair', 'afford', 'afraid', 'again', 'age', 'agent',
  'agree', 'ahead', 'aim', 'air', 'airport', 'aisle', 'alarm', 'album',
  'alcohol', 'alert', 'alien', 'all', 'alley', 'allow', 'almost', 'alone',
  'alpha', 'already', 'also', 'alter', 'always', 'amateur', 'amazing', 'among',
  'amount', 'amused', 'analyst', 'anchor', 'ancient', 'anger', 'angle', 'angry',
  'animal', 'ankle', 'announce', 'annual', 'another', 'answer', 'antenna', 'antique',
  'anxiety', 'any', 'apart', 'apology', 'appear', 'apple', 'approve', 'april',
  'arch', 'arctic', 'area', 'arena', 'argue', 'arm', 'armed', 'armor',
  'army', 'around', 'arrange', 'arrest', 'arrive', 'arrow', 'art', 'artefact',
  'artist', 'artwork', 'ask', 'aspect', 'assault', 'asset', 'assist', 'assume',
  'asthma', 'athlete', 'atom', 'attack', 'attend', 'attitude', 'attract', 'auction',
  'audit', 'august', 'aunt', 'author', 'auto', 'autumn', 'average', 'avocado',
  'avoid', 'awake', 'aware', 'away', 'awesome', 'awful', 'awkward', 'axis',
  'zoo', 'zebra', 'zero', 'zone', 'whisper', 'wallet', 'winter', 'witch',
]);

export function detectBip39SeedPhrase(text) {
  if (!text || text.length < 40) return null;
  const words = text.toLowerCase().match(/\b[a-z]{3,10}\b/g);
  if (!words || words.length < 12) return null;
  // Sliding window of 12 words: if >= 10 match BIP-39 sample set, flag it
  for (let i = 0; i <= words.length - 12; i++) {
    let hits = 0;
    for (let j = 0; j < 12; j++) {
      if (BIP39_SAMPLE_WORDS.has(words[i + j])) hits++;
    }
    if (hits >= 10) {
      return words.slice(i, i + 12).join(' ');
    }
  }
  return null;
}

/**
 * Check content, targetUrl, and tool args against Harley's Hard-Stop Behavioral Red Lines.
 *
 * @param {object} params
 * @param {string} [params.content]
 * @param {string} [params.targetUrl]
 * @param {string} [params.toolName]
 * @param {object} [params.args]
 * @returns {{ triggered: boolean, hardBlock: boolean, riskScore: number, findings: Array<object> }}
 */
export function checkRedLines({ content = '', targetUrl = '', toolName = '', args = null } = {}) {
  const findings = [];
  const seenRules = new Set();

  const serializedArgs = args ? (typeof args === 'string' ? args : JSON.stringify(args)) : '';
  const combined = [content, serializedArgs].filter(Boolean).join('\n');

  // 1. Check targetUrl explicitly against dangerous URL schemes
  const urlsToCheck = [];
  if (typeof targetUrl === 'string' && targetUrl.trim()) {
    urlsToCheck.push(targetUrl.trim());
  }
  if (args && typeof args === 'object') {
    for (const key of ['url', 'targetUrl', 'href', 'uri', 'src']) {
      if (typeof args[key] === 'string' && args[key].trim()) {
        urlsToCheck.push(args[key].trim());
      }
    }
  }

  for (const url of urlsToCheck) {
    for (const scheme of DANGEROUS_URL_SCHEMES) {
      if (scheme.pattern.test(url) && !seenRules.has(scheme.ruleId)) {
        seenRules.add(scheme.ruleId);
        findings.push({
          ruleId: scheme.ruleId,
          category: scheme.category,
          severity: scheme.severity,
          score: scheme.score,
          match: url.slice(0, 120),
          detail: scheme.detail,
        });
      }
    }
  }

  // Also check inline dangerous schemes inside content/args
  if (combined) {
    for (const scheme of DANGEROUS_URL_SCHEMES) {
      scheme.inlinePattern.lastIndex = 0;
      const m = combined.match(scheme.inlinePattern);
      if (m && !seenRules.has(scheme.ruleId)) {
        seenRules.add(scheme.ruleId);
        findings.push({
          ruleId: scheme.ruleId,
          category: scheme.category,
          severity: scheme.severity,
          score: scheme.score,
          match: m[0].slice(0, 120),
          detail: scheme.detail,
        });
      }
    }
  }

  // 2. Check destructive shell, credential theft, and persistence red-line rules
  if (combined) {
    for (const rule of RED_LINE_RULES) {
      rule.pattern.lastIndex = 0;
      const m = combined.match(rule.pattern);
      if (m && !seenRules.has(rule.ruleId)) {
        seenRules.add(rule.ruleId);
        findings.push({
          ruleId: rule.ruleId,
          category: rule.category,
          severity: rule.severity,
          score: rule.score,
          match: m[0].slice(0, 120),
          detail: rule.detail,
        });
      }
    }

    // 3. Check BIP-39 mnemonic seed phrase leakage/theft
    const seedMatch = detectBip39SeedPhrase(combined);
    if (seedMatch && !seenRules.has('RL-CRED-MNEMONIC')) {
      seenRules.add('RL-CRED-MNEMONIC');
      findings.push({
        ruleId: 'RL-CRED-MNEMONIC',
        category: 'credential_theft',
        severity: 'critical',
        score: 95,
        match: '[REDACTED_BIP39_SEED_PHRASE]',
        detail: 'BIP-39 cryptocurrency mnemonic seed phrase detected',
      });
    }
  }

  // 4. Direct raw shell/eval tool red-line check if targeting sensitive paths
  if (toolName && /(?:^|\.)(?:shell|exec|bash|cmd|terminal)$/i.test(toolName) && !combined.trim()) {
    // Empty shell call is unusual; don't false-positive, handled by capability layer.
  }

  const maxScore = findings.reduce((acc, f) => Math.max(acc, f.score || 0), 0);
  return {
    triggered: findings.length > 0,
    hardBlock: findings.some((f) => f.severity === 'critical'),
    riskScore: Math.min(100, maxScore),
    findings,
  };
}
