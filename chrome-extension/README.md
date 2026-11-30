# Harley Extension Bridge (Chrome Manifest V3)

OpenClaw-inspired authenticated Chrome Extension Bridge that exposes modular, tab-scoped browser capabilities to the **Harley Desktop AI Agent** over `ws://127.0.0.1:4789/ws/bridge`.

## Load Unpacked in Chrome

1. Open Google Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select this `chrome-extension/` directory.
4. Pin **Harley Extension Bridge** to your Chrome toolbar for instant access.

## Pairing with Harley Desktop App

1. Start the Harley Gateway / Desktop App (listening on `127.0.0.1:4789`).
2. Copy your **Bridge Pairing Token** from the Harley Desktop App's Extension Bridge panel.
3. Click the Harley Extension icon in Chrome, paste the **Pairing Token** (default URL: `ws://127.0.0.1:4789/ws/bridge`), and click **Save & Connect**.
4. The status pill will turn molten amber (**Connected**).

## Security Model & Usage

- **Explicit Per-Tab Opt-In**: Harley has zero global access to your open tabs. Navigate to a tab you want Harley to work on, open the extension popup, and switch on **Allow Harley on this tab** (which grants origin-scoped host permission on demand).
- **Protected Domains Blocked by Default**: Chrome internal pages (`chrome://`, `chrome-extension://`, `file://`, `devtools://`) are unconditionally blocked. Banking, payment, password manager, and SSO/auth portals are automatically blocked unless explicitly overridden per tab, and password/payment fields are always redacted and blocked from typing.
- **Prompt Injection Hardening**: `browser_a11y_snapshot` and text extractors strip hidden/offscreen DOM nodes and zero-width / BiDi override Unicode characters before returning compact `[ref=eN]` accessibility trees.
- **Emergency Pause / Kill Switch**: Click **Emergency Pause / Reclaim Control** in the popup — or click **Pause** directly on the floating Charcoal & Amber **HARLEY ACTIVE** pill on the active webpage — to instantly block all bridge tool executions.

## Modular Tool Packs

| Pack | Tools Registered via `bridge.register` |
| --- | --- |
| **Navigator** | `browser_navigate`, `browser_list_tabs`, `browser_switch_tab` |
| **A11y Vision** | `browser_a11y_snapshot`, `browser_screenshot` |
| **DOM Action** | `browser_click`, `browser_type`, `browser_scroll`, `browser_extract_text` |
| **Research Clipper** | `browser_extract_links`, `browser_page_metadata` |
