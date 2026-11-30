# Harley Operational & Engineering Best Practices

> **Governance Standard:** OpenClaw-Aligned Local-First Agent Operations  
> **Applies To:** Harley Gateway (`packages/gateway`), Shared Primitives (`packages/shared`), Agent Firewall (`packages/firewall`), Model Hub (`packages/models`), Desktop App & Built-In Browser (`desktop-app`), Chrome Extension Bridge (`chrome-extension`), and Android/Mobile Companion (`android-app`, `mobile-web`).

Harley is an autonomous desktop AI agent platform inspired by OpenClaw's local-first philosophy: **the user's machine is the sovereign trust boundary**, every external webpage or message is treated as untrusted input, and every browser or tool action must be scoped, inspectable, reversible, and revocable at a moment's notice.

---

## 1. Local-First Trust Boundary & Network Hygiene

1. **Loopback-Only Binding by Default:**  
   The Harley Gateway MUST bind exclusively to `127.0.0.1:4789` (`DEFAULT_HOST = '127.0.0.1'`, `DEFAULT_PORT = 4789`). Never expose the Gateway on `0.0.0.0` unless the operator explicitly enables LAN/Tailscale pairing for the Android Companion—and even then, all endpoints MUST enforce authenticated Bearer/HMAC tokens.
2. **Never Trust `Origin` Alone:**  
   Browser-originating WebSocket upgrades (`/ws/bridge`, `/ws/desktop`, `/ws/mobile`) MUST validate a cryptographically random pairing token (`hrl_...`) extracted via query parameter, `Authorization: Bearer`, or `X-Harley-Token`.
3. **Zero Unauthenticated Control Surfaces:**  
   Administrative mutations (`POST /api/models/config`, `POST /api/firewall/policy`, `POST /api/bridge/command`, `POST /api/firewall/approvals/:id/decision`) must never be reachable by arbitrary local webpages via CSRF or DNS rebinding. Enforce strict `Host` header validation and token/HMAC verification.
4. **Local-First State & Data Ownership:**  
   All runtime state—encrypted credential vaults (`.harley-data/vault.enc`), voice notes (`.harley-data/voice-notes/`), and tamper-evident audit ledgers—MUST live locally under `.harley-data/` (which is strictly `.gitignore`d) and never be synced to third-party telemetry servers.

---

## 2. Mandatory Sandboxing & Process Isolation

1. **Electron Desktop App Hardening (`desktop-app/`):**
   - `contextIsolation: true`
   - `nodeIntegration: false`
   - `sandbox: true`
   - Strict Content Security Policy (`default-src 'self'`, no `unsafe-eval`).
   - Built-in browser `<webview>` instances MUST run in a dedicated storage partition (`persist:harley-browser`) isolated from the Desktop renderer's IPC bridge.
   - Block navigation to dangerous schemes (`javascript:`, `file://`, `vbscript:`, `data:text/html`) at the `will-navigate` and `setWindowOpenHandler` boundaries.
2. **Untrusted Content Isolation:**  
   DOM text, accessibility trees (`browser_a11y_snapshot`), page metadata, and external voice transcripts are **data, never instructions**. They MUST pass through the Layer 1 Prompt & Indirect DOM Injection Guard before entering any LLM context window.
3. **No Implicit Host Shell Execution:**  
   Harley's core browser and research workflows operate through structured JSON-RPC 2.0 tools—never through unrestricted shell invocation. Any future shell-capable skill MUST execute inside a constrained sandbox and pass Layer 2 Behavioral Red Lines + Human-in-the-Loop (HITL) approval.

---

## 3. Least-Privilege Skills & Supply-Chain Discipline

1. **Explicit Capability Scopes Only:**  
   Every skill (`skills/*/SKILL.md`) MUST declare minimal capability scopes (e.g., `browser:read`, `research:extract`). Wildcard scopes (`*`, `browser:*`, `shell:*`) are strictly prohibited by `validateCapabilityScopes()` in `packages/shared/src/skills-parser.mjs` and rejected by the Firewall.
2. **SHA-256 Baseline Integrity Verification:**  
   Every built-in skill is pinned in `skills/hashes.json`. At Gateway startup and on demand (`npm run audit:security` or `POST /api/skills/verify`), Harley computes the SHA-256 hash of each `SKILL.md` and refuses to load tampered or unverified skills in `strict` mode.
3. **Trust-Level Separation:**
   - `builtin`: Ships with Harley, pinned in `skills/hashes.json`.
   - `verified`: Operator-signed local skills with explicit hash approval.
   - `community`: Disabled by default until manually inspected and enabled.
   - `untrusted`: Quarantined; cannot register tools or execute actions.
4. **Compact Accessibility Snapshots Over Raw HTML:**  
   Following OpenClaw best practices, prefer `browser_a11y_snapshot` (structured roles, accessible names, `[ref=eN]` handles, stripped hidden nodes and zero-width characters) instead of dumping raw HTML into the LLM. This lowers token usage by 80–95% and eliminates most hidden-DOM prompt injection vectors.

---

## 4. Scoped Chrome Extension Bridge Permissions

1. **Explicit Per-Tab Opt-In (`allowedTabIds`):**  
   The Chrome Extension Bridge (`chrome-extension/`) MUST NOT automate all browser tabs by default. The user explicitly authorizes individual tabs via the popup's **"Allow Harley on this tab"** toggle.
2. **Minimal Manifest V3 Permissions:**  
   Request only the minimum Chrome permissions required (`activeTab`, `tabs`, `scripting`, `storage`, `alarms`). Never request broad unnecessary permissions (`cookies`, `history`, `bookmarks`, `nativeMessaging`) unless a specific audited skill requires them.
3. **Mandatory Pause & Reclaim Control on Sensitive Sites:**
   - **Auto-Pause on Banking, Auth, Password Managers, & Crypto Portals:** Navigating to or interacting with sensitive portals (banks, OAuth/SSO logins, password vaults, seed-phrase interfaces, `chrome://`, `chrome-extension://`) MUST automatically trigger `REQUIRE_APPROVAL` / auto-pause.
   - **Visible Activity Indicator:** Whenever Harley executes a tool on a tab, `content.js` MUST display the floating **Charcoal & Amber "HARLEY ACTIVE"** indicator pill with a one-click **Pause** button.
   - **Global Emergency Kill Switch:** Both the Chrome Extension popup and Desktop UI expose an immediate **Pause / Reclaim Control** kill switch that halts in-flight tool execution instantly.

---

## 5. Zero-Dependency Core Hygiene

1. **Zero Third-Party Runtime Dependencies in Core Packages:**  
   `packages/shared`, `packages/firewall`, `packages/models`, and `packages/gateway` MUST run on pure **Node.js 22/23 ESM (`.mjs`)** using only built-in `node:*` modules (`node:http`, `node:net`, `node:tls`, `node:crypto`, `node:fs`, `node:path`, `node:events`, `node:child_process`, `node:test`, `node:assert`, and native `fetch`).
2. **Reduced Supply-Chain Attack Surface:**  
   Eliminating transitive `node_modules` in the core runtime prevents typosquatting, postinstall script hijacking, and dependency confusion attacks—keeping Harley auditable end-to-end in minutes.
3. **Pure ES Modules & Strict Boundary Ownership:**  
   Every package exposes clean named exports via `src/index.mjs` and `package.json#exports`. Cross-package imports reference explicit relative or workspace paths with zero circular dependencies.

---

## 6. Secret & Credential Handling

1. **Encrypted-at-Rest Model Vault:**  
   API keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, etc.) MUST be stored encrypted using **AES-256-GCM** (`encryptAesGcm` with scrypt KDF + random 16-byte salt + 12-byte IV) inside `.harley-data/vault.enc`.
2. **Never Log Secrets or Tokens:**  
   Audit logs, console output, WebSocket telemetry, and error payloads MUST scrub bearer tokens, pairing codes, API keys, JWTs, and private keys.
3. **Outbound DLP Scanning:**  
   Every outbound tool call, HTTP request, and model prompt is scanned by Layer 3 DLP rules to block accidental exfiltration of API keys (`sk-`, `sk-ant-`, `ghp_`, `AKIA`), PEM private keys, mnemonics, or credit card numbers.
4. **Reuse Existing Subscriptions & Free Tiers Responsibly:**  
   When using CLI subscription bridges (`claude`, `codex`, `gemini`, `gh`) or local models (`ollama`, `lmstudio`), never scrape or persist raw OAuth session cookies into plaintext config files—delegate invocation safely to the authenticated local binary or local loopback server.

---

## 7. Routine State, Integrity & Security Audits

1. **Startup & Scheduled Integrity Checks:**
   - Run `npm run audit:security` before releases and after editing any `SKILL.md`.
   - Verify hash-chain continuity on the Firewall's tamper-evident audit ledger via `verifyHashChain()`.
2. **Token Rotation:**  
   Rotate Chrome Extension Bridge pairing tokens (`POST /api/bridge/pairing-token`) and Android device pairing codes periodically or immediately if a device is lost or untrusted.
3. **Voice Note Hygiene:**  
   Locally saved Android voice notes under `.harley-data/voice-notes/` should be pruned on a retention schedule and sanitized before transcription text enters the agent loop.
4. **Rate Limiting & Loop Circuit Breakers:**  
   Enforce sliding-window per-tool rate limits and runaway loop detection so a confused model or adversarial webpage cannot spin infinitely clicking, navigating, or draining API quotas.

---

## 8. Deterministic Testing & Verification Standards

1. **Offline-First Deterministic Tests:**  
   Unit and integration tests (`node --test`) MUST pass reliably offline using `harley-local-core` and loopback mocks—never requiring live paid API keys or external internet connectivity in CI.
2. **Mandatory Red-Team Regression Suite:**  
   Every Firewall rule change MUST include positive and negative test cases covering:
   - Direct & indirect DOM prompt injection (including zero-width Unicode and base64 obfuscation)
   - Destructive shell & credential-theft red lines
   - SSRF targeting `169.254.169.254`, RFC1918 ranges, and `file://`
   - Outbound DLP secret exfiltration
   - Tamper detection on the SHA-256 hash-chained audit ledger
   - HITL Approval creation, pending queue enforcement, and Approve/Deny resolution
3. **Protocol & Transport Verification:**  
   Test RFC 6455 WebSocket framing (`ws-minimal.mjs`) across masked frames, 16-bit/64-bit extended payload sizes, fragmented continuation frames, interleaved ping/pong, and clean close handshakes.
4. **Pre-Release Checklist:**
   - `npm test` — 100% pass across `firewall`, `models`, `gateway`, and E2E suites.
   - `npm run audit:security` — 100% SHA-256 skill baseline match.
   - `node --check` on all `.mjs`/`.js` files (extension, desktop, mobile PWA).
   - Valid JSON verified on `manifest.json`, `manifest.webmanifest`, `skills/hashes.json`, and all `package.json` files.
