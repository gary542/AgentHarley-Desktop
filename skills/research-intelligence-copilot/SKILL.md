---
name: research-intelligence-copilot
version: 2.1.0
description: Extract reader-mode Markdown, JSON-LD/OpenGraph structured schemas, live page diffs, video transcripts, amber citation highlights, semantic batch form filling, and show-me macro recordings to Playbooks.
author: Harley Core
trust_level: builtin
category: research
enabled: true
tags: [research, markdown, json-ld, diff, transcript, form-copilot, macro-recorder, side-panel]
capabilities:
  - "browser:read"
  - "browser:interact"
  - "research:extract"
  - "firewall:approval:request"
  - "model:infer"
tools:
  - browser_extract_article_markdown
  - browser_extract_structured_data
  - browser_page_diff
  - browser_extract_video_transcript
  - browser_highlight_and_annotate
  - browser_map_form_fields
  - browser_fill_form_batch
  - browser_record_start
  - browser_record_stop
requires_approval_on:
  - state_mutating_submit
  - scheduled_run_mutation
  - sensitive_portal
---

# Research Intelligence, Form Co-Pilot & Macro Recorder

## Purpose
Equip **AgentHarley** with high-leverage browser intelligence across both the Chrome MV3 Extension (including the docked Chrome Side Panel and optional right-click context menus) and the Built-In Desktop Browser:
- **Pack 6 · Research Intelligence (`5 tools`)**: Reader-mode Markdown clipping, JSON-LD/OpenGraph/Microdata schema extraction, local page-change diffs, caption/video transcript extraction, and non-destructive amber page citations.
- **Pack 7 · Form Co-Pilot (`2 tools`)**: Semantic form schema mapping and React-safe atomic batch filling for non-sensitive fields only.
- **Pack 8 · Macro Recorder (`2 tools`)**: Live click/input demonstration recording that converts sanitized browser actions directly into reusable AgentHarley Playbooks.

## Operational Rules
1. **Mandatory Layer 1B Sanitization**: Every extracted article, JSON-LD payload, page diff, video transcript, and form map MUST pass through Harley Firewall Layer 1B indirect DOM prompt-injection sanitization before entering LLM context.
2. **Zero Credential / Payment Auto-Fill**: `browser_fill_form_batch` is hard-blocked (`L3B-BATCH-SENSITIVE-FIELD-01`) on password, OTP, CVV, credit card, SSN, or secret fields — both in the Firewall and in the DOM script.
3. **Two-Tier HITL Before Submission**: `browser_fill_form_batch` NEVER auto-submits without explicit Layer 3B Human-in-the-Loop approval (`L3B-MUTATION-SUBMIT-01`) showing a DLP-redacted summary of all filled fields.
4. **Secret-Safe Macro Recording**: `browser_record_start` / `browser_record_stop` automatically skips or masks password, OTP, and payment inputs so no secret ever enters Playbooks or persistent storage.
5. **Scoped Least-Privilege Access**: All tools execute strictly on user-authorized Chrome tabs or the Built-In Desktop Browser; never request wildcard global tab access.

## Tool Usage Pattern
- Clip clean reader Markdown: `browser_extract_article_markdown({ maxChars, includeLinks, tabId })`
- Extract pricing/article/event schemas: `browser_extract_structured_data({ tabId })`
- Track page updates between runs: `browser_page_diff({ key, selector, reset, tabId })`
- Pull YouTube or HTML5 `<track>` transcripts: `browser_extract_video_transcript({ maxSegments, tabId })`
- Spotlight citations on-page: `browser_highlight_and_annotate({ ref, selector, note, clear, tabId })`
- Map & batch-fill non-sensitive forms: `browser_map_form_fields({ tabId })` → `browser_fill_form_batch({ fields, submit: false, tabId })`
- Record & save a reusable Playbook: `browser_record_start({ name, tabId })` → `browser_record_stop({ name, saveAsPlaybook: true, tabId })`
