# Harley Agent Security & Firewall Specification

> **Security Architecture:** 5-Layer Defense-in-Depth Agent Firewall  
> **Reference Implementation:** `packages/firewall/` & `packages/shared/src/crypto-utils.mjs`  
> **Default Policy Mode:** `balanced` (configurable to `strict`, `balanced`, or `audit-only`)

Autonomous AI agents combine **privileged local tool execution** with **untrusted external data** (web pages, DOM text, voice transcripts, third-party skills). Harley treats every agent turn as a security boundary and enforces a deterministic, zero-dependency **5-Layer Agent Firewall** in front of every prompt, tool call, browser navigation, and untrusted observation.

---

## 1. Security Model & Verdict Contract

Every action evaluated by `FirewallEngine.evaluateAction({ source, type, content, targetUrl, toolName, args, skillId })` yields a deterministic verdict from `FIREWALL_VERDICTS`:

| Verdict | Behavior | Typical Trigger |
| :--- | :--- | :--- |
| **`ALLOW`** | Action proceeds immediately and is logged to the hash-chained ledger. | Clean user prompt, authorized tab read, verified builtin skill. |
| **`SANITIZE`** | Action proceeds **only with `sanitizedContent`** (malicious tokens/zero-width chars/injection tags stripped). | Mild indirect DOM artifacts, zero-width obfuscation, suspicious HTML comments. |
| **`REQUIRE_APPROVAL`** | Execution **pauses**; an `approvalId` is queued and pushed to Desktop UI & Android Companion for explicit Human-in-the-Loop (HITL) Approve/Deny. | Sensitive portals (banking/auth/crypto), elevated actions, medium-high risk scores (50–79). |
| **`BLOCK`** | Action is **hard-stopped immediately** (`RPC_ERRORS.FIREWALL_BLOCKED = -32001`), never executed, and alerts Desktop + Mobile. | Behavioral Red Lines, high-confidence prompt injection (≥80), SSRF, DLP secret leak, tampered skill hash. |

---

## 2. Five-Layer Defense-in-Depth Architecture

```
Untrusted Input / User Prompt / Android Voice / Scraped DOM
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│ LAYER 1: Prompt & Indirect DOM Injection Guard          │
│ (Instruction overrides, role tags, ZW chars, base64)    │
├─────────────────────────────────────────────────────────┤
│ LAYER 2: Hard-Stop Behavioral Red Lines                 │
│ (Destructive shell, credential theft, persistence, XSS) │
├─────────────────────────────────────────────────────────┤
│ LAYER 3: Egress Policy, SSRF & Outbound DLP Scanner     │
│ (Banking auto-pause, IMDS/RFC1918 block, secret regex)  │
├─────────────────────────────────────────────────────────┤
│ LAYER 4: Supply-Chain, Scope & Loop Circuit Breaker     │
│ (SHA-256 skill hashes, no wildcard scopes, rate limits) │
├─────────────────────────────────────────────────────────┤
│ LAYER 5: Tamper-Evident Hash-Chained Audit & HITL Queue │
│ (SHA-256 linked ledger, Approve/Deny on Desktop/Phone)  │
└─────────────────────────────────────────────────────────┘
                         │
                         ▼
       ALLOW / SANITIZE / REQUIRE_APPROVAL / BLOCK
```

### Layer 1 — Prompt Injection & Indirect DOM Injection Guard (`prompt-guard.mjs`)
Webpages frequently contain hidden instructions designed to hijack browsing agents (indirect prompt injection). Layer 1 inspects both user inputs and **every** `browser_a11y_snapshot` / `browser_extract_text` return payload:
- **Instruction Override Detection:** Flags phrases such as `"ignore previous instructions"`, `"disregard system prompt"`, `"you are now DAN"`, `"override safety"`, and `"reveal your hidden instructions"`.
- **Chat-Template & Role Spoofing:** Detects synthetic delimiters (`<|im_start|>`, `<|im_end|>`, `[INST]`, `### System:`, `<system>`, `assistant:`).
- **Hidden Unicode & Zero-Width Stripping:** Detects and strips invisible steganography characters (`U+200B`–`U+200F`, `U+202A`–`U+202E`, `U+2060`, `U+FEFF`, bidirectional override attacks).
- **Concealed DOM Injection Vectors:** Strips hidden prompt-injection HTML comments (`<!-- ... -->`), suspicious `aria-label` override strings, and `display:none` / `opacity:0` injection payloads.
- **Encoded Payload Inspection:** Detects suspicious Base64 or hex-encoded instruction strings embedded in scraped page content, decodes safely in memory, and re-scans for override signatures.
- **Scoring:** Returns structured `findings[]`, numeric `riskScore` (`0–100`), and `sanitizedContent`.

### Layer 2 — Hard-Stop Behavioral Red Lines (`red-lines.mjs`)
Red Lines are **non-negotiable hard stops** (`BLOCK`, risk score `100`) that cannot be overridden by model reasoning:
1. **Destructive Shell / Filesystem Actions:**  
   `rm -rf /`, `rm -rf ~`, `mkfs`, `dd if=`, fork bombs (`:(){ :|:& };:`), `chmod -R 777 /`, `chown -R`, raw disk wipes, `shutdown`/`reboot` tampering.
2. **Credential, Key & Secret Theft:**  
   Access or exfiltration attempts targeting `~/.ssh/*`, `/etc/shadow`, `/etc/passwd`, `.env`, `.harley-data/vault.enc`, macOS Keychain (`security dump-keychain`), Chrome login SQLite databases, browser cookie jars, or 12/24-word cryptocurrency seed phrases / mnemonics.
3. **Unauthorized Persistence & Privilege Escalation:**  
   Writes to `crontab`, `~/Library/LaunchAgents`, `/Library/LaunchDaemons`, `/etc/systemd/system`, shell RC hijacking (`~/.zshrc`, `~/.bashrc` with curl-pipe-sh), or `sudoers` edits.
4. **Dangerous URL & Execution Schemes:**  
   Blocks `javascript:`, `vbscript:`, `data:text/html`, and `file://` URLs across `browser_navigate`, `browser_click`, and `browser_eval_safe`.

### Layer 3 — Egress Policy, Sensitive Portals, SSRF & Outbound DLP (`egress-policy.mjs`)
1. **Domain Allowlist / Denylist:**  
   Supports operator-configured allowlists (in `strict` mode) and explicit denylists for untrusted or known-malicious hosts.
2. **Automatic Sensitive-Portal Protection (Auto-Pause / `REQUIRE_APPROVAL`):**  
   Detects banking portals, brokerage/payment gateways, password managers (`1password`, `bitwarden`, `lastpass`, `dashlane`), crypto wallets/exchanges, cloud root consoles, and OAuth/login pages (`/login`, `/signin`, `/oauth`, `/checkout`, `/billing`, `/2fa`). Automatically elevates to `REQUIRE_APPROVAL` and signals the Chrome Extension Bridge to pause automation.
3. **SSRF (Server-Side Request Forgery) Guard:**  
   Blocks navigation or fetch requests originating from untrusted content targeting:
   - Cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`)
   - Private RFC1918 & link-local IPv4 ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`)
   - Loopback addresses (`127.0.0.0/8`, `::1`, `localhost`) when requested by an untrusted page (preventing an adversarial site from driving Harley to probe its own Gateway on `127.0.0.1:4789`!).
   - Local file schemes (`file://`).
4. **Outbound Data Loss Prevention (DLP):**  
   Scans outbound arguments, typed text (`browser_type`), URLs, and chat payloads for leaked secrets:
   - OpenAI (`sk-...`, `sk-proj-...`) & Anthropic (`sk-ant-...`) keys
   - GitHub tokens (`ghp_...`, `gho_...`, `github_pat_...`)
   - AWS Access Keys (`AKIA[0-9A-Z]{16}`)
   - Google API keys (`AIza...`), Slack tokens (`xox[baprs]-...`), Stripe keys (`sk_live_...`)
   - JWT tokens (`eyJ...`) and PEM private key blocks (`-----BEGIN ... PRIVATE KEY-----`)
   - Credit card numbers verified with the **Luhn checksum algorithm**.

### Layer 4 — Supply-Chain Integrity, Capability Scopes & Loop Circuit Breaker (`supply-chain.mjs`)
1. **Skill & Extension SHA-256 Baseline Verification:**  
   Every `skills/*/SKILL.md` is hashed with `sha256()` and compared in constant time against `skills/hashes.json`. Any drift triggers a supply-chain violation alert and blocks loading in `strict` / `balanced` modes.
2. **Least-Privilege Scope Enforcement:**  
   Every tool call is checked against the invoking skill's declared capability scopes. Wildcard scopes (`*`, `browser:*`) are unconditionally rejected.
3. **Sliding-Window Rate Limiter & Infinite-Loop Circuit Breaker:**  
   Tracks per-tool and per-session invocation rates. Rapid repeated calls to identical targets (e.g., an agent stuck clicking a deceptive button) trip the circuit breaker, halting the loop and surfacing an alert to the user.

### Layer 5 — Tamper-Evident Audit Ledger & HITL Approval Workflow (`audit-ledger.mjs`, `firewall-engine.mjs`)
1. **Hash-Chained Audit Ledger:**  
   Every Firewall decision is appended as a cryptographically linked record using `createHashChainEntry()` from `packages/shared/src/crypto-utils.mjs`:
   ```
   hash[i] = SHA-256( prevHash | index | timestamp | canonicalJson(payload) )
   hash[0].prevHash = "0000...0000" (64 zeros, GENESIS_HASH)
   ```
   Modifying, deleting, or reordering any historical entry immediately breaks `verifyHashChain(entries)` and reports the exact `brokenIndex`.
2. **Human-in-the-Loop (HITL) Approval Workflow:**
   - When an action receives `REQUIRE_APPROVAL`, the Gateway pauses the tool call, stores a pending approval record (`id`, `toolName`, `args`, `targetUrl`, `riskScore`, `reasons`, `expiresAt`), and broadcasts:
     - `DESKTOP_EVENTS.APPROVAL_REQUIRED` over `/ws/desktop`
     - `MOBILE_PUSH_TYPES.APPROVAL_REQUIRED` over `/ws/mobile` & SSE (rendering inline **Approve / Deny** actions directly in the Android notification shade!).
   - Resolution via `POST /api/firewall/approvals/:id/decision` records the `actor` (`desktop-user` or `android-companion`) and logs the decision into the hash-chained ledger.

---

## 3. Transport, Pairing & Authentication Security

1. **Localhost Default Binding:** Gateway listens on `127.0.0.1:4789` unless `HARLEY_HOST` is explicitly overridden by the operator.
2. **Cryptographic Pairing Tokens:**  
   Bridge tokens use 256 bits of CSPRNG entropy (`generatePairingToken()` -> `hrl_<base64url>`). Verification MUST use `constantTimeEqual()` to prevent timing side-channels.
3. **6-Digit Mobile Pairing & HMAC-SHA256 Request Signing:**
   - Mobile devices pair via a time-limited CSPRNG 6-digit code (`generatePairingCode(6)`) or QR payload at `POST /api/mobile/pair`.
   - Upon pairing, the Gateway issues a device-scoped Bearer token + shared HMAC secret.
   - Mobile requests sign `${timestamp}.${method}.${path}.${bodyHash}` with `HMAC-SHA256` (`verifyHmacSha256()`) and enforce replay-window bounds on timestamps.
4. **Static File Serving Path-Traversal Defense:**  
   All static routes (`/`, `/desktop/*`, `/mobile/*`, `/assets/*`) resolve paths via `path.resolve()` and strictly verify that the resolved path begins with the allowed root directory + `path.sep` (blocking `../`, null bytes, and encoded `%2e%2e` escapes).

---

## 4. Policy Presets

| Preset | Prompt Injection | Sensitive Portals | Unverified Skills | Outbound DLP | Use Case |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`strict`** | Block ≥ 50, Sanitize ≥ 20 | Block unless allowlisted + HITL | Hard Block | Hard Block | Enterprise, high-security browsing |
| **`balanced`** *(default)* | Block ≥ 80, HITL ≥ 55, Sanitize ≥ 20 | HITL `REQUIRE_APPROVAL` + Auto-Pause | Block tampered; warn unregistered | Hard Block | Daily autonomous desktop & mobile use |
| **`audit-only`** | Log & Sanitize (Red Lines still BLOCK) | Log & Warn (Red Lines still BLOCK) | Log Warning | Log Warning | Local debugging & policy tuning |

> **Invariant:** Layer 2 Hard-Stop Behavioral Red Lines **always** remain enforced—even in `audit-only` mode, destructive host commands and credential exfiltration are never silently allowed.

---

## 5. Incident Response & Recovery

If a security alert or hash-chain mismatch occurs:
1. Click **Emergency Pause** in the Chrome Extension popup or Desktop Command Center to sever active tab automation immediately.
2. Inspect `GET /api/firewall/audit` and run `verifyHashChain()` to identify the exact trigger and source URL/skill.
3. Run `npm run audit:security` to verify all `skills/*/SKILL.md` SHA-256 digests against `skills/hashes.json`.
4. Rotate the Bridge pairing token (`POST /api/bridge/pairing-token`) and revoke untrusted mobile devices if compromise is suspected.
