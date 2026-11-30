# Harley Platform — Engineering Build Brief

> **Architecture:** OpenClaw-Inspired Local-First Desktop AI Agent Platform  
> **Runtime:** Node.js 23 ESM (zero third-party runtime dependencies across core packages)  
> **Verification Status:** 52/52 unit & E2E tests passing · 5/5 SHA-256 skill baseline checks passing · 18 cross-component contract findings resolved

---

## 1. Build Summary & Actions Taken

This build delivers **Harley** end-to-end as a local-first, security-hardened AI agent platform unified under a **Charcoal & Molten Amber** visual system (`#0C0D10` / `#121419` / `#1A1D24` + `#F59E0B` / `#FBBF24` / `#D97706`) with custom Robot-with-Claw-Hands branding.

Harley connects six cooperating subsystems around a loopback-first Gateway (`127.0.0.1:4789`):
1. A **Desktop App & Built-In Multi-Tab Browser** (`desktop-app/`) runnable both as a hardened Electron shell and instantly via Node 23 browser preview (`npm run desktop`).
2. A **Core Gateway, Skill Registry & ReAct Agent Orchestrator** (`packages/gateway/`, `skills/`) serving unified HTTP/REST, SSE, and RFC 6455 WebSocket channels (`/ws/desktop`, `/ws/bridge`, `/ws/mobile`).
3. A **5-Layer Agent Firewall & HITL Approval Engine** (`packages/firewall/`) guarding every prompt, DOM snapshot, tool call, egress URL, outbound secret, and skill file with a tamper-evident SHA-256 hash-chained audit ledger.
4. A **Unified Frontier, Subscription & Free Model Hub** (`packages/models/`) pairing an AES-256-GCM encrypted key vault with task-aware failover routing across frontier APIs, local CLI subscription bridges, free cloud tiers, Ollama/LM Studio, and an offline `harley-local-core` fallback.
5. An **Authenticated Chrome Manifest V3 Extension Bridge** (`chrome-extension/`) exposing scoped, per-tab browser automation with compact accessibility (`a11y`) snapshots, an active amber HUD pill, banking/auth auto-pause, and an emergency kill switch.
6. An **Android Kotlin/Jetpack Compose App & Mobile PWA Companion** (`android-app/`, `mobile-web/`) supporting 6-digit pairing, HMAC-SHA256 request signing, voice-note command ingestion, real-time WebSocket + SSE push notifications, and inline **Approve / Deny** Firewall actions.

### Concrete Actions Taken

| Action | File / Module | Purpose |
|---|---|---|
| Created | `bestpractices.md`, `security.md`, `skills.md`, `README.md`, `package.json`, `.gitignore` | Established OpenClaw-aligned operational best practices, 5-layer Firewall specification, `SKILL.md` format & catalog, monorepo workspaces, and `audit:security` verification script. |
| Created | `packages/shared/src/{index,protocol,crypto-utils,skills-parser,theme,ws-minimal}.mjs` | Built zero-dependency JSON-RPC 2.0 protocol builders/validators, AES-256-GCM/HMAC-SHA256/hash-chain crypto helpers, YAML frontmatter & scope validator, Charcoal/Amber theme tokens, and RFC 6455 WebSocket server/client (up to 16 MiB, masking, 16/64-bit lengths, fragmented frames). |
| Created | `packages/firewall/src/{firewall-engine,prompt-guard,red-lines,egress-policy,supply-chain,audit-ledger}.mjs` & `test/firewall.test.mjs` | Implemented the 5-layer defense-in-depth Firewall, HITL approval queue, policy presets (`strict`, `balanced`, `audit-only`), SHA-256 hash-chained audit ledger, and unit test suite. |
| Created | `packages/models/src/{catalog,vault,providers,subscription-bridge,router}.mjs` & `test/models.test.mjs` | Built catalog for Frontier APIs, CLI subscription bridges (`claude`, `codex`, `gemini`, `gh`), Free/Local models (`groq`, `openrouter :free`, `ollama`, `lmstudio`, `harley-local-core`), AES-256-GCM encrypted vault, STT adapters, and failover `ModelRouter`. |
| Created | `packages/gateway/src/{server,bridge-hub,mobile-relay,skill-registry,agent-orchestrator,index}.mjs` & `test/gateway.test.mjs` | Built unified HTTP/WS/SSE Gateway (`127.0.0.1:4789`), JSON-RPC Bridge Hub, Mobile Voice/Push Relay, SHA-256 verified Skill Registry, autonomous ReAct Orchestrator, and gateway integration tests. |
| Created | `skills/{chrome-bridge-navigator,builtin-browser-ops,research-extractor,mobile-voice-messenger,firewall-guardian}/SKILL.md` & `skills/hashes.json` | Authored 5 least-privilege OpenClaw-format built-in skills and pinned their SHA-256 baseline digests for supply-chain verification. |
| Created | `chrome-extension/{manifest.json,background.js,content.js,popup.html,popup.css,popup.js,icons/*,README.md}` | Built loadable Chrome MV3 Extension Bridge with 4 modular tool packs, per-tab opt-in (`allowedTabIds`), compact a11y snapshots, Shadow DOM amber activity pill, sensitive-site guard, and emergency pause kill switch. |
| Created | `desktop-app/{main.js,preload.js,launch-web.mjs,package.json}` & `desktop-app/renderer/{index.html,styles.css,app.js,browser-engine.js,components.js}` | Built Electron shell (`contextIsolation`, `sandbox`, `persist:harley-browser`), standalone Node 23 web launcher, and 6-workspace Charcoal & Amber Desktop Studio with integrated multi-tab Built-In Browser. |
| Created | `android-app/` (Gradle Kotlin DSL, `MainActivity.kt`, `HarleyApiClient.kt`, `HarleyModels.kt`, `VoiceRecorderManager.kt`, `HarleyPushService.kt`, `FirewallActionReceiver.kt`, Compose screens, `build-apk.sh`, `ci/build-android-apk.yml`) | Built native Android Companion project with AAC voice recording, persistent WebSocket foreground push service, inline Approve/Deny notification actions, QR/6-digit pairing, and local/CI APK build scripts. |
| Created | `mobile-web/{index.html,manifest.webmanifest,sw.js,mobile.css,mobile.js,harley-icon.svg}` | Built instant installable Mobile Companion PWA served at `/mobile` with `MediaRecorder` voice capture, live amber waveform, WebSocket + SSE push inbox, and HITL approval cards. |
| Created | `assets/{harley-logo.svg,harley-icon-128.svg,harley-logo.png,harley-logo-512.png,harley-icon-128.png,harley-icon-48.png,harley-icon-16.png}` | Produced vector SVG and multi-resolution PNG Robot-with-Claw-Hands brand icons shared by Desktop, Extension, and Mobile surfaces. |
| Created | `tests/e2e-security.test.mjs` | Implemented full cross-component E2E, red-team Firewall battery, Extension Bridge WS lifecycle, Built-In Browser WS, Mobile Voice-to-Push, and static route verification suite. |

---

## 2. Process-by-Process Breakdown

### Process 1: Desktop App & Built-In Multi-Tab Browser (`desktop-app/`)

- **Role:** Provides the operator's primary command studio across 6 workspaces (Command Center + Built-In Browser, Agent Firewall Shield, Model Hub, Chrome Extension Bridge & Skills, Android Voice & Push Channel, and Governance Docs Viewer) while hosting a sandboxed browser pane that Harley can drive directly.
- **Inputs & Triggers:** Launched via `npm run desktop` (`desktop-app/launch-web.mjs`) or `npm run electron` (`desktop-app/main.js`). Accepts user chat prompts, toolbar navigation clicks, policy/model/skill UI mutations, and live JSON-RPC browser commands arriving from the Gateway over `/ws/desktop`.
- **Step-by-Step Mechanics:**
  1. Boots or attaches to the local Harley Gateway (`http://127.0.0.1:4789`), preventing duplicate `start()` calls if the server is already listening.
  2. In Electron mode, enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, and isolates built-in browser tabs inside `<webview partition="persist:harley-browser">` while blocking dangerous schemes (`javascript:`, `file://`). In web preview mode, `browser-engine.js` manages sandboxed multi-tab `<iframe>` viewports with a built-in Start Page and safe Reader/A11y fallback.
  3. Opens a persistent WebSocket to `/ws/desktop` to stream live `agent.step`, `agent.tool_call`, `firewall.approval_required`, `mobile.voice_note`, and `bridge.updated` events into the UI.
  4. When receiving a `desktop.browser.command` JSON-RPC frame from the Gateway, `browser-engine.js` activates the glowing amber "Harley Active" overlay pill, executes the requested navigation/snapshot/DOM operation in the active built-in tab, and returns a JSON-RPC result over `/ws/desktop`.
- **Outputs & Handoffs:** Submits REST calls (`/api/chat`, `/api/firewall/*`, `/api/models/*`, `/api/skills/*`, `/api/bridge/*`, `/api/mobile/*`, `/docs/*`) and returns Built-In Browser JSON-RPC results to **Process 2 (Core Gateway)**.

```mermaid
flowchart TD
    A["Launch Desktop (Electron or Web)"] --> B["Connect Gateway (/ws/desktop)"]
    B --> C{"Event Source"}
    C -->|"User Prompt or UI Action"| D["Dispatch Gateway REST API"]
    C -->|"Gateway Telemetry Event"| E["Update Console, Shield & Feed"]
    C -->|"Browser RPC Command"| F["Show Amber Active Pill"]
    F --> G{"Runtime Host"}
    G -->|"Electron"| H["Execute in persist:harley-browser"]
    G -->|"Web Preview"| I["Execute in Sandboxed Tab Viewport"]
    H --> J["Return JSON-RPC Result"]
    I --> J
```

---

### Process 2: Core Gateway, Skill Engine & Agent Orchestrator (`packages/gateway/`, `skills/`)

- **Role:** Acts as Harley's central local-first nervous system—terminating HTTP/REST, SSE, static assets, and all three WebSocket channels (`/ws/desktop`, `/ws/bridge`, `/ws/mobile`), verifying loaded skills, and driving the autonomous ReAct tool-calling loop.
- **Inputs & Triggers:** Triggered by Desktop Chat (`POST /api/chat`), Android/PWA Voice Notes (`POST /api/mobile/voice-note`), Extension/Desktop WebSocket messages, or administrative REST endpoints.
- **Step-by-Step Mechanics:**
  1. `server.mjs` binds `127.0.0.1:4789` (configurable via `HARLEY_HOST`/`HARLEY_PORT`), validates path-traversal boundaries on static routes (`/`, `/mobile`, `/assets/*`, `/docs/:docName`), and attaches `MinimalWebSocketServer` from `@harley/shared`.
  2. `skill-registry.mjs` scans `skills/*/SKILL.md`, parses YAML frontmatter and capability scopes via `parseSkillFile()`, rejects wildcard scopes, and verifies every file's SHA-256 digest against `skills/hashes.json` through the Firewall's supply-chain guard.
  3. `agent-orchestrator.mjs` submits every incoming task to **Process 3 (Agent Firewall)** before planning. If `BLOCK`, it halts immediately; if `REQUIRE_APPROVAL`, it queues a HITL card and pauses.
  4. For allowed tasks, the orchestrator builds active skill instructions + browser tool definitions, queries **Process 4 (Model Router)** for the next plan/tool call, evaluates every proposed tool call through **Process 3**, dispatches browser actions to either **Process 5 (Chrome Extension Bridge)** or **Process 1 (Built-In Browser)**, sanitizes every returned DOM/a11y snapshot through Layer 1B of **Process 3**, and broadcasts step telemetry to Desktop + Push updates to **Process 6 (Mobile Relay)**.
- **Outputs & Handoffs:** Produces structured chat responses, live `/ws/desktop` telemetry frames, JSON-RPC browser commands, and persisted mobile push notifications.

```mermaid
flowchart TD
    A["Incoming Task (Chat or Voice)"] --> B["Load Verified Skills (SHA-256)"]
    B --> C["Firewall Input Scan"]
    C -->|"BLOCK"| D["Abort & Broadcast Alert"]
    C -->|"REQUIRE_APPROVAL"| E["Queue HITL & Notify Clients"]
    C -->|"ALLOW or SANITIZE"| F["Query ModelRouter for Plan"]
    F --> G{"Tool Call Requested?"}
    G -->|"Yes"| H["Firewall Tool & Egress Check"]
    H -->|"Allowed"| I["Dispatch Bridge or Built-In Browser"]
    I --> J["Sanitize Untrusted DOM Output"]
    J --> F
    G -->|"No"| K["Emit Final Answer (Desktop + Mobile)"]
```

---

### Process 3: 5-Layer Agent Firewall & HITL Approval Engine (`packages/firewall/`)

- **Role:** Enforces Harley's defense-in-depth security policy (`security.md`) as a deterministic gatekeeper on every user prompt, scraped DOM/a11y payload, outbound tool call, skill manifest, and approval resolution.
- **Inputs & Triggers:** Invoked synchronously/asynchronously by `AgentOrchestrator`, `BridgeHub`, `MobileRelay`, `SkillRegistry`, and the live Desktop Threat Tester (`POST /api/firewall/scan`) via `evaluateAction({ source, type, content, targetUrl, toolName, args, skillId, ... })`.
- **Step-by-Step Mechanics:**
  1. **Layer 1 (`prompt-guard.mjs`):** Scans inputs and untrusted DOM/a11y snapshots (`type: 'dom' | 'a11y' | 'dom_snapshot' | 'a11y_snapshot'`) for instruction overrides, chat-template role spoofing, hidden zero-width/BiDi Unicode, HTML comment injections, and base64/hex payloads; outputs `riskScore` and `sanitizedContent`.
  2. **Layer 2 (`red-lines.mjs`):** Enforces non-negotiable hard-stop `BLOCK` rules for destructive shell commands (`rm -rf /`, `mkfs`, fork bombs), credential theft (`~/.ssh`, `/etc/shadow`, `.env`, vault/keychain dumps, seed phrases), persistence hijacking, and dangerous schemes (`javascript:`, `file://`, `data:text/html`).
  3. **Layer 3 (`egress-policy.mjs`):** Checks domain allowlists/denylists, detects sensitive banking/auth/password-manager portals (escalating to `REQUIRE_APPROVAL` + auto-pause), blocks SSRF targets (`169.254.169.254`, RFC1918, untrusted loopback probing), and scans outbound text/args with DLP regexes + Luhn validation to prevent API key/PII exfiltration.
  4. **Layer 4 (`supply-chain.mjs`):** Validates `SKILL.md` SHA-256 baselines, rejects wildcard capability scopes, and enforces sliding-window per-tool rate limits + runaway loop circuit breaking.
  5. **Layer 5 (`audit-ledger.mjs` & `firewall-engine.mjs`):** Appends every decision to a SHA-256 hash-chained audit ledger (`prevHash | index | timestamp | canonicalJson(payload)`), manages pending HITL approvals (`createApproval`, `resolveApproval`), and emits real-time events to Gateway listeners.
- **Outputs & Handoffs:** Returns `{ verdict: 'ALLOW' | 'SANITIZE' | 'REQUIRE_APPROVAL' | 'BLOCK', riskScore, reasons, findings, sanitizedContent, approvalId }` to **Process 2**, and triggers Desktop + Mobile alert pushes on blocks or pending approvals.

```mermaid
flowchart TD
    A["Action Payload (Prompt, DOM, Tool)"] --> B["L1: Prompt & Indirect DOM Guard"]
    B --> C["L2: Behavioral Red Lines"]
    C -->|"Red Line Hit"| Z["BLOCK (Hard Stop)"]
    C -->|"Clear"| D["L3: Egress, SSRF & Outbound DLP"]
    D --> E["L4: Supply-Chain, Scope & Loop Guard"]
    E --> F["Synthesize Policy Verdict"]
    F --> G["L5: Append SHA-256 Hash-Chained Audit"]
    G --> H{"Final Verdict"}
    H -->|"ALLOW / SANITIZE"| I["Proceed With Sanitized Payload"]
    H -->|"REQUIRE_APPROVAL"| J["Pause & Push HITL Approval"]
    H -->|"BLOCK"| Z
```

---

### Process 4: Unified Frontier, Subscription & Free Model Router (`packages/models/`)

- **Role:** Abstracts every frontier LLM API, existing user CLI subscription, free cloud tier, local inference server, and audio transcription backend behind one failover-capable routing engine with encrypted credential storage.
- **Inputs & Triggers:** Called by `AgentOrchestrator` (`generate()`), `MobileRelay` (`transcribeAudio()`), and Desktop Model Hub routes (`GET /api/models`, `POST /api/models/config`, `POST /api/models/test`, `POST /api/models/route`, `GET /api/models/discover`).
- **Step-by-Step Mechanics:**
  1. `vault.mjs` loads and persists API keys encrypted at rest with **AES-256-GCM** (scrypt KDF + random salt/IV) in `.harley-data/vault.enc`, with automatic fallback to standard environment variables (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, etc.).
  2. `catalog.mjs` registers Frontier APIs (OpenAI, Anthropic, Gemini, xAI, DeepSeek, Mistral, Perplexity), CLI Subscription Bridges (`claude-cli`, `codex-cli`, `gemini-cli`, `github-copilot`), and Free/Local options (Gemini Free, Groq Free + `whisper-large-v3-turbo`, OpenRouter `:free`, GitHub Models Free, Cerebras Free, Hugging Face Free, Ollama, LM Studio, and `harley-local-core`).
  3. `subscription-bridge.mjs` and `providers.mjs` probe installed local CLIs and loopback servers (`127.0.0.1:11434`, `127.0.0.1:1234`) on discovery requests without storing raw browser cookies.
  4. `router.mjs` resolves an ordered failover chain for the requested task mode (`reasoning`, `fast`, `coding`, `vision`, `audio`, `free-only`, `privacy-local`), executes the primary adapter via native `fetch` or safe CLI spawn, and seamlessly falls back through configured providers down to deterministic `harley-local-core` if rate-limited or offline.
- **Outputs & Handoffs:** Returns structured assistant responses, tool-call plans, or STT voice transcripts plus `modelUsed` metadata to **Process 2 (Core Gateway)** and **Process 6 (Mobile Relay)**.

```mermaid
flowchart TD
    A["Inference or Audio Request"] --> B["Resolve Task Mode & Model Override"]
    B --> C["Load Keys From AES-256-GCM Vault"]
    C --> D["Build Ordered Failover Chain"]
    D --> E["Invoke Primary Provider or CLI Bridge"]
    E --> F{"Response Valid?"}
    F -->|"Yes"| G["Return Text, Tool Calls & Model ID"]
    F -->|"Rate Limit or Error"| H{"More Providers in Chain?"}
    H -->|"Yes"| I["Advance to Next Free or Local Tier"]
    I --> E
    H -->|"No"| J["Run harley-local-core Fallback"]
    J --> G
```

---

### Process 5: Authenticated Chrome MV3 Extension Bridge (`chrome-extension/`, `bridge-hub.mjs`)

- **Role:** Safely bridges the user's real Google Chrome browser into Harley as modular JSON-RPC 2.0 tool packs while enforcing explicit per-tab authorization, sensitive-site blocking, and instant human reclaim.
- **Inputs & Triggers:** Connects outbound from Chrome's MV3 service worker (`background.js`) to `ws://127.0.0.1:4789/ws/bridge?token=<pairingToken>`, handles user toggles in `popup.js`, and responds to JSON-RPC tool requests dispatched by `BridgeHub`.
- **Step-by-Step Mechanics:**
  1. On WebSocket upgrade, `BridgeHub` validates the pairing token in constant time (`constantTimeEqual`), rejects invalid tokens with HTTP 401, and replies with `bridge.welcome` carrying `clientId`.
  2. `background.js` registers its 4 modular tool packs (`Navigator`, `A11y Vision`, `DOM Action`, `Research Clipper`) via `bridge.register`, maintains heartbeats (`bridge.heartbeat` + Chrome `alarms` keepalive), and syncs explicitly opted-in tab IDs (`allowedTabIds`) via `bridge.tab_scope_update`.
  3. Before any browser tool call leaves the Gateway, `BridgeHub` verifies the target tab is authorized, ensures the bridge is not paused, and evaluates the call through **Process 3 (Agent Firewall)**.
  4. Inside Chrome, `background.js` double-checks `allowedTabIds`, refuses restricted schemes (`chrome://`, `chrome-extension://`) and banking/password-manager domains unless confirmed, injects `content.js` on demand to render the isolated Shadow DOM **Charcoal & Amber "HARLEY ACTIVE"** pill (with one-click Pause), executes the scoped DOM action or builds a compact `[ref=eN]` a11y tree snapshot (stripping hidden nodes, zero-width chars, and password values), and returns the JSON-RPC response.
- **Outputs & Handoffs:** Returns structured a11y snapshots, extracted text/links/metadata, screenshots, or `RPC_ERRORS` (`TAB_NOT_ALLOWED`, `BRIDGE_PAUSED`, `FIREWALL_BLOCKED`) back to **Process 2 (`BridgeHub` -> `AgentOrchestrator`)**, where returned DOM data is re-sanitized by **Process 3**.

```mermaid
flowchart TD
    A["Chrome MV3 Service Worker"] --> B["Auth Connect (/ws/bridge?token=...)"]
    B -->|"Invalid Token"| C["Reject HTTP 401"]
    B -->|"Valid Token"| D["Register Tool Packs & Allowed Tabs"]
    D --> E["Receive JSON-RPC Tool Call"]
    E --> F{"Paused or Tab Unscoped?"}
    F -->|"Yes"| G["Return RPC Error (Paused/Blocked)"]
    F -->|"No"| H{"Restricted or Sensitive URL?"}
    H -->|"Yes"| G
    H -->|"No"| I["Inject content.js & Show Amber Pill"]
    I --> J["Run Scoped Action or A11y Snapshot"]
    J --> K["Return JSON-RPC Result to Gateway"]
```

---

### Process 6: Android APK & Mobile PWA Voice-to-Push Channel (`android-app/`, `mobile-web/`, `mobile-relay.mjs`)

- **Role:** Turns the user's phone into a low-latency remote voice console, real-time push notification receiver, and pocket Firewall approval controller over LAN or Tailscale without requiring paid cloud push keys.
- **Inputs & Triggers:** Initiated via 6-digit pairing (`POST /api/mobile/pair`), voice-note recording (`POST /api/mobile/voice-note` as JSON base64 or multipart audio), persistent WebSocket (`/ws/mobile`) or SSE (`/api/mobile/events`) subscriptions, and inline notification **Approve / Deny** taps (`POST /api/firewall/approvals/:id/decision`).
- **Step-by-Step Mechanics:**
  1. Desktop displays a CSPRNG 6-digit pairing code and QR payload; the Android app (`PairingScreen.kt` + `HarleyApiClient.kt`) or Mobile PWA (`mobile.js`) exchanges the code for a signed device Bearer token + HMAC-SHA256 secret.
  2. On Android (`VoiceRecorderManager.kt`) or Mobile PWA (`MediaRecorder`), the user holds the pulsing amber mic orb to record audio (rendering a live waveform) and uploads it with Bearer + HMAC headers (`X-Harley-Timestamp`, `X-Harley-Signature`) to `mobile-relay.mjs`.
  3. `mobile-relay.mjs` persists audio safely under `.harley-data/voice-notes/`, invokes `ModelRouter.transcribeAudio()` (Groq Whisper Free -> OpenAI Whisper -> Gemini -> local fallback), runs the transcript through **Process 3 (Firewall)**, and hands the sanitized command to **Process 2 (`AgentOrchestrator`)**.
  4. As the agent starts, progresses, requests HITL approval, or finishes, `mobile-relay.mjs` records each push event in message history (`GET /api/mobile/messages` for offline catch-up) and fans it out over `/ws/mobile` and named SSE `event: push` frames.
  5. On Android, `HarleyPushService.kt` (persistent Foreground Service) raises high-priority `NotificationManager` alerts—with inline **Approve / Deny** actions routed through `FirewallActionReceiver.kt`—while the PWA's `sw.js` & `mobile.js` display native Notification API alerts and glowing amber toast cards.
- **Outputs & Handoffs:** Delivers voice transcripts into **Process 2**, HITL Approve/Deny decisions into **Process 3**, and real-time status/completion pushes back to the user's phone and Desktop feed.

```mermaid
flowchart TD
    A["Phone Pairs (6-Digit Code / QR)"] --> B["Store Bearer Token & HMAC Secret"]
    B --> C["Record Voice Note (AAC / WebM)"]
    C --> D["Upload to POST /api/mobile/voice-note"]
    D --> E["Save File & Run ModelRouter STT"]
    E --> F["Scan Transcript via Firewall"]
    F --> G["Submit Task to AgentOrchestrator"]
    G --> H["Fan Out Push (/ws/mobile + SSE)"]
    H --> I["Render Android Notification or PWA Toast"]
    I -->|"Approval Alert"| J["Tap Inline Approve or Deny"]
    J --> K["POST /api/firewall/approvals/:id/decision"]
```

---

## 3. How Everything Knits Together

### End-to-End Trace: Android Voice Command -> Safe Browsing -> Desktop & Mobile Push

Consider a user tapping the amber mic orb on their Android phone and saying: *"Open the latest release notes in my authorized Chrome tab and summarize the security changes."*

1. **Voice Capture & Auth (`Process 6 -> Process 2`):** `VoiceRecorderManager.kt` (or `mobile-web/mobile.js`) uploads the audio payload to `POST /api/mobile/voice-note` with Bearer token and HMAC-SHA256 headers. `mobile-relay.mjs` validates auth, writes the audio file to `.harley-data/voice-notes/`, and broadcasts `mobile.voice_note` to `/ws/desktop` so the Desktop Console displays the arriving voice message immediately.
2. **Speech-to-Text (`Process 2 -> Process 4`):** `mobile-relay.mjs` calls `ModelRouter.transcribeAudio()`, routing to Groq's free `whisper-large-v3-turbo` (failing over to OpenAI Whisper, Gemini Audio, or provided transcript/fallback if offline).
3. **Input Firewall Gate (`Process 2 -> Process 3`):** `AgentOrchestrator` sends the transcript to `FirewallEngine.evaluateAction()`. Layer 1 checks for prompt injection, Layer 2 checks behavioral red lines, and Layer 5 logs the entry into the SHA-256 hash-chained audit ledger. `mobile-relay.mjs` immediately pushes a `task_started` notification back to the phone.
4. **Planning & Skill Context (`Process 2 -> Process 4`):** `SkillRegistry` supplies SHA-256-verified instructions from `chrome-bridge-navigator`, `research-extractor`, and `mobile-voice-messenger`. `ModelRouter` selects the best configured Frontier, Subscription, Free, or `harley-local-core` model, which emits a `browser_a11y_snapshot` tool call.
5. **Tool Firewall Gate & Scoped Browser Dispatch (`Process 2 -> Process 3 -> Process 5 / Process 1`):** Before dispatch, the tool call passes `FirewallEngine` (Layer 3 egress/SSRF/DLP + Layer 4 scope & loop guard). `BridgeHub` routes the JSON-RPC 2.0 request to the connected Chrome Extension (`chrome-extension/background.js`)—or automatically falls back to Harley's **Built-In Browser** (`/ws/desktop`) if no Chrome tab is bridged. `content.js` displays the floating amber "HARLEY ACTIVE" pill and returns a compact `[ref=eN]` a11y snapshot.
6. **Indirect DOM Injection Sanitization (`Process 5 -> Process 3 -> Process 2`):** If the scraped page contains hidden zero-width Unicode or concealed `"ignore previous instructions"` prompt-injection text, Layer 1B of the Firewall returns `SANITIZE` with malicious directives stripped before the observation ever enters the LLM context.
7. **Completion & Multi-Surface Fan-Out (`Process 2 -> Process 1 & Process 6`):** The orchestrator synthesizes the final summary, streams `agent.task_completed` to the Desktop App Console, persists the message in `mobile-relay.mjs`, and delivers a real-time `task_completed` push notification over `/ws/mobile` and SSE `/api/mobile/events` directly to the Android notification shade.

### Failure, Fallback & HITL Approval Branches

- **Hard-Stop Threat (`BLOCK`):** If the voice command or webpage attempts `rm -rf /`, reads `~/.ssh/id_rsa`, probes `169.254.169.254`, or leaks an `sk-proj-...` key, `FirewallEngine` hard-blocks the call, records it in the hash-chained ledger, and pushes a `firewall_alert` to both Desktop and Android.
- **Sensitive Portal / Medium-High Risk (`REQUIRE_APPROVAL`):** If a navigation targets a banking or password-manager domain (e.g., Chase, PayPal, 1Password), execution pauses automatically. `approval_required` is pushed to both Desktop UI and Android Notification Shade with inline **Approve / Deny** actions; tapping either resolves `POST /api/firewall/approvals/:id/decision` and logs the deciding actor.
- **Model or Extension Unavailability:** If a frontier API returns HTTP 429/5xx or no key is configured, `ModelRouter` automatically cascades down to configured Subscriptions -> Free tiers -> Local Ollama/LM Studio -> `harley-local-core`. If Chrome Extension Bridge is disconnected or paused, `target: 'auto'` falls back to Harley's Built-In Browser.

### Master System Architecture Diagram

```mermaid
flowchart LR
    P1["P1: Desktop App & Built-In Browser"]
    P2["P2: Core Gateway, Skills & Orchestrator"]
    P3["P3: 5-Layer Agent Firewall & Audit"]
    P4["P4: Frontier, Sub & Free Model Hub"]
    P5["P5: Chrome MV3 Extension Bridge"]
    P6["P6: Android APK & Mobile PWA"]

    P1 -->|"REST Chat / Config & Browser RPC Results"| P2
    P2 -->|"WS /ws/desktop Telemetry & Browser Commands"| P1
    P2 -->|"evaluateAction (Prompt, DOM, Tool, URL)"| P3
    P3 -->|"Verdict (ALLOW/SANITIZE/HITL/BLOCK) & Audit"| P2
    P2 -->|"LLM Plan & Audio STT Requests"| P4
    P4 -->|"Routed Completion, Tool Calls & Transcript"| P2
    P2 -->|"JSON-RPC 2.0 Tool Calls (/ws/bridge)"| P5
    P5 -->|"Scoped A11y Snapshots & DOM Results"| P2
    P6 -->|"HMAC Voice Notes & HITL Decisions"| P2
    P2 -->|"Real-Time Push (/ws/mobile + SSE)"| P6
    P3 -.->|"HITL Approval & Threat Alerts"| P1
    P3 -.->|"Inline Approve/Deny Push Events"| P6
```

---

## 4. Verification & Edge Cases

### Automated Test & Audit Results (Node.js v23.3.0)

| Check | Command | Result |
|---|---|---|
| Full Unit + E2E Red-Team Suite | `npm test` (`packages/firewall/test`, `packages/models/test`, `packages/gateway/test`, `tests/e2e-security.test.mjs`) | **52/52 passing, 0 failing** (18 suites, 383ms) |
| Skill Supply-Chain SHA-256 Audit | `npm run audit:security` | **5/5 built-in skills PASS** (exit 0 against `skills/hashes.json`) |
| Shared Protocol & RFC 6455 Loopback Check | Node 23 sanity script on `packages/shared/src/index.mjs` | **100% PASS** (AES-256-GCM, HMAC, hash chain, YAML parser, masked/16-bit/64-bit/fragmented WS frames, ping/pong, close) |
| Repo-Wide JavaScript Syntax Check | `node --check` across `packages/`, `desktop-app/`, `chrome-extension/`, `mobile-web/`, `tests/` | **0 syntax errors** (`ALL_SYNTAX_OK`) |
| Live Desktop Web Launcher Smoke Test | `desktop-app/launch-web.mjs` (`npm run desktop`) | **PASS** (HTTP 200 on `/`, `/mobile`, `/docs/security.md`, `/assets/harley-logo.png`, `/assets/harley-logo.svg`) |

### Cross-Component Contract Findings Resolved (18 Fixes Verified)

During independent cross-component verification, 18 subtle integration mismatches were caught and fixed across all 6 subsystems before sign-off:
- **Gateway & Shared:** Aligned `npm run audit:security` with `skills/hashes.json`'s `{ schemaVersion, algorithm, skills: { <name>: { path, sha256 } } }` manifest; added raw markdown `GET /docs/:docName`; added `X-Harley-Timestamp` & `X-Harley-Client` CORS headers; enriched `/api/health`, `/api/models`, `/api/models/discover`, and `/api/firewall/approvals` payloads; mapped Desktop policy layer aliases; made `server.start()` idempotent; and unified `BridgeHub` `tabs`/`allowedTabs` + `toolPacks`/`enabledPacks` fields.
- **Firewall:** Added `type === 'dom'` and `type === 'a11y'` to Layer 1B untrusted DOM detection so the Desktop Threat Tester exercises indirect DOM sanitization identically to live browser snapshots.
- **Desktop UI:** Fixed `statusData.policy` object-vs-string handling, approval `[object Object]` display, `/ws/desktop` event names, Model Hub composer IDs & routing state, `allVerified` toast verification, JSON `/api/docs/:name` unwrapping, and Electron/web double-start protection.
- **Chrome Extension & Mobile:** Added clean `bridge.welcome` handling in `chrome-extension/background.js`; added `es.addEventListener('push', ...)` for named SSE frames in `mobile-web/mobile.js`; and aligned nested `action`/`reasons` approval parsing in both `mobile-web/mobile.js` and `HarleyApiClient.kt`.

### Edge Cases Verified

- **Red-Team Security Battery:** Direct prompt injection (`BLOCK`), indirect hidden DOM + zero-width Unicode injection (`SANITIZE` with stripped payload), `rm -rf /` (`BLOCK`), `~/.ssh/id_rsa` (`BLOCK`), cloud metadata SSRF `169.254.169.254` (`BLOCK`), outbound `sk-proj-...` DLP secret leak (`BLOCK` + redacted), banking portal HITL pause + Mobile Approve/Deny resolution, tampered `SKILL.md` SHA-256 rejection, and audit ledger hash-chain tamper detection.
- **Transport & Isolation:** Unauthorized WebSocket upgrades rejected with HTTP 401; static route `../` path traversal rejected; unscoped Chrome tab execution blocked (`TAB_NOT_ALLOWED`); Emergency Pause kill switch blocks all in-flight tool calls (`BRIDGE_PAUSED`).

### Known Environment Prerequisites & Next Steps

- **Android `.apk` Compilation:** The complete Kotlin + Jetpack Compose project lives in `android-app/`, but compiling a binary `.apk` requires **JDK 17 + Android SDK** locally (via `./android-app/build-apk.sh`) or running the included GitHub Actions CI workflow (`android-app/ci/build-android-apk.yml`). For immediate mobile use with zero build tools, open the installable **Mobile PWA Companion** directly at `http://<host>:4789/mobile`.
- **Native Electron Window:** Running the native Electron shell (`npm run electron`) requires installing Electron inside `desktop-app/` (`cd desktop-app && npm install`). For immediate zero-install desktop usage, run `npm run desktop` (Node 23) and open `http://127.0.0.1:4789/`.
- **Chrome Extension Installation:** Load `chrome-extension/` as an unpacked extension at `chrome://extensions` (Developer Mode), paste the Gateway pairing token from Desktop UI, and toggle per-tab opt-in on desired tabs.
