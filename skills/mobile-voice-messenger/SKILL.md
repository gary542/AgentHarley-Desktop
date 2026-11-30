---
name: mobile-voice-messenger
version: 1.0.0
description: Ingest Android companion voice notes, transcribe speech safely, orchestrate agent tasks, and dispatch real-time push notifications and HITL approval prompts back to mobile.
author: Harley Core
trust_level: builtin
category: mobile
enabled: true
capabilities:
  - "mobile:voice:read"
  - "mobile:notify"
  - "firewall:approval:request"
  - "model:infer"
tools:
  - mobile_push_notify
  - mobile_request_approval
requires_approval_on:
  - broadcast_unpaired_device
---

# Mobile Voice Messenger

## Purpose
Bridge the Harley Desktop Agent with the paired **Harley Android Companion APK** and **Mobile PWA** (`/mobile`), turning spoken voice notes into autonomous agent runs with live push status updates.

## Operational Rules
1. **Paired Devices Only**: Accept voice notes and deliver push notifications only to authenticated, paired mobile devices carrying a valid signed device token.
2. **Voice-to-Firewall Pipeline**: Persist uploaded audio safely under `.harley-data/voice-notes/`, transcribe via `ModelRouter.transcribeAudio()`, and evaluate the resulting transcript through the Harley Agent Firewall before launching any agent step.
3. **Concise Push Cadence**: Dispatch structured push events (`task_started`, `task_progress`, `approval_required`, `task_completed`, `firewall_alert`, `info`) with clear, glanceable titles and bodies suitable for Android high-priority notifications.
4. **Offline Resilience**: Store every push notification in the mobile message ledger so reconnecting Android devices synchronize missed updates automatically.
5. **Interactive Approvals**: When the Firewall requires Human-in-the-Loop approval during a task, immediately push an `approval_required` notification containing the `approvalId`, risk score, and summary so the user can Approve or Deny directly from Android.

## Tool Usage Pattern
- Send real-time status or completion pushes with `mobile_push_notify` (`{ type, title, body, taskId, metadata }`).
- Escalate gated actions with `mobile_request_approval` (`{ approvalId, summary, riskScore }`).
