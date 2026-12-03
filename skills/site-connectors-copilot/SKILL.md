---
name: site-connectors-copilot
version: 2.3.0
description: Domain-aware semantic connectors for GitHub PR reviews (read & draft only), Google Docs/Notion/YouTube outlines, multi-tab pricing & product comparisons, and webmail thread triage with strict Layer 3B HITL gates on Send, Merge, and Delete.
author: Harley Core
trust_level: builtin
category: research
enabled: true
tags: [github, youtube, docs, pricing, webmail, connectors, hitl]
capabilities:
  - "browser:read"
  - "browser:interact"
  - "research:extract"
  - "firewall:approval:request"
  - "model:infer"
tools:
  - browser_github_extract_pr_context
  - browser_github_draft_review
  - browser_docs_extract_outline
  - browser_compare_tabs_pricing
  - browser_webmail_triage
requires_approval_on:
  - state_mutating_submit
  - scheduled_run_mutation
  - sensitive_portal
---

# Site Connectors Co-Pilot (Pack 10)

## Purpose
Equip **AgentHarley** with fast, structured, zero-extra-permission semantic helpers across high-frequency developer and knowledge-worker sites (**43 total browser tools across 10 modular packs**):
- **GitHub Connector (`browser_github_extract_pr_context`, `browser_github_draft_review`):** Read PR diffs, review threads, and CI checks; draft Markdown review comments without ever submitting or merging autonomously.
- **Docs & YouTube Connector (`browser_docs_extract_outline`):** Extract structured document outlines (Google Docs, Notion, Confluence, Wikipedia) and YouTube chapter timestamps into clean Markdown ready for `research_export`.
- **Multi-Tab Pricing Comparator (`browser_compare_tabs_pricing`):** Harvest and merge plans, prices, currencies, and features across multiple user-authorized tabs into a single comparison table.
- **Webmail Triage Helper (`browser_webmail_triage`):** Summarize visible email threads (participants, deadlines, action items) and pre-fill draft replies without ever clicking Send or Delete.

## Operational Rules
1. **Strict Draft-Only Invariant (Layer 3B HITL):** `browser_github_draft_review` (`submit: true` / `merge: true`) and `browser_webmail_triage` (`send: true` / `delete: true`) ALWAYS trigger Firewall Layer 3B `REQUIRE_APPROVAL` (`L3B-MUTATION-SUBMIT-01`) with a DLP-redacted `mutationPreview`.
2. **Mandatory Layer 1B & DLP Scrubbing:** All PR comments, webmail threads, document outlines, and pricing tables pass through Layer 1B indirect DOM prompt-injection sanitization, and webmail telemetry additionally runs through `scrubSensitiveTelemetry()`.
3. **Scoped Tab Access Only:** `browser_compare_tabs_pricing` scans strictly user-authorized `allowedTabIds` and automatically skips sensitive banking/auth tabs.
