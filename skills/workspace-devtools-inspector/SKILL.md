---
name: workspace-devtools-inspector
version: 2.2.0
description: Organize authorized browser tabs into Tab Groups and named Workspaces, safely search Chrome bookmarks and history, inspect read-only console/network/A11y/Web Vitals diagnostics, capture full-page screenshots, export PDF archives, and list Chrome download metadata.
author: Harley Core
trust_level: builtin
category: automation
enabled: true
tags: [workspaces, tab-groups, bookmarks, history, devtools, cdp, a11y, pdf, downloads]
capabilities:
  - "browser:read"
  - "browser:tabs"
  - "browser:screenshot"
  - "research:extract"
  - "model:infer"
tools:
  - browser_group_tabs
  - browser_dedupe_tabs
  - browser_save_workspace
  - browser_restore_workspace
  - browser_search_bookmarks
  - browser_search_history
  - browser_export_page_pdf
  - browser_list_downloads
  - browser_capture_console
  - browser_capture_network
  - browser_inspect_a11y_audit
  - browser_fullpage_screenshot
requires_approval_on:
  - sensitive_portal
  - scheduled_run_mutation
---

# Workspace Orchestrator, DevTools Inspector & PDF/Downloads Bridge

## Purpose
Extend **AgentHarley** with Wave 2 browser orchestration and read-only developer diagnostics across **Pack 5 (`workspaceOrchestrator`)**, **Pack 7 Extended (`PDF & Downloads`)**, and **Pack 9 (`devtoolsInspector`)** — bringing the platform to **38 modular browser tools across 9 packs** while keeping zero elevated required permissions (`tabGroups`, `bookmarks`, `history`, `downloads`, and `debugger` remain strictly opt-in `optional_permissions`).

## Operational Rules
1. **Strict Tab-Scope Isolation**: `browser_group_tabs` and `browser_dedupe_tabs` operate EXCLUSIVELY on `allowedTabIds` (never touching unauthorized user tabs). `browser_dedupe_tabs` defaults to `dryRun: true`.
2. **Sensitive Domain & Token Scrubbing**: `browser_search_bookmarks`, `browser_search_history`, and `browser_save_workspace` automatically filter out banking, password manager, crypto wallet, and OAuth/login portals and strip query-string tokens (`?token=`, `?key=`, `?code=`) via `scrubSensitiveTelemetry()`.
3. **Zero Header/Secret Leakage in DevTools**: `browser_capture_network` and `browser_capture_console` NEVER return `Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key`, or unredacted API keys/JWTs.
4. **Metadata-Only Downloads**: `browser_list_downloads` returns filename, MIME type, size, state, and timestamp only — never silently reads or exfiltrates local file contents.
5. **Sensitive Portal Protection for Captures**: `browser_export_page_pdf` and `browser_fullpage_screenshot` refuse execution on sensitive banking/auth/vault portals without explicit operator approval, and persist clean PDFs directly into `.harley-data/exports/`.

## Tool Usage Pattern
- Organize research tabs: `browser_group_tabs({ title: "Amber · Research", color: "orange" })` / `browser_dedupe_tabs({ dryRun: true })`
- Save & restore named tab sets: `browser_save_workspace({ name: "Competitor Analysis" })` → `browser_restore_workspace({ name: "Competitor Analysis" })`
- Recall prior docs safely: `browser_search_bookmarks({ query: "RFC 6455" })` / `browser_search_history({ query: "docs", daysBack: 14 })`
- Debug live web apps safely: `browser_capture_console({ levels: ["error", "warn"] })`, `browser_capture_network({ onlyErrors: true })`, `browser_inspect_a11y_audit({})`, `browser_fullpage_screenshot({ format: "png" })`
- Archive & check downloads: `browser_export_page_pdf({ title: "Quarterly Report" })`, `browser_list_downloads({ limit: 15 })`
