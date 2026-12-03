# Harley v2.0 Skills Specification & Built-In Registry Guide

> **Format Standard:** OpenClaw-Compatible Markdown + YAML Frontmatter (`SKILL.md`)  
> **Parser & Validator:** `packages/shared/src/skills-parser.mjs`  
> **Supply-Chain Baseline:** `skills/hashes.json` (9/9 SHA-256 Verified Built-In Skills)

Harley uses modular, human-readable **Skills** to define what tools the agent may invoke, under which capability scopes, and according to what operational instructions. Every skill is a self-contained `SKILL.md` file validated for schema conformance, least-privilege scopes, and SHA-256 integrity before registration in `packages/gateway/src/skill-registry.mjs`.

---

## 1. OpenClaw-Compatible `SKILL.md` Format

Every skill resides in `skills/<skill-slug>/SKILL.md` and consists of two parts:
1. **YAML Frontmatter** delimited by `---` (structured metadata, trust level, capability scopes, and tool definitions).
2. **Markdown Body** containing concise operational instructions, safety constraints, and step-by-step patterns injected into Harley's system context only when the skill is active.

### Canonical Template

```markdown
---
name: chrome-bridge-navigator
version: 1.0.0
description: Navigate authorized Chrome tabs, capture compact a11y snapshots, and execute safe DOM actions via the Harley Chrome Extension Bridge.
author: harley-core
trustLevel: builtin
enabled: true
tags: [browser, chrome-bridge, navigation, a11y]
scopes:
  - browser:read
  - browser:navigate
  - browser:interact
  - browser:tabs
tools:
  - name: browser_a11y_snapshot
    description: Capture compact accessibility tree snapshot of an authorized tab.
  - name: browser_navigate
    description: Navigate an authorized tab to an http(s) URL.
  - name: browser_click
    description: Click an element by a11y ref or CSS selector.
  - name: browser_type
    description: Type text into an input element.
  - name: browser_scroll
    description: Scroll viewport up, down, top, or bottom.
---

# Operational Instructions

1. Always inspect the page with `browser_a11y_snapshot` before clicking or typing.
2. Prefer `[ref=eN]` accessibility handles over brittle CSS selectors.
3. Never attempt actions on unauthorized tabs or sensitive banking/auth portals without explicit HITL approval.
```

---

## 2. Capability Scopes & Trust Levels

### Canonical Capability Scopes (`CAPABILITY_SCOPES`)
Wildcard scopes (`*`, `browser:*`, `shell:*`) are **forbidden** and rejected by `validateCapabilityScopes()`.

| Scope | Permission Granted |
| :--- | :--- |
| `browser:read` | Read a11y snapshots, visible text, links, and page metadata from authorized tabs. |
| `browser:navigate` | Navigate an authorized tab to validated `http://` or `https://` URLs. |
| `browser:interact` | Execute React/SPA-safe DOM interactions (`browser_click`, `browser_type`, `browser_scroll`, `browser_select_option`, `browser_press_key`, `browser_wait_for`) on authorized tabs. |
| `browser:screenshot` | Capture viewport screenshots (`browser_screenshot`) of authorized tabs. |
| `browser:tabs` | List, switch, open, and close user-authorized tabs (`browser_list_tabs`, `browser_switch_tab`, `browser_open_tab`, `browser_close_tab`). |
| `builtin-browser:control` | Control Harley's sandboxed built-in desktop browser tabs (`persist:harley-browser`). |
| `research:extract` | Run structured content/table extraction (`browser_extract_text`, `browser_extract_links`, `browser_extract_table`, `browser_page_metadata`) and export Markdown/CSV/JSON artifacts (`research_export`). |
| `mobile:notify` | Dispatch real-time push notifications and HITL approval prompts to paired Android/PWA devices. |
| `mobile:voice:read` | Ingest and transcribe voice notes submitted from the paired Mobile Companion. |
| `firewall:inspect` | Query Firewall status, risk assessments, and audit summaries. |
| `firewall:approval:request` | Queue Human-in-the-Loop approval cards for high-risk actions. |
| `model:infer` | Route reasoning/fast/audio inference requests through `ModelRouter`. |

### Trust Levels (`TRUST_LEVELS`)

| Trust Level | Loading Policy | Hash Pinning Required |
| :--- | :--- | :--- |
| `builtin` | Enabled by default when SHA-256 matches `skills/hashes.json`. | **Mandatory** |
| `verified` | Enabled if operator-pinned in `skills/hashes.json`. | **Mandatory** |
| `community` | Disabled by default; requires manual review + opt-in toggle. | Recommended |
| `untrusted` | Blocked from loading or registering tools. | N/A |

---

## 3. SHA-256 Supply-Chain Baseline (`skills/hashes.json`)

To prevent silent skill tampering or prompt-injection backdoors in skill files, Harley pins the exact UTF-8 SHA-256 digest of every built-in `SKILL.md` in `skills/hashes.json`:

```json
{
  "schemaVersion": 1,
  "algorithm": "sha256",
  "generatedAt": "2026-11-30T00:00:00.000Z",
  "skills": {
    "chrome-bridge-navigator": {
      "path": "skills/chrome-bridge-navigator/SKILL.md",
      "sha256": "<64-char-lowercase-sha256-hex>",
      "bytes": 2417
    },
    "builtin-browser-ops": {
      "path": "skills/builtin-browser-ops/SKILL.md",
      "sha256": "<64-char-lowercase-sha256-hex>",
      "bytes": 2207
    },
    "research-extractor": {
      "path": "skills/research-extractor/SKILL.md",
      "sha256": "<64-char-lowercase-sha256-hex>",
      "bytes": 1695
    },
    "mobile-voice-messenger": {
      "path": "skills/mobile-voice-messenger/SKILL.md",
      "sha256": "<64-char-lowercase-sha256-hex>",
      "bytes": 2106
    },
    "firewall-guardian": {
      "path": "skills/firewall-guardian/SKILL.md",
      "sha256": "<64-char-lowercase-sha256-hex>",
      "bytes": 2036
    },
    "playbook-automator": {
      "path": "skills/playbook-automator/SKILL.md",
      "sha256": "<64-char-lowercase-sha256-hex>",
      "bytes": 3488
    }
  }
}
```

Verification runs automatically:
- At Gateway startup (`SkillRegistry.loadAll()`).
- On demand via `POST /api/skills/verify`.
- In CI or locally via `npm run audit:security`.

---

## 4. Built-In Harley Skills Catalog

### A. Chrome Extension Bridge — `chrome-bridge-navigator`
- **Path:** `skills/chrome-bridge-navigator/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `browser:read`, `browser:navigate`, `browser:interact`, `browser:tabs`, `browser:screenshot`
- **Tools:** `browser_list_tabs`, `browser_switch_tab`, `browser_navigate`, `browser_a11y_snapshot`, `browser_click`, `browser_type`, `browser_scroll`, `browser_screenshot`
- **Purpose:** Connects Harley to the user's real Chrome browser over `/ws/bridge` (JSON-RPC 2.0) with strict per-tab authorization, live amber indicator overlay, and instant pause/reclaim control.

### B. Built-In Desktop Browser — `builtin-browser-ops`
- **Path:** `skills/builtin-browser-ops/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `builtin-browser:control`, `browser:read`, `browser:navigate`, `browser:interact`
- **Tools:** `browser_navigate`, `browser_a11y_snapshot`, `browser_click`, `browser_type`, `browser_extract_text`, `browser_list_tabs`
- **Purpose:** Drives Harley's integrated sandboxed browser pane inside the Desktop App (`/ws/desktop`) without requiring external Chrome windows, ideal for split-screen autonomous research and inspection.

### C. Research & Structured Extraction — `research-extractor`
- **Path:** `skills/research-extractor/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `browser:read`, `research:extract`, `model:infer`
- **Tools:** `browser_extract_text`, `browser_extract_links`, `browser_page_metadata`, `browser_a11y_snapshot`
- **Purpose:** Extracts clean article text, structured citations, links, and OpenGraph metadata from authorized tabs while stripping hidden indirect-injection elements via Layer 1 Prompt Guard.

### D. Mobile Voice & Push Companion — `mobile-voice-messenger`
- **Path:** `skills/mobile-voice-messenger/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `mobile:voice:read`, `mobile:notify`, `model:infer`
- **Tools:** `mobile_push_notify`
- **Purpose:** Processes incoming Android APK & Mobile PWA voice notes (transcribed via Groq Whisper Free / OpenAI Whisper / Gemini Audio / local fallback), executes requested tasks through the orchestrator, and dispatches concise real-time push updates (`task_started`, `task_progress`, `task_completed`, `approval_required`) back to the user's phone.

### E. Firewall Guardian — `firewall-guardian`
- **Path:** `skills/firewall-guardian/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `firewall:inspect`, `firewall:approval:request`, `mobile:notify`
- **Tools:** `firewall_scan_input`, `firewall_verify_skills`, `firewall_request_approval`
- **Purpose:** Enforces `security.md` red lines, Smart Two-Tier Autonomy submit gates, Memory DLP protection, surfaces risk scores and findings cleanly to the user, coordinates Human-in-the-Loop approvals across Desktop and Android, and maintains hash-chained audit accountability.

### F. Playbook Automator & Research Exporter — `playbook-automator` *(v2.0)*
- **Path:** `skills/playbook-automator/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `browser:read`, `browser:navigate`, `browser:interact`, `browser:tabs`, `research:extract`, `firewall:approval:request`, `mobile:notify`, `model:infer`
- **Tools:** `browser_select_option`, `browser_press_key`, `browser_wait_for`, `browser_open_tab`, `browser_close_tab`, `browser_extract_table`, `research_export`
- **Purpose:** Powers AgentHarley v2.0 multi-step autonomous browser workflows (up to 18 steps), reusable 1-click Playbooks, Fail-Safe Pause + Mobile Push enforcement on scheduled runs, and structured Markdown/CSV/JSON research exports persisted under `.harley-data/exports/`.

### G. Research Intelligence, Form Co-Pilot & Macro Recorder — `research-intelligence-copilot` *(v2.1 Wave 1)*
- **Path:** `skills/research-intelligence-copilot/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `browser:read`, `browser:interact`, `research:extract`, `firewall:approval:request`, `model:infer`
- **Tools:** `browser_extract_article_markdown`, `browser_extract_structured_data`, `browser_page_diff`, `browser_extract_video_transcript`, `browser_highlight_and_annotate`, `browser_map_form_fields`, `browser_fill_form_batch`, `browser_record_start`, `browser_record_stop`
- **Purpose:** Adds Packs 6, 7, and 8 (Chrome Side Panel Co-Pilot, optional right-click context menus, secret-safe Macro-to-Playbook recording, and atomic React-safe non-sensitive batch form filling with Layer 3B sensitive-field hard blocks and submit HITL gates).

### H. Workspace Orchestrator, DevTools Inspector & PDF/Downloads Bridge — `workspace-devtools-inspector` *(v2.2 Wave 2)*
- **Path:** `skills/workspace-devtools-inspector/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `browser:read`, `browser:tabs`, `browser:screenshot`, `research:extract`, `model:infer`
- **Tools:** `browser_group_tabs`, `browser_dedupe_tabs`, `browser_save_workspace`, `browser_restore_workspace`, `browser_search_bookmarks`, `browser_search_history`, `browser_export_page_pdf`, `browser_list_downloads`, `browser_capture_console`, `browser_capture_network`, `browser_inspect_a11y_audit`, `browser_fullpage_screenshot`
- **Purpose:** Adds Wave 2 Packs 5 & 9 plus Pack 7 Extended: scoped Tab Groups, dry-run tab dedupe, named workspaces, token-scrubbed bookmark/history recall, auth-header-stripped DevTools console/network capture, read-only A11y & Core Web Vitals audits, CDP full-page screenshots, PDF archival into `.harley-data/exports/`, and metadata-only downloads listing.

### I. Site Connectors Co-Pilot — `site-connectors-copilot` *(New in v2.3 Wave 3)*
- **Path:** `skills/site-connectors-copilot/SKILL.md`
- **Trust Level:** `builtin`
- **Scopes:** `browser:read`, `browser:interact`, `research:extract`, `firewall:approval:request`, `model:infer`
- **Tools:** `browser_github_extract_pr_context`, `browser_github_draft_review`, `browser_docs_extract_outline`, `browser_compare_tabs_pricing`, `browser_webmail_triage`
- **Purpose:** Completes the 10-pack architecture (**43 total browser tools across 10 modular packs**) with zero-extra-permission GitHub PR diff/review helpers, Docs/YouTube outlines, multi-tab pricing comparisons, and webmail thread triage with hard Layer 3B HITL gates on Send, Merge, and Delete.

---

## 5. AgentHarley v2.0 & v2.1 Browser & Research Tools Reference

In addition to the 11 v1.0 browser tools (`browser_navigate`, `browser_a11y_snapshot`, `browser_click`, `browser_type`, `browser_scroll`, `browser_extract_text`, `browser_extract_links`, `browser_page_metadata`, `browser_list_tabs`, `browser_switch_tab`, `browser_screenshot`) and the 6 v2.0 SPA/tab tools below, **Wave 1 (v2.1)** adds 9 tools across Packs 6, 7 & 8 (26 browser tools total across 7 modular packs) plus 1 structured research exporter tool:

| Tool | Required Scope | Description |
| :--- | :--- | :--- |
| `browser_select_option` | `browser:interact` | Select an option in a native `<select>` dropdown by `value` or visible `label`, dispatching React/SPA-safe `input` & `change` events. |
| `browser_press_key` | `browser:interact` | Dispatch keyboard events (`Enter`, `Tab`, `Escape`, `ArrowDown`, etc.) on a target element or active focus; gated by Smart Two-Tier HITL when submitting filled forms. |
| `browser_wait_for` | `browser:interact` | Wait cleanly for a CSS selector, text snippet, or dynamic SPA state change up to `timeoutMs` before continuing the multi-step loop. |
| `browser_open_tab` | `browser:tabs` | Open a new validated `http(s)` tab in Chrome Bridge or Built-In Desktop Browser for parallel multi-tab research. |
| `browser_close_tab` | `browser:tabs` | Close an agent-opened or user-authorized tab cleanly once extraction completes. |
| `browser_extract_table` | `research:extract` | Extract structured `<table>` headers and rows from the active page with automatic Layer 1 indirect prompt-injection sanitization. |
| `browser_extract_article_markdown` | `research:extract` | Extract clean reader-mode Markdown (title, byline, reading time, headings, lists, code blocks) stripped of nav/ads/hidden injection text. |
| `browser_extract_structured_data` | `research:extract` | Extract JSON-LD, OpenGraph, Twitter Card, and Schema.org microdata objects for pricing, articles, jobs, and events. |
| `browser_page_diff` | `research:extract` | Snapshot page content locally and compute line-level added/removed diffs across visits or scheduled Playbook checks. |
| `browser_extract_video_transcript` | `research:extract` | Extract timestamped captions from YouTube transcript panels or HTML5 `<video><track>` cues. |
| `browser_highlight_and_annotate` | `browser:interact` | Non-destructively highlight cited elements in amber (`#F59E0B`) with an inline citation note badge (or clear annotations). |
| `browser_map_form_fields` | `browser:read` | Map all visible inputs, textareas, and selects into a structured semantic schema while flagging sensitive password/payment fields. |
| `browser_fill_form_batch` | `browser:interact` | Atomically fill multiple non-sensitive form fields in one React-safe RPC call; hard-blocks password/card/SSN fields (`L3B-BATCH-SENSITIVE-FIELD-01`) and pauses for HITL if `submit: true`. |
| `browser_record_start` | `browser:read` | Start recording user clicks, inputs, and selects on an authorized tab while automatically masking/excluding password and payment fields. |
| `browser_record_stop` | `browser:read` | Stop macro recording and optionally persist the sanitized steps directly into AgentHarley's Playbooks (`saveAsPlaybook: true`). |
| `research_export` | `research:extract` | Save structured research findings and tables as `.md`, `.csv`, or `.json` artifacts in `.harley-data/exports/` with a downloadable `/api/exports/:id/download` URL. |

---

## 6. Authoring & Validating Custom Skills

1. Create `skills/<your-skill-slug>/SKILL.md` using the canonical YAML frontmatter format above.
2. Declare only the minimal capability scopes from `CAPABILITY_SCOPES` (never wildcards).
3. Validate locally using `@harley/shared`:
   ```bash
   node -e "import('./packages/shared/src/index.mjs').then(s => { const sk = s.parseSkillFileSync('skills/<your-skill-slug>/SKILL.md'); console.log(s.validateSkillDescriptor(sk), sk.hash); })"
   ```
4. If pinning as `verified`, record the printed SHA-256 digest in `skills/hashes.json` and run `npm run audit:security`.
