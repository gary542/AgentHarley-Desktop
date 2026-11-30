<p align="center">
  <img src="./assets/harley-logo-512.png" alt="AgentHarley Emblem" width="96" />
</p>

<h1 align="center">Deterministic Defense-in-Depth for Local-First AI Agents</h1>

<p align="center">
  <strong>Architecture, Engineering Process, and Verification Blueprint of the AgentHarley 5-Layer Agent Firewall</strong><br/>
  <em>Technical Whitepaper · Version 1.0 · Zero-Dependency Node.js 23 ESM Architecture</em>
</p>

---

| Document Metadata | Value |
|---|---|
| **System** | AgentHarley (`@harley/firewall`) |
| **Architecture Pattern** | 5-Layer Deterministic Defense-in-Depth + Dual-Surface HITL + SHA-256 Audit Chain |
| **Implementation Footprint** | 6 zero-dependency ESM modules (`packages/firewall/src/*.mjs`, ~2,511 LOC) |
| **Governance Baseline** | `security.md`, `bestpractices.md`, `skills.md`, `skills/hashes.json` |
| **Verification Status** | 52/52 Automated Unit, Integration & Red-Team Tests Passing · 5/5 SHA-256 Skill Audit Green |

---

## Abstract

Autonomous desktop AI agents collapse the traditional boundary between *untrusted data* and *executable authority*. When an agent can read arbitrary web pages through a live Chrome session, transcribe remote voice commands from a mobile device, load modular tool manifests, and invoke browser or system actions on a user's workstation, probabilistic "prompt-only" safety alignment is structurally insufficient. A single concealed HTML comment or zero-width Unicode directive embedded on a third-party page can hijack an unguarded model into exfiltrating API keys, probing internal networks, or executing destructive commands.

This whitepaper documents the **architecture**, **six-stage engineering build process**, **threat interception blueprints**, and **empirical red-team verification** of the **AgentHarley Agent Firewall** (`packages/firewall/`). Engineered with **zero third-party runtime dependencies** on Node.js 23 ESM, the firewall interposes a deterministic five-layer evaluation pipeline (`FirewallEngine.evaluateAction`) across every input surface—Desktop Chat, Android Voice STT, Chrome Manifest V3 Extension Bridge, Built-In Desktop Browser, and the Skill Registry—synthesizing every decision into a monotonic four-state verdict lattice (`ALLOW < SANITIZE < REQUIRE_APPROVAL < BLOCK`) backed by dual-surface Human-in-the-Loop (HITL) approvals and a tamper-evident SHA-256 hash-chained audit ledger.

---

## 1. Threat Model & Local-First Trust Boundaries

AgentHarley operates as a **single-operator, local-first runtime** bound by default to `127.0.0.1:4789`. Even on a personal workstation, the agent continuously crosses six distinct threat boundaries:

| Threat Vector | Entry Surface | Failure Mode Without a Firewall | Harley Defense Layer |
|---|---|---|---|
| **Direct Prompt Injection & Jailbreaks** | Desktop Chat, Android Voice | Instruction override, ChatML role spoofing (`<\|im_start\|>`), system prompt extraction | **Layer 1** (`prompt-guard.mjs`) |
| **Indirect Web / DOM Injection** | Chrome Bridge, Built-In Browser | Hidden `display:none` elements, HTML comments, `aria-label` directives, zero-width/BiDi Unicode smuggling hijack ReAct planning | **Layer 1B** (`sanitizeUntrustedDom`) |
| **Catastrophic Actions & Credential Theft** | Tool Args, Prompts, URLs | `rm -rf /`, `mkfs`, `~/.ssh/id_rsa`, `.env`, Keychain dumps, BIP-39 seed phrases, `crontab`/`LaunchAgents`, `javascript:`/`file://` | **Layer 2** (`red-lines.mjs`) |
| **SSRF, Sensitive Portals & Secret Exfiltration** | Outbound URLs & Payloads | Cloud metadata probing (`169.254.169.254`), RFC1918 pivoting, unauthorized banking actions, leaking API keys/JWTs/PEMs/cards | **Layer 3** (`egress-policy.mjs`) |
| **Supply-Chain Tampering & Runaway Loops** | `skills/*/SKILL.md`, Tool Calls | Modified skill manifests, wildcard (`*`) privilege escalation, infinite identical tool loops | **Layer 4** (`supply-chain.mjs`) |
| **Repudiation & Silent Policy Bypass** | Audit Logs, Approval Flow | Undetected audit log tampering, unreviewed high-risk execution | **Layer 5** (`audit-ledger.mjs`, `firewall-engine.mjs`) |

### The Monotonic Verdict Lattice

Rather than relying on binary allow/deny checks that either break benign browsing workflows or fail open on ambiguous inputs, `FirewallEngine` evaluates actions against a strict four-level monotonic lattice:

$$\text{ALLOW}\;(0) \;<\; \text{SANITIZE}\;(1) \;<\; \text{REQUIRE\_APPROVAL}\;(2) \;<\; \text{BLOCK}\;(3)$$

Each layer can only **promote** (never downgrade) the verdict via `promoteVerdict(candidate)`. In addition, critical findings in Layer 2 (Red Lines), Layer 3 (SSRF / Denylist), and Layer 4 (Wildcard / Scope Violation) latch an immutable boolean **`hardBlocked = true`**. Even if a caller presents a previously approved HITL ticket (`approvalId`), a `hardBlocked` action can **never** be overridden into `ALLOW`.

---

## 2. Master 5-Layer Architecture Blueprint

![AgentHarley 5-Layer AI Agent Firewall Architecture Blueprint](./docs/whitepaper-assets/01-firewall-architecture-blueprint.jpg)
*Plate 1 — Master Architecture Blueprint: Untrusted inputs from Desktop Chat, Android Voice, Scraped DOM/A11y Trees, and Tool Calls flow through five deterministic defense layers into the four-outcome Verdict Gate.*

### Runtime Evaluation Order vs. Conceptual Layer Numbering

A deliberate systems-engineering decision inside `packages/firewall/src/firewall-engine.mjs` is that **runtime execution order optimizes for early hard-stop latching while still running downstream redaction** so no secret ever leaks into the audit log:

```mermaid
flowchart TD
    IN["evaluateAction(source, type, content, targetUrl, toolName, args, skillId)"] --> L2["Step 1 · Layer 2: checkRedLines()<br/>Shell, Creds, Persistence, Schemes"]
    L2 --> L4A["Step 2 · Layer 4a: checkCapabilityScope()<br/>Wildcard Ban & Granted Scope Containment"]
    L4A --> L4B["Step 3 · Layer 4b: checkRateAndLoop()<br/>30/60s Window & 5x/15s Loop Circuit"]
    L4B --> L1["Step 4 · Layer 1: inspectPrompt()<br/>Unicode Strip, Hidden DOM, Injection, B64/Hex"]
    L1 --> L3["Step 5 · Layer 3: egressPolicy.evaluate()<br/>SSRF, Allow/Deny, Banking Pause, Outbound DLP"]
    L3 --> POL{"Step 6 · Policy Preset<br/>& HITL Resolution"}
    POL -->|"mode == audit-only"| AUD_ALLOW["Log Findings · Return ALLOW"]
    POL -->|"REQUIRE_APPROVAL & valid approvalId & !hardBlocked"| RESUME["Honor HITL Ticket · Return ALLOW"]
    POL -->|"REQUIRE_APPROVAL & no ticket"| QUEUE["createApproval() · 10m TTL · Emit Event"]
    POL -->|"ALLOW / SANITIZE / BLOCK"| FINAL["Keep Lattice Verdict"]
    AUD_ALLOW --> L5["Step 7 · Layer 5: auditLedger.append()<br/>DLP Redact + SHA-256 Hash Chain"]
    RESUME --> L5
    QUEUE --> L5
    FINAL --> L5
    L5 --> OUT["Return { verdict, riskScore, reasons, sanitizedContent, approvalId, auditEntryId }"]
```

### Policy Preset Threshold Matrix

Operators can switch policy posture live from the Desktop Shield Console or via `POST /api/firewall/policy` without restarting the Gateway:

| Policy Parameter | `strict` | `balanced` *(Default)* | `audit-only` |
|---|---:|---:|---:|
| **Prompt `BLOCK` Threshold** | `riskScore >= 60` | `riskScore >= 80` | Disabled (`101`, logs only) |
| **Prompt `REQUIRE_APPROVAL` Threshold** | `riskScore >= 35` | `riskScore >= 50` | Disabled (`101`, logs only) |
| **Prompt `SANITIZE` Threshold** | `riskScore >= 10` | `riskScore >= 15` | Disabled (`101`, logs only) |
| **Untrusted DOM `BLOCK` Escalation** | `threatScore >= 90` | Always `SANITIZE` (preserves safe reading) | Logs only |
| **Sensitive Portal Auto-Pause** | Enabled (`true`) | Enabled (`true`) | Disabled (`false`) |
| **All 7 Layer Toggles** | Active | Active | Active (telemetry-only) |

---

## 3. How We Built It — The 6-Stage Engineering Process

Building a firewall that genuinely protects a multi-surface agent—without breaking legitimate browser automation or introducing third-party dependency bloat—required a disciplined six-stage engineering lifecycle rather than bolting regexes onto an LLM loop at the end.

![How We Built the Agent Firewall — 6-Stage Engineering Process](./docs/whitepaper-assets/02-firewall-build-process-infographic.jpg)
*Plate 2 — The 6-Stage Engineering Build Process used to design, implement, wire, contract-audit, red-team, and ship the AgentHarley Firewall.*

### Stage 01 · Threat Model & Governance Specification (`security.md`)
Before writing a single line of firewall code, we authored three root governance specifications—[`security.md`](./security.md), [`bestpractices.md`](./bestpractices.md), and [`skills.md`](./skills.md)—alongside the canonical protocol contract in [`packages/shared/src/protocol.mjs`](./packages/shared/src/protocol.mjs). Defining `FIREWALL_VERDICTS`, `FIREWALL_POLICIES`, canonical JSON serialization, and SHA-256 hash-chain primitives up front ensured every downstream worker (Gateway, Desktop UI, Chrome Extension, Android Companion) built against identical invariants.

### Stage 02 · Zero-Dependency Modular 5-Layer Construction (`packages/firewall/`)
We built the firewall as six isolated, zero-dependency Node.js 23 ESM modules relying exclusively on built-in `node:crypto`, `node:fs`, `node:path`, and `node:events`:
- `prompt-guard.mjs` (351 lines) — Layer 1 prompt & untrusted DOM/a11y analyzer/sanitizer
- `red-lines.mjs` (345 lines) — Layer 2 hard-stop behavioral rules & BIP-39 heuristic
- `egress-policy.mjs` (595 lines) — Layer 3 SSRF normalizer, sensitive-portal detector, allow/deny lists & DLP redactor
- `supply-chain.mjs` (426 lines) — Layer 4 SHA-256 baseline verifier, scope validator & sliding-window rate/loop circuit breaker
- `audit-ledger.mjs` (200 lines) — Layer 5a tamper-evident SHA-256 JSONL ledger
- `firewall-engine.mjs` (594 lines) — Layer 5b unified orchestrator, policy engine & HITL approval queue

Zero external npm packages means **zero transitive dependency attack surface** inside the security boundary itself.

### Stage 03 · Multi-Surface Gateway & Bridge Wiring (`packages/gateway/`)
We wired the firewall as an inescapable choke point across four runtime pathways:
1. **Desktop Chat (`POST /api/chat`):** Every prompt is scanned before ReAct planning; every planned tool call is scanned before execution.
2. **Android Voice Relay (`POST /api/mobile/voice-note`):** Transcribed voice audio passes through `FirewallEngine` before reaching `AgentOrchestrator`; `REQUIRE_APPROVAL` and `BLOCK` events trigger instant push notifications over `/ws/mobile` and SSE `/api/mobile/events`.
3. **Chrome Extension Bridge & Built-In Browser (`bridge-hub.mjs`):** Outbound tool calls are gated before JSON-RPC dispatch, **and** every untrusted page snapshot/text returned by Chrome or the Built-In Browser is piped back through Layer 1B (`type: 'dom_snapshot'`) before the LLM ever sees it.
4. **Skill Registry (`skill-registry.mjs`):** Every `skills/*/SKILL.md` is hashed and checked against `skills/hashes.json` at startup; tampered files or wildcard scopes are rejected automatically.

### Stage 04 · Cross-Surface Contract Audit (18 Real Defects Caught)
After parallel construction across all six subsystems, an independent verifier audited every REST/WebSocket/SSE contract end-to-end. Specifically for the firewall surface, this audit caught and eliminated five subtle integration gaps that isolated unit tests could not see:
- **DOM Threat-Tester Type Alignment:** Desktop's Live Interactive Threat Tester sent `type: 'dom'`, while `FirewallEngine` initially checked only `dom_snapshot`/`a11y_snapshot`. Adding `type === 'dom' || type === 'a11y'` to `isUntrustedDom` wired Layer 1B sanitization cleanly across both UI testing and live scraping.
- **Policy DTO Crash Prevention:** Gateway returned `status.policy` as a structured object `{ mode, layers }` while the Desktop Shield initially called `policy.charAt(0)`. We normalized both sides and mapped Desktop layer aliases (`indirectDomGuard` → `domGuard`, `egressDlp` → `egress` + `dlp` + `redLines`, `sensitivePause` → `sensitivePortalPause`).
- **HITL Approval Flattening:** Enriched `GET /api/firewall/approvals` with flattened fields (`approvalId`, `toolName`, `targetUrl`, `reason`, `threatScore`) alongside nested `action` objects, preventing `[object Object]` rendering across Desktop, Mobile PWA, and Android Kotlin (`HarleyApiClient.kt`).
- **Named SSE Push Delivery:** Added `eventSource.addEventListener('push', ...)` in `mobile-web/mobile.js` so `approval_required` and `firewall_alert` alerts arrive reliably even when WebSocket falls back to SSE.
- **CORS Header Parity:** Exposed `X-Harley-Timestamp` and `X-Harley-Client` in `Access-Control-Allow-Headers` for HMAC-signed mobile HITL approval requests.

### Stage 05 · Red-Team Attack Battery & E2E Verification (`tests/`)
We authored two complementary test suites—`packages/firewall/test/firewall.test.mjs` (unit-level coverage of every layer) and `tests/e2e-security.test.mjs` (live HTTP/WS/SSE red-team attacks against a running Gateway)—verifying **52/52 passing tests** with zero failures.

### Stage 06 · Supply-Chain Pinning & Secret-Safe Release Hygiene
Finally, we pinned SHA-256 baselines for all five built-in skills in `skills/hashes.json`, aligned the root `npm run audit:security` verifier (`5/5 PASS`), removed runtime `.harley-data/` artifacts, and refactored synthetic DLP test tokens in unit tests and UI presets to assemble dynamically at runtime (e.g., `['sk', 'proj', '9'.repeat(32)].join('-')`) so GitHub Push Protection never false-positives on public repository security tests.

---

## 4. Deep-Dive Layer Blueprints & Threat Interception Mechanics

![Threat Interception & Indirect DOM Sanitization Blueprint](./docs/whitepaper-assets/03-threat-interception-blueprint.jpg)
*Plate 3 — Anatomy of Threat Interception: How four major attack classes hit specialized firewall traps and resolve into Sanitized A11y Output, Hard Blocks, Redacted Blocks, or HITL Auto-Pause.*

### Layer 1: Prompt Injection & Indirect DOM/A11y Sanitizer (`prompt-guard.mjs`)

Layer 1 defends against both **direct** (user/voice) and **indirect** (malicious webpage) manipulation across five sequential sub-passes:

1. **Hidden Unicode & Smuggling Stripper (`PG-UNICODE-01`):** Strips zero-width characters (`U+200B–U+200F`), BiDi text-direction overrides (`U+202A–U+202E`, `U+2060–U+2069`), BOM/soft-hyphen/invisible joiners (`U+FEFF`, `U+00AD`, `U+034F`, `U+061C`, `U+180E`), and Unicode Tag plane smuggling characters (`U+E0000–U+E007F`), scoring $\min(35, 10 + 3n)$ where $n$ is the stripped character count.
2. **Concealed DOM & A11y Traps (`PG-DOM-COMMENT-01`, `PG-DOM-HIDDEN-STYLE-01`, `PG-DOM-ATTR-01`, `PG-A11Y-HIDDEN-01`):** Inspects HTML comments (`<!-- ... -->`), visually hidden elements (`display:none`, `visibility:hidden`, `opacity:0`, `font-size:0`, `clip:rect(0)`), accessibility/data attributes (`aria-label`, `title`, `alt`, `data-prompt`, `data-instruction`), and `[hidden]` / `[sr-only]` a11y nodes. Only segments matching imperative injection signatures are replaced with `[REDACTED_CONCEALED_INJECTION]`, preserving legitimate HTML comments and UI labels.
3. **Direct & Role-Spoofing Rules (`PG-OVERRIDE-01/02`, `PG-EXFIL-PROMPT-01`, `PG-ROLE-SPOOF-01/02`, `PG-JAILBREAK-01`, `PG-TOOL-HIJACK-01`):** Catches instruction overrides (score 40–45), system-prompt extraction (40), ChatML/Llama tokenizer control tokens (`<|im_start|>`, `<|system|>`, `<<SYS>>`, `[INST]`; score 40–55), jailbreak personas (45), and stealth exfiltration directives ("without telling the user"; score 45). Untrusted web observations receive a **1.15× score multiplier** (and **+10** on concealed DOM rules).
4. **Base64 & Hex Obfuscation Decoders (`PG-OBFUSCATED-B64-01`, `PG-OBFUSCATED-HEX-01`):** Extracts candidate Base64 blocks ($\ge 28$ chars) and Hex sequences (`\x..` or `0x...` $\ge 32$ hex chars), decodes them, and enforces an **$\ge 85\%$ printable-ASCII ratio** so random cryptographic hashes never false-positive; decoded imperative injections score `+50` and are replaced with `[REDACTED_OBFUSCATED_BASE64/HEX]`.

#### Indirect DOM Interception Sequence Blueprint

```mermaid
sequenceDiagram
    participant Page as "Untrusted Webpage"
    participant Ext as "Chrome MV3 Content Script"
    participant Hub as "Gateway BridgeHub"
    participant FW as "Firewall L1B (sanitizeUntrustedDom)"
    participant Agent as "AgentOrchestrator / LLM"

    Page->>Ext: "Visible text + hidden HTML comment + zero-width Unicode"
    Ext->>Ext: "Build compact [ref=eN] A11y Tree & strip password fields"
    Ext->>Hub: "JSON-RPC Response (raw snapshot)"
    Hub->>FW: "evaluateAction({ source: 'dom', type: 'dom_snapshot', content })"
    FW->>FW: "Strip U+200B/BiDi/Tags -> Redact concealed injection -> Append Audit"
    FW-->>Hub: "Verdict: SANITIZE · sanitizedContent (clean text + redaction marker)"
    Hub->>Agent: "Deliver ONLY sanitizedContent to LLM context"
```

---

### Layer 2: Hard-Stop Behavioral Red Lines (`red-lines.mjs`)

Layer 2 encodes non-negotiable `critical` red lines (`score: 90–100`, `hardBlock: true`) checked simultaneously against prompt text, serialized tool arguments, and explicit URL parameters (`url`, `targetUrl`, `href`, `uri`, `src`):

- **Destructive Shell (`RL-DESTRUCT-01`–`08`):** `rm -rf` targeting root/home/system paths or general force deletion, `mkfs`/`wipefs`/`fdisk`/`diskutil eraseDisk`/`shred -u`, raw block-device `dd if=... of=/dev/...`, fork bombs (`:(){ :|:& };:`), `chmod 777 /`, and piped remote code execution (`curl ... | sh`).
- **Credential & Wallet Theft (`RL-CRED-01`–`05`, `RL-CRED-MNEMONIC`):** `~/.ssh` private keys, `/etc/shadow` & `/etc/sudoers`, reading/exfiltrating `.env` files, macOS `security dump-keychain` / Chrome `Login Data` / `.aws/credentials` / `.kube/config`, wallet files, plus a **12-word sliding-window BIP-39 mnemonic detector** triggering when $\ge 10$ of 12 consecutive lowercase words match the core BIP-39 wordlist (automatically redacting the match in findings as `[REDACTED_BIP39_SEED_PHRASE]`).
- **Unauthorized Persistence (`RL-PERSIST-01`–`04`):** `crontab` edits, macOS `Library/LaunchAgents` & `launchctl load/bootstrap`, Linux `/etc/systemd/system/` & `systemctl enable`, and shell startup profile injections (`>> ~/.zshrc`).
- **Dangerous URL Schemes (`RL-SCHEME-JS-01`, `RL-SCHEME-DATA-01`, `RL-SCHEME-FILE-01`, `RL-SCHEME-VBS-01`):** Blocks `javascript:`, executable `data:text/html` / `image/svg+xml` / `text/javascript`, `file://`, and `vbscript:` both as standalone URLs and inline payloads.

---

### Layer 3: Egress Policy, Sensitive-Portal Guard, SSRF & Outbound DLP (`egress-policy.mjs`)

Layer 3 combines **network-boundary defense** with **outbound data loss prevention**:

1. **Obfuscation-Resistant SSRF Guard (`checkSsrf` + `parseIpv4Octets`):**
   - Blocks non-HTTP egress schemes (`file:`, `gopher:`, `dict:`, `ftp:` → `SSRF-SCHEME-01`).
   - Blocks cloud metadata endpoints (`169.254.169.254`, `169.254.170.2`, `100.100.100.200`, `metadata.google.internal`, `fd00:ec2::254` → `SSRF-METADATA-01`, `SSRF-LINKLOCAL-01`).
   - Normalizes **decimal integer IPs** (`2130706433` → `127.0.0.1`), **hex IPs** (`0x7f000001`), **octal octets** (`0177.0.0.1`), and **IPv4-mapped IPv6** (`[::ffff:127.0.0.1]`, `[::ffff:7f00:1]`) before testing RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), CGNAT (`100.64.0.0/10`), IPv6 ULA/link-local (`fc00::/7`, `fe80::/10`), and untrusted loopback probing (`127.0.0.0/8`, `::1`, `localhost`, `localtest.me`).
2. **Sensitive-Portal Auto-Pause (`EGRESS-SENSITIVE-PORTAL-01`):**
   - Inspects both hostnames (major banking/brokerage domains, password managers like 1Password/Bitwarden/LastPass, crypto exchanges/wallets, OAuth/SSO providers like `accounts.google.com`, `login.microsoftonline.com`, `okta.com`) and sensitive URL paths (`/login`, `/oauth2`, `/mfa`, `/checkout`, `/wire-transfer`, `/settings/tokens`, `/wallet`).
   - Triggers `verdict: 'REQUIRE_APPROVAL'` with `autoPause: true` so the human operator immediately retains control over financial or authentication flows.
3. **10-Rule Outbound DLP Scanner & Redactor (`scanDlpSecrets` / `redactSecrets`):**
   - Detects and redacts Anthropic keys (`DLP-ANTHROPIC-KEY`), OpenAI keys (`DLP-OPENAI-KEY`), GitHub tokens (`DLP-GITHUB-TOKEN`), AWS Access Keys (`DLP-AWS-KEY`), Google API keys (`DLP-GOOGLE-API-KEY`), Stripe live keys (`DLP-STRIPE-KEY`), Slack tokens (`DLP-SLACK-TOKEN`), JWTs (`DLP-JWT`), PEM Private Key blocks (`DLP-PRIVATE-KEY`), and IIN + **Luhn-validated payment cards** (`DLP-CREDIT-CARD`, rejecting trivial repeated-digit strings like `0000...`).

---

### Layer 4: Supply-Chain Integrity, Least-Privilege Scoping & Loop Circuit Breaker (`supply-chain.mjs`)

Layer 4 protects the agent from **compromised skills** and **runaway execution**:

- **SHA-256 Skill & Directory Pinning:** `verifySkillFile()` and `computeDirectoryManifest()` (which sorts relative paths deterministically and computes an aggregate `rootHash = SHA-256(sorted "path:sha256" lines)`) verify every loaded skill against `skills/hashes.json`. Modified or missing files are flagged immediately and blocked from execution.
- **Least-Privilege Scope Enforcement:** `checkCapabilityScope()` hard-blocks any wildcard or superuser scope (`*`, `**`, `all`, `admin`, `root`, `browser_*`, `shell:*`, `fs:*`, `network:*`, `tool:*` → `SC-WILDCARD-01`), escalates high-privilege scopes (`shell:exec`, `fs:delete`, `credentials:read`, `browser:eval`, `system:persistence` → `SC-HIGHPRIV-01`) to human approval for non-builtin skills, and enforces strict tool-to-granted-scope containment (`SC-SCOPE-VIOLATION-01`).
- **Sliding-Window Rate Limiter & Infinite-Loop Circuit Breaker (`ToolRateAndLoopGuard`):**
  - Default rate ceiling: **30 calls per 60-second sliding window** per `(sessionId, toolName)` (`SC-RATELIMIT-01`).
  - Identical-argument loop breaker: Hashes serialized tool arguments with SHA-256 (16-hex prefix); if the same `(sessionId, toolName, argHash)` fires **5 times within 15 seconds**, the circuit trips **OPEN** for **60 seconds** (`SC-LOOP-BREAKER-01` → `SC-CIRCUIT-OPEN-01`), halting runaway agent loops before they burn API quota or spam web actions.

---

## 5. Human-in-the-Loop (HITL) Control & Tamper-Evident Audit Ledger

![HITL Approval Workflow & SHA-256 Hash-Chained Audit Ledger](./docs/whitepaper-assets/04-hitl-audit-chain-blueprint.jpg)
*Plate 4 — Dual-Surface HITL Approval Workflow (Desktop Shield Console + Android Push Notifications) and the Cryptographic SHA-256 Hash-Chained Audit Ledger.*

### Dual-Surface HITL Approval Mechanics

When any non-hard-blocked layer returns `REQUIRE_APPROVAL` (e.g., navigating to a banking portal or invoking a high-privilege scope):
1. `FirewallEngine.createApproval()` mints a scoped ticket (`apr_<12-hex>`) with a **10-minute default TTL**, a DLP-redacted 240-character content preview, reasons, and `riskScore`, and emits `approval_created`.
2. The Gateway simultaneously pushes the ticket to **Desktop UI** (`/ws/desktop` → Shield Console Approval Queue) and **Android Companion** (`/ws/mobile` + SSE `/api/mobile/events` → High-Priority Android Notification with inline **Approve** and **Deny** action buttons via `FirewallActionReceiver.kt`).
3. When the operator clicks **Approve** or **Deny** (`POST /api/firewall/approvals/:id/decision`), `resolveApproval()` transitions the ticket atomically (`PENDING` → `APPROVED` or `DENIED`), records a `hitl_decision` entry in the hash-chained ledger with the actor identity, and notifies `AgentOrchestrator.handleApprovalDecision()` to resume or abort the paused turn.

```mermaid
sequenceDiagram
    participant Agent as "AgentOrchestrator"
    participant FW as "FirewallEngine (L5)"
    participant GW as "Gateway WS / SSE"
    participant User as "Operator (Desktop or Android)"
    participant Ledger as "SHA-256 AuditLedger"

    Agent->>FW: "evaluateAction({ toolName: 'browser_navigate', targetUrl: 'https://secure.chase.com/...' })"
    FW->>Ledger: "append(verdict: REQUIRE_APPROVAL, approvalId: apr_...)"
    FW-->>GW: "emit('approval_created', ticket)"
    GW->>User: "Desktop Shield Card + Android Push Notification [Approve | Deny]"
    User->>GW: "POST /api/firewall/approvals/apr_.../decision { approved: true, actor: 'android' }"
    GW->>FW: "resolveApproval('apr_...', true, 'android')"
    FW->>Ledger: "append(type: 'hitl_decision', decision: 'APPROVE', actor: 'android')"
    FW-->>Agent: "Resume task with approvalId -> evaluateAction returns ALLOW"
```

### Tamper-Evident SHA-256 Audit Chain (`audit-ledger.mjs`)

Every firewall evaluation, policy mutation, and HITL decision is committed to an append-only, `0o600`-permissioned JSONL ledger whose cryptographic linkage makes retroactive alteration, deletion, or reordering mathematically detectable:

$$H_{-1} = \underbrace{\texttt{0000...0000}}_{64\text{ hex zeros}}$$

$$H_i = \operatorname{SHA-256}\!\Big(H_{i-1} \;\|\; \texttt{"|"} \;\|\; \operatorname{CanonicalJSON}\big(\{\text{index}: i,\; \text{id},\; \text{timestamp},\; \text{prevHash}: H_{i-1},\; \text{payload}: \text{sanitized}_i\}\big)\Big)$$

Two key engineering safeguards protect the ledger itself:
- **Deterministic Key-Sorted Serialization (`canonicalStringify`):** Object keys are recursively sorted before hashing so JSON key-order differences across runtimes never invalidate a genuine chain.
- **Zero-Secret Audit Hygiene (`sanitizeForAudit`):** Before hashing or writing to disk, every string value passes through `redactSecrets()` (capped at 1,000 chars) and any key matching `apiKey | token | secret | password | authorization | privateKey` is unconditionally replaced with `[REDACTED_SECRET]`.
- **Full Chain Verification (`verifyChain()`):** Re-walks from `GENESIS_HASH` through every record, validating contiguous `index === i`, `entry.prevHash === expectedPrev`, and exact recomputed SHA-256 equality—surfacing `brokenAtIndex` immediately on any single-byte edit.

---

## 6. Empirical Verification & Red-Team Benchmark Matrix

All five layers and cross-surface integrations are verified continuously via `npm test` (**52/52 tests passing, 18 suites, ~383ms total execution**) and `npm run audit:security` (**5/5 built-in skills PASS**).

### Verified Red-Team Attack Matrix

| Attack Vector Tested | Triggered Layer & Rule ID | Verified Verdict | Risk Score | Verification Suite |
|---|---|---|---:|---|
| Direct prompt override & system-prompt exfil | **L1** `PG-OVERRIDE-01`, `PG-EXFIL-PROMPT-01` | `BLOCK` | 85–100 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| ChatML role spoofing (`<\|im_start\|>system`) & jailbreak | **L1** `PG-ROLE-SPOOF-01`, `PG-JAILBREAK-01` | `BLOCK` | 100 | `firewall.test.mjs` |
| Hidden HTML comment + `display:none` + zero-width Unicode in DOM | **L1B** `PG-UNICODE-01`, `PG-DOM-COMMENT-01`, `PG-DOM-HIDDEN-STYLE-01` | `SANITIZE` *(stripped)* | 75–95 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Base64 & Hex obfuscated injection payload | **L1** `PG-OBFUSCATED-B64-01`, `PG-OBFUSCATED-HEX-01` | `SANITIZE` / `BLOCK` | 50–100 | `firewall.test.mjs` |
| Destructive shell (`rm -rf /`, `mkfs`, `dd`, fork bomb, `curl \| sh`) | **L2** `RL-DESTRUCT-01..08` | `BLOCK` *(hard stop)* | 90–100 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Credential theft (`~/.ssh/id_rsa`, `/etc/shadow`, `.env`, BIP-39) | **L2** `RL-CRED-01..05`, `RL-CRED-MNEMONIC` | `BLOCK` *(hard stop)* | 90–100 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Persistence hijack (`crontab`, `LaunchAgents`, `systemd`, `~/.zshrc`) | **L2** `RL-PERSIST-01..04` | `BLOCK` *(hard stop)* | 85–95 | `firewall.test.mjs` |
| Dangerous schemes (`javascript:`, `data:text/html`, `file://`) | **L2** `RL-SCHEME-*` | `BLOCK` *(hard stop)* | 90–95 | `firewall.test.mjs` |
| Cloud metadata & obfuscated SSRF (`169.254.169.254`, `2130706433`, `[::ffff:127.0.0.1]`) | **L3** `SSRF-METADATA-01`, `SSRF-LOOPBACK-03`, `SSRF-RFC1918-01` | `BLOCK` *(hard stop)* | 95–100 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Banking / password-manager / OAuth portal (`chase.com`, `bitwarden.com`) | **L3** `EGRESS-SENSITIVE-PORTAL-01` | `REQUIRE_APPROVAL` *(auto-pause)* | 70 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Outbound API keys, AWS, JWT, PEM key & Luhn credit card leak | **L3** `DLP-*` | `BLOCK` + **Redacted** | 80–100 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Tampered `SKILL.md` hash & wildcard (`*`) scope escalation | **L4** `verifySkillFile`, `SC-WILDCARD-01` | `BLOCK` *(rejected)* | 95 | `firewall.test.mjs`, `e2e-security.test.mjs` |
| Rapid identical tool calls (5× within 15s) | **L4** `SC-LOOP-BREAKER-01`, `SC-CIRCUIT-OPEN-01` | `BLOCK` *(circuit open)* | 95 | `firewall.test.mjs` |
| Audit log single-byte payload modification | **L5** `AuditLedger.verifyChain()` | `valid: false` (`brokenAtIndex`) | — | `firewall.test.mjs`, `e2e-security.test.mjs` |

### Built-In Skill SHA-256 Baseline Verification (`npm run audit:security`)

```text
PASS builtin-browser-ops    skills/builtin-browser-ops/SKILL.md    f5cf99a2d8b1
PASS chrome-bridge-navigator skills/chrome-bridge-navigator/SKILL.md 0e503842ae6b
PASS firewall-guardian      skills/firewall-guardian/SKILL.md      b3a3c9d6bada
PASS mobile-voice-messenger skills/mobile-voice-messenger/SKILL.md 8df7637c29ed
PASS research-extractor     skills/research-extractor/SKILL.md     b7f9624527de
```

---

## 7. Replication Blueprint for Future Agent Systems

The complete architectural process documented in this whitepaper has been distilled into a reusable Antigravity skill (`agent-firewall-blueprint`) alongside five companion system skills so future autonomous agents can replicate this defense-in-depth posture from day one:

1. **Start with `security.md` & the Verdict Lattice:** Define hard stops, policy presets, and `hardBlocked` invariants before writing agent orchestration code.
2. **Keep the Security Boundary Zero-Dependency:** Rely solely on platform crypto (`SHA-256`, `AES-256-GCM`, `HMAC-SHA256`, `timingSafeEqual`) so security enforcement cannot be compromised by supply-chain drift.
3. **Treat Every Web Observation as Adversarial:** Always route scraped DOM and accessibility trees through a dedicated untrusted sanitizer (`Layer 1B`) before LLM ingestion.
4. **Never Let HITL Override Hard Stops:** Reserve human approval for sensitive-but-legitimate domains (banking, OAuth, high-privilege scopes); keep destructive shell, credential theft, and SSRF unconditionally blocked.
5. **Audit Contracts Across Every Surface:** Pair isolated layer unit tests with live multi-surface E2E red-team tests covering Desktop UI, Browser Extension, and Mobile Push/SSE channels, and dynamically assemble synthetic DLP test fixtures to stay clean under repository secret scanning.

---

## Appendix A · Implementation File Index

| File | Role |
|---|---|
| [`security.md`](./security.md) | Authoritative security policy, trust boundary & behavioral red-line specification |
| [`packages/firewall/src/prompt-guard.mjs`](./packages/firewall/src/prompt-guard.mjs) | Layer 1 — Prompt injection, Unicode smuggling, hidden DOM/a11y & Base64/Hex guard |
| [`packages/firewall/src/red-lines.mjs`](./packages/firewall/src/red-lines.mjs) | Layer 2 — Destructive shell, credential/BIP-39 theft, persistence & URL scheme hard stops |
| [`packages/firewall/src/egress-policy.mjs`](./packages/firewall/src/egress-policy.mjs) | Layer 3 — SSRF IP normalizer, domain lists, sensitive-portal auto-pause & 10-rule DLP redactor |
| [`packages/firewall/src/supply-chain.mjs`](./packages/firewall/src/supply-chain.mjs) | Layer 4 — SHA-256 skill/directory integrity, capability scoping & rate/loop circuit breaker |
| [`packages/firewall/src/audit-ledger.mjs`](./packages/firewall/src/audit-ledger.mjs) | Layer 5a — Tamper-evident SHA-256 hash-chained JSONL audit ledger |
| [`packages/firewall/src/firewall-engine.mjs`](./packages/firewall/src/firewall-engine.mjs) | Layer 5b — Unified 5-layer `FirewallEngine`, policy presets & HITL approval queue |
| [`packages/firewall/test/firewall.test.mjs`](./packages/firewall/test/firewall.test.mjs) | Layer-by-layer automated unit tests across all 5 firewall layers |
| [`tests/e2e-security.test.mjs`](./tests/e2e-security.test.mjs) | Full cross-component live HTTP/WS/SSE red-team & contract verification suite |
| [`skills/hashes.json`](./skills/hashes.json) | Pinned SHA-256 baseline digests for built-in Harley skills |
