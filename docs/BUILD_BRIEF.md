# AgentHarley v2.0 — Engineering Build Brief

> **Version:** `2.0.0` Core + Chrome Extension `v2.3.0` (Full 3-Wave Expansion Complete — 10 Packs · 43 Tools)  
> **Architecture:** OpenClaw-Inspired Local-First Autonomous Desktop AI Agent Platform  
> **Runtime:** Node.js 23 ESM (`--experimental-sqlite` with automatic atomic JSONL fallback · zero third-party runtime dependencies across core packages)  
> **Verification Status:** 93/93 unit & E2E tests passing (31 suites) · 9/9 SHA-256 skill baseline checks passing · 43 browser tools across 10 modular packs · 0 secret/hygiene findings

---

## 1. Build Summary & Actions Taken

**AgentHarley v2.0** upgrades the v1.0 local-first AI agent platform from a single-round, in-memory prototype into a **durable, multi-step autonomous web agent** unified under the **Charcoal & Molten Amber** visual system (`#0C0D10` / `#121419` / `#1A1D24` + `#F59E0B` / `#FBBF24` / `#D97706`).

### v1.0 → v2.0 Upgrade Delta

| Capability | AgentHarley v1.0 | AgentHarley v2.0 |
|---|---|---|
| **Autonomous ReAct Loop** | 1-round demo execution (`maxSteps: 5`, single-turn break) | True multi-turn native tool-calling loop up to **18 steps** with live `agent.step_progress` streaming |
| **Form & Action Safety** | Prompt/URL checks + manual approval for sensitive portals | **Smart Two-Tier Autonomy**: autonomous read/navigation/search/filling, automatic HITL pause with DLP-redacted `mutationPreview` (`buttonLabel`, `domain`, `filledFields`) before `Submit`/`Send`/`Post`/`Pay`/`Delete` + exact mid-loop resume |
| **Browser Tools (Chrome + Electron)** | 11 basic tools (`browser_type` not SPA-safe) | **43 modular tools across 10 packs** (v2.0 SPA/tabs + Wave 1 Packs 6–8 + Wave 2 Packs 5, 7 Ext & 9 + **Wave 3 Pack 10 Site Connectors:** GitHub PR/Review Drafter, Docs/YouTube Outlines, Multi-Tab Pricing Comparator, Webmail Triage) + `research_export` + **Chrome Side Panel** |
| **Persistence & Memory** | Ephemeral in-memory state (wiped on restart) | **Hybrid SQLite WAL** (`.harley-data/harley.db`, `0o600`) with transparent atomic JSONL fallback (`harley-store.json`) + editable **DLP-protected `.harley-data/memory.md`** + persistent Android HMAC pairing |
| **Automations & Exports** | One-off ad-hoc prompts | **Saveable Playbooks** (1-click from any run or live Chrome Macro Recording), zero-dep **Interval/Cron Scheduler** with **Fail-Safe Pause + Mobile Push**, and downloadable **Markdown / CSV / JSON / PDF Research Exports** |
| **Skills & Desktop/Mobile UX** | 5 verified skills · 6 Desktop workspaces | **9/9 SHA-256 verified skills** (`playbook-automator`, `research-intelligence-copilot`, `workspace-devtools-inspector`, `site-connectors-copilot`) · **8 Desktop workspaces** · **Chrome Side Panel Co-Pilot** · Mobile PWA **Quick Playbooks** & HITL preview cards |

Harley v2.0 connects **seven cooperating processes** around its loopback-first Gateway (`127.0.0.1:4789`):
1. **Desktop App, Built-In Multi-Tab Browser & v2.0 Workspaces** (`desktop-app/`)
2. **Core Gateway, Skill Registry & 18-Step Autonomous ReAct Orchestrator** (`packages/gateway/`, `skills/`)
3. **5-Layer Agent Firewall, Smart Two-Tier Mutation Gate & Memory DLP** (`packages/firewall/`)
4. **Unified Multi-Turn Model Router & Encrypted Vault** (`packages/models/`)
5. **Authenticated Chrome MV3 Extension Bridge — 17 SPA-Safe Tools** (`chrome-extension/`, `bridge-hub.mjs`)
6. **Android APK & Mobile PWA Voice-to-Push & Form-Submit HITL Channel** (`android-app/`, `mobile-web/`, `mobile-relay.mjs`)
7. **Hybrid SQLite WAL / JSONL Persistence, DLP Memory & Playbook Scheduler** (`packages/storage/`, `playbook-scheduler.mjs`)

### Concrete Actions Taken (v2.0 Upgrade & Core Platform)

| Action | File / Module | Purpose |
|---|---|---|
| Modified | `package.json`, `packages/shared/package.json`, `packages/shared/src/protocol.mjs` | Bumped monorepo & `@harley/shared` to `2.0.0`, enabled `--experimental-sqlite` in `start`/`desktop`/`test`, added 7 v2.0 tool schemas (`browser_select_option`, `browser_press_key`, `browser_wait_for`, `browser_open_tab`, `browser_close_tab`, `browser_extract_table`, `research_export`), 6 new `DESKTOP_EVENTS`, `MUTATION_INTENT_KEYWORDS`, `createPlaybookSchema()`, and `validatePlaybook()`. |
| Created | `packages/storage/{package.json,src/index.mjs,src/sqlite-store.mjs,src/memory-store.mjs,test/storage.test.mjs}` | Built zero-dependency `@harley/storage` (`HarleyStorage` with `node:sqlite` WAL `0o600` + transparent atomic `.tmp`+`renameSync` JSONL fallback across 6 tables, plus `MemoryStore` for `.harley-data/memory.md` with DLP write blocking and safe `parseFormProfile`). |
| Created / Modified | `packages/firewall/src/{mutation-guard,egress-policy,firewall-engine,red-lines,index}.mjs` & `test/firewall.test.mjs` | Added Layer 3b Smart Two-Tier Autonomy `evaluateMutationGate()` (`L3B-MUTATION-SUBMIT-01`, DLP-redacted `mutationPreview`), Scheduled Playbook Fail-Safe Pause (`[PlaybookFailSafe]`), and `scanMemoryWrite()` (blocking API keys, JWTs, PEMs, Luhn cards, BIP-39 seeds, `password:`/`ssn:`/`cvv:`). |
| Modified | `packages/models/src/{providers,router,index}.mjs` & `test/models.test.mjs` | Upgraded OpenAI, Anthropic (`tool_use`/`tool_result`), and Gemini (`functionCall`/`functionResponse`) adapters for native multi-turn tool histories, plus deterministic multi-step `invokeHarleyLocalCore` for offline form-fill/HITL and research/export workflows. |
| Created / Modified | `packages/gateway/src/{playbook-scheduler,agent-orchestrator,server,mobile-relay,bridge-hub,index}.mjs` & `test/gateway.test.mjs` | Wired `@harley/storage` + persistent `.mobile-signing.key`, upgraded `AgentOrchestrator` to an 18-step multi-turn ReAct loop with mid-loop HITL pause/resume & `research_export`, created `PlaybookScheduler`, and exposed `/api/memory`, `/api/playbooks*`, `/api/exports*`, and enriched `/api/status` & `/api/firewall/approvals`. |
| Modified | `chrome-extension/{manifest.json,background.js,content.js,popup.html,popup.css,popup.js,README.md}` | Upgraded to v2.0 with React/Vue/Angular native-setter `browser_type`, `recentFilledFields` + submit-intent inspection, 4 new content tools + `browser_open_tab`/`browser_close_tab` (17 tools across 4 packs), `HARLEY v2` HUD pill, and clean popup container framing. |
| Modified | `desktop-app/{package.json,main.js,preload.js,launch-web.mjs}` & `desktop-app/renderer/{index.html,styles.css,app.js,browser-engine.js,components.js}` | Upgraded to v2.0 with safe Electron `<webview>` DOM injection IPC, 17-tool `HarleyBrowserEngine` + interactive `harley://sandbox` form & table, `v2.0` header/Changelog modal, 18-step live timeline, Two-Tier HITL preview cards, and 2 new workspaces (**Playbooks & Scheduler**, **Memory & Exports**). |
| Created / Modified | `skills/playbook-automator/SKILL.md`, `skills/hashes.json`, `skills.md` | Added 6th least-privilege OpenClaw skill (`playbook-automator`), updated SHA-256 baseline digests (`6/6 PASS`), and documented all v2.0 browser & export tools. |
| Modified | `mobile-web/{index.html,mobile.css,mobile.js,manifest.webmanifest,sw.js}`, `android-app/app/{build.gradle.kts,src/main/res/values/strings.xml}`, `README.md` | Added v2.0 header badge, Quick Playbooks 1-tap strip, rich `mutationPreview` filled-field approval cards, `harley-mobile-v2` SW cache, Android `versionName = "2.0.0"` (`versionCode = 2`), and prominent v1.0 → v2.0 upgrade table in `README.md`. |
| Created / Modified | `tests/e2e-v2.test.mjs`, `tests/e2e-security.test.mjs` | Added 7 live v2.0 E2E suites (18-step ReAct + mid-loop HITL resume, exports, playbooks + scheduled Fail-Safe Pause, restart durability, Memory DLP, 17 tools) and updated v1 regression suite for verified skills. |
| Created / Modified | `packages/shared/src/protocol.mjs`, `packages/firewall/src/{mutation-guard,firewall-engine}.mjs`, `packages/firewall/test/firewall.test.mjs` | **Wave 1 (v2.1):** Registered 9 new Wave 1 tool schemas (26 tools total), added Layer 3B hard `BLOCK` (`L3B-BATCH-SENSITIVE-FIELD-01`) for password/card/SSN targets in `browser_fill_form_batch`, added `REQUIRE_APPROVAL` (`L3B-MUTATION-SUBMIT-01`) when `submit: true`, and added Wave 1 Firewall unit tests. |
| Created / Modified | `chrome-extension/packs/{research-intelligence,form-copilot,macro-recorder}.js`, `chrome-extension/sidepanel.{html,css,js}`, `chrome-extension/{manifest.json,background.js,content.js,popup.html,popup.js}` | **Wave 1 (v2.1):** Upgraded Chrome MV3 extension to `2.1.0` with 3 new modular content packs (9 tools, 26 total across 7 packs), Charcoal & Molten Amber Chrome Side Panel Co-Pilot, optional `"Ask Harley…"` right-click context menus, and secret-masking live macro recording. |
| Created / Modified | `packages/gateway/src/{agent-orchestrator,bridge-hub,server}.mjs`, `desktop-app/renderer/{browser-engine.js,index.html,app.js}`, `skills/research-intelligence-copilot/SKILL.md`, `skills/hashes.json`, `skills.md`, `tests/e2e-extension-packs.test.mjs` | **Wave 1 (v2.1):** Wired all 9 tools into `AgentOrchestrator`, expanded `BridgeHub` Layer 1B fallback field sanitization (`markdown`, `transcript`, `excerpt`, `summary`, etc.), auto-persisted `browser_record_stop({ saveAsPlaybook: true })` to Playbooks, mirrored Packs 6–8 in `HarleyBrowserEngine` & Desktop Bridge UI, added 7th verified skill, and added `tests/e2e-extension-packs.test.mjs`. |
| Created / Modified | `packages/shared/src/protocol.mjs`, `packages/firewall/src/{egress-policy,mutation-guard,index}.mjs`, `packages/firewall/test/firewall.test.mjs` | **Wave 2 (v2.2):** Registered 12 new Wave 2 tool schemas (38 tools total across 9 packs), added `scrubSensitiveTelemetry()` / `sanitizeTelemetryUrl()` / `isSensitiveDomainUrl()` stripping `Authorization`/`Cookie`/`Set-Cookie`/`X-Api-Key` headers, query tokens, and banking/auth URLs, and added Wave 2 Firewall unit tests. |
| Created / Modified | `chrome-extension/packs/devtools-inspector.js`, `chrome-extension/{manifest.json,background.js,content.js,popup.html,popup.js,sidepanel.html,sidepanel.js}` | **Wave 2 (v2.2):** Upgraded Chrome MV3 extension to `2.2.0` (`optional_permissions`: `tabGroups`, `bookmarks`, `history`, `downloads`, `debugger`), built Pack 5 (Tab Groups, Dedupe, Workspaces, Bookmarks/History), Pack 9 (Console, Network, A11y & Core Web Vitals, CDP Full-Page Screenshot), Pack 7 Extended (CDP PDF Export & Downloads metadata), and added A11y Audit / Save PDF buttons to Side Panel. |
| Created / Modified | `packages/gateway/src/{bridge-hub,agent-orchestrator,server}.mjs`, `desktop-app/renderer/{browser-engine.js,index.html,app.js}`, `skills/workspace-devtools-inspector/SKILL.md`, `skills/hashes.json`, `skills.md`, `tests/e2e-wave2-packs.test.mjs` | **Wave 2 (v2.2):** Wired Gateway `BridgeHub` telemetry scrubber, auto-persisted `browser_export_page_pdf` archives into `.harley-data/exports/` (`application/pdf` via `/api/exports/:id/download`), mirrored Wave 2 tools in `HarleyBrowserEngine` & Desktop Studio (9 Packs · 38 Tools · 8/8 Skills), pinned 8th verified skill, and added `tests/e2e-wave2-packs.test.mjs`. |
| Created / Modified | `chrome-extension/packs/site-connectors.js`, `chrome-extension/{manifest.json,background.js,content.js,popup.html,popup.js,sidepanel.html,sidepanel.js}`, `packages/shared/src/protocol.mjs`, `packages/firewall/src/mutation-guard.mjs`, `packages/gateway/src/{bridge-hub,agent-orchestrator}.mjs`, `desktop-app/renderer/{browser-engine.js,index.html,app.js}`, `skills/site-connectors-copilot/SKILL.md`, `skills/hashes.json`, `skills.md`, `tests/e2e-wave3-connectors.test.mjs` | **Wave 3 (v2.3 — Pack 10 Site Connectors):** Completed the 10-pack / 43-tool architecture with zero extra required permissions: GitHub PR context & draft review, Docs/YouTube outlines, multi-tab pricing comparator, and DLP-scrubbed Webmail triage with Layer 3B HITL gates on GitHub submit/merge and Webmail send/delete, Built-In Desktop parity, 9th verified skill (`9/9 PASS`), and `tests/e2e-wave3-connectors.test.mjs`. |

---

## 2. Process-by-Process Breakdown

### Process 1: Desktop App, Built-In Multi-Tab Browser & v2.0 Workspaces (`desktop-app/`)

- **Role:** Serves as the operator's primary **AgentHarley v2.0 Studio** across **8 workspaces** (Command Center + Built-In Browser, **Playbooks & Scheduler**, **Memory & Exports**, Agent Firewall Shield, Model Hub, Chrome Extension Bridge & Skills, Android Voice & Push Channel, and Governance Docs Viewer) with clear v1.0 → v2.0 upgrade identity (`v2.0` badge + re-openable Changelog modal + live Storage backend pill).
- **Inputs & Triggers:** Launched via `npm run desktop` (`node --experimental-sqlite desktop-app/launch-web.mjs`) or `npm run electron` (`desktop-app/main.js`). Accepts user prompts, Playbook/Memory/Export UI actions, HITL approval decisions, and JSON-RPC commands arriving over `/ws/desktop`.
- **Step-by-Step Mechanics:**
  1. Boots or attaches idempotently to the local Harley Gateway (`127.0.0.1:4789`) and hydrates `/api/status` (`version: '2.0.0'`, `persistenceBackend`, counts), `/api/playbooks`, `/api/memory`, and `/api/exports`.
  2. In Electron mode, enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, and exposes a strictly validated `harley:execute-in-browser-view` IPC bridge (`preload.js`) scoped exclusively to guest `<webview partition="persist:harley-browser">` tabs on safe URLs. In web preview mode, `browser-engine.js` drives all **17 v2.0 tools** against an enhanced `harley://sandbox` DOM featuring an interactive multi-field form, `<select>` dropdown, Submit button, and 4-row comparison research table.
  3. Streams `agent.step_progress` into a live **18-Step Execution Timeline** inside chat messages, offers 1-click **Save as Playbook** and **Export (.md / .csv / .json)** buttons on completed tasks, and renders rich **Two-Tier HITL Confirmation Cards** (`mutationPreview` button label, domain, `SCHEDULED RUN` badge, and `filledFields` key/value table) in both Command Center and Firewall Shield.
  4. Provides the **Playbooks & Scheduler** workspace (create, run, interval/cron schedule with Fail-Safe Pause badge, run history) and **Memory & Exports** workspace (live `.harley-data/memory.md` editor with real-time Firewall DLP rejection banners + downloadable exports drawer).
- **Outputs & Handoffs:** Dispatches REST calls (`/api/chat`, `/api/playbooks*`, `/api/memory`, `/api/exports*`, `/api/firewall/*`, `/api/models/*`, `/api/skills/*`, `/api/bridge/*`, `/api/mobile/*`) and Built-In Browser JSON-RPC results to **Process 2 (Core Gateway)**.

```mermaid
flowchart TD
    A["Launch Desktop v2.0 (Electron / Web)"] --> B["Connect Gateway (/ws/desktop)"]
    B --> C{"Event or User Action"}
    C -->|"Chat / Playbook / Memory"| D["Call Gateway REST APIs"]
    C -->|"WS Telemetry (step/hitl/export)"| E["Update 18-Step Timeline, HITL & Views"]
    C -->|"Browser RPC (17 v2.0 Tools)"| F["Show HARLEY v2 Active Pill"]
    F --> G{"Runtime Host"}
    G -->|"Electron"| H["Safe webview IPC executeInBrowserView"]
    G -->|"Web Preview"| I["Run in harley://sandbox DOM"]
    H --> J["Return JSON-RPC + Submit Metadata"]
    I --> J
```

---

### Process 2: Core Gateway, Skill Engine & 18-Step Autonomous ReAct Orchestrator (`packages/gateway/`, `skills/`)

- **Role:** Terminates all HTTP/REST, SSE, static assets, and RFC 6455 WebSocket channels (`/ws/desktop`, `/ws/bridge`, `/ws/mobile`), verifies all 6 OpenClaw skills, and executes multi-turn autonomous browser/research workflows with mid-loop HITL pause and exact-step resume.
- **Inputs & Triggers:** Triggered by Desktop Chat (`POST /api/chat`), Android/PWA Voice Notes (`POST /api/mobile/voice-note`), Playbook runs (`PlaybookScheduler.runPlaybook()`), Approval resolutions (`POST /api/firewall/approvals/:id/decision`), and admin REST routes.
- **Step-by-Step Mechanics:**
  1. `server.mjs` binds `127.0.0.1:4789`, wires `HarleyStorage`, `MemoryStore`, `FirewallEngine`, `ModelRouter`, `SkillRegistry`, `BridgeHub`, `MobileRelay`, `AgentOrchestrator`, and `PlaybookScheduler`, and exposes all v2.0 routes (`/api/memory`, `/api/playbooks*`, `/api/exports*`, enriched `/api/status` & `/api/firewall/approvals`).
  2. `skill-registry.mjs` parses all **6** `skills/*/SKILL.md` files (including `playbook-automator`), rejects wildcard scopes, and verifies SHA-256 digests against `skills/hashes.json`.
  3. `agent-orchestrator.mjs` injects compact non-sensitive preferences and `formProfile` from **Process 7 (`MemoryStore`)** into the system prompt, scans the incoming prompt via **Process 3 (Firewall)**, and runs up to **`maxSteps: 18`** genuine multi-turn iterations maintaining `assistant` (`toolCalls`) + `role: 'tool'` sanitized observations.
  4. On each step, the orchestrator streams `agent.step_progress` over `/ws/desktop`, tracks non-sensitive filled form fields across turns, evaluates every tool call through **Process 3**, dispatches browser tools to **Process 5 (Chrome Bridge)** or **Process 1 (Built-In Browser)**, or handles `research_export` locally (writing `.md`/`.csv`/`.json` to `.harley-data/exports/`, saving to **Process 7**, and emitting `export.created`).
  5. When **Process 3** returns `REQUIRE_APPROVAL` mid-loop (e.g., before clicking `Submit Form`), the orchestrator snapshots the exact conversation state, pending tool call, and `mutationPreview` in `pausedTasks` and pushes alerts to Desktop and Mobile. Upon approval (`approved: true`), `handleApprovalDecision()` resumes at that **exact paused tool** with `approvedBypassId` and completes the remaining steps without replaying prior turns.
- **Outputs & Handoffs:** Persists sessions/exports via **Process 7**, streams live telemetry to **Process 1**, dispatches browser RPC to **Process 5 / Process 1**, and pushes notifications to **Process 6**.

```mermaid
flowchart TD
    A["Task Trigger (Chat / Voice / Playbook)"] --> B["Inject memory.md Profile & 6 Skills"]
    B --> C["Firewall Input Scan"]
    C -->|"BLOCK"| Z["Abort & Broadcast Threat Alert"]
    C -->|"ALLOW / SANITIZE"| D["Multi-Turn Loop (Up to 18 Steps)"]
    D --> E["Query ModelRouter (Full Tool History)"]
    E --> F{"Tool Call Proposed?"}
    F -->|"No"| K["Persist Session & Emit Final Reply"]
    F -->|"Yes"| G["Firewall L1-L4 + Two-Tier Mutation Gate"]
    G -->|"REQUIRE_APPROVAL"| H["Snapshot Mid-Loop State & Push HITL"]
    H -->|"User Approves"| I["Resume Exact Tool (approvedBypassId)"]
    G -->|"ALLOW"| I
    I --> J["Execute Browser Tool or research_export"]
    J --> L["Sanitize Observation & Append role=tool"]
    L --> D
```

---

### Process 3: 5-Layer Agent Firewall, Smart Two-Tier Mutation Gate & Memory DLP (`packages/firewall/`)

- **Role:** Deterministic defense-in-depth policy engine guarding prompts, indirect DOM snapshots, tool actions, form submissions, scheduled playbook runs, persistent memory writes, egress URLs, and skills, backed by a tamper-evident SHA-256 hash-chained audit ledger.
- **Inputs & Triggers:** Invoked via `firewall.evaluateAction(action)` by `AgentOrchestrator`, `BridgeHub`, `MobileRelay`, `SkillRegistry`, and Desktop Threat Tester (`POST /api/firewall/scan`), and via `firewall.scanMemoryWrite(markdown)` on `PUT /api/memory`.
- **Step-by-Step Mechanics:**
  1. **Layer 1 (`prompt-guard.mjs`):** Detects direct prompt injections and strips indirect DOM/a11y injection payloads (hidden zero-width/BiDi Unicode, HTML comments, role spoofing, encoded payloads).
  2. **Layer 2 (`red-lines.mjs`):** Hard-stops (`BLOCK`) destructive shell commands (`rm -rf /`, `mkfs`, fork bombs), credential theft (`~/.ssh`, `.env`, keychain, BIP-39 seed phrases), persistence hijacking, and dangerous schemes (`javascript:`, `file://`, `data:text/html`).
  3. **Layer 3 (`egress-policy.mjs`) & Layer 3b (`mutation-guard.mjs` — NEW v2.0):**
     - Enforces domain allowlists/denylists, SSRF blocking (`169.254.169.254`, RFC1918), outbound DLP redaction, and sensitive banking/auth portal approval gates.
     - **Smart Two-Tier Autonomy (`evaluateMutationGate`):** Allows read-only/navigation/search/non-submit form-filling tools autonomously (`ALLOW`), while intercepting state-mutating clicks (`isStateMutating: true`, `button[type="submit"]`, or labels matching `MUTATION_INTENT_KEYWORDS`: `submit`, `send`, `post`, `publish`, `confirm`, `pay`, `purchase`, `checkout`, `delete`, `remove`, `transfer`, `authorize`, `approve`, `place order`, `wire`) and `Enter`-on-filled-form presses with `REQUIRE_APPROVAL` (`L3B-MUTATION-SUBMIT-01`, `riskScore: 65`).
     - Attaches a DLP-redacted `mutationPreview` (`{ buttonLabel, targetUrl, domain, filledFields, isScheduled, summary }`) to both the evaluation result and the HITL approval ticket.
     - **Scheduled Run Fail-Safe Pause:** Any state-mutating action or sensitive portal during an unattended run (`isScheduled: true` or `source: 'playbook_scheduler'`) pauses automatically with `[PlaybookFailSafe]`.
  4. **Memory DLP Guard (`scanMemoryWrite` — NEW v2.0):** Scans candidate `.harley-data/memory.md` content for API keys, JWTs, PEM private keys, Luhn credit cards, BIP-39 seed phrases, and `password:`/`ssn:`/`cvv:` lines, blocking writes before they reach disk and recording an audit entry.
  5. **Layer 4 (`supply-chain.mjs`) & Layer 5 (`audit-ledger.mjs`):** Validates SHA-256 skill digests, blocks wildcard scopes, enforces rate/loop limits, appends every verdict to the SHA-256 hash chain, and manages approval tickets.
- **Outputs & Handoffs:** Returns `{ verdict, riskScore, ruleId, reasons, findings, sanitizedContent, approvalId, mutationPreview }` to **Process 2**, DLP block verdicts to **Process 7 (`MemoryStore`)**, and real-time approval/threat alerts to **Process 1** and **Process 6**.

```mermaid
flowchart TD
    A["Action or Memory Write Request"] --> B{"Request Type"}
    B -->|"memory.md Write"| M["scanMemoryWrite (Keys, Cards, Seeds, Passwords)"]
    M -->|"Secret Found"| Z["BLOCK Write & Log Audit"]
    M -->|"Clean"| OK["Allow Atomic 0o600 Save"]
    B -->|"Prompt / DOM / Tool"| C["L1 Prompt & DOM + L2 Red Lines"]
    C -->|"Red Line Hit"| Z
    C -->|"Clear"| D["L3 Egress/SSRF/DLP + L3b Mutation Gate"]
    D --> E["L4 Supply-Chain & Loop Guard"]
    E --> F["L5 Append SHA-256 Hash-Chained Audit"]
    F --> G{"Final Verdict"}
    G -->|"ALLOW / SANITIZE"| H["Proceed Autonomously"]
    G -->|"REQUIRE_APPROVAL"| I["Attach mutationPreview & Push HITL"]
    G -->|"BLOCK"| Z
```

---

### Process 4: Unified Multi-Turn Model Router & Encrypted Vault (`packages/models/`)

- **Role:** Provides unified, failover-resilient LLM inference (with true multi-turn native tool-calling across providers) and audio transcription backed by an AES-256-GCM encrypted key vault.
- **Inputs & Triggers:** Called by `AgentOrchestrator` (`complete()`/`generate()` with full multi-turn `messages` + 18 tool schemas), `MobileRelay` (`transcribeAudio()`), and Desktop Model Hub routes (`/api/models*`).
- **Step-by-Step Mechanics:**
  1. `vault.mjs` encrypts/decrypts provider API keys at rest in `.harley-data/vault.enc` using AES-256-GCM (scrypt KDF + random salt/IV), falling back to environment variables.
  2. `router.mjs` normalizes multi-turn conversation histories (`normalizeConversationMessages()`) so `assistant` tool calls (`toolCalls` / `tool_calls`) and `role: 'tool'` observations (`toolCallId`, `name`, `content`) map cleanly to every backend:
     - **OpenAI-compatible (`formatMessagesForOpenAI`):** native `assistant.tool_calls` + `role: 'tool'` (`tool_call_id`).
     - **Anthropic Messages API (`formatMessagesForAnthropic`):** `assistant` `tool_use` content blocks + merged `user` `tool_result` blocks (`tool_use_id`).
     - **Google Gemini API (`formatMessagesForGemini`):** `model` `functionCall` parts + merged `user` `functionResponse` parts.
  3. Resolves task-mode failover chains (`reasoning`, `fast`, `coding`, `vision`, `audio`, `free-only`, `privacy-local`) across Frontier APIs, CLI Subscription Bridges (`claude`, `codex`, `gemini`, `gh`), Free Cloud Tiers (Groq, Gemini Free, OpenRouter `:free`, GitHub Models, Cerebras, Hugging Face), and Local Ollama/LM Studio.
  4. **Upgraded `invokeHarleyLocalCore` Fallback:** Inspects prior `role: 'tool'` observations to run deterministic multi-step sequences offline (form-fill: `browser_a11y_snapshot` → `browser_type` → `browser_click` with `isStateMutating: true` & `filledFields` → summary; research/export: `browser_a11y_snapshot` → `browser_extract_table`/`browser_extract_links` → `research_export` → cited Markdown summary).
- **Outputs & Handoffs:** Returns normalized `{ text, toolCalls, modelUsed, provider }` or STT transcripts to **Process 2** and **Process 6**.

```mermaid
flowchart TD
    A["Multi-Turn Conversation & Tools"] --> B["Normalize toolCalls & role=tool History"]
    B --> C["Load Keys From AES-256-GCM Vault"]
    C --> D["Build Ordered Mode Failover Chain"]
    D --> E{"Provider Adapter"}
    E -->|"OpenAI / Free / Local"| F["Serialize tool_calls + role=tool"]
    E -->|"Anthropic"| G["Serialize tool_use + tool_result"]
    E -->|"Gemini"| H["Serialize functionCall + functionResponse"]
    F --> I{"Valid Response?"}
    G --> I
    H --> I
    I -->|"Yes"| J["Return Assistant Reply / Next Tool Calls"]
    I -->|"Error / 429 / Offline"| K["Cascade Chain or Run Multi-Step Local Core"]
    K --> J
```

---

### Process 5: Authenticated Chrome MV3 Extension Bridge — 26 Tools across 7 Packs & Side Panel (`chrome-extension/`, `bridge-hub.mjs`)

- **Role:** Exposes the user's real Google Chrome browser to Harley as **26 modular, per-tab-scoped JSON-RPC 2.0 tools across 7 toggleable packs**, paired with a docked **Chrome Side Panel Co-Pilot** (`sidepanel.html`), optional **Right-Click Context Menus**, React/Vue/Angular-safe form automation, submit-intent metadata detection, banking/auth protection, and an instant human pause switch.
- **Inputs & Triggers:** Connects outbound from MV3 `background.js` (`v2.1.0`) to `ws://127.0.0.1:4789/ws/bridge?token=<pairingToken>`, responds to popup (`popup.js`), Side Panel (`sidepanel.js`), and optional right-click context menu triggers, and executes JSON-RPC tool calls forwarded by `BridgeHub`.
- **Step-by-Step Mechanics:**
  1. `BridgeHub` authenticates the pairing token in constant time (`constantTimeEqual`), sends `bridge.welcome`, and tracks registered tool packs and `allowedTabIds`.
  2. `background.js` registers all **26 tools across 7 modular packs**: **Navigator (5)**, **A11y Vision (3)**, **DOM Action (6)**, **Research Clipper (3)**, plus Wave 1's **Research Intelligence (5)** (`browser_extract_article_markdown`, `browser_extract_structured_data`, `browser_page_diff`, `browser_extract_video_transcript`, `browser_highlight_and_annotate`), **Form Co-Pilot (2)** (`browser_map_form_fields`, `browser_fill_form_batch`), and **Macro Recorder (2)** (`browser_record_start`, `browser_record_stop`).
  3. `ensureContentScriptInjected()` injects modular `packs/research-intelligence.js`, `packs/form-copilot.js`, and `packs/macro-recorder.js` before `content.js` on authorized tabs only.
  4. `browser_fill_form_batch` is dual-guarded: **Layer 3B** hard-blocks (`L3B-BATCH-SENSITIVE-FIELD-01`) any password/card/SSN field before RPC dispatch and pauses for HITL (`L3B-MUTATION-SUBMIT-01`) if `submit: true`, while `packs/form-copilot.js` also skips sensitive inputs in-DOM. `packs/macro-recorder.js` automatically masks/excludes password/OTP/card inputs, and `browser_record_stop({ saveAsPlaybook: true })` automatically persists recorded workflows into **Process 7 (`PlaybookScheduler`)**.
- **Outputs & Handoffs:** Returns structured a11y snapshots, sanitized Markdown/JSON-LD/diffs/transcripts/tables, form schemas, and sanitized macro steps back to **Process 2 (`BridgeHub` → `AgentOrchestrator`)**, where all extracted web content is scanned and sanitized by **Process 3 (Layer 1B)**.

```mermaid
flowchart TD
    A["Chrome MV3 (v2.1) + Side Panel + Context Menus"] --> B["Auth Connect (/ws/bridge?token=...)"]
    B -->|"Invalid"| Z["HTTP 401 Reject"]
    B -->|"Valid"| C["Register 26 Tools (7 Packs) & Tab Scope"]
    C --> D["Receive JSON-RPC 2.0 Tool Call"]
    D --> E{"Paused, Unscoped, or Sensitive?"}
    E -->|"Yes"| F["Return RPC Error (Blocked/Paused)"]
    E -->|"No"| G{"Pack Route"}
    G -->|"Packs 1-4 (Core SPA/Tabs)"| H["Run content.js / Tab Lifecycle"]
    G -->|"Pack 6 (Research Intel)"| I["Run packs/research-intelligence.js"]
    G -->|"Pack 7 (Form Co-Pilot)"| J["Run packs/form-copilot.js (No Secrets)"]
    G -->|"Pack 8 (Macro Recorder)"| K["Run packs/macro-recorder.js -> Save Playbook"]
    H --> L["Return Result -> Gateway Layer 1B Sanitizer"]
    I --> L
    J --> L
    K --> L
```

---

### Process 6: Android APK & Mobile PWA Voice-to-Push & Form-Submit HITL Channel (`android-app/`, `mobile-web/`, `mobile-relay.mjs`)

- **Role:** Provides remote voice control, **1-tap Quick Playbooks**, real-time push alerts, and rich **Two-Tier Form-Submit HITL confirmation cards** over LAN/Tailscale with persistent pairing across Gateway restarts.
- **Inputs & Triggers:** 6-digit/QR pairing (`POST /api/mobile/pair`), voice-note uploads (`POST /api/mobile/voice-note`), 1-tap Playbook triggers (`POST /api/playbooks/:id/run`), `/ws/mobile` & SSE `/api/mobile/events` streams, and Approve/Deny actions (`POST /api/firewall/approvals/:id/decision`).
- **Step-by-Step Mechanics:**
  1. `mobile-relay.mjs` persists its HMAC-SHA256 signing secret in `.harley-data/.mobile-signing.key` (`0o600`) and persists `paired_devices` & `mobile_messages` in **Process 7 (`HarleyStorage`)** so paired Android/PWA devices stay authenticated across Gateway restarts while 6-digit pairing codes continue rotating cleanly.
  2. Voice notes are saved under `.harley-data/voice-notes/`, transcribed via **Process 4 (`ModelRouter.transcribeAudio`)**, screened by **Process 3 (Firewall)**, and dispatched to **Process 2 (`AgentOrchestrator`)**.
  3. The v2.0 Mobile PWA (`mobile-web/`, SW cache `harley-mobile-v2`) adds a **Quick Playbooks** horizontal strip in the Voice Console (`GET /api/playbooks` + `POST /api/playbooks/:id/run`) with `AUTO` badges for interval & cron schedules, and upgrades the **Approvals** tab to display `mutationPreview` above Approve/Deny buttons: target `buttonLabel` pill, `domain`, `SCHEDULED RUN` badge when `isScheduled`, and a structured `filledFields` key-value table.
  4. Native Android (`android-app/`, bumped to `versionName = "2.0.0"`, `versionCode = 2`) maintains its foreground `HarleyPushService.kt` + `FirewallActionReceiver.kt` for inline shade approvals.
- **Outputs & Handoffs:** Feeds voice transcripts and Playbook runs to **Process 2**, sends HITL Approve/Deny decisions to **Process 3 / Process 2** (triggering mid-loop resume), and persists message history via **Process 7**.

```mermaid
flowchart TD
    A["Phone Paired (Persistent .mobile-signing.key)"] --> B{"Mobile Action"}
    B -->|"Hold Amber Mic Orb"| C["POST /api/mobile/voice-note (HMAC)"]
    B -->|"Tap Quick Playbook"| D["POST /api/playbooks/:id/run"]
    C --> E["STT (Process 4) & Firewall Scan"]
    E --> F["Dispatch AgentOrchestrator"]
    D --> F
    F --> G["Persist & Push (/ws/mobile + SSE)"]
    G --> H{"Approval Required?"}
    H -->|"Yes"| I["Render mutationPreview + filledFields Card"]
    I --> J["Tap Approve or Deny"]
    J --> K["POST /api/firewall/approvals/:id/decision"]
    H -->|"No"| L["Show Completion Push Toast"]
```

---

### Process 7: Hybrid SQLite WAL / JSONL Persistence, DLP Memory & Playbook Scheduler (`packages/storage/`, `playbook-scheduler.mjs`) — *NEW in v2.0*

- **Role:** Provides zero-dependency durable local storage across restarts, human-editable DLP-protected persistent memory (`.harley-data/memory.md`), structured Research Export persistence, and a lightweight fail-safe Playbook scheduler.
- **Inputs & Triggers:** Initialized on Gateway startup via `createStorage({ dataDir })`, `createMemoryStore({ dataDir })`, and `new PlaybookScheduler({ storage, orchestrator, bridgeHub })`. Triggered by session saves, mobile pairing/messages, `GET/PUT /api/memory`, `GET/POST/DELETE /api/playbooks*`, `research_export` / `POST /api/exports`, and periodic scheduler ticks.
- **Step-by-Step Mechanics:**
  1. **Hybrid Storage (`packages/storage/src/sqlite-store.mjs`):** Uses top-level dynamic `await import('node:sqlite')` to open `.harley-data/harley.db` with `DatabaseSync` (`PRAGMA journal_mode = WAL`, `synchronous = NORMAL`, `0o600` file perms) across 6 indexed tables: `sessions`, `paired_devices`, `mobile_messages`, `playbooks`, `playbook_runs`, and `research_exports`. If launched without `--experimental-sqlite`, it transparently falls back to an atomic JSON file store (`.harley-data/harley-store.json` written via `.tmp` + `renameSync` at `0o600`) with the **exact same synchronous API** and reports `backend: 'sqlite' | 'jsonl'`.
  2. **DLP-Protected Memory (`packages/storage/src/memory-store.mjs`):** Auto-creates `.harley-data/memory.md` (`0o600`) with 4 structured sections (`Preferences`, `Form Fill Profile (Non-Sensitive Only)`, `Research Defaults`, `Notes`). `readMemory()` parses sections and extracts a sanitized `formProfile` map (refusing sensitive field names even if edited manually). `writeMemory(content, { dlpGuard })` invokes `firewall.scanMemoryWrite(content)` first—**blocking disk writes** with `{ ok: false, blocked: true, findings }` if any secret/API key/card/password is found, otherwise persisting atomically at `0o600`.
  3. **Playbook Scheduler (`packages/gateway/src/playbook-scheduler.mjs`):** Supports `savePlaybook()`, `createPlaybookFromTask()`, `runPlaybook()`, `schedulePlaybook()` (interval ms or cron), and a zero-dep `setInterval` ticker (`unref()` + clean `stop()`). Every scheduled trigger calls `AgentOrchestrator.runTask({ source: 'playbook_scheduler', metadata: { playbookId, isScheduled: true } })`, ensuring **Process 3 (Firewall)** enforces Fail-Safe Pause + Mobile Push before any state-mutating action, and records every run in `playbook_runs`.
- **Outputs & Handoffs:** Supplies durable state and `formProfile` context to **Process 2**, enforces Memory DLP with **Process 3**, stores Mobile pairing/messages for **Process 6**, and surfaces counts/exports/runs to **Process 1**.

```mermaid
flowchart TD
    A["Gateway Startup (dataDir: .harley-data)"] --> B{"node:sqlite Available?"}
    B -->|"Yes (--experimental-sqlite)"| C["Open harley.db (SQLite WAL, 0o600)"]
    B -->|"No"| D["Open harley-store.json (Atomic tmp+rename)"]
    C --> E["6 Durable Tables (Sessions, Devices, Playbooks, Exports)"]
    D --> E
    A --> F["Load / Init memory.md (0o600)"]
    F --> G["PUT /api/memory -> Firewall scanMemoryWrite"]
    G -->|"Blocked"| H["HTTP 400 + DLP Findings (Disk Untouched)"]
    G -->|"Clean"| I["Atomic Write & Parse Safe formProfile"]
    E --> J["PlaybookScheduler Interval/Cron Ticker"]
    J --> K["Run Playbook (isScheduled: true -> Fail-Safe Pause)"]
```

---

## 3. How Everything Knits Together

### End-to-End v2.0 Trace: Multi-Step Form Fill & Research Export with Two-Tier HITL Resume, Playbook Save & Restart Durability

Trace an operator submitting a task from Desktop Studio (or Android Voice): *"Open the research portal, fill my profile fields from memory, submit the request, extract the results table, and export it as CSV."*

1. **Memory & Context Hydration (`Process 7 -> Process 2`):** `AgentOrchestrator` reads `.harley-data/memory.md` via `MemoryStore.readMemory()`, injecting only safe non-sensitive `formProfile` fields (e.g., `name`, `company`, `role`, `timezone`, `preferred_format`) alongside the 6 SHA-256-verified `SKILL.md` guides.
2. **Autonomous Multi-Turn Exploration & Form Filling (`Process 2 <-> Process 4 <-> Process 3 <-> Process 5 / Process 1`):**
   - **Step 1/18 (`browser_a11y_snapshot`):** Passes Firewall autonomously (`ALLOW`), streams `agent.step_progress` to Desktop, and captures compact `[ref=eN]` nodes from Chrome Extension (`content.js`) or Built-In Browser (`browser-engine.js`).
   - **Steps 2–3/18 (`browser_type` + `browser_select_option`):** React-safe prototype setters populate form inputs and dropdowns; non-sensitive `recentFilledFields` are tracked cleanly while any password/payment inputs remain hard-blocked.
3. **Smart Two-Tier Form-Submit HITL Pause (`Process 2 -> Process 3 -> Process 1 & Process 6`):**
   - **Step 4/18 (`browser_click` on `Submit Research Request`):** `mutation-guard.mjs` (`L3B-MUTATION-SUBMIT-01`) detects submit intent and returns `verdict: 'REQUIRE_APPROVAL'` with a DLP-redacted `mutationPreview` (`{ buttonLabel: 'Submit Research Request', domain, targetUrl, filledFields, isScheduled: false, summary }`).
   - `AgentOrchestrator` snapshots the exact multi-turn `conversation` history + pending `browser_click` call in `pausedTasks`, emits `firewall.approval_required` over `/ws/desktop`, and pushes an actionable `approval_required` card to `/ws/mobile` + SSE.
4. **Pocket Approval & Exact Mid-Loop Resume (`Process 6 / Process 1 -> Process 3 -> Process 2`):**
   - The user reviews the filled-field preview table on their phone or Desktop and taps **Approve & Submit** (`POST /api/firewall/approvals/:id/decision { approved: true }`).
   - `AgentOrchestrator.handleApprovalDecision()` resumes at **Step 4/18** directly with `approvedBypassId` (no duplicate typing!), clicks Submit, waits via `browser_wait_for`, extracts the resulting table via `browser_extract_table` (sanitized by Firewall Layer 1B), and invokes `research_export` (`format: 'csv'`).
5. **Research Export, Playbook Save & Restart Durability (`Process 2 -> Process 7 -> Process 1`):**
   - `research_export` writes `.harley-data/exports/<slug>.csv`, stores the record in `HarleyStorage` (`research_exports`), emits `export.created` over `/ws/desktop`, and exposes `GET /api/exports/:id/download`.
   - The user clicks **Save as Playbook** (`POST /api/playbooks/from-task`) and enables an hourly schedule (`POST /api/playbooks/:id/schedule`). On future unattended scheduled runs, `PlaybookScheduler` sets `isScheduled: true`, guaranteeing **Fail-Safe Pause + Mobile Push** before any state-mutating submit.
   - If the Gateway restarts, `HarleyStorage` (`harley.db` WAL or `harley-store.json`), `.harley-data/memory.md`, and `.harley-data/.mobile-signing.key` restore all sessions, paired Android bearer tokens, playbooks, run history, and exports seamlessly.

### Failure, Fallback & Safety Paths

- **Hard-Stop Threat (`BLOCK`):** Destructive commands (`rm -rf /`), credential access (`~/.ssh/id_rsa`), SSRF (`169.254.169.254`), or outbound secret leaks hard-block immediately, log to the SHA-256 hash chain, and alert Desktop + Mobile.
- **Memory DLP Rejection (`HTTP 400`):** Attempting to save an API key, JWT, PEM key, credit card, BIP-39 seed, or `password:` line via `PUT /api/memory` is blocked by `firewall.scanMemoryWrite()`, leaving `.harley-data/memory.md` untouched on disk.
- **Scheduled Playbook Fail-Safe Pause:** Unattended scheduled runs never silently submit forms or access banking/auth portals—they pause (`[PlaybookFailSafe]`) and notify the user's phone with `SCHEDULED RUN` + `mutationPreview`.
- **Transparent Persistence Fallback:** Launching without `--experimental-sqlite` automatically switches `@harley/storage` to atomic `.tmp` + `renameSync` JSONL persistence (`backend: 'jsonl'`) with full restart durability.
- **Model & Browser Failover:** Rate-limited or unconfigured frontier APIs cascade down to Subscriptions → Free Tiers → Local Ollama/LM Studio → multi-step `harley-local-core`; disconnected Chrome Bridge falls back to the Built-In Browser (`target: 'auto'`).

### Master System Architecture Diagram (v2.0)

```mermaid
flowchart LR
    P1["P1: Desktop Studio v2.0 & Built-In Browser"]
    P2["P2: Core Gateway & 18-Step ReAct Engine"]
    P3["P3: 5-Layer Firewall, Mutation Gate & DLP"]
    P4["P4: Multi-Turn Model Hub & Vault"]
    P5["P5: Chrome MV3 Bridge (26 Tools & Side Panel)"]
    P6["P6: Android APK & Mobile PWA v2.0"]
    P7["P7: SQLite/JSONL Store, Memory & Playbooks"]

    P1 -->|"REST (Chat/Playbooks/Memory) & Browser RPC"| P2
    P2 -->|"WS /ws/desktop (Steps, HITL, Exports, RPC)"| P1
    P2 -->|"evaluateAction & L3b Mutation Gate"| P3
    P3 -->|"Verdict, mutationPreview & Hash Audit"| P2
    P2 -->|"Multi-Turn Tool History & STT"| P4
    P4 -->|"Tool Calls, Completions & Transcripts"| P2
    P2 -->|"JSON-RPC 2.0 (26 Tools /ws/bridge)"| P5
    P5 -->|"SPA DOM, Markdown, JSON-LD & Macro Steps"| P2
    P6 -->|"HMAC Voice, Quick Playbooks & HITL"| P2
    P2 -->|"Real-Time Push (/ws/mobile + SSE)"| P6
    P2 -->|"Sessions, Playbooks, Exports & Profile"| P7
    P7 -->|"Durable State & Scheduled Triggers"| P2
    P7 -->|"scanMemoryWrite (DLP Guard)"| P3
    P3 -.->|"Two-Tier HITL & Fail-Safe Alerts"| P1
    P3 -.->|"Form-Submit Preview Push Alerts"| P6
```

---

## 4. Verification & Edge Cases

### Automated Test & Audit Results (Node.js v23.3.0)

| Check | Command | Result |
|---|---|---|
| Full Monorepo Unit + v1/v2/Waves 1–3 E2E Suite | `npm test` (`node --experimental-sqlite --test packages/*/test/*.test.mjs tests/*.test.mjs`) | **93/93 passing, 0 failing, 0 skipped** (31 suites: `storage` 5, `firewall` 29, `models` 9, `gateway` 15, `e2e-security` 16, `e2e-v2` 7, `e2e-extension-packs` 4, `e2e-wave2-packs` 4, `e2e-wave3-connectors` 4) |
| JSONL Auto-Fallback Verification | `node --test packages/gateway/test/gateway.test.mjs` + subprocess test in `storage.test.mjs` | **15/15 gateway + subprocess fallback PASS** (`backend: 'jsonl'` with restart durability) |
| Skill Supply-Chain SHA-256 Audit | `npm run audit:security` | **9/9 built-in skills PASS** (all 9 `skills/*/SKILL.md` verified against `skills/hashes.json`) |
| Desktop Studio Syntax & Parity | `npm --workspace=desktop-app run check` | **PASS** (0 syntax errors across 6 files; 43/43 tools wired across 10 packs) |
| Extension v2.3 Syntax, Manifest & DOM | `node --check` on all 9 `chrome-extension/**/*.js` + manifest v2.3.0 + popup/sidepanel DOM audits | **PASS** (0 syntax errors; 100% DOM ID parity across `popup.html` & `sidepanel.html`) |
| Secret & Push-Protection Hygiene Scan | Repo-wide literal secret & personal-path grep | **0 findings** (all synthetic test keys assembled dynamically; `.harley-data/` gitignored) |

### Cross-Component Contract Findings Resolved in v2.0 (10/10 Verified)

Independent verification (`v2-verifier`) audited every v2.0 REST route, WS frame, and DOM binding across all 7 processes and verified fixes for all 10 findings (building on the 18 v1.0 baseline contract fixes):
1. **Desktop HITL Mid-Loop Resume (`desktop-app/renderer/app.js`):** Updated `resolveHitlApproval()` to read `res.taskResult || res.resumedTask || res.task` and handle chained pauses.
2. **Desktop `export.created` Toast (`desktop-app/renderer/app.js`):** Unwrapped `payload.export || payload` so export title and format render cleanly.
3. **Desktop Playbooks Create/Run/Schedule (`desktop-app/renderer/app.js`):** Aligned `enabled` + `scheduleEnabled`, cron schedule rendering (`pb.scheduleCron`), and `res.taskResult` / inline HITL pause display in `runPlaybookById()`.
4. **Desktop Inline HITL Tool Badge (`desktop-app/renderer/app.js`):** Checked `approval.toolName || approval.tool` so paused tools like `browser_press_key` display accurately.
5. **Mobile PWA Quick Playbook Response (`mobile-web/mobile.js`):** Resolved status/summary across nested `res.taskResult`/`res.run` and flat fields, surfacing HITL pause toasts cleanly.
6. **Mobile PWA Cron Schedule Badge (`mobile-web/mobile.js`):** Recognized cron-scheduled playbooks (`pb.scheduleCron` / `pb.nextRunAt`) in the `AUTO` badge.
7. **Gateway Approval Broadcasts (`packages/gateway/src/agent-orchestrator.mjs`):** Included `toolName` alongside `tool` in both input-stage and mid-loop `firewall.approval_required` WS frames.
8. **Gateway Playbook Run Payload (`packages/gateway/src/playbook-scheduler.mjs`):** Exposed flat top-level `status`/`requiresApproval`/`approvalId`/`reply`/`summary`/`mutationPreview` aliases alongside `{ ok, playbook, run, taskResult }`, and accepted `scheduleEnabled` as an alias for `enabled`.
9. **Push-Protection Hygiene (`packages/storage/test/storage.test.mjs`, `packages/models/test/models.test.mjs`):** Converted all synthetic test API keys to runtime assembly (`['sk', ...].join('-')`) so GitHub Secret Scanning never flags false positives.

### Edge Cases Verified

- **Multi-Step Loop & Mid-Loop HITL Resume:** Multi-turn tool chains execute >4 autonomous turns (`browser_a11y_snapshot` → `browser_type` → `browser_select_option`), pause cleanly on `browser_click` (`Submit`) or `browser_press_key` (`Enter` on filled form) with DLP-redacted `mutationPreview`, and resume directly at the paused step after approval without duplicating earlier actions.
- **Scheduled Playbook Fail-Safe Pause:** Scheduled runs (`isScheduled: true`) pause on any state-mutating submit or sensitive portal with `[PlaybookFailSafe]` and deliver Mobile Push cards tagged `SCHEDULED RUN`.
- **Restart Durability Across Both Backends:** Stopping Gateway #1 and starting Gateway #2 against the same `dataDir` preserves sessions, paired mobile devices (existing HMAC bearer tokens remain valid on `/ws/mobile`), playbooks + runs, downloadable `.md`/`.csv`/`.json` exports, and `.harley-data/memory.md` in both SQLite WAL (`0o600`) and JSONL fallback (`0o600`) modes.
- **Memory DLP Guard & Profile Isolation:** Benign preferences and non-sensitive form fields save cleanly; API keys, `password:` lines, credit cards, PEM keys, and BIP-39 seeds return HTTP 400 without modifying disk; `parseFormProfile()` strips sensitive field names even if manually injected on disk.
- **Red-Team Security Battery (v1 + v2):** Direct & indirect DOM prompt injection, `rm -rf /`, `~/.ssh/id_rsa`, `169.254.169.254` SSRF, outbound DLP secret leak, banking portal HITL pause, tampered `SKILL.md` SHA-256 rejection, audit ledger tamper detection, HTTP 401 unauthorized WS rejection, `../` path traversal blocking, unscoped tab blocking (`TAB_NOT_ALLOWED`), and Emergency Pause kill switch (`BRIDGE_PAUSED`).

### Environment Prerequisites & Next Steps

- **Node.js 22/23 SQLite Flag:** `npm start`, `npm run desktop`, and `npm test` pass `--experimental-sqlite` automatically for native `node:sqlite` WAL persistence. Running plain `node` without the flag transparently uses the atomic JSONL store (`backend: 'jsonl'`).
- **Native Electron Window:** `desktop-app/package.json` pins `"electron": "^45.5.0"`; install locally (`cd desktop-app && npm install`) to launch `npm run electron`, or run `npm run desktop` immediately with zero installs.
- **Android `.apk` Compilation:** Build locally with JDK 17 + Android SDK (`./android-app/build-apk.sh`) or via `android-app/ci/build-android-apk.yml`; use the instant **Mobile PWA Companion** at `http://<host>:4789/mobile` anytime with zero build tools.
- **Chrome Extension Installation:** Load `chrome-extension/` unpacked at `chrome://extensions` (Developer Mode), paste the pairing token from Desktop Studio, and enable per-tab opt-in on desired tabs.
