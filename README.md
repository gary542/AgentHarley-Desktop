<p align="center">
  <img src="./assets/harley-logo-512.png" alt="AgentHarley Robot with Claw Hands Icon" width="180" />
</p>

<h1 align="center">AgentHarley</h1>

<p align="center">
  <strong>Local-First Autonomous Desktop AI Agent Platform (OpenClaw-Inspired)</strong><br/>
  Built-In Multi-Tab Browser · Chrome Extension Bridge · 5-Layer Agent Firewall · Frontier &amp; Free Model Hub · Android Voice &amp; Push Companion
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Runtime-Node.js%2022%2B%20ESM-F59E0B?style=flat-square&logo=node.js&logoColor=0C0D10" alt="Node.js 22+ ESM" />
  <img src="https://img.shields.io/badge/Core%20Dependencies-Zero-10B981?style=flat-square" alt="Zero Core Dependencies" />
  <img src="https://img.shields.io/badge/Security-5--Layer%20Agent%20Firewall-EF4444?style=flat-square" alt="5-Layer Agent Firewall" />
  <img src="https://img.shields.io/badge/Extension-Chrome%20MV3%20Bridge-FBBF24?style=flat-square&logo=googlechrome&logoColor=0C0D10" alt="Chrome MV3 Bridge" />
  <img src="https://img.shields.io/badge/Mobile-Android%20APK%20%2B%20PWA-D97706?style=flat-square&logo=android&logoColor=0C0D10" alt="Android APK + PWA" />
</p>

---

## What Is AgentHarley?

**AgentHarley** ("Harley") is a local-first, security-hardened personal AI agent platform built in the spirit of **OpenClaw**. Designed in a **Charcoal & Molten Amber** interface with dynamic fade transitions, Harley gives you a desktop command center with its own **Built-In Multi-Tab Browser**, bridges modular tools directly into your daily Chrome browser via a **Manifest V3 Extension**, lets you dispatch tasks from your **Android phone via voice notes** and receive **real-time push notifications**, and routes across **all Frontier APIs, existing CLI subscriptions, and Free/Local models**—all guarded by a deterministic **5-Layer Agent Firewall**.

Core runtime packages (`@harley/shared`, `@harley/firewall`, `@harley/models`, `@harley/gateway`) use **pure Node.js 22+/23 ESM with zero third-party runtime dependencies**, minimizing supply-chain attack surface and booting instantly.

---

## Live Demo Videos & Screenshots

- **Desktop Studio Runthrough (30fps MP4):** [`docs/videos/agentharley-desktop-runthrough.mp4`](./docs/videos/agentharley-desktop-runthrough.mp4) *(Built-In Browser, A11y Tree Inspector, Live Firewall `BLOCK`s, Model Hub, Chrome Bridge Tool Test & Android QR Push)*
- **Android Companion Runthrough (30fps MP4):** [`docs/videos/agentharley-android-runthrough.mp4`](./docs/videos/agentharley-android-runthrough.mp4) *(6-Digit HMAC Pairing, Live Voice Note -> Push Stream, Banking Portal Auto-Pause & Remote HITL Deny)*

<table>
  <tr>
    <td><img src="./docs/snapshots/01-desktop-command-browser.png" alt="Desktop Command Console and Built-In Browser" /><br/><sub><b>Command Center &amp; Built-In Multi-Tab Browser</b></sub></td>
    <td><img src="./docs/snapshots/02-desktop-firewall-shield.png" alt="5-Layer Agent Firewall Shield" /><br/><sub><b>Agent Firewall Shield (Live Prompt Injection BLOCK)</b></sub></td>
  </tr>
  <tr>
    <td><img src="./docs/snapshots/03-desktop-model-hub.png" alt="Frontier, Subscription and Free Model Hub" /><br/><sub><b>Model Hub (Frontier APIs · Subscriptions · Free &amp; Local)</b></sub></td>
    <td><img src="./docs/snapshots/04-desktop-bridge-skills.png" alt="Chrome Extension Bridge and SHA-256 Skills" /><br/><sub><b>Chrome Extension Bridge &amp; 5/5 SHA-256 Verified Skills</b></sub></td>
  </tr>
  <tr>
    <td><img src="./docs/snapshots/05-desktop-android-pairing.png" alt="Android Companion QR Pairing" /><br/><sub><b>Android Voice &amp; Push Pairing (HMAC-SHA256 QR)</b></sub></td>
    <td><img src="./docs/snapshots/07-chrome-extension-popup.png" alt="Chrome MV3 Extension Popup" /><br/><sub><b>Chrome MV3 Extension Bridge Popup (Per-Tab Opt-In)</b></sub></td>
  </tr>
</table>

<p align="center">
  <img src="./docs/snapshots/06-mobile-companion-pwa.png" alt="Harley Mobile Companion PWA" width="280" /><br/>
  <sub><b>Mobile Voice &amp; Push Companion PWA (<code>/mobile</code>)</b></sub>
</p>

---

## System Architecture

```mermaid
flowchart LR
    M["Android APK / Mobile PWA<br/>(Voice Notes & Push)"] <-->|"HTTP + /ws/mobile + SSE"| G["Harley Core Gateway<br/>(127.0.0.1:4789)"]
    D["Desktop App & Built-In Browser<br/>(Electron / Web Studio)"] <-->|"REST + /ws/desktop"| G
    G <-->|"5-Layer Inspection & HITL"| F["Agent Firewall<br/>(Prompt, Red-Lines, SSRF, DLP, Ledger)"]
    G <-->|"STT & Task Failover Routing"| L["Model Hub<br/>(Frontier, Subscriptions, Free, Local)"]
    G <-->|"Authenticated JSON-RPC (/ws/bridge)"| C["Chrome MV3 Extension Bridge<br/>(Scoped Tabs & A11y Tree)"]
```

For an in-depth process-by-process breakdown with Mermaid flowcharts for each subsystem, see **[docs/BUILD_BRIEF.md](./docs/BUILD_BRIEF.md)**. For the complete **5-Layer Agent Firewall** architecture, engineering process, bespoke blueprints, and red-team benchmarks, read the **[AgentHarley Firewall Whitepaper](./Firewall%20whitepaper.md)**.

---

## Key Features

### 1. Desktop App & Built-In Multi-Tab Browser (`desktop-app/`)
- **Hardened Electron Shell** (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, isolated `persist:harley-browser` partition, dangerous URL scheme blocking) **plus** an instant zero-install Node.js web launcher (`npm run desktop`).
- **Split-View Command Center + Built-In Browser:** Chat & Android voice feed side-by-side with a multi-tab browser featuring Back/Forward/Reload, Security Shield trust badges, compact Accessibility (`a11y`) Tree Inspector drawer, and a live glowing amber **"Harley Active"** overlay pill with one-click pause/reclaim.
- **Six Integrated Workspaces:** Command Center + Browser, Agent Firewall Shield, Model Hub, Chrome Extension Bridge & Skills Registry, Android Voice & Push Pairing (with scannable QR code), and Governance Docs Viewer.

### 2. Chrome Extension Bridge (`chrome-extension/`)
- **Loadable Chrome Manifest V3 Extension** connecting to Harley over authenticated loopback WebSockets (`ws://127.0.0.1:4789/ws/bridge`).
- **Four Modular Tool Packs:**
  - *Navigator:* `browser_navigate`, `browser_list_tabs`, `browser_switch_tab`
  - *A11y Vision:* `browser_a11y_snapshot` (OpenClaw-style compact `[ref=eN]` accessibility trees), `browser_screenshot`
  - *DOM Action:* `browser_click`, `browser_type`, `browser_scroll`, `browser_extract_text`
  - *Research Clipper:* `browser_extract_links`, `browser_page_metadata`
- **Strict Tab Scoping & Safety:** Explicit per-tab opt-in (`"Allow Harley on this tab"`), automatic refusal on `chrome://` and banking/password-manager domains, password/payment input blocking, Shadow DOM amber activity pill, and a one-click **Emergency Pause / Kill Switch**.

### 3. 5-Layer Agent Firewall (`packages/firewall/`)
Every user prompt, voice transcript, tool call, target URL, untrusted DOM snapshot, and skill file is inspected before execution:
1. **Prompt & Indirect DOM Injection Guard:** Detects instruction overrides, role spoofing, jailbreaks, zero-width/BiDi Unicode smuggling, hidden DOM comments, and Base64/Hex obfuscation, returning sanitized content.
2. **Behavioral Red Lines (Hard Stops):** Unconditionally blocks destructive shell inputs (`rm -rf`, `mkfs`, fork bombs), credential theft (`~/.ssh`, `/etc/shadow`, `.env`, seed phrases), unauthorized persistence (`crontab`, `LaunchAgents`, `systemd`), and dangerous schemes (`javascript:`, `file://`, `data:text/html`).
3. **Egress Policy, SSRF Guard & Outbound DLP:** Enforces domain allowlists/denylists, auto-pauses on banking/auth/password-manager portals for human approval, blocks cloud metadata (`169.254.169.254`) and RFC1918 SSRF, and redacts leaked API keys, JWTs, PEM keys, and Luhn credit card numbers.
4. **Supply-Chain Integrity & Circuit Breaker:** Verifies SHA-256 digests of every loaded `SKILL.md` against `skills/hashes.json`, rejects wildcard capability scopes, and enforces per-tool sliding-window rate limits + infinite-loop circuit breaking.
5. **Hash-Chained Audit Ledger & HITL Queue:** Records every verdict in a tamper-evident SHA-256 hash chain and lets you **Approve / Deny** paused actions from either Desktop or Android.

### 4. Frontier, Subscription & Free Model Hub (`packages/models/`)
- **Frontier APIs:** OpenAI (`gpt-5`, `gpt-4.1`, `o3`, `o4-mini`, `gpt-4o`, `whisper-1`), Anthropic (`claude-opus-4`, `claude-sonnet-4`, `claude-3.7-sonnet`, `claude-3.5-haiku`), Google Gemini (`gemini-2.5-pro`, `gemini-2.5-flash`), xAI (`grok-3`, `grok-3-mini`), DeepSeek (`deepseek-reasoner`, `deepseek-chat`), Mistral (`mistral-large`, `codestral`), Perplexity (`sonar-pro`).
- **Existing Subscription Bridges:** Auto-detects authenticated local CLI & Copilot subscriptions (`claude`, `codex`, `gemini`, `gh` / GitHub Copilot) without extra API billing when opted in.
- **Free & Local Models:** Google Gemini Free Tier, Groq Free Tier (Llama 3.3 70B, DeepSeek-R1-Distill, plus free `whisper-large-v3-turbo` voice transcription), OpenRouter `:free` catalog, GitHub Models Free, Cerebras Free, Hugging Face Free, auto-discovered **Ollama** (`:11434`) & **LM Studio** (`:1234`), and the built-in zero-key **`harley-local-core`** deterministic fallback engine.
- **Encrypted Secret Vault:** API keys are stored encrypted at rest using **AES-256-GCM** in `.harley-data/vault.enc` (gitignored) with environment-variable fallback and zero plaintext logging.

### 5. Android Voice & Push Companion (`android-app/` & `mobile-web/`)
- **Native Android App (`com.harley.companion`):** Kotlin + Jetpack Compose Material 3 app with Charcoal & Amber styling, AAC/M4A voice-note recording with live waveform, 6-digit pairing + HMAC-SHA256 signing, and a persistent foreground WebSocket service (`HarleyPushService`) delivering high-priority Android Push Notifications with inline **Approve / Deny** Firewall buttons—no paid cloud relay required over LAN or Tailscale.
- **Instant Mobile Companion PWA (`/mobile`):** Served directly by the Gateway with browser `MediaRecorder` voice capture, WebSocket + SSE real-time push notifications, and Firewall HITL approval cards so you can connect from Android immediately before compiling the `.apk`.

---

## Installation & Setup

### Prerequisites
- **Node.js 22+** (tested on Node.js 23.3.0 ESM)
- **Google Chrome** (for the optional MV3 Extension Bridge)
- **JDK 17 + Android SDK** *(optional — only required if compiling the native Android `.apk` locally; GitHub Actions can also build it automatically)*

### 1. Clone the Repository
```bash
git clone https://github.com/gary542/AgentHarley-Desktop.git
cd AgentHarley-Desktop
```

### 2. Launch AgentHarley Desktop Studio + Gateway (Zero-Install Start)
Because core packages have zero third-party dependencies, you can start immediately:
```bash
npm run desktop
```
Then open:
- **Desktop App & Built-In Browser:** `http://127.0.0.1:4789/`
- **Mobile Voice & Push Companion PWA:** `http://127.0.0.1:4789/mobile`

*(To run the Gateway daemon headless without the desktop launcher: `npm start`)*

### 3. Run as a Native Electron Desktop App *(Optional)*
```bash
cd desktop-app
npm install
npm run electron
```

### 4. Install the Chrome Extension Bridge
1. Open `chrome://extensions` in Google Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select the `chrome-extension/` folder from this repository.
3. In Harley Desktop, open **Chrome Extension Bridge & Skills** and copy your **Bridge Pairing Token**.
4. Click the **AgentHarley** toolbar icon in Chrome, paste the pairing token, and click **Connect**.
5. On any tab you want Harley to assist with, toggle **"Allow Harley on this tab"** (strict per-tab opt-in).

### 5. Configure Models (Frontier APIs, Subscriptions & Free Models)
You can add keys directly inside **Desktop App → Model Hub** (stored encrypted in `.harley-data/vault.enc`) or export environment variables before starting Harley:

```bash
# Optional Frontier / Free API keys (all keys stay local and encrypted)
export OPENAI_API_KEY="your-key"
export ANTHROPIC_API_KEY="your-key"
export GEMINI_API_KEY="your-key"        # Supports generous Gemini Free Tier
export GROQ_API_KEY="your-key"          # Free Whisper STT + fast Llama/DeepSeek
export OPENROUTER_API_KEY="your-key"    # Supports :free models
export XAI_API_KEY="your-key"
export DEEPSEEK_API_KEY="your-key"
export MISTRAL_API_KEY="your-key"
export PERPLEXITY_API_KEY="your-key"
export GITHUB_TOKEN="your-pat"          # GitHub Models Free + Copilot
```
- **Local Free Models:** Start [Ollama](https://ollama.com/) (`127.0.0.1:11434`) or [LM Studio](https://lmstudio.ai/) (`127.0.0.1:1234`) and click **Discover Local Models** in the Model Hub.
- **No Keys Yet?** Harley works out-of-the-box with its built-in deterministic **`harley-local-core`** engine.

### 6. Connect Your Android Phone (Voice Notes & Push Notifications)

#### Option A — Instant Mobile PWA (No Build Needed)
1. Start Harley bound to your trusted LAN or Tailscale interface:
   ```bash
   HARLEY_HOST=0.0.0.0 npm run desktop
   ```
2. Open **Desktop App → Android Voice & Push Channel** to view your **QR Code** and **6-digit Pairing Code**.
3. On your Android phone, open `http://<your-desktop-lan-or-tailscale-ip>:4789/mobile`, tap **Add to Home Screen**, and enter the 6-digit pairing code.

#### Option B — Native Android APK (`android-app/`)
- **Build locally (requires JDK 17 + Android SDK 35):**
  ```bash
  ./android-app/build-apk.sh
  adb install android-app/app/build/outputs/apk/debug/harley-companion-debug.apk
  ```
- **Build automatically via GitHub Actions:** Open the **Actions** tab in your GitHub repository, trigger **Build AgentHarley Companion Android APK**, and download the `harley-companion-debug-apk` artifact.

---

## Verification & Security Audits

```bash
# Run the full 52-test unit, integration & red-team security suite
npm test

# Verify SHA-256 baseline digests for all built-in SKILL.md manifests
npm run audit:security
```

---

## Repository Layout & Governance

```text
AgentHarley/
├── assets/                   # AgentHarley Robot-with-Claw-Hands PNG & SVG icons
├── bestpractices.md          # Local-first operational & engineering best practices
├── security.md               # 5-layer Agent Firewall & transport security specification
├── skills.md                 # OpenClaw-compatible SKILL.md format & built-in catalog
├── docs/BUILD_BRIEF.md       # Process-by-process engineering brief & Mermaid diagrams
├── skills/                   # 5 built-in SKILL.md packages + pinned SHA-256 hashes.json
├── packages/
│   ├── shared/               # Zero-dep JSON-RPC protocol, AES-256-GCM/HMAC crypto, YAML parser, WS
│   ├── firewall/             # 5-layer Agent Firewall, HITL queue & hash-chained audit ledger
│   ├── models/               # Frontier, subscription & free model catalog, vault & failover router
│   └── gateway/              # Unified HTTP/WS/SSE Gateway, Bridge Hub, Mobile Relay & Orchestrator
├── chrome-extension/         # Loadable Chrome Manifest V3 Extension Bridge
├── desktop-app/              # Electron Desktop App + Built-In Multi-Tab Browser + web launcher
├── android-app/              # Native Kotlin + Jetpack Compose Android APK project
├── mobile-web/               # Installable Mobile Companion PWA served at /mobile
├── .github/workflows/        # Automated GitHub Actions Android APK build workflow
└── tests/                    # End-to-end & red-team security test suite
```

### Governance Documents
- **[bestpractices.md](./bestpractices.md)** — Local-first trust boundaries, sandboxing, per-tab extension scoping, pause/reclaim rules, zero-dep hygiene, and testing standards.
- **[security.md](./security.md)** — 5-layer Agent Firewall architecture, behavioral red lines, SSRF/DLP rules, HMAC pairing, and hash-chained audit verification.
- **[skills.md](./skills.md)** — OpenClaw-compatible `SKILL.md` schema, capability scopes, trust levels, and built-in skill registry.
