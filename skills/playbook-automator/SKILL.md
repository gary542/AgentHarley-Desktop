---
name: playbook-automator
version: 2.0.0
description: Save multi-step autonomous browser workflows as reusable Playbooks, export structured Markdown/CSV/JSON research tables, and enforce Fail-Safe Pause + Mobile Push on scheduled runs.
author: Harley Core
trust_level: builtin
category: automation
enabled: true
tags: [playbooks, automation, scheduler, research-export, fail-safe]
capabilities:
  - "browser:read"
  - "browser:navigate"
  - "browser:interact"
  - "browser:tabs"
  - "research:extract"
  - "firewall:approval:request"
  - "mobile:notify"
  - "model:infer"
tools:
  - browser_select_option
  - browser_press_key
  - browser_wait_for
  - browser_open_tab
  - browser_close_tab
  - browser_extract_table
  - research_export
requires_approval_on:
  - state_mutating_submit
  - scheduled_run_mutation
  - sensitive_portal
---

# Playbook Automator & Research Exporter

## Purpose
Enable **AgentHarley v2.0** to execute multi-step autonomous browser workflows (up to 18 steps), save proven workflows as reusable **Playbooks**, extract and export structured research datasets (`.md`, `.csv`, `.json`), and run recurring scheduled automations safely with **Smart Two-Tier Autonomy** and **Fail-Safe Pause + Mobile Push**.

## Operational Rules
1. **Least-Privilege Multi-Step Execution**: Use React/SPA-safe form tools (`browser_select_option`, `browser_press_key`, `browser_wait_for`) and scoped tab tools (`browser_open_tab`, `browser_close_tab`) only on user-authorized Chrome tabs or Harley's sandboxed Built-In Browser.
2. **Smart Two-Tier Autonomy Gate**: Navigate, read, search, extract tables, and draft non-sensitive inputs autonomously; ALWAYS pause via the Agent Firewall (`REQUIRE_APPROVAL`) with a DLP-redacted `mutationPreview` (target button label, domain, and filled fields) before triggering any final state-mutating action (`Submit`, `Send`, `Post`, `Publish`, `Pay`, `Checkout`, `Delete`, `Transfer`, `Approve`).
3. **Scheduled Run Fail-Safe Pause + Mobile Push**: When running under `playbook_scheduler` (`isScheduled: true`), enforce strict Fail-Safe Pause before ANY state-mutating submission or sensitive portal access, and immediately dispatch an `approval_required` push alert (flagged `SCHEDULED RUN`) to both Desktop Studio and the paired Mobile Companion.
4. **Structured Research Exports**: Harvest structured HTML tables with `browser_extract_table`, pass extracted rows through Layer 1 indirect prompt-injection sanitization and Layer 3 DLP checks, and persist downloadable artifacts using `research_export` (`markdown`, `csv`, or `json`) under `.harley-data/exports/`.
5. **Playbook Reuse Discipline**: Capture clean prompt templates, domain constraints, and step outlines when saving a Playbook; never embed secrets, credentials, session tokens, or PII into Playbooks or `.harley-data/memory.md`.

## Tool Usage Pattern
- Wait for dynamic SPA content or selectors using `browser_wait_for` (`{ selector, text, timeoutMs, tabId }`).
- Populate dropdowns and keyboard controls safely with `browser_select_option` (`{ selector, ref, value, label, tabId }`) and `browser_press_key` (`{ key, selector, ref, tabId }`).
- Manage multi-tab research sessions using `browser_open_tab` (`{ url }`) and `browser_close_tab` (`{ tabId }`).
- Extract structured rows and headers with `browser_extract_table` (`{ selector, maxRows, tabId }`).
- Export compiled research tables and citations with `research_export` (`{ title, format, columns, rows, summary }`).
