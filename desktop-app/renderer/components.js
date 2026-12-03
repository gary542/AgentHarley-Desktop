/**
 * Harley Desktop Studio — Shared UI Components, Brand Fallback SVG,
 * Pure Client-Side QR Matrix Generator & Markdown Renderer
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const HARLEY_INLINE_SVG = `
<svg class="harley-logo-svg" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Harley Robot with Claw Hands">
  <defs>
    <radialGradient id="hBg" cx="50%" cy="35%" r="70%">
      <stop offset="0%" stop-color="#262A36"/>
      <stop offset="100%" stop-color="#0C0D10"/>
    </radialGradient>
    <linearGradient id="hAmber" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FDE68A"/>
      <stop offset="45%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#B45309"/>
    </linearGradient>
    <linearGradient id="hArmor" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#2D3240"/>
      <stop offset="100%" stop-color="#14171F"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="26" fill="url(#hBg)"/>
  <rect x="2" y="2" width="124" height="124" rx="24" stroke="#F59E0B" stroke-opacity="0.32" stroke-width="2"/>
  <!-- Articulated Left Mechanical Claw Hand -->
  <path d="M18 82 C14 66, 22 50, 35 45 L39 53 C30 58, 26 68, 29 77 L38 74 L41 82 L27 89 C22 91, 19 87, 18 82 Z" fill="url(#hArmor)" stroke="url(#hAmber)" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M22 60 L12 52 L20 45 L32 51" stroke="#FBBF24" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- Articulated Right Mechanical Claw Hand -->
  <path d="M110 82 C114 66, 106 50, 93 45 L89 53 C98 58, 102 68, 99 77 L90 74 L87 82 L101 89 C106 91, 109 87, 110 82 Z" fill="url(#hArmor)" stroke="url(#hAmber)" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M106 60 L116 52 L108 45 L96 51" stroke="#FBBF24" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- Robot Head Crest & Antenna -->
  <path d="M64 16 L64 26" stroke="#FBBF24" stroke-width="3" stroke-linecap="round"/>
  <circle cx="64" cy="14" r="4" fill="#FBBF24"/>
  <!-- Armored Charcoal Head -->
  <rect x="36" y="26" width="56" height="44" rx="14" fill="url(#hArmor)" stroke="#F59E0B" stroke-opacity="0.55" stroke-width="2"/>
  <!-- Molten Amber Visor Band -->
  <rect x="43" y="38" width="42" height="16" rx="8" fill="#0B0C0F" stroke="#F59E0B" stroke-opacity="0.4" stroke-width="1.5"/>
  <!-- Glowing Amber Optics -->
  <rect x="49" y="42" width="11" height="8" rx="4" fill="url(#hAmber)"/>
  <rect x="68" y="42" width="11" height="8" rx="4" fill="url(#hAmber)"/>
  <!-- Torso & Glowing Molten Core -->
  <path d="M44 74 H84 L80 106 C79 110, 76 112, 72 112 H56 C52 112, 49 110, 48 106 Z" fill="url(#hArmor)" stroke="#F59E0B" stroke-opacity="0.45" stroke-width="2"/>
  <polygon points="64,81 74,92 64,103 54,92" fill="url(#hAmber)"/>
  <circle cx="64" cy="92" r="4" fill="#FFFBEB"/>
</svg>
`;

/**
 * Mounts the Harley Robot-with-Claw-Hands logo using /assets/harley-logo.png
 * with automatic graceful fallback to /assets/harley-logo.svg -> inline crisp SVG.
 */
export function mountHarleyLogo(container, { size = null, alt = 'Harley Robot Logo' } = {}) {
  if (!container) return;
  const img = document.createElement('img');
  img.className = 'harley-logo-img';
  img.alt = alt;
  if (size) {
    img.width = size;
    img.height = size;
  }

  let fallbackStage = 0;
  img.onerror = () => {
    fallbackStage += 1;
    if (fallbackStage === 1) {
      img.src = '/assets/harley-logo.svg';
    } else {
      container.innerHTML = HARLEY_INLINE_SVG;
    }
  };
  img.src = size && size <= 48 ? '/assets/harley-icon-128.png' : '/assets/harley-logo.png';
  container.innerHTML = '';
  container.appendChild(img);
}

export function renderVerdictBadge(verdict = 'ALLOW') {
  const clean = String(verdict || 'ALLOW').toUpperCase();
  const icons = {
    ALLOW: '✓',
    SANITIZE: '⚡',
    REQUIRE_APPROVAL: '⏳',
    BLOCK: '✕'
  };
  return `<span class="verdict-badge verdict-${escapeHtml(clean)}">${icons[clean] || '•'} ${escapeHtml(clean)}</span>`;
}

export function renderThreatGaugeSvg(score = 0) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  let strokeColor = '#10B981';
  if (clamped >= 70) strokeColor = '#F43F5E';
  else if (clamped >= 30) strokeColor = '#F59E0B';

  return `
    <svg width="136" height="136" viewBox="0 0 136 136" role="img" aria-label="Threat Index ${clamped}">
      <defs>
        <filter id="gaugeGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>
      <circle cx="68" cy="68" r="${radius}" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="10"/>
      <circle
        cx="68" cy="68" r="${radius}"
        fill="none"
        stroke="${strokeColor}"
        stroke-width="10"
        stroke-linecap="round"
        stroke-dasharray="${circumference.toFixed(2)}"
        stroke-dashoffset="${dashOffset.toFixed(2)}"
        transform="rotate(-90 68 68)"
        filter="url(#gaugeGlow)"
        style="transition: stroke-dashoffset 0.6s cubic-bezier(0.22,1,0.36,1), stroke 0.4s ease;"
      />
      <text x="68" y="65" text-anchor="middle" fill="#F3F4F6" font-size="28" font-weight="800" font-family="var(--font-sans)">${clamped}</text>
      <text x="68" y="83" text-anchor="middle" fill="#9CA3AF" font-size="10" font-weight="600" letter-spacing="0.12em">RISK / 100</text>
    </svg>
  `;
}

export function formatRelativeTime(ts) {
  if (!ts) return 'just now';
  const time = typeof ts === 'number' ? ts : Date.parse(ts);
  if (Number.isNaN(time)) return String(ts);
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function showToast(title, message = '', variant = 'info') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast-item ${variant}`;
  const icon = variant === 'success' ? '✓' : variant === 'error' ? '⚠' : '⚡';
  el.innerHTML = `
    <span style="color: ${variant === 'error' ? '#FB7185' : variant === 'success' ? '#34D399' : '#FBBF24'}; font-weight:700;">${icon}</span>
    <div>
      <div style="font-weight:600; color:#F3F4F6;">${escapeHtml(title)}</div>
      ${message ? `<div style="color:#9CA3AF; font-size:11.5px; margin-top:2px;">${escapeHtml(message)}</div>` : ''}
    </div>
  `;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 4200);
}

/* ============================================================================
   PURE CLIENT-SIDE QR CODE MATRIX GENERATOR (ISO/IEC 18004, ECC-L, V1-V6)
   Renders a crisp, scannable Amber-on-Charcoal SVG with zero dependencies.
   ============================================================================ */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

// Version specs for ECC-L (single block versions 1..5, plus version 6 = 2 blocks)
const QR_SPECS = [
  { version: 1, size: 21, dataBytes: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { version: 2, size: 25, dataBytes: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { version: 6, size: 41, dataBytes: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] }
];

function buildQrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const spec = QR_SPECS.find((s) => bytes.length + 2 <= s.dataBytes) || QR_SPECS[QR_SPECS.length - 1];
  const payloadBytes = bytes.slice(0, spec.dataBytes - 2);

  // Bitstream: Mode 0100 (Byte), Length (8 bits for V1-V9), data, terminator, padding
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(payloadBytes.length, 8);
  for (const b of payloadBytes) pushBits(b, 8);
  pushBits(0, Math.min(4, spec.dataBytes * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < spec.dataBytes) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  // Split into blocks & interleave EC codewords
  const blockSize = Math.floor(spec.dataBytes / spec.blocks);
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = codewords.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(Array.from(rsComputeEc(slice, spec.ecPerBlock)));
  }

  const finalBytes = [];
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) finalBytes.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) finalBytes.push(ecBlocks[b][i]);
  }

  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  const setFixed = (r, c, val) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    modules[r][c] = val ? 1 : 0;
    reserved[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (top, left) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFixed(rr, cc, inOuter && (onBorder || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Alignment patterns
  if (spec.align.length >= 2) {
    for (const r of spec.align) {
      for (const c of spec.align) {
        if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFixed(r + dr, c + dc, dark);
          }
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }

  // Dark module + reserve format info areas
  setFixed(n - 8, 8, 1);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = 1;
    reserved[n - 1 - i][8] = 1;
  }

  // Place data bits in zigzag columns with Mask 0: (r + c) % 2 === 0
  let bitIndex = 0;
  const totalBits = finalBytes.length * 8;
  let upward = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < n; step++) {
      const row = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[row][c]) continue;
        let bit = 0;
        if (bitIndex < totalBits) {
          bit = (finalBytes[bitIndex >> 3] >>> (7 - (bitIndex & 7))) & 1;
          bitIndex += 1;
        }
        if ((row + c) % 2 === 0) bit ^= 1;
        modules[row][c] = bit;
      }
    }
    upward = !upward;
  }

  // Write format info for ECC-L (01) + Mask 0 (000) => precomputed BCH+XOR = 0x77C4 (111011111000100)
  const formatBits = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = (formatBits >>> (14 - i)) & 1;
    // Around top-left
    if (i < 6) modules[i][8] = bit;
    else if (i === 6) modules[7][8] = bit;
    else if (i === 7) modules[8][8] = bit;
    else if (i === 8) modules[8][7] = bit;
    else modules[8][14 - i] = bit;
    // Top-right & bottom-left
    if (i < 8) modules[8][n - 1 - i] = bit;
    else modules[n - 15 + i][8] = bit;
  }

  return modules;
}

export function generateQrSvg(payload, pixelSize = 150) {
  const matrix = buildQrMatrix(payload || 'http://127.0.0.1:4789/mobile');
  const count = matrix.length;
  const quiet = 2;
  const total = count + quiet * 2;
  const rects = [];

  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r][c] === 1) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1.02" height="1.02" rx="0.18"/>`);
      }
    }
  }

  return `
    <svg width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${total} ${total}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Harley Android Pairing QR Code">
      <defs>
        <linearGradient id="qrAmber" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#FDE68A"/>
          <stop offset="50%" stop-color="#F59E0B"/>
          <stop offset="100%" stop-color="#D97706"/>
        </linearGradient>
      </defs>
      <rect width="${total}" height="${total}" rx="2" fill="#0C0D10"/>
      <g fill="url(#qrAmber)">${rects.join('')}</g>
    </svg>
  `;
}

/**
 * Lightweight, safe Markdown renderer for Governance Docs Viewer.
 */
export function renderSimpleMarkdown(mdText = '') {
  const lines = String(mdText).replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inList = false;
  let inCode = false;
  let codeBuf = [];

  const flushList = () => {
    if (inList) {
      html += '</ul>';
      inList = false;
    }
  };

  const inlineFormat = (line) =>
    escapeHtml(line)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      flushList();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        html += `<pre class="tool-test-output" style="max-height:none;">${escapeHtml(codeBuf.join('\n'))}</pre>`;
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    if (trimmed.startsWith('### ')) {
      flushList();
      html += `<h3>${inlineFormat(trimmed.slice(4))}</h3>`;
    } else if (trimmed.startsWith('## ')) {
      flushList();
      html += `<h2>${inlineFormat(trimmed.slice(3))}</h2>`;
    } else if (trimmed.startsWith('# ')) {
      flushList();
      html += `<h1>${inlineFormat(trimmed.slice(2))}</h1>`;
    } else if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        html += '<ul style="padding-left:20px; margin:6px 0 12px;">';
        inList = true;
      }
      html += `<li style="margin:4px 0;">${inlineFormat(trimmed.replace(/^[-*]\s+/, ''))}</li>`;
    } else {
      flushList();
      html += `<p style="margin:7px 0;">${inlineFormat(trimmed)}</p>`;
    }
  }
  flushList();
  return html;
}

export const FALLBACK_GOVERNANCE_DOCS = {
  'bestpractices.md': `# Harley Engineering & Operational Best Practices

## 1. Local-First Trust Boundary
- Bind the Harley Gateway exclusively to \`127.0.0.1:4789\` by default.
- Require cryptographic pairing tokens and HMAC-SHA256 signatures for Chrome Extension Bridge and Android Companion connections.

## 2. Mandatory Sandboxing & Electron Hardening
- Enforce \`contextIsolation: true\`, \`nodeIntegration: false\`, \`sandbox: true\`, and strict Content Security Policy headers.
- Isolate Harley's Built-In Browser inside \`persist:harley-browser\` and block dangerous URL schemes (\`javascript:\`, \`file://\`, \`vbscript:\`, \`data:text/html\`).

## 3. Scoped Chrome Extension Bridge & Reclaimable Control
- Default to explicit per-tab user authorization rather than wildcard browser automation.
- Auto-pause on banking, password vault, crypto wallet, and OAuth login portals and provide a one-click **Pause / Reclaim** button.

## 4. Compact A11y Tree Snapshots
- Prefer compact, sanitized OpenClaw-style accessibility snapshots (\`[ref=e1]\`) over raw HTML dumps to reduce token cost and strip indirect prompt injections.`,

  'security.md': `# Harley 5-Layer Agent Security & Firewall Specification

## Layer 1 — Prompt & Indirect DOM Injection Guard
- Detects instruction overrides, role spoofing tokens, jailbreak personas, and base64/hex obfuscated payloads.
- Strips hidden zero-width Unicode characters and concealed DOM comments from scraped web content before LLM ingestion.

## Layer 2 — Behavioral Red Lines (Hard Stops)
- Immediately blocks destructive shell commands (\`rm -rf\`, \`mkfs\`, \`dd if=\`, fork bombs), credential theft (\`~/.ssh\`, \`/etc/shadow\`, \`.env\`), unauthorized persistence, and dangerous URL schemes.

## Layer 3 — Egress, SSRF & Outbound DLP Policy
- Blocks SSRF attempts targeting cloud metadata (\`169.254.169.254\`), RFC1918 private networks, and unauthorized loopback probes.
- Scans outbound payloads for leaked API keys (\`sk-\`, \`sk-ant-\`, \`ghp_\`, \`AKIA\`), JWTs, private keys, and credit card numbers.

## Layer 4 — Supply-Chain Integrity & Rate Limits
- Verifies SHA-256 baseline hashes of all \`skills/*/SKILL.md\` files and enforces least-privilege capability scopes with sliding-window loop circuit breakers.

## Layer 5 — Tamper-Evident Audit Ledger & HITL Queue
- Records every Firewall verdict in a SHA-256 hash-chained audit ledger and routes sensitive actions to Desktop + Android Human-in-the-Loop approval queues.`,

  'skills.md': `# AgentHarley v2.0 Skills Specification & Registry Guide

## Skill Format (OpenClaw-Compatible)
- Each skill lives in \`skills/<skill-name>/SKILL.md\` with YAML frontmatter declaring \`name\`, \`version\`, \`capabilities\`, \`trustLevel\`, and operational instructions.
- Every skill is hashed with SHA-256 and checked against \`skills/hashes.json\` before being exposed to the Agent Orchestrator.

## Built-In AgentHarley v2.0 Skill Catalog (6/6 Verified)
- **chrome-bridge-navigator** — Scoped navigation, compact A11y tree snapshots, and 17 React-safe DOM actions via Chrome Manifest V3 Bridge.
- **builtin-browser-ops** — Direct multi-tab control, A11y inspection, and table/reader extraction in Harley's Built-In Desktop Browser.
- **research-extractor** — Structured summarization, table/link clipping, and metadata extraction with indirect-injection sanitization.
- **mobile-voice-messenger** — Android voice note transcription, task dispatch, and real-time push status updates.
- **firewall-guardian** — 5-layer threat scanning, Smart Two-Tier Submit HITL previews, Memory DLP guard, and approval workflows.
- **playbook-automator** — Save multi-step workflows as reusable Playbooks, Fail-Safe scheduled runs, and Markdown/CSV/JSON research exports.`
};

/**
 * Renders a rich Two-Tier Form-Submit HITL Confirmation preview block
 * used in both Command Center inline cards and Agent Firewall Shield.
 */
export function renderMutationPreviewHtml(mutationPreview) {
  if (!mutationPreview || typeof mutationPreview !== 'object') return '';
  const btnLabel = mutationPreview.buttonLabel || mutationPreview.label || 'Submit Action';
  const domain = mutationPreview.domain || mutationPreview.targetUrl || 'Current Page';
  const isScheduled = Boolean(mutationPreview.isScheduled);
  const rawFields = mutationPreview.filledFields;
  const fields = Array.isArray(rawFields)
    ? rawFields.map((f) => ({
        label: f?.label || f?.name || f?.field || 'Field',
        valuePreview: f?.valuePreview ?? f?.value ?? ''
      }))
    : rawFields && typeof rawFields === 'object'
      ? Object.entries(rawFields).map(([k, v]) => ({ label: k, valuePreview: String(v ?? '') }))
      : [];

  return `
    <div class="mutation-preview-box">
      <div class="mutation-preview-head">
        <span class="pill-tag amber">⚡ Target Button: ${escapeHtml(btnLabel)}</span>
        <span class="mono-pill" style="font-size:10.5px;">${escapeHtml(domain)}</span>
        ${isScheduled ? '<span class="pill-tag rose">⏱ SCHEDULED RUN · FAIL-SAFE PAUSE</span>' : ''}
      </div>
      ${
        fields.length > 0
          ? `
        <div class="mutation-fields-table">
          ${fields
            .map(
              (f) => `
            <div class="mutation-field-row">
              <span class="mutation-field-key">${escapeHtml(f.label || f.name || f.field || 'Field')}</span>
              <span class="mutation-field-val">${escapeHtml(f.valuePreview ?? f.value ?? '')}</span>
            </div>
          `
            )
            .join('')}
        </div>
      `
          : `<div class="mutation-fields-empty">State-mutating action detected — confirm before submitting.</div>`
      }
    </div>
  `;
}

export function formatIntervalLabel(ms) {
  const n = Number(ms);
  if (!n || n <= 0) return 'Manual only';
  if (n < 60000) return `Every ${Math.round(n / 1000)}s`;
  if (n < 3600000) return `Every ${Math.round(n / 60000)}m`;
  if (n < 86400000) return `Every ${Math.round(n / 3600000)}h`;
  return `Every ${Math.round(n / 86400000)}d`;
}

export const DEFAULT_MEMORY_TEMPLATE = `# AgentHarley v2.0 Long-Term Memory
<!-- Human-editable preferences & non-sensitive profile. Firewall DLP blocks secrets/API keys/cards. -->

## Preferences
- Preferred tone: Concise, structured Markdown with source citations
- Default export format: Markdown (.md)
- Two-Tier Autonomy: Autonomous research & form fill, always ask before Submit/Send/Post/Pay

## Form Fill Profile (Non-Sensitive Only)
- Name: Alex Mercer
- Role: Principal AI Engineer
- Company: Harley Labs
- Timezone: America/Los_Angeles
- Preferred Format: Markdown Report (.md)

## Research Defaults
- Prioritize primary docs, release notes, and benchmark tables
- Extract comparison tables cleanly for CSV/Markdown export

## Notes
- Upgraded to AgentHarley v2.0 (SQLite WAL + Editable memory.md + Playbooks)
`;

/**
 * Lightweight client-side mirror of Firewall Memory DLP Guard for instant preview feedback
 * (server-side PUT /api/memory always enforces the authoritative Firewall scanMemoryWrite).
 */
export function scanMemoryClientDlp(markdown = '') {
  const text = String(markdown || '');
  const checks = [
    { id: 'DLP-API-KEY', label: 'API Key / Secret Token', re: /\b(sk-[a-zA-Z0-9_-]{16,}|sk-ant-[a-zA-Z0-9_-]{16,}|ghp_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/ },
    { id: 'DLP-PRIVATE-KEY', label: 'PEM Private Key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { id: 'DLP-JWT', label: 'Bearer / JWT Credential', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
    { id: 'DLP-SENSITIVE-LINE', label: 'Plaintext Password / SSN / CVV', re: /(^|\n)\s*[-*]?\s*(password|passwd|secret_key|ssn|cvv|credit_card)\s*[:=]\s*\S+/i },
    { id: 'DLP-CARD', label: 'Payment Card Number', re: /\b(?:\d[ -]*?){13,16}\b/ }
  ];
  const findings = [];
  for (const c of checks) {
    if (c.re.test(text)) {
      findings.push({ ruleId: c.id, label: c.label });
    }
  }
  return { allowed: findings.length === 0, findings };
}

export function parseFormProfileClient(markdown = '') {
  const profile = {};
  const lines = String(markdown || '').split('\n');
  let inSection = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^##\s+/.test(line)) {
      inSection = /form\s*fill\s*profile/i.test(line);
      continue;
    }
    if (inSection && /^[-*]\s+([^:]+):\s*(.+)$/.test(line)) {
      const m = line.match(/^[-*]\s+([^:]+):\s*(.+)$/);
      if (m) profile[m[1].trim()] = m[2].trim();
    }
  }
  return profile;
}
