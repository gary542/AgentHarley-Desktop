# AgentHarley v2.0 Extension Bridge (Chrome Manifest V3)

OpenClaw-inspired authenticated Chrome Extension Bridge that exposes **17 modular, tab-scoped v2.0 browser automation tools** (React/Vue/Angular SPA-safe forms, multi-tab research, Two-Tier mutation detection metadata, and compact a11y vision) to the **AgentHarley Desktop AI Agent** over `ws://127.0.0.1:4789/ws/bridge`.

## Load Unpacked in Chrome

1. Open Google Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select this `chrome-extension/` directory.
4. Pin **AgentHarley v2.0 Extension Bridge** to your Chrome toolbar for instant access.

## Pairing with Harley Desktop App

1. Start the Harley Gateway / Desktop App (listening on `127.0.0.1:4789`).
2. Copy your **Bridge Pairing Token** from the Harley Desktop App's Extension Bridge panel.
3. Click the Harley Extension icon in Chrome, paste the **Pairing Token** (default URL: `ws://127.0.0.1:4789/ws/bridge`), and click **Save & Connect**.
4. The status pill will turn molten amber (**Connected**).

## Security Model & Usage

- **Explicit Per-Tab Opt-In**: Harley has zero global access to your open tabs. Navigate to a tab you want Harley to work on, open the extension popup, and switch on **Allow Harley on this tab** (which grants origin-scoped host permission on demand). `browser_open_tab` only opens safe `http(s)://` URLs and auto-scopes them; `browser_close_tab` only closes tabs in `allowedTabIds`.
- **Protected Domains Blocked by Default**: Chrome internal pages (`chrome://`, `chrome-extension://`, `file://`, `devtools://`) are unconditionally blocked. Banking, payment, password manager, and SSO/auth portals are automatically blocked unless explicitly overridden per tab, and password/payment fields are always redacted and blocked from typing.
- **Two-Tier Mutation Metadata**: Non-sensitive session-filled form fields are tracked (never passwords/secrets) and `browser_click` / `browser_press_key` attach `{ isStateMutating, buttonLabel, filledFields }` metadata for HITL submit confirmation previews.
- **Prompt Injection Hardening**: `browser_a11y_snapshot`, text, link, and table extractors strip hidden/offscreen DOM nodes and zero-width / BiDi override Unicode characters before returning sanitized results.
- **Emergency Pause / Kill Switch**: Click **Emergency Pause / Reclaim Control** in the popup — or click **Pause** directly on the floating Charcoal & Amber **HARLEY v2** pill on the active webpage — to instantly block all bridge tool executions.

## Modular Tool Packs (17 Tools)

| Pack | Tools Registered via `bridge.register` |
| --- | --- |
| **Navigator (5)** | `browser_navigate`, `browser_list_tabs`, `browser_switch_tab`, `browser_open_tab`, `browser_close_tab` |
| **A11y Vision (3)** | `browser_a11y_snapshot`, `browser_screenshot`, `browser_wait_for` |
| **DOM Action (6)** | `browser_click`, `browser_type`, `browser_select_option`, `browser_press_key`, `browser_scroll`, `browser_extract_text` |
| **Research Clipper (3)** | `browser_extract_links`, `browser_page_metadata`, `browser_extract_table` |
