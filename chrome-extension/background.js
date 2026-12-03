/**
 * AgentHarley v2.0 Extension Bridge — Manifest V3 Background Service Worker
 *
 * OpenClaw-inspired authenticated WebSocket bridge connecting Chrome browser
 * capabilities (17 tools across 4 modular packs) to the Harley Desktop Agent
 * Gateway (ws://127.0.0.1:4789/ws/bridge).
 *
 * Security invariants (per security.md & bestpractices.md):
 *  - Explicit per-tab opt-in via allowedTabIds (zero global wildcard automation).
 *  - Unconditional block on chrome://, chrome-extension://, devtools://, file://, etc.
 *  - Automatic block on banking, payment, password manager, and SSO/auth domains
 *    unless explicitly overridden per-tab by the user.
 *  - browser_open_tab refuses restricted/sensitive URLs and auto-scopes only safe
 *    Harley-opened tabs; browser_close_tab only closes tabs in allowedTabIds.
 *  - Immediate Global Emergency Pause / Kill Switch from popup or in-page pill.
 *  - Loopback-only plaintext WebSocket enforcement (non-loopback requires wss://).
 */

const EXTENSION_VERSION = "2.3.0";
const DEFAULT_BRIDGE_URL = "ws://127.0.0.1:4789/ws/bridge";

const ALARM_KEEPALIVE = "harley-ws-keepalive";
const ALARM_RECONNECT = "harley-ws-reconnect";
const HEARTBEAT_INTERVAL_MS = 20000;
const HEARTBEAT_TIMEOUT_MS = 12000;
const MAX_EXECUTION_LOG = 50;
const BACKOFF_SCHEDULE_MS = [1000, 2000, 4000, 8000, 15000, 30000];

// Canonical JSON-RPC 2.0 error codes aligned with packages/shared/src/protocol.mjs
const RPC_ERRORS = Object.freeze({
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  FIREWALL_BLOCKED: -32001,
  APPROVAL_REQUIRED: -32002,
  UNAUTHORIZED: -32003,
  TAB_NOT_ALLOWED: -32004,
  BRIDGE_PAUSED: -32005,
  TIMEOUT: -32006,
});

// Protocols that are unconditionally forbidden (never injectable or automatable)
const HARD_BLOCKED_PROTOCOLS = new Set([
  "chrome:",
  "chrome-extension:",
  "chrome-search:",
  "chrome-untrusted:",
  "devtools:",
  "edge:",
  "about:",
  "view-source:",
  "file:",
  "javascript:",
  "data:",
  "blob:",
]);

// High-sensitivity domains automatically blocked unless explicitly overridden
const SENSITIVE_DOMAINS = [
  // Password managers & identity vaults
  "1password.com",
  "bitwarden.com",
  "lastpass.com",
  "dashlane.com",
  "keepersecurity.com",
  "nordpass.com",
  "roboform.com",
  "pass.proton.me",
  "account.proton.me",
  // Banking, brokerage & payments
  "chase.com",
  "bankofamerica.com",
  "wellsfargo.com",
  "citi.com",
  "citibank.com",
  "capitalone.com",
  "usbank.com",
  "americanexpress.com",
  "discover.com",
  "pnc.com",
  "tdbank.com",
  "hsbc.com",
  "barclays.co.uk",
  "lloydsbank.com",
  "fidelity.com",
  "schwab.com",
  "vanguard.com",
  "etrade.com",
  "robinhood.com",
  "coinbase.com",
  "binance.com",
  "kraken.com",
  "paypal.com",
  "stripe.com",
  "venmo.com",
  "cash.app",
  "wise.com",
  "revolut.com",
  "mercury.com",
  "brex.com",
  "plaid.com",
  "irs.gov",
  "ssa.gov",
  "login.gov",
  // SSO, cloud consoles & credential portals
  "accounts.google.com",
  "myaccount.google.com",
  "login.microsoftonline.com",
  "login.live.com",
  "appleid.apple.com",
  "id.apple.com",
  "signin.aws.amazon.com",
  "console.aws.amazon.com",
  "dash.cloudflare.com",
  "okta.com",
  "auth0.com",
  "duo.com",
];

const SENSITIVE_HOST_REGEX =
  /(^|\.)(bank|banking|onlinebanking|ebanking|netbank|vault|wallet|auth|sso|signin|login|oauth|id|identity|billing|checkout|pay|payments|2fa|mfa)\./i;

const SENSITIVE_PATH_REGEX =
  /\/(login|signin|sign-in|oauth|authorize|checkout|billing\/payment|settings\/tokens|settings\/security|sessions|password|2fa|mfa)(\/|$|\?)/i;

// Modular Tool Pack Definitions (17 v2.0 tools registered via JSON-RPC bridge.register)
const TOOL_PACKS = {
  navigator: {
    id: "navigator",
    label: "Navigator Pack",
    description: "Navigate authorized tabs, list/switch scoped tabs, and safely open or close Harley-scoped tabs.",
    tools: [
      {
        name: "browser_navigate",
        pack: "navigator",
        riskLevel: "medium",
        description: "Navigate an authorized browser tab to a validated HTTP/HTTPS URL.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer", description: "Target authorized tab ID (defaults to active authorized tab)." },
            url: { type: "string", description: "Destination http:// or https:// URL." },
            waitForLoad: { type: "boolean", default: true },
          },
          required: ["url"],
        },
      },
      {
        name: "browser_list_tabs",
        pack: "navigator",
        riskLevel: "low",
        description: "List user-authorized Chrome tabs and summary authorization status.",
        inputSchema: {
          type: "object",
          properties: {
            includeUnauthorizedSummary: { type: "boolean", default: true },
          },
        },
      },
      {
        name: "browser_switch_tab",
        pack: "navigator",
        riskLevel: "low",
        description: "Activate and focus an authorized browser tab.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer", description: "Authorized tab ID to focus." },
          },
          required: ["tabId"],
        },
      },
      {
        name: "browser_open_tab",
        pack: "navigator",
        riskLevel: "medium",
        description: "Open a new safe http(s):// tab and auto-scope it to allowedTabIds (blocks restricted/sensitive URLs).",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string", description: "Safe http:// or https:// URL to open." },
            active: { type: "boolean", default: true, description: "Whether to focus the newly opened tab." },
            waitForLoad: { type: "boolean", default: true },
          },
          required: ["url"],
        },
      },
      {
        name: "browser_close_tab",
        pack: "navigator",
        riskLevel: "medium",
        description: "Close an authorized Chrome tab (refuses tabs not in allowedTabIds).",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer", description: "Authorized tab ID to close." },
          },
          required: ["tabId"],
        },
      },
    ],
  },
  a11yVision: {
    id: "a11yVision",
    label: "A11y Vision Pack",
    description: "OpenClaw-style compact accessibility tree snapshots, visible screenshots, and DOM condition waits.",
    tools: [
      {
        name: "browser_a11y_snapshot",
        pack: "a11yVision",
        riskLevel: "low",
        description: "Capture a compact, prompt-injection-sanitized accessibility tree with [ref=eN] handles.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            maxNodes: { type: "integer", default: 250 },
            maxTextLength: { type: "integer", default: 160 },
            interactiveOnly: { type: "boolean", default: false },
          },
        },
      },
      {
        name: "browser_screenshot",
        pack: "a11yVision",
        riskLevel: "low",
        description: "Capture a compressed visible viewport screenshot of an authorized active tab.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            format: { type: "string", enum: ["jpeg", "png"], default: "jpeg" },
            quality: { type: "integer", minimum: 10, maximum: 100, default: 75 },
          },
        },
      },
      {
        name: "browser_wait_for",
        pack: "a11yVision",
        riskLevel: "low",
        description: "Wait cleanly via MutationObserver + polling until a visible CSS selector or text appears.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            selector: { type: "string", description: "CSS selector to wait for." },
            text: { type: "string", description: "Visible text substring to wait for." },
            timeoutMs: { type: "integer", minimum: 250, maximum: 15000, default: 8000 },
          },
        },
      },
    ],
  },
  domAction: {
    id: "domAction",
    label: "DOM Action Pack",
    description: "React/SPA-safe click, type, dropdown selection, keyboard events, scroll, and sanitized text extraction.",
    tools: [
      {
        name: "browser_click",
        pack: "domAction",
        riskLevel: "medium",
        description: "Click an interactive element by a11y ref handle (e.g. e12) or CSS selector with mutation-intent metadata.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            ref: { type: "string", description: "Element ref ID from browser_a11y_snapshot (e.g. e12)." },
            selector: { type: "string", description: "Fallback CSS selector." },
          },
        },
      },
      {
        name: "browser_type",
        pack: "domAction",
        riskLevel: "high",
        description: "React/Vue/Angular SPA-safe typing into a non-sensitive input/textarea by a11y ref or CSS selector.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            ref: { type: "string" },
            selector: { type: "string" },
            text: { type: "string" },
            clearFirst: { type: "boolean", default: false },
            submit: { type: "boolean", default: false },
          },
          required: ["text"],
        },
      },
      {
        name: "browser_select_option",
        pack: "domAction",
        riskLevel: "medium",
        description: "Select a <select> option by value or label (or click an ARIA combobox/listbox option).",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            ref: { type: "string" },
            selector: { type: "string" },
            value: { type: "string", description: "Option value to select." },
            label: { type: "string", description: "Visible option label text to select." },
          },
        },
      },
      {
        name: "browser_press_key",
        pack: "domAction",
        riskLevel: "medium",
        description: "Dispatch realistic keydown/keypress/keyup events (Enter, Tab, Escape, arrows, modifiers).",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            key: { type: "string", description: "Key name (e.g. Enter, Tab, Escape, ArrowDown)." },
            ref: { type: "string" },
            selector: { type: "string" },
            modifiers: {
              type: "array",
              items: { type: "string" },
              description: "Optional modifier keys (Control, Shift, Alt, Meta).",
            },
          },
          required: ["key"],
        },
      },
      {
        name: "browser_scroll",
        pack: "domAction",
        riskLevel: "low",
        description: "Scroll the viewport or bring an element into view.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            direction: { type: "string", enum: ["down", "up", "left", "right"], default: "down" },
            amount: { type: "integer", default: 500 },
            ref: { type: "string" },
            selector: { type: "string" },
            toTop: { type: "boolean", default: false },
            toBottom: { type: "boolean", default: false },
          },
        },
      },
      {
        name: "browser_extract_text",
        pack: "domAction",
        riskLevel: "low",
        description: "Extract sanitized visible text from a specific element or main page content.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            ref: { type: "string" },
            selector: { type: "string" },
            maxLength: { type: "integer", default: 12000 },
          },
        },
      },
    ],
  },
  researchClipper: {
    id: "researchClipper",
    label: "Research Clipper Pack",
    description: "Extract structured links, sanitized page metadata, and HTML/ARIA tables for research export.",
    tools: [
      {
        name: "browser_extract_links",
        pack: "researchClipper",
        riskLevel: "low",
        description: "Extract deduplicated visible hyperlinks with text and safety filtering.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            selector: { type: "string" },
            maxLinks: { type: "integer", default: 100 },
            sameOriginOnly: { type: "boolean", default: false },
          },
        },
      },
      {
        name: "browser_page_metadata",
        pack: "researchClipper",
        riskLevel: "low",
        description: "Extract page title, canonical URL, OpenGraph metadata, headings, and word count.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
          },
        },
      },
      {
        name: "browser_extract_table",
        pack: "researchClipper",
        riskLevel: "low",
        description: "Extract structured sanitized headers and rows from HTML <table> or ARIA table/grid elements.",
        inputSchema: {
          type: "object",
          properties: {
            tabId: { type: "integer" },
            ref: { type: "string" },
            selector: { type: "string" },
            maxRows: { type: "integer", minimum: 1, maximum: 500, default: 100 },
          },
        },
      },
    ],
  },
  researchIntelligence: {
    id: "researchIntelligence",
    label: "Research Intelligence Pack",
    description: "Article Markdown cleaning, JSON-LD/Schema.org extraction, selector change diffing, video transcripts & amber page highlights.",
    tools: [
      {
        name: "browser_extract_article_markdown",
        pack: "researchIntelligence",
        riskLevel: "low",
        description: "Strip navbars/ads and extract structured Markdown from articles and documentation pages.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, maxLength: { type: "integer" }, includeMetadata: { type: "boolean" } } },
      },
      {
        name: "browser_extract_structured_data",
        pack: "researchIntelligence",
        riskLevel: "low",
        description: "Harvest JSON-LD, Schema.org microdata, and OpenGraph/Twitter tags.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, includeOpenGraph: { type: "boolean" }, includeMicrodata: { type: "boolean" } } },
      },
      {
        name: "browser_page_diff",
        pack: "researchIntelligence",
        riskLevel: "low",
        description: "Compare a CSS selector or page body against its stored baseline snapshot to detect changes.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, selector: { type: "string" }, baselineKey: { type: "string" }, resetBaseline: { type: "boolean" } } },
      },
      {
        name: "browser_extract_video_transcript",
        pack: "researchIntelligence",
        riskLevel: "low",
        description: "Extract captions, subtitle cues, and chapter markers from YouTube/HTML5 video tabs.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, includeTimestamps: { type: "boolean" }, maxLength: { type: "integer" } } },
      },
      {
        name: "browser_highlight_and_annotate",
        pack: "researchIntelligence",
        riskLevel: "low",
        description: "Highlight matching passages directly on the live page in Molten Amber with dismissible annotation pins.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, annotations: { type: "array" }, clearExisting: { type: "boolean" } } },
      },
    ],
  },
  formCopilot: {
    id: "formCopilot",
    label: "Form Copilot Pack",
    description: "Map form schemas with sensitivity flags and atomically batch-fill non-sensitive fields (React-safe, Two-Tier submit guarded).",
    tools: [
      {
        name: "browser_map_form_fields",
        pack: "formCopilot",
        riskLevel: "low",
        description: "Scan visible forms and ARIA controls into a typed field schema with sensitivity protection.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, formSelector: { type: "string" } } },
      },
      {
        name: "browser_fill_form_batch",
        pack: "formCopilot",
        riskLevel: "medium",
        description: "Atomically fill multiple non-sensitive fields (blocks passwords/cards and never auto-submits).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, fields: { type: "array" } }, required: ["fields"] },
      },
      {
        name: "browser_export_page_pdf",
        pack: "formCopilot",
        riskLevel: "low",
        description: "Capture a clean PDF archive of an authorized tab via CDP Page.printToPDF (blocked on sensitive portals).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, title: { type: "string" }, landscape: { type: "boolean" }, printBackground: { type: "boolean" } } },
      },
      {
        name: "browser_list_downloads",
        pack: "formCopilot",
        riskLevel: "low",
        description: "List recent Chrome downloads metadata only (filename, MIME, size, state).",
        inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer" } } },
      },
    ],
  },
  macroRecorder: {
    id: "macroRecorder",
    label: "Visual Macro Recorder Pack",
    description: "Record live Chrome clicks and non-sensitive inputs directly into reusable AgentHarley v2 Playbooks.",
    tools: [
      {
        name: "browser_record_start",
        pack: "macroRecorder",
        riskLevel: "low",
        description: "Start recording semantic steps on an authorized tab (password/payment fields excluded).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, name: { type: "string" } } },
      },
      {
        name: "browser_record_stop",
        pack: "macroRecorder",
        riskLevel: "low",
        description: "Stop recording and return semantic Playbook steps (optionally saving as a Playbook).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, saveAsPlaybook: { type: "boolean" }, playbookName: { type: "string" }, description: { type: "string" } } },
      },
    ],
  },
  workspaceOrchestrator: {
    id: "workspaceOrchestrator",
    label: "Workspace & Tabs Orchestrator Pack",
    description: "Group authorized tabs, dedupe stale tabs, save/restore named workspaces, and search bookmarks/history safely.",
    tools: [
      {
        name: "browser_group_tabs",
        pack: "workspaceOrchestrator",
        riskLevel: "low",
        description: "Group authorized tabs into a color-coded Chrome Tab Group (scoped strictly to allowedTabIds).",
        inputSchema: { type: "object", properties: { title: { type: "string" }, color: { type: "string" }, tabIds: { type: "array" }, collapsed: { type: "boolean" } }, required: ["title"] },
      },
      {
        name: "browser_dedupe_tabs",
        pack: "workspaceOrchestrator",
        riskLevel: "low",
        description: "Detect duplicate authorized tabs and optionally close them (dryRun defaults to true).",
        inputSchema: { type: "object", properties: { dryRun: { type: "boolean" }, ignoreHash: { type: "boolean" } } },
      },
      {
        name: "browser_save_workspace",
        pack: "workspaceOrchestrator",
        riskLevel: "low",
        description: "Save authorized non-sensitive tabs as a named workspace (excludes sensitive domains).",
        inputSchema: { type: "object", properties: { name: { type: "string" }, saveToBookmarks: { type: "boolean" } }, required: ["name"] },
      },
      {
        name: "browser_restore_workspace",
        pack: "workspaceOrchestrator",
        riskLevel: "low",
        description: "Restore a named workspace into safe auto-scoped tabs (or list saved workspaces).",
        inputSchema: { type: "object", properties: { name: { type: "string" }, listOnly: { type: "boolean" }, groupTabs: { type: "boolean" } } },
      },
      {
        name: "browser_search_bookmarks",
        pack: "workspaceOrchestrator",
        riskLevel: "low",
        description: "Search Chrome bookmarks while stripping URL tokens and filtering sensitive portals.",
        inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer" } }, required: ["query"] },
      },
      {
        name: "browser_search_history",
        pack: "workspaceOrchestrator",
        riskLevel: "low",
        description: "Search recent Chrome history while stripping URL tokens and filtering sensitive portals.",
        inputSchema: { type: "object", properties: { query: { type: "string" }, daysBack: { type: "integer" }, limit: { type: "integer" } }, required: ["query"] },
      },
    ],
  },
  devtoolsInspector: {
    id: "devtoolsInspector",
    label: "DevTools Inspector Pack",
    description: "Read-only console errors, scrubbed network failures, A11y & Core Web Vitals audits, and full-page CDP screenshots.",
    tools: [
      {
        name: "browser_capture_console",
        pack: "devtoolsInspector",
        riskLevel: "low",
        description: "Capture recent console errors/warnings and uncaught exceptions (DLP-scrubbed).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, levels: { type: "array" }, limit: { type: "integer" } } },
      },
      {
        name: "browser_capture_network",
        pack: "devtoolsInspector",
        riskLevel: "low",
        description: "Capture failing XHR/Fetch requests (strictly strips Authorization/Cookie/API keys).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, onlyErrors: { type: "boolean" }, limit: { type: "integer" } } },
      },
      {
        name: "browser_inspect_a11y_audit",
        pack: "devtoolsInspector",
        riskLevel: "low",
        description: "Run read-only accessibility & Core Web Vitals audit on an authorized tab.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" } } },
      },
      {
        name: "browser_fullpage_screenshot",
        pack: "devtoolsInspector",
        riskLevel: "low",
        description: "Capture a full-scroll page screenshot via CDP (blocked on sensitive portals).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, format: { type: "string" }, quality: { type: "integer" } } },
      },
    ],
  },
  siteConnectors: {
    id: "siteConnectors",
    label: "Site Connectors Pack",
    description: "Domain-aware read & draft helpers for GitHub PRs, YouTube/Docs outlines, multi-tab pricing comparisons, and webmail triage.",
    tools: [
      {
        name: "browser_github_extract_pr_context",
        pack: "siteConnectors",
        riskLevel: "low",
        description: "Extract GitHub PR/Issue diffs, review threads, branches, and CI checks (read-only).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, maxFiles: { type: "integer" }, maxComments: { type: "integer" } } },
      },
      {
        name: "browser_github_draft_review",
        pack: "siteConnectors",
        riskLevel: "medium",
        description: "Draft a GitHub PR/Issue review comment without submitting or merging (Layer 3B HITL on submit).",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, body: { type: "string" }, selector: { type: "string" }, submit: { type: "boolean" } }, required: ["body"] },
      },
      {
        name: "browser_docs_extract_outline",
        pack: "siteConnectors",
        riskLevel: "low",
        description: "Extract structured document outlines (Google Docs, Notion, Wikipedia) or YouTube chapters.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, maxHeadings: { type: "integer" } } },
      },
      {
        name: "browser_compare_tabs_pricing",
        pack: "siteConnectors",
        riskLevel: "low",
        description: "Extract and merge pricing tiers across multiple authorized open tabs into a comparison matrix.",
        inputSchema: { type: "object", properties: { tabIds: { type: "array" }, maxTabs: { type: "integer" } } },
      },
      {
        name: "browser_webmail_triage",
        pack: "siteConnectors",
        riskLevel: "medium",
        description: "Summarize visible webmail threads or pre-fill reply drafts without ever sending or deleting.",
        inputSchema: { type: "object", properties: { tabId: { type: "integer" }, mode: { type: "string" }, draftText: { type: "string" } } },
      },
    ],
  },
};

const TOOL_TO_PACK = {};
for (const [packKey, packDef] of Object.entries(TOOL_PACKS)) {
  for (const tool of packDef.tools) {
    TOOL_TO_PACK[tool.name] = packKey;
  }
}

// ---------------------------------------------------------------------------
// Persistent & In-Memory Bridge State
// ---------------------------------------------------------------------------

const DEFAULT_STATE = {
  bridgeUrl: DEFAULT_BRIDGE_URL,
  pairingToken: "",
  paused: false,
  allowedTabIds: [],
  sensitiveApprovedTabIds: [],
  toolPacks: {
    navigator: true,
    a11yVision: true,
    domAction: true,
    researchClipper: true,
    researchIntelligence: true,
    formCopilot: true,
    macroRecorder: true,
    workspaceOrchestrator: true,
    devtoolsInspector: true,
    siteConnectors: true,
  },
  connectionState: {
    status: "disconnected", // disconnected | connecting | connected | reconnecting | paused | auth_error
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    lastError: null,
    reconnectAttempt: 0,
    gatewaySessionId: null,
  },
  executionLog: [],
  securityStats: {
    totalAllowed: 0,
    totalBlocked: 0,
    lastBlockedReason: null,
    lastBlockedUrl: null,
  },
};

let state = structuredClone(DEFAULT_STATE);
let allowedTabIds = new Set();
let sensitiveApprovedTabIds = new Set();
let stateLoaded = false;

let ws = null;
let reconnectTimer = null;
let heartbeatTimer = null;
let lastPongAt = 0;
let rpcSeq = 1;
const clientInstanceId = `harley-ext-${crypto.randomUUID().slice(0, 8)}`;

// ---------------------------------------------------------------------------
// Storage Helpers
// ---------------------------------------------------------------------------

async function loadState() {
  if (stateLoaded) return;
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
  state = {
    ...structuredClone(DEFAULT_STATE),
    ...stored,
    toolPacks: {
      ...DEFAULT_STATE.toolPacks,
      ...(stored.toolPacks || {}),
    },
    connectionState: {
      ...DEFAULT_STATE.connectionState,
      ...(stored.connectionState || {}),
    },
    securityStats: {
      ...DEFAULT_STATE.securityStats,
      ...(stored.securityStats || {}),
    },
    executionLog: Array.isArray(stored.executionLog)
      ? stored.executionLog.slice(0, MAX_EXECUTION_LOG)
      : [],
  };

  allowedTabIds = new Set(
    Array.isArray(state.allowedTabIds) ? state.allowedTabIds.map(Number).filter(Number.isInteger) : []
  );
  sensitiveApprovedTabIds = new Set(
    Array.isArray(state.sensitiveApprovedTabIds)
      ? state.sensitiveApprovedTabIds.map(Number).filter(Number.isInteger)
      : []
  );

  // Prune any tab IDs that no longer exist across restarts
  await pruneClosedTabs();
  stateLoaded = true;
}

async function persistState(partialKeys = null) {
  state.allowedTabIds = Array.from(allowedTabIds);
  state.sensitiveApprovedTabIds = Array.from(sensitiveApprovedTabIds);

  const payload = partialKeys
    ? Object.fromEntries(partialKeys.map((k) => [k, state[k]]))
    : state;

  await chrome.storage.local.set(payload);
  updateExtensionBadge();
  notifyPopupStateChanged();
}

function notifyPopupStateChanged() {
  chrome.runtime
    .sendMessage({
      type: "STATE_UPDATED",
      state: getPublicStateSnapshot(),
    })
    .catch(() => {
      // Popup is not open — expected in MV3
    });
}

function getPublicStateSnapshot() {
  return {
    bridgeUrl: state.bridgeUrl,
    pairingToken: state.pairingToken,
    paused: state.paused,
    allowedTabIds: Array.from(allowedTabIds),
    sensitiveApprovedTabIds: Array.from(sensitiveApprovedTabIds),
    toolPacks: { ...state.toolPacks },
    connectionState: { ...state.connectionState },
    executionLog: state.executionLog.slice(0, MAX_EXECUTION_LOG),
    securityStats: { ...state.securityStats },
    clientInstanceId,
    version: EXTENSION_VERSION,
  };
}

async function pruneClosedTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    const openIds = new Set(tabs.map((t) => t.id).filter((id) => typeof id === "number"));
    let changed = false;
    for (const id of allowedTabIds) {
      if (!openIds.has(id)) {
        allowedTabIds.delete(id);
        changed = true;
      }
    }
    for (const id of sensitiveApprovedTabIds) {
      if (!openIds.has(id)) {
        sensitiveApprovedTabIds.delete(id);
        changed = true;
      }
    }
    if (changed) {
      state.allowedTabIds = Array.from(allowedTabIds);
      state.sensitiveApprovedTabIds = Array.from(sensitiveApprovedTabIds);
      await chrome.storage.local.set({
        allowedTabIds: state.allowedTabIds,
        sensitiveApprovedTabIds: state.sensitiveApprovedTabIds,
      });
    }
  } catch {
    // Ignore tab query errors during startup
  }
}

function updateExtensionBadge() {
  try {
    if (state.paused) {
      chrome.action.setBadgeText({ text: "II" });
      chrome.action.setBadgeBackgroundColor({ color: "#DC2626" });
      chrome.action.setBadgeTextColor?.({ color: "#FFFFFF" });
      return;
    }

    const status = state.connectionState.status;
    if (status === "connected") {
      const count = allowedTabIds.size;
      chrome.action.setBadgeText({ text: count > 0 ? String(count) : "ON" });
      chrome.action.setBadgeBackgroundColor({ color: "#F59E0B" });
      chrome.action.setBadgeTextColor?.({ color: "#0C0D10" });
    } else if (status === "connecting" || status === "reconnecting") {
      chrome.action.setBadgeText({ text: "..." });
      chrome.action.setBadgeBackgroundColor({ color: "#92400E" });
      chrome.action.setBadgeTextColor?.({ color: "#FEF3C7" });
    } else if (status === "auth_error") {
      chrome.action.setBadgeText({ text: "!" });
      chrome.action.setBadgeBackgroundColor({ color: "#B91C1C" });
      chrome.action.setBadgeTextColor?.({ color: "#FFFFFF" });
    } else {
      chrome.action.setBadgeText({ text: "" });
    }
  } catch {
    // Badge API may not be ready in certain contexts
  }
}

// ---------------------------------------------------------------------------
// Security Policy & URL Classification (security.md / bestpractices.md)
// ---------------------------------------------------------------------------

function validateBridgeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: "Invalid WebSocket URL syntax." };
  }

  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    return { valid: false, reason: "Bridge URL must use ws:// (localhost) or wss://." };
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (parsed.protocol === "ws:" && !isLoopback) {
    return {
      valid: false,
      reason: "Plaintext ws:// is restricted to localhost/127.0.0.1. Use wss:// for remote gateways.",
    };
  }

  return { valid: true, parsed };
}

function classifyUrlSecurity(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return {
      level: "blocked",
      reason: "Missing or empty tab URL.",
      overridable: false,
      hostname: "",
    };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      level: "blocked",
      reason: "Malformed URL.",
      overridable: false,
      hostname: "",
    };
  }

  const proto = parsed.protocol.toLowerCase();
  if (HARD_BLOCKED_PROTOCOLS.has(proto)) {
    return {
      level: "blocked",
      reason: `Browser-internal or restricted protocol (${proto}) is strictly forbidden.`,
      overridable: false,
      hostname: parsed.hostname || proto,
    };
  }

  if (proto !== "http:" && proto !== "https:") {
    return {
      level: "blocked",
      reason: `Unsupported URL protocol (${proto}). Only http:// and https:// are allowed.`,
      overridable: false,
      hostname: parsed.hostname || proto,
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  for (const domain of SENSITIVE_DOMAINS) {
    if (hostname === domain || hostname.endsWith(`.${domain}`)) {
      return {
        level: "sensitive",
        reason: `Protected banking, auth, or credential domain (${domain}).`,
        overridable: true,
        hostname,
      };
    }
  }

  if (SENSITIVE_HOST_REGEX.test(hostname)) {
    return {
      level: "sensitive",
      reason: `Sensitive authentication, banking, or payment host (${hostname}).`,
      overridable: true,
      hostname,
    };
  }

  if (SENSITIVE_PATH_REGEX.test(pathname)) {
    return {
      level: "sensitive",
      reason: `Sensitive auth, checkout, or security route (${pathname}).`,
      overridable: true,
      hostname,
    };
  }

  return {
    level: "safe",
    reason: "Standard web origin.",
    overridable: true,
    hostname,
  };
}

async function appendExecutionLog(entry) {
  const record = {
    id: crypto.randomUUID().slice(0, 12),
    timestamp: new Date().toISOString(),
    tool: entry.tool || "unknown",
    pack: entry.pack || TOOL_TO_PACK[entry.tool] || "system",
    tabId: entry.tabId ?? null,
    url: entry.url || "",
    status: entry.status || "ok", // ok | blocked | error | paused
    durationMs: entry.durationMs ?? 0,
    reason: entry.reason || "",
    summary: entry.summary || "",
  };

  state.executionLog.unshift(record);
  if (state.executionLog.length > MAX_EXECUTION_LOG) {
    state.executionLog.length = MAX_EXECUTION_LOG;
  }

  if (record.status === "ok") {
    state.securityStats.totalAllowed += 1;
  } else if (record.status === "blocked" || record.status === "paused") {
    state.securityStats.totalBlocked += 1;
    state.securityStats.lastBlockedReason = record.reason;
    state.securityStats.lastBlockedUrl = record.url;
  }

  await persistState(["executionLog", "securityStats"]);
}

// ---------------------------------------------------------------------------
// Tool Registration & WebSocket Bridge Lifecycle
// ---------------------------------------------------------------------------

function getEnabledTools() {
  const tools = [];
  for (const [packKey, packDef] of Object.entries(TOOL_PACKS)) {
    if (state.toolPacks[packKey]) {
      tools.push(...packDef.tools);
    }
  }
  return tools;
}

function sendJsonRpc(payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function sendRpcResult(id, result) {
  if (id === undefined || id === null) return;
  sendJsonRpc({
    jsonrpc: "2.0",
    id,
    result,
  });
}

function sendRpcError(id, code, message, data = undefined) {
  if (id === undefined || id === null) return;
  const err = { code, message };
  if (data !== undefined) err.data = data;
  sendJsonRpc({
    jsonrpc: "2.0",
    id,
    error: err,
  });
}

async function sendBridgeRegister() {
  const authorizedTabs = await getAuthorizedTabSummaries();
  const enabledPackNames = Object.keys(state.toolPacks).filter((k) => state.toolPacks[k]);
  sendJsonRpc({
    jsonrpc: "2.0",
    id: `reg-${rpcSeq++}`,
    method: "bridge.register",
    params: {
      name: "harley-chrome-extension",
      client: "harley-chrome-extension",
      clientId: clientInstanceId,
      version: EXTENSION_VERSION,
      paused: state.paused,
      enabledPacks: { ...state.toolPacks },
      toolPacks: enabledPackNames,
      tools: getEnabledTools(),
      allowedTabIds: Array.from(allowedTabIds),
      allowedTabs: authorizedTabs,
      tabs: authorizedTabs,
      securityPolicy: {
        tabScopedOnly: true,
        sensitiveDomainsBlockedByDefault: true,
        promptInjectionSanitization: true,
        twoTierMutationDetection: true,
        spaSafeForms: true,
      },
    },
  });
}

async function broadcastBridgeStatus(eventReason = "state_change") {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const authorizedTabs = await getAuthorizedTabSummaries();
  const enabledPackNames = Object.keys(state.toolPacks).filter((k) => state.toolPacks[k]);
  const basePayload = {
    name: "harley-chrome-extension",
    clientId: clientInstanceId,
    reason: eventReason,
    paused: state.paused,
    enabledPacks: { ...state.toolPacks },
    toolPacks: enabledPackNames,
    tools: getEnabledTools().map((t) => t.name),
    allowedTabIds: Array.from(allowedTabIds),
    allowedTabs: authorizedTabs,
    tabs: authorizedTabs,
    timestamp: new Date().toISOString(),
  };

  // Emit canonical protocol.mjs notifications for pause & tab-scope updates
  if (eventReason === "user_paused" || eventReason === "user_resumed") {
    sendJsonRpc({
      jsonrpc: "2.0",
      method: "bridge.pause",
      params: basePayload,
    });
  } else if (
    eventReason.startsWith("tab_") ||
    eventReason === "all_tabs_revoked"
  ) {
    sendJsonRpc({
      jsonrpc: "2.0",
      method: "bridge.tab_scope_update",
      params: basePayload,
    });
  }

  sendJsonRpc({
    jsonrpc: "2.0",
    method: "bridge.status",
    params: basePayload,
  });
}

function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat() {
  stopHeartbeat();
  lastPongAt = Date.now();
  heartbeatTimer = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      stopHeartbeat();
      return;
    }
    const elapsed = Date.now() - lastPongAt;
    if (elapsed > HEARTBEAT_INTERVAL_MS + HEARTBEAT_TIMEOUT_MS) {
      // Stale connection — force reconnect
      try {
        ws.close(4000, "Heartbeat timeout");
      } catch {
        // ignore
      }
      return;
    }
    sendJsonRpc({
      jsonrpc: "2.0",
      id: `hb-${rpcSeq++}`,
      method: "bridge.heartbeat",
      params: {
        clientId: clientInstanceId,
        ts: Date.now(),
        paused: state.paused,
        allowedTabCount: allowedTabIds.size,
      },
    });
  }, HEARTBEAT_INTERVAL_MS);
}

function clearReconnectSchedule() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  chrome.alarms.clear(ALARM_RECONNECT).catch(() => {});
}

function scheduleReconnect() {
  clearReconnectSchedule();
  const attempt = state.connectionState.reconnectAttempt;
  const baseDelay = BACKOFF_SCHEDULE_MS[Math.min(attempt, BACKOFF_SCHEDULE_MS.length - 1)];
  const jitter = Math.floor(Math.random() * 400);
  const delayMs = baseDelay + jitter;

  state.connectionState.status = state.paused ? "paused" : "reconnecting";
  state.connectionState.reconnectAttempt = attempt + 1;
  persistState(["connectionState"]).catch(() => {});

  // Schedule both an in-memory timer (fast) and a Chrome alarm (survives SW suspension)
  reconnectTimer = setTimeout(() => {
    connectBridge().catch(() => {});
  }, delayMs);

  chrome.alarms.create(ALARM_RECONNECT, {
    when: Date.now() + Math.max(delayMs, 30000),
  });
}

async function connectBridge(forceFresh = false) {
  await loadState();
  clearReconnectSchedule();

  const check = validateBridgeUrl(state.bridgeUrl);
  if (!check.valid) {
    state.connectionState.status = "disconnected";
    state.connectionState.lastError = check.reason;
    await persistState(["connectionState"]);
    return;
  }

  if (ws) {
    if (!forceFresh && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close(1000, "Reconnecting");
    } catch {
      // ignore
    }
    ws = null;
  }

  const targetUrl = new URL(check.parsed.toString());
  if (state.pairingToken && state.pairingToken.trim()) {
    targetUrl.searchParams.set("token", state.pairingToken.trim());
  }
  targetUrl.searchParams.set("client", "chrome-extension");
  targetUrl.searchParams.set("clientId", clientInstanceId);

  state.connectionState.status = "connecting";
  state.connectionState.lastError = null;
  await persistState(["connectionState"]);

  try {
    ws = new WebSocket(targetUrl.toString());
  } catch (err) {
    state.connectionState.lastError = err?.message || "Failed to initialize WebSocket.";
    scheduleReconnect();
    return;
  }

  const currentSocket = ws;

  currentSocket.onopen = async () => {
    if (ws !== currentSocket) return;
    state.connectionState.status = state.paused ? "paused" : "connected";
    state.connectionState.lastConnectedAt = new Date().toISOString();
    state.connectionState.lastError = null;
    state.connectionState.reconnectAttempt = 0;
    await persistState(["connectionState"]);

    startHeartbeat();
    await sendBridgeRegister();
  };

  currentSocket.onmessage = async (event) => {
    if (ws !== currentSocket) return;
    lastPongAt = Date.now();
    await handleIncomingWsMessage(event.data);
  };

  currentSocket.onerror = () => {
    if (ws !== currentSocket) return;
    state.connectionState.lastError = "Bridge connection error (is Harley Gateway running on port 4789?).";
  };

  currentSocket.onclose = async (event) => {
    if (ws !== currentSocket) return;
    stopHeartbeat();
    ws = null;
    state.connectionState.lastDisconnectedAt = new Date().toISOString();

    // 4001 / 4401 / 1008 indicate pairing token / authentication rejection
    if (event.code === 4001 || event.code === 4401 || event.code === 1008) {
      state.connectionState.status = "auth_error";
      state.connectionState.lastError =
        event.reason || "Authentication rejected. Check your Harley Pairing Token.";
      await persistState(["connectionState"]);
      return;
    }

    if (event.reason) {
      state.connectionState.lastError = event.reason;
    }
    scheduleReconnect();
  };
}

// ---------------------------------------------------------------------------
// Incoming JSON-RPC 2.0 Dispatcher
// ---------------------------------------------------------------------------

async function handleIncomingWsMessage(rawData) {
  let msg;
  try {
    msg = JSON.parse(typeof rawData === "string" ? rawData : String(rawData));
  } catch {
    return;
  }

  if (!msg || typeof msg !== "object") return;

  // Handle responses to our own outgoing requests (bridge.register / bridge.ping)
  if (msg.id && !msg.method && (msg.result !== undefined || msg.error !== undefined)) {
    if (String(msg.id).startsWith("reg-") && msg.result) {
      state.connectionState.gatewaySessionId =
        msg.result.sessionId || msg.result.clientId || state.connectionState.gatewaySessionId;
      await persistState(["connectionState"]);
    }
    return;
  }

  // Handle simple non-JSON-RPC pong frames
  if (msg.type === "pong" || msg.method === "bridge.pong" || msg.method === "pong") {
    lastPongAt = Date.now();
    return;
  }

  // Handle gateway welcome notification upon WebSocket handshake
  if (msg.method === "bridge.welcome") {
    const gwClientId = msg.params?.clientId || msg.params?.sessionId;
    if (gwClientId) {
      state.connectionState.gatewaySessionId = gwClientId;
      await persistState(["connectionState"]);
    }
    if (msg.id !== undefined && msg.id !== null) {
      sendRpcResult(msg.id, { acknowledged: true, clientId: clientInstanceId });
    }
    return;
  }

  // Handle ping / heartbeat requests from Gateway
  if (msg.method === "ping" || msg.method === "bridge.ping" || msg.method === "bridge.heartbeat") {
    sendRpcResult(msg.id, {
      pong: true,
      clientId: clientInstanceId,
      paused: state.paused,
      allowedTabCount: allowedTabIds.size,
      ts: Date.now(),
    });
    return;
  }

  // Handle remote pause/resume from Harley Desktop App
  if (msg.method === "bridge.pause") {
    const nextPaused = typeof msg.params?.paused === "boolean" ? msg.params.paused : true;
    await setPausedState(nextPaused, "gateway");
    sendRpcResult(msg.id, { paused: state.paused });
    return;
  }

  // Handle tool discovery / status introspection
  if (msg.method === "bridge.list_tools" || msg.method === "tools/list") {
    sendRpcResult(msg.id, {
      clientId: clientInstanceId,
      version: EXTENSION_VERSION,
      paused: state.paused,
      enabledPacks: { ...state.toolPacks },
      tools: getEnabledTools(),
    });
    return;
  }

  if (msg.method === "bridge.status") {
    const authorizedTabs = await getAuthorizedTabSummaries();
    sendRpcResult(msg.id, {
      clientId: clientInstanceId,
      paused: state.paused,
      allowedTabIds: Array.from(allowedTabIds),
      allowedTabs: authorizedTabs,
      enabledPacks: { ...state.toolPacks },
      securityStats: { ...state.securityStats },
    });
    return;
  }

  // Resolve tool name and arguments (supports both direct JSON-RPC method calls
  // e.g. method: "browser_a11y_snapshot" AND wrapped calls like method: "tool.execute" / "tools/call")
  let toolName = msg.method;
  let toolArgs = msg.params || {};

  if (
    toolName === "tool.execute" ||
    toolName === "bridge.execute" ||
    toolName === "tools/call" ||
    toolName === "execute_tool"
  ) {
    toolName = toolArgs.tool || toolArgs.name || toolArgs.method;
    toolArgs = toolArgs.args || toolArgs.arguments || toolArgs.params || {};
  }

  if (!toolName || !TOOL_TO_PACK[toolName]) {
    sendRpcError(msg.id, -32601, `Unknown or unsupported bridge method: ${String(msg.method)}`);
    return;
  }

  await dispatchToolExecution(msg.id, toolName, toolArgs);
}

// ---------------------------------------------------------------------------
// Scoped Tool Execution Engine with Security Enforcement
// ---------------------------------------------------------------------------

async function resolveTargetTab(requestedTabId) {
  await pruneClosedTabs();

  if (typeof requestedTabId === "number" && Number.isInteger(requestedTabId)) {
    if (!allowedTabIds.has(requestedTabId)) {
      return {
        ok: false,
        code: RPC_ERRORS.TAB_NOT_ALLOWED,
        reason: `TAB_NOT_AUTHORIZED: Tab #${requestedTabId} is not in user's allowedTabIds. Authorize it from the Harley popup first.`,
      };
    }
    try {
      const tab = await chrome.tabs.get(requestedTabId);
      return { ok: true, tab };
    } catch {
      allowedTabIds.delete(requestedTabId);
      await persistState(["allowedTabIds"]);
      return { ok: false, code: RPC_ERRORS.TAB_NOT_ALLOWED, reason: `Tab #${requestedTabId} no longer exists.` };
    }
  }

  // Default to the active tab in the last focused window, ONLY if it is explicitly authorized
  const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (activeTab && typeof activeTab.id === "number" && allowedTabIds.has(activeTab.id)) {
    return { ok: true, tab: activeTab };
  }

  // If the active tab is not authorized, check if there is exactly one authorized tab open
  if (allowedTabIds.size === 1) {
    const onlyId = Array.from(allowedTabIds)[0];
    try {
      const tab = await chrome.tabs.get(onlyId);
      return { ok: true, tab };
    } catch {
      allowedTabIds.delete(onlyId);
      await persistState(["allowedTabIds"]);
    }
  }

  return {
    ok: false,
    code: RPC_ERRORS.TAB_NOT_ALLOWED,
    reason:
      allowedTabIds.size === 0
        ? "NO_AUTHORIZED_TABS: No Chrome tabs are authorized. Open the Harley extension popup and toggle 'Allow Harley on this tab'."
        : "TAB_NOT_AUTHORIZED: Active tab is not authorized. Pass an authorized tabId from browser_list_tabs or authorize the active tab.",
  };
}

function enforceUrlAccess(tab, urlOverride = null) {
  const targetUrl = urlOverride || tab?.url || "";
  const classification = classifyUrlSecurity(targetUrl);

  if (classification.level === "blocked") {
    return {
      allowed: false,
      code: RPC_ERRORS.FIREWALL_BLOCKED,
      reason: `FIREWALL_BLOCKED_PROTOCOL: ${classification.reason}`,
      url: targetUrl,
    };
  }

  if (classification.level === "sensitive") {
    const isOverridden = tab && sensitiveApprovedTabIds.has(tab.id) && !urlOverride;
    if (!isOverridden) {
      return {
        allowed: false,
        code: RPC_ERRORS.FIREWALL_BLOCKED,
        reason: `FIREWALL_SENSITIVE_DOMAIN: ${classification.reason} Automation is blocked on banking, auth, and credential pages.`,
        url: targetUrl,
      };
    }
  }

  return { allowed: true, url: targetUrl, classification };
}

async function ensureContentScriptInjected(tabId) {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: "HARLEY_PING" });
    if (ping?.ok) return { ok: true };
  } catch {
    // Not yet injected on this document; inject on-demand
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        "packs/research-intelligence.js",
        "packs/form-copilot.js",
        "packs/macro-recorder.js",
        "packs/devtools-inspector.js",
        "packs/site-connectors.js",
        "content.js",
      ],
    });
    return { ok: true };
  } catch (err) {
    const msg = err?.message || String(err);
    if (msg.includes("Cannot access") || msg.includes("Missing host permission")) {
      return {
        ok: false,
        reason:
          "HOST_PERMISSION_REQUIRED: Re-toggle 'Allow Harley on this tab' in the Harley popup to grant host access for this origin.",
      };
    }
    return { ok: false, reason: `Content injection failed: ${msg}` };
  }
}

async function sendTabContentAction(tabId, actionName, payload, humanLabel) {
  const injected = await ensureContentScriptInjected(tabId);
  if (!injected.ok) {
    throw Object.assign(new Error(injected.reason), { rpcCode: -32007 });
  }

  // Show Charcoal & Amber activity pill in the tab
  chrome.tabs
    .sendMessage(tabId, {
      type: "HARLEY_ACTIVITY_START",
      action: humanLabel || actionName,
    })
    .catch(() => {});

  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: "HARLEY_TOOL_ACTION",
      action: actionName,
      params: payload || {},
    });

    if (!response) {
      throw Object.assign(new Error("No response from tab content bridge."), { rpcCode: -32008 });
    }
    if (!response.ok) {
      throw Object.assign(new Error(response.error || "Content action failed."), {
        rpcCode: response.code || -32009,
      });
    }
    return response.data;
  } finally {
    chrome.tabs
      .sendMessage(tabId, {
        type: "HARLEY_ACTIVITY_END",
      })
      .catch(() => {});
  }
}

async function waitForTabLoad(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (tab) => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve(tab);
    };

    const onUpdated = (updatedId, changeInfo, tab) => {
      if (updatedId === tabId && changeInfo.status === "complete") {
        finish(tab);
      }
    };

    const timer = setTimeout(async () => {
      try {
        const current = await chrome.tabs.get(tabId);
        finish(current);
      } catch {
        finish(null);
      }
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function getAuthorizedTabSummaries() {
  await pruneClosedTabs();
  const summaries = [];
  for (const tabId of allowedTabIds) {
    try {
      const tab = await chrome.tabs.get(tabId);
      const sec = classifyUrlSecurity(tab.url || "");
      summaries.push({
        tabId: tab.id,
        windowId: tab.windowId,
        active: Boolean(tab.active),
        title: tab.title || "",
        url: tab.url || "",
        securityLevel: sec.level,
        sensitiveOverride: sensitiveApprovedTabIds.has(tab.id),
      });
    } catch {
      allowedTabIds.delete(tabId);
    }
  }
  return summaries;
}

async function dispatchToolExecution(rpcId, toolName, params = {}) {
  const startedAt = Date.now();
  const packKey = TOOL_TO_PACK[toolName];

  // 1. Emergency Pause / Kill Switch check
  if (state.paused) {
    const reason = "AUTOMATION_PAUSED: Harley Extension Bridge is paused by user.";
    await appendExecutionLog({
      tool: toolName,
      pack: packKey,
      tabId: params.tabId ?? null,
      status: "paused",
      durationMs: Date.now() - startedAt,
      reason,
    });
    sendRpcError(rpcId, RPC_ERRORS.BRIDGE_PAUSED, reason);
    return;
  }

  // 2. Modular Tool Pack enabled check
  if (!state.toolPacks[packKey]) {
    const reason = `TOOL_PACK_DISABLED: Modular pack '${packKey}' is disabled in Harley popup.`;
    await appendExecutionLog({
      tool: toolName,
      pack: packKey,
      tabId: params.tabId ?? null,
      status: "blocked",
      durationMs: Date.now() - startedAt,
      reason,
    });
    sendRpcError(rpcId, RPC_ERRORS.FIREWALL_BLOCKED, reason);
    return;
  }

  // 3. Tool-specific execution
  try {
    if (toolName === "browser_list_tabs") {
      const authorizedTabs = await getAuthorizedTabSummaries();
      const allTabs = await chrome.tabs.query({});
      const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });

      const result = {
        authorizedTabs,
        authorizedCount: authorizedTabs.length,
        totalOpenTabs: allTabs.length,
        activeTabAuthorized: Boolean(activeTab && allowedTabIds.has(activeTab.id)),
        activeTabId: activeTab && allowedTabIds.has(activeTab.id) ? activeTab.id : null,
      };

      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: `${authorizedTabs.length} authorized tab(s)`,
      });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_open_tab") {
      const destUrl = typeof params.url === "string" ? params.url.trim() : "";
      const classification = classifyUrlSecurity(destUrl);
      if (classification.level !== "safe") {
        const reason =
          classification.level === "sensitive"
            ? `FIREWALL_SENSITIVE_DOMAIN: Refusing to open sensitive banking/auth URL (${classification.reason}).`
            : `FIREWALL_BLOCKED_PROTOCOL: ${classification.reason}`;
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          url: destUrl,
          status: "blocked",
          durationMs: Date.now() - startedAt,
          reason,
        });
        sendRpcError(rpcId, RPC_ERRORS.FIREWALL_BLOCKED, reason);
        return;
      }

      const created = await chrome.tabs.create({
        url: destUrl,
        active: params.active !== false,
      });

      let finalTab = created;
      if (params.waitForLoad !== false && typeof created.id === "number") {
        const loaded = await waitForTabLoad(created.id, 15000);
        if (loaded) finalTab = loaded;
      }

      const finalUrl = finalTab?.url || destUrl;
      const postClass = classifyUrlSecurity(finalUrl);
      if (postClass.level !== "safe") {
        const reason = `Redirected to restricted or sensitive page: ${postClass.reason}`;
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          tabId: created.id ?? null,
          url: finalUrl,
          status: "blocked",
          durationMs: Date.now() - startedAt,
          reason,
        });
        sendRpcError(rpcId, RPC_ERRORS.FIREWALL_BLOCKED, `New tab landed on protected page: ${postClass.reason}`);
        return;
      }

      // Auto-scope safe tabs opened directly by Harley into allowedTabIds
      if (typeof created.id === "number") {
        allowedTabIds.add(created.id);
        await persistState(["allowedTabIds"]);
        await broadcastBridgeStatus("tab_opened_authorized");
      }

      let hostLabel = finalUrl;
      try {
        hostLabel = new URL(finalUrl).hostname;
      } catch {
        // keep raw url
      }

      const result = {
        opened: true,
        authorized: true,
        tabId: created.id,
        windowId: finalTab?.windowId ?? created.windowId,
        active: Boolean(finalTab?.active),
        url: finalUrl,
        title: finalTab?.title || "",
        summary: `Opened & scoped tab #${created.id} (${hostLabel})`,
      };
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: created.id,
        url: finalUrl,
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: result.summary,
      });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_close_tab") {
      await pruneClosedTabs();
      const targetTabId = Number(params.tabId);
      if (!Number.isInteger(targetTabId)) {
        const reason = "INVALID_PARAMS: browser_close_tab requires an integer 'tabId'.";
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          tabId: params.tabId ?? null,
          status: "error",
          durationMs: Date.now() - startedAt,
          reason,
        });
        sendRpcError(rpcId, RPC_ERRORS.INVALID_PARAMS, reason);
        return;
      }

      if (!allowedTabIds.has(targetTabId)) {
        const reason = `TAB_NOT_AUTHORIZED: Refusing to close tab #${targetTabId} because it is not in allowedTabIds.`;
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          tabId: targetTabId,
          status: "blocked",
          durationMs: Date.now() - startedAt,
          reason,
        });
        sendRpcError(rpcId, RPC_ERRORS.TAB_NOT_ALLOWED, reason);
        return;
      }

      await chrome.tabs.remove(targetTabId);
      allowedTabIds.delete(targetTabId);
      sensitiveApprovedTabIds.delete(targetTabId);
      await persistState(["allowedTabIds", "sensitiveApprovedTabIds"]);
      await broadcastBridgeStatus("tab_closed");

      const result = {
        closed: true,
        tabId: targetTabId,
        remainingAuthorizedCount: allowedTabIds.size,
        summary: `Closed authorized tab #${targetTabId}`,
      };
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: targetTabId,
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: result.summary,
      });
      sendRpcResult(rpcId, result);
      return;
    }

    // -----------------------------------------------------------------------
    // Wave 2 · Pack 5 (Workspace Orchestrator) & Pack 7 (Downloads) — Browser-level tools
    // -----------------------------------------------------------------------
    const sanitizeUrlForSearch = (rawUrl) => {
      try {
        const u = new URL(rawUrl);
        u.username = "";
        u.password = "";
        const sensitiveRx = /^(?:token|access_token|id_token|refresh_token|auth|key|apikey|api_key|secret|code|session|sig|password|jwt)$/i;
        for (const k of Array.from(u.searchParams.keys())) {
          if (sensitiveRx.test(k)) u.searchParams.set(k, "[REDACTED]");
        }
        return u.toString();
      } catch {
        return String(rawUrl || "");
      }
    };

    if (toolName === "browser_group_tabs") {
      if (!chrome.tabGroups || typeof chrome.tabs.group !== "function") {
        sendRpcError(rpcId, RPC_ERRORS.INTERNAL_ERROR, "Optional 'tabGroups' permission not granted.");
        return;
      }
      const requestedIds = Array.isArray(params.tabIds) && params.tabIds.length > 0
        ? params.tabIds.map(Number).filter((id) => allowedTabIds.has(id))
        : Array.from(allowedTabIds);
      if (requestedIds.length === 0) {
        sendRpcError(rpcId, RPC_ERRORS.TAB_NOT_ALLOWED, "No user-authorized tabs available to group.");
        return;
      }
      const groupId = await chrome.tabs.group({ tabIds: requestedIds });
      const validColors = new Set(["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"]);
      const color = validColors.has(String(params.color || "").toLowerCase()) ? String(params.color).toLowerCase() : "orange";
      const title = String(params.title || "Harley Research").slice(0, 60);
      await chrome.tabGroups.update(groupId, { title, color, collapsed: Boolean(params.collapsed) });
      const result = { groupId, title, color, collapsed: Boolean(params.collapsed), tabIds: requestedIds, summary: `Grouped ${requestedIds.length} authorized tab(s) into "${title}" (${color})` };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_dedupe_tabs") {
      const dryRun = params.dryRun !== false;
      const ignoreHash = params.ignoreHash !== false;
      const allTabs = await chrome.tabs.query({});
      const allowedTabs = allTabs.filter((t) => allowedTabIds.has(t.id) && t.url);
      const seen = new Map();
      const duplicates = [];
      for (const t of allowedTabs) {
        let key = t.url;
        if (ignoreHash) {
          try { const u = new URL(t.url); u.hash = ""; key = u.toString(); } catch {}
        }
        if (seen.has(key)) {
          duplicates.push({ tabId: t.id, title: t.title || "", url: sanitizeUrlForSearch(t.url), keptTabId: seen.get(key) });
        } else {
          seen.set(key, t.id);
        }
      }
      let closedIds = [];
      if (!dryRun && duplicates.length > 0) {
        closedIds = duplicates.map((d) => d.tabId);
        await chrome.tabs.remove(closedIds);
        for (const id of closedIds) { allowedTabIds.delete(id); sensitiveApprovedTabIds.delete(id); }
        await persistState(["allowedTabIds", "sensitiveApprovedTabIds"]);
        await broadcastBridgeStatus("tabs_deduped");
      }
      const result = {
        dryRun,
        duplicateCount: duplicates.length,
        duplicates,
        closedTabIds: closedIds,
        summary: dryRun
          ? `Found ${duplicates.length} duplicate authorized tab(s) (dry-run preview)`
          : `Closed ${closedIds.length} duplicate authorized tab(s)`,
      };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_save_workspace") {
      const name = String(params.name || "").trim().slice(0, 80);
      if (!name) {
        sendRpcError(rpcId, RPC_ERRORS.INVALID_PARAMS, "Workspace name is required.");
        return;
      }
      const allTabs = await chrome.tabs.query({});
      const safeTabs = [];
      let excludedSensitive = 0;
      for (const t of allTabs) {
        if (!allowedTabIds.has(t.id) || !t.url) continue;
        const sec = classifyUrlSecurity(t.url);
        if (sec.level !== "safe") { excludedSensitive += 1; continue; }
        safeTabs.push({ title: t.title || "", url: sanitizeUrlForSearch(t.url) });
      }
      const stored = await chrome.storage.local.get(["harley_workspaces"]);
      const workspaces = (stored.harley_workspaces && typeof stored.harley_workspaces === "object") ? stored.harley_workspaces : {};
      workspaces[name] = { name, savedAt: new Date().toISOString(), tabs: safeTabs };
      await chrome.storage.local.set({ harley_workspaces: workspaces });

      let bookmarkFolderId = null;
      if (params.saveToBookmarks === true && chrome.bookmarks) {
        try {
          const folder = await chrome.bookmarks.create({ title: `Harley Workspace · ${name}` });
          bookmarkFolderId = folder.id;
          for (const t of safeTabs) {
            await chrome.bookmarks.create({ parentId: folder.id, title: t.title || t.url, url: t.url });
          }
        } catch { /* bookmarks optional permission not granted */ }
      }
      const result = {
        saved: true,
        name,
        tabCount: safeTabs.length,
        excludedSensitiveCount: excludedSensitive,
        bookmarkFolderId,
        tabs: safeTabs,
        summary: `Saved workspace "${name}" (${safeTabs.length} safe tab(s), ${excludedSensitive} sensitive excluded)`,
      };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_restore_workspace") {
      const stored = await chrome.storage.local.get(["harley_workspaces"]);
      const workspaces = (stored.harley_workspaces && typeof stored.harley_workspaces === "object") ? stored.harley_workspaces : {};
      if (params.listOnly === true || !params.name) {
        const list = Object.values(workspaces).map((w) => ({ name: w.name, tabCount: w.tabs?.length || 0, savedAt: w.savedAt }));
        sendRpcResult(rpcId, { workspaces: list, count: list.length, summary: `Found ${list.length} saved workspace(s)` });
        return;
      }
      const wsEntry = workspaces[String(params.name).trim()];
      if (!wsEntry) {
        sendRpcError(rpcId, RPC_ERRORS.INVALID_PARAMS, `Workspace "${params.name}" not found.`);
        return;
      }
      const openedIds = [];
      for (const item of (wsEntry.tabs || []).slice(0, 15)) {
        const sec = classifyUrlSecurity(item.url);
        if (sec.level !== "safe") continue;
        const created = await chrome.tabs.create({ url: item.url, active: false });
        if (created?.id) {
          allowedTabIds.add(created.id);
          openedIds.push(created.id);
        }
      }
      await persistState(["allowedTabIds"]);
      await broadcastBridgeStatus("workspace_restored");
      let groupId = null;
      if (params.groupTabs !== false && openedIds.length > 0 && chrome.tabGroups && typeof chrome.tabs.group === "function") {
        try {
          groupId = await chrome.tabs.group({ tabIds: openedIds });
          await chrome.tabGroups.update(groupId, { title: wsEntry.name, color: "orange" });
        } catch { /* optional tabGroups not granted */ }
      }
      const result = { restored: true, name: wsEntry.name, openedCount: openedIds.length, tabIds: openedIds, groupId, summary: `Restored workspace "${wsEntry.name}" (${openedIds.length} authorized tab(s))` };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_search_bookmarks") {
      if (!chrome.bookmarks) {
        sendRpcError(rpcId, RPC_ERRORS.INTERNAL_ERROR, "Optional 'bookmarks' permission not granted.");
        return;
      }
      const query = String(params.query || "").trim();
      const limit = Math.min(50, Math.max(1, Number(params.limit) || 20));
      const nodes = await chrome.bookmarks.search(query);
      const items = [];
      let filteredSensitive = 0;
      for (const n of nodes) {
        if (!n.url) continue;
        if (classifyUrlSecurity(n.url).level !== "safe") { filteredSensitive += 1; continue; }
        items.push({ id: n.id, title: n.title || "", url: sanitizeUrlForSearch(n.url), dateAdded: n.dateAdded || null });
        if (items.length >= limit) break;
      }
      const result = { query, count: items.length, filteredSensitive, items, summary: `Found ${items.length} safe bookmark(s) matching "${query}"` };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_search_history") {
      if (!chrome.history) {
        sendRpcError(rpcId, RPC_ERRORS.INTERNAL_ERROR, "Optional 'history' permission not granted.");
        return;
      }
      const query = String(params.query || "").trim();
      const daysBack = Math.min(90, Math.max(1, Number(params.daysBack) || 7));
      const limit = Math.min(50, Math.max(1, Number(params.limit) || 20));
      const startTime = Date.now() - daysBack * 24 * 60 * 60 * 1000;
      const rawItems = await chrome.history.search({ text: query, startTime, maxResults: limit * 2 });
      const items = [];
      let filteredSensitive = 0;
      for (const h of rawItems) {
        if (!h.url) continue;
        if (classifyUrlSecurity(h.url).level !== "safe") { filteredSensitive += 1; continue; }
        items.push({
          title: h.title || "",
          url: sanitizeUrlForSearch(h.url),
          visitCount: h.visitCount || 1,
          lastVisitTime: h.lastVisitTime ? new Date(h.lastVisitTime).toISOString() : null,
        });
        if (items.length >= limit) break;
      }
      const result = { query, daysBack, count: items.length, filteredSensitive, items, summary: `Found ${items.length} safe history entry/entries matching "${query}"` };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_list_downloads") {
      if (!chrome.downloads) {
        sendRpcError(rpcId, RPC_ERRORS.INTERNAL_ERROR, "Optional 'downloads' permission not granted.");
        return;
      }
      const limit = Math.min(50, Math.max(1, Number(params.limit) || 15));
      const queryOpts = { limit, orderBy: ["-startTime"] };
      if (typeof params.query === "string" && params.query.trim()) {
        queryOpts.query = [params.query.trim()];
      }
      const rawDownloads = await chrome.downloads.search(queryOpts);
      const items = rawDownloads.map((d) => ({
        id: d.id,
        filename: String(d.filename || "").split(/[\\/]/).pop() || "unknown",
        mime: d.mime || "application/octet-stream",
        state: d.state || "complete",
        fileSize: d.fileSize || d.totalBytes || 0,
        startTime: d.startTime || null,
        url: sanitizeUrlForSearch(d.finalUrl || d.url || ""),
      }));
      const result = { count: items.length, metadataOnly: true, downloads: items, summary: `Listed ${items.length} recent Chrome download(s) (metadata only)` };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_compare_tabs_pricing") {
      const maxTabs = Math.min(12, Math.max(1, Number(params.maxTabs) || 8));
      const requestedIds = Array.isArray(params.tabIds) && params.tabIds.length > 0
        ? params.tabIds.map(Number).filter((id) => allowedTabIds.has(id))
        : Array.from(allowedTabIds);
      const targetIds = requestedIds.slice(0, maxTabs);
      if (targetIds.length === 0) {
        sendRpcError(rpcId, RPC_ERRORS.TAB_NOT_ALLOWED, "No user-authorized tabs available to compare pricing.");
        return;
      }
      const rows = [];
      let scannedTabs = 0;
      for (const tid of targetIds) {
        try {
          const t = await chrome.tabs.get(tid);
          if (classifyUrlSecurity(t.url || "").level !== "safe") continue;
          const snap = await sendTabContentAction(tid, "extract_pricing_snapshot", {}, "Scanning Pricing");
          scannedTabs += 1;
          for (const tier of snap?.tiers || []) {
            rows.push({ tabId: tid, ...tier });
          }
        } catch { /* skip inaccessible tab */ }
      }
      const columns = ["source", "plan", "price", "features", "url"];
      const mdLines = [
        "| Source | Plan | Price | Features |",
        "| --- | --- | --- | --- |",
        ...rows.map((r) => `| ${String(r.source || "").replace(/\|/g, "\\|")} | ${String(r.plan || "").replace(/\|/g, "\\|")} | ${String(r.price || "").replace(/\|/g, "\\|")} | ${String(r.features || "").replace(/\|/g, "\\|")} |`),
      ];
      const result = {
        connector: "pricing_comparator",
        scannedTabs,
        tierCount: rows.length,
        columns,
        rows,
        markdownTable: mdLines.join("\n"),
        summary: `Compared pricing across ${scannedTabs} authorized tab(s) -> ${rows.length} plan/price tier(s) extracted`,
      };
      await appendExecutionLog({ tool: toolName, pack: packKey, status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    // All remaining tools operate on a single authorized tab
    const resolved = await resolveTargetTab(params.tabId);
    if (!resolved.ok) {
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: params.tabId ?? null,
        status: "blocked",
        durationMs: Date.now() - startedAt,
        reason: resolved.reason,
      });
      sendRpcError(rpcId, resolved.code, resolved.reason);
      return;
    }

    const tab = resolved.tab;

    if (toolName === "browser_switch_tab") {
      const urlGuard = enforceUrlAccess(tab);
      if (!urlGuard.allowed) {
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          tabId: tab.id,
          url: urlGuard.url,
          status: "blocked",
          durationMs: Date.now() - startedAt,
          reason: urlGuard.reason,
        });
        sendRpcError(rpcId, urlGuard.code, urlGuard.reason);
        return;
      }

      await chrome.tabs.update(tab.id, { active: true });
      if (typeof tab.windowId === "number") {
        await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }

      const result = {
        switched: true,
        tabId: tab.id,
        title: tab.title || "",
        url: tab.url || "",
      };
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: tab.id,
        url: tab.url || "",
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: `Focused tab #${tab.id}`,
      });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_navigate") {
      const destUrl = typeof params.url === "string" ? params.url.trim() : "";
      const destGuard = enforceUrlAccess(tab, destUrl);
      if (!destGuard.allowed) {
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          tabId: tab.id,
          url: destUrl,
          status: "blocked",
          durationMs: Date.now() - startedAt,
          reason: destGuard.reason,
        });
        sendRpcError(rpcId, destGuard.code, destGuard.reason);
        return;
      }

      await chrome.tabs.update(tab.id, { url: destUrl });
      let updatedTab = tab;
      if (params.waitForLoad !== false) {
        const loaded = await waitForTabLoad(tab.id, 15000);
        if (loaded) updatedTab = loaded;
      }

      // Re-verify final redirected URL against sensitive/blocked policy
      const postGuard = enforceUrlAccess(updatedTab);
      if (!postGuard.allowed) {
        await appendExecutionLog({
          tool: toolName,
          pack: packKey,
          tabId: tab.id,
          url: updatedTab.url || destUrl,
          status: "blocked",
          durationMs: Date.now() - startedAt,
          reason: `Redirected to restricted page: ${postGuard.reason}`,
        });
        sendRpcError(rpcId, postGuard.code, `Navigation landed on protected page: ${postGuard.reason}`);
        return;
      }

      const result = {
        navigated: true,
        tabId: tab.id,
        url: updatedTab.url || destUrl,
        title: updatedTab.title || "",
      };
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: tab.id,
        url: result.url,
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: `Navigated to ${new URL(result.url).hostname}`,
      });
      sendRpcResult(rpcId, result);
      return;
    }

    // Enforce URL security guard on current tab before Vision / DOM / Clipper tools
    const urlGuard = enforceUrlAccess(tab);
    if (!urlGuard.allowed) {
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: tab.id,
        url: urlGuard.url,
        status: "blocked",
        durationMs: Date.now() - startedAt,
        reason: urlGuard.reason,
      });
      sendRpcError(rpcId, urlGuard.code, urlGuard.reason);
      return;
    }

    if (toolName === "browser_screenshot") {
      // captureVisibleTab captures the active tab of the given window
      if (!tab.active) {
        await chrome.tabs.update(tab.id, { active: true });
      }
      const format = params.format === "png" ? "png" : "jpeg";
      const quality = Math.min(100, Math.max(10, Number(params.quality) || 75));
      const captureOpts = format === "jpeg" ? { format: "jpeg", quality } : { format: "png" };

      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, captureOpts);
      const result = {
        tabId: tab.id,
        url: tab.url || "",
        title: tab.title || "",
        format,
        dataUrl,
        bytesApprox: Math.round((dataUrl.length * 3) / 4),
      };
      await appendExecutionLog({
        tool: toolName,
        pack: packKey,
        tabId: tab.id,
        url: tab.url || "",
        status: "ok",
        durationMs: Date.now() - startedAt,
        summary: `Captured ${format.toUpperCase()} (${Math.round(result.bytesApprox / 1024)} KB)`,
      });
      sendRpcResult(rpcId, result);
      return;
    }

    // Helper for optional CDP commands (debugger permission) with guaranteed detach
    const runCdpCommand = async (targetTabId, cdpMethod, cdpParams = {}) => {
      if (!chrome.debugger) {
        throw Object.assign(new Error("Optional 'debugger' permission not granted."), { rpcCode: RPC_ERRORS.INTERNAL_ERROR });
      }
      const target = { tabId: targetTabId };
      await chrome.debugger.attach(target, "1.3");
      try {
        return await chrome.debugger.sendCommand(target, cdpMethod, cdpParams);
      } finally {
        await chrome.debugger.detach(target).catch(() => {});
      }
    };

    if (toolName === "browser_export_page_pdf") {
      const sec = classifyUrlSecurity(tab.url || "");
      if (sec.level !== "safe") {
        sendRpcError(rpcId, RPC_ERRORS.FIREWALL_BLOCKED, `Refusing PDF export on protected/sensitive page: ${sec.reason}`);
        return;
      }
      const pdfRes = await runCdpCommand(tab.id, "Page.printToPDF", {
        landscape: Boolean(params.landscape),
        printBackground: params.printBackground !== false,
        preferCSSPageSize: true,
      });
      const pdfBase64 = pdfRes?.data || "";
      const result = {
        tabId: tab.id,
        url: tab.url || "",
        title: String(params.title || tab.title || "Harley Page Archive").slice(0, 120),
        mimeType: "application/pdf",
        pdfBase64,
        bytesApprox: Math.round((pdfBase64.length * 3) / 4),
        summary: `Exported PDF archive (${Math.round(((pdfBase64.length * 3) / 4) / 1024)} KB) from "${tab.title || tab.url}"`,
      };
      await appendExecutionLog({ tool: toolName, pack: packKey, tabId: tab.id, url: tab.url || "", status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    if (toolName === "browser_fullpage_screenshot") {
      const sec = classifyUrlSecurity(tab.url || "");
      if (sec.level !== "safe") {
        sendRpcError(rpcId, RPC_ERRORS.FIREWALL_BLOCKED, `Refusing full-page capture on protected/sensitive page: ${sec.reason}`);
        return;
      }
      const format = params.format === "jpeg" ? "jpeg" : "png";
      const quality = Math.min(100, Math.max(10, Number(params.quality) || 85));
      let dataUrl = "";
      let captureMode = "cdp_fullpage";
      try {
        const shot = await runCdpCommand(tab.id, "Page.captureScreenshot", {
          format,
          ...(format === "jpeg" ? { quality } : {}),
          captureBeyondViewport: true,
          fromSurface: true,
        });
        dataUrl = `data:image/${format};base64,${shot?.data || ""}`;
      } catch {
        captureMode = "viewport_fallback";
        if (!tab.active) await chrome.tabs.update(tab.id, { active: true });
        dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, format === "jpeg" ? { format: "jpeg", quality } : { format: "png" });
      }
      const result = {
        tabId: tab.id,
        url: tab.url || "",
        title: tab.title || "",
        format,
        captureMode,
        dataUrl,
        bytesApprox: Math.round((dataUrl.length * 3) / 4),
        summary: `Captured ${captureMode} ${format.toUpperCase()} (${Math.round(((dataUrl.length * 3) / 4) / 1024)} KB)`,
      };
      await appendExecutionLog({ tool: toolName, pack: packKey, tabId: tab.id, url: tab.url || "", status: "ok", durationMs: Date.now() - startedAt, summary: result.summary });
      sendRpcResult(rpcId, result);
      return;
    }

    // Content-script-backed tools (23 content-scoped tools)
    const contentActionMap = {
      browser_a11y_snapshot: { action: "a11y_snapshot", label: "Scanning A11y Tree" },
      browser_wait_for: { action: "wait_for", label: "Waiting For Element" },
      browser_click: { action: "click", label: "Clicking Element" },
      browser_type: { action: "type", label: "Typing Input" },
      browser_select_option: { action: "select_option", label: "Selecting Option" },
      browser_press_key: { action: "press_key", label: "Pressing Key" },
      browser_scroll: { action: "scroll", label: "Scrolling Page" },
      browser_extract_text: { action: "extract_text", label: "Extracting Text" },
      browser_extract_links: { action: "extract_links", label: "Clipping Links" },
      browser_page_metadata: { action: "page_metadata", label: "Reading Metadata" },
      browser_extract_table: { action: "extract_table", label: "Extracting Table" },
      browser_extract_article_markdown: { action: "extract_article_markdown", label: "Extracting Article MD" },
      browser_extract_structured_data: { action: "extract_structured_data", label: "Harvesting Schema Data" },
      browser_page_diff: { action: "page_diff", label: "Checking Page Diff" },
      browser_extract_video_transcript: { action: "extract_video_transcript", label: "Extracting Transcript" },
      browser_highlight_and_annotate: { action: "highlight_and_annotate", label: "Highlighting Page" },
      browser_map_form_fields: { action: "map_form_fields", label: "Mapping Form Schema" },
      browser_fill_form_batch: { action: "fill_form_batch", label: "Batch-Filling Form" },
      browser_record_start: { action: "record_start", label: "Recording Macro" },
      browser_record_stop: { action: "record_stop", label: "Saving Macro" },
      browser_capture_console: { action: "capture_console", label: "Capturing Console" },
      browser_capture_network: { action: "capture_network", label: "Inspecting Network" },
      browser_inspect_a11y_audit: { action: "inspect_a11y_audit", label: "Auditing A11y & Vitals" },
      browser_github_extract_pr_context: { action: "github_extract_pr_context", label: "Reading GitHub PR" },
      browser_github_draft_review: { action: "github_draft_review", label: "Drafting PR Review" },
      browser_docs_extract_outline: { action: "docs_extract_outline", label: "Extracting Outline" },
      browser_webmail_triage: { action: "webmail_triage", label: "Triaging Webmail" },
    };

    const mapped = contentActionMap[toolName];
    const data = await sendTabContentAction(tab.id, mapped.action, params, mapped.label);

    await appendExecutionLog({
      tool: toolName,
      pack: packKey,
      tabId: tab.id,
      url: tab.url || "",
      status: "ok",
      durationMs: Date.now() - startedAt,
      summary: data?.summary || `${toolName} completed`,
    });
    sendRpcResult(rpcId, {
      tabId: tab.id,
      ...data,
    });
  } catch (err) {
    const code = err?.rpcCode || RPC_ERRORS.INTERNAL_ERROR;
    const message = err?.message || String(err);
    const status = code === RPC_ERRORS.FIREWALL_BLOCKED ? "blocked" : "error";
    await appendExecutionLog({
      tool: toolName,
      pack: packKey,
      tabId: params.tabId ?? null,
      status,
      durationMs: Date.now() - startedAt,
      reason: message,
    });
    sendRpcError(rpcId, code, message);
  }
}

// ---------------------------------------------------------------------------
// Emergency Pause / Kill Switch & Tab Authorization Controls
// ---------------------------------------------------------------------------

async function setPausedState(nextPaused, source = "popup") {
  await loadState();
  state.paused = Boolean(nextPaused);

  if (state.paused) {
    state.connectionState.status = "paused";
    // Immediately dismiss activity pills on all authorized tabs
    for (const tabId of allowedTabIds) {
      chrome.tabs
        .sendMessage(tabId, { type: "HARLEY_ACTIVITY_FORCE_HIDE" })
        .catch(() => {});
    }
    await appendExecutionLog({
      tool: "kill_switch",
      pack: "system",
      status: "paused",
      reason: `Automation paused by user (${source}).`,
    });
  } else {
    state.connectionState.status =
      ws && ws.readyState === WebSocket.OPEN ? "connected" : "disconnected";
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      connectBridge().catch(() => {});
    }
  }

  await persistState(["paused", "connectionState"]);
  await broadcastBridgeStatus(state.paused ? "user_paused" : "user_resumed");
}

async function setTabAuthorization(tabId, allow, allowSensitiveOverride = false) {
  await loadState();
  if (typeof tabId !== "number" || !Number.isInteger(tabId)) {
    return { ok: false, error: "Invalid tab ID." };
  }

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return { ok: false, error: "Tab not found." };
  }

  const sec = classifyUrlSecurity(tab.url || "");
  if (allow) {
    if (sec.level === "blocked") {
      return { ok: false, error: sec.reason };
    }
    if (sec.level === "sensitive" && !allowSensitiveOverride) {
      return {
        ok: false,
        requiresSensitiveConfirm: true,
        error: sec.reason,
      };
    }

    allowedTabIds.add(tabId);
    if (sec.level === "sensitive" && allowSensitiveOverride) {
      sensitiveApprovedTabIds.add(tabId);
    }
  } else {
    allowedTabIds.delete(tabId);
    sensitiveApprovedTabIds.delete(tabId);
    chrome.tabs
      .sendMessage(tabId, { type: "HARLEY_ACTIVITY_FORCE_HIDE" })
      .catch(() => {});
  }

  await persistState(["allowedTabIds", "sensitiveApprovedTabIds"]);
  await broadcastBridgeStatus(allow ? "tab_authorized" : "tab_revoked");
  return { ok: true, allowed: allowedTabIds.has(tabId), security: sec };
}

// ---------------------------------------------------------------------------
// Chrome Extension Event Listeners
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async () => {
  await loadState();
  chrome.alarms.create(ALARM_KEEPALIVE, { periodInMinutes: 0.5 });
  await persistState();
  connectBridge().catch(() => {});
});

chrome.runtime.onStartup.addListener(async () => {
  await loadState();
  chrome.alarms.create(ALARM_KEEPALIVE, { periodInMinutes: 0.5 });
  connectBridge().catch(() => {});
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  await loadState();
  if (alarm.name === ALARM_KEEPALIVE || alarm.name === ALARM_RECONNECT) {
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      if (state.connectionState.status !== "auth_error") {
        connectBridge().catch(() => {});
      }
    } else if (ws.readyState === WebSocket.OPEN) {
      sendJsonRpc({
        jsonrpc: "2.0",
        id: `keepalive-${rpcSeq++}`,
        method: "bridge.heartbeat",
        params: {
          clientId: clientInstanceId,
          ts: Date.now(),
          paused: state.paused,
          allowedTabCount: allowedTabIds.size,
        },
      });
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await loadState();
  if (allowedTabIds.has(tabId) || sensitiveApprovedTabIds.has(tabId)) {
    allowedTabIds.delete(tabId);
    sensitiveApprovedTabIds.delete(tabId);
    await persistState(["allowedTabIds", "sensitiveApprovedTabIds"]);
    await broadcastBridgeStatus("tab_closed");
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  await loadState();
  if (!allowedTabIds.has(tabId)) return;

  const sec = classifyUrlSecurity(changeInfo.url);
  if (sec.level === "blocked") {
    // Hard-blocked protocol (e.g. user navigated to chrome://settings) — auto-revoke!
    allowedTabIds.delete(tabId);
    sensitiveApprovedTabIds.delete(tabId);
    await persistState(["allowedTabIds", "sensitiveApprovedTabIds"]);
    await broadcastBridgeStatus("tab_auto_revoked_blocked_protocol");
  } else if (sec.level === "sensitive" && sensitiveApprovedTabIds.has(tabId)) {
    // Revoke prior sensitive override on navigation to a new sensitive URL
    sensitiveApprovedTabIds.delete(tabId);
    await persistState(["sensitiveApprovedTabIds"]);
  }
});

// Popup & Content Script Message Bus
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    await loadState();

    switch (message?.type) {
      case "GET_STATE": {
        await pruneClosedTabs();
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const activeTabInfo = activeTab
          ? {
              id: activeTab.id,
              title: activeTab.title || "Untitled Tab",
              url: activeTab.url || "",
              favIconUrl: activeTab.favIconUrl || "",
              authorized: allowedTabIds.has(activeTab.id),
              sensitiveApproved: sensitiveApprovedTabIds.has(activeTab.id),
              security: classifyUrlSecurity(activeTab.url || ""),
            }
          : null;

        sendResponse({
          ok: true,
          state: getPublicStateSnapshot(),
          activeTab: activeTabInfo,
          toolPackMeta: Object.values(TOOL_PACKS).map((p) => ({
            id: p.id,
            label: p.label,
            description: p.description,
            toolNames: p.tools.map((t) => t.name),
          })),
        });
        return;
      }

      case "UPDATE_CONFIG": {
        const nextUrl = typeof message.bridgeUrl === "string" ? message.bridgeUrl.trim() : state.bridgeUrl;
        const nextToken =
          typeof message.pairingToken === "string" ? message.pairingToken.trim() : state.pairingToken;

        const check = validateBridgeUrl(nextUrl);
        if (!check.valid) {
          sendResponse({ ok: false, error: check.reason });
          return;
        }

        state.bridgeUrl = nextUrl;
        state.pairingToken = nextToken;
        state.connectionState.reconnectAttempt = 0;
        await persistState(["bridgeUrl", "pairingToken", "connectionState"]);
        connectBridge(true).catch(() => {});
        sendResponse({ ok: true, state: getPublicStateSnapshot() });
        return;
      }

      case "RECONNECT": {
        state.connectionState.reconnectAttempt = 0;
        await persistState(["connectionState"]);
        connectBridge(true).catch(() => {});
        sendResponse({ ok: true });
        return;
      }

      case "TOGGLE_PAUSE": {
        const next = typeof message.paused === "boolean" ? message.paused : !state.paused;
        await setPausedState(next, "popup");
        sendResponse({ ok: true, paused: state.paused, state: getPublicStateSnapshot() });
        return;
      }

      case "CONTENT_PAUSE_REQUEST": {
        await setPausedState(true, `in-page pill (tab #${sender?.tab?.id ?? "?"})`);
        sendResponse({ ok: true, paused: true });
        return;
      }

      case "TOGGLE_TAB_AUTH": {
        const res = await setTabAuthorization(
          message.tabId,
          Boolean(message.allow),
          Boolean(message.allowSensitiveOverride)
        );
        sendResponse({ ...res, state: getPublicStateSnapshot() });
        return;
      }

      case "REVOKE_ALL_TABS": {
        for (const tabId of allowedTabIds) {
          chrome.tabs
            .sendMessage(tabId, { type: "HARLEY_ACTIVITY_FORCE_HIDE" })
            .catch(() => {});
        }
        allowedTabIds.clear();
        sensitiveApprovedTabIds.clear();
        await persistState(["allowedTabIds", "sensitiveApprovedTabIds"]);
        await broadcastBridgeStatus("all_tabs_revoked");
        sendResponse({ ok: true, state: getPublicStateSnapshot() });
        return;
      }

      case "TOGGLE_TOOL_PACK": {
        const packId = message.packId;
        if (!TOOL_PACKS[packId]) {
          sendResponse({ ok: false, error: "Unknown tool pack." });
          return;
        }
        state.toolPacks[packId] = Boolean(message.enabled);
        await persistState(["toolPacks"]);
        if (ws && ws.readyState === WebSocket.OPEN) {
          await sendBridgeRegister();
        }
        sendResponse({ ok: true, state: getPublicStateSnapshot() });
        return;
      }

      case "CLEAR_LOGS": {
        state.executionLog = [];
        await persistState(["executionLog"]);
        sendResponse({ ok: true, state: getPublicStateSnapshot() });
        return;
      }

      case "OPEN_SIDE_PANEL": {
        if (!chrome.sidePanel?.open) {
          sendResponse({ ok: false, error: "Side Panel permission not granted yet." });
          return;
        }
        const targetWinId = message.windowId;
        if (typeof targetWinId === "number") {
          await chrome.sidePanel.open({ windowId: targetWinId });
        } else {
          const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          if (tab?.windowId != null) {
            await chrome.sidePanel.open({ windowId: tab.windowId });
          }
        }
        sendResponse({ ok: true });
        return;
      }

      default:
        sendResponse({ ok: false, error: `Unknown message type: ${String(message?.type)}` });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || String(err) });
  });

  return true; // Keep async response channel open
});

// Optional Right-Click Context Menus ("Ask Harley…") — registered safely if permission granted
function setupContextMenusIfPermitted() {
  if (!chrome.contextMenus?.create) return;
  try {
    chrome.contextMenus.removeAll(() => {
      const items = [
        { id: "harley-summarize", title: "Ask Harley: Summarize selection / page", contexts: ["selection", "page"] },
        { id: "harley-article-md", title: "Ask Harley: Extract Article as Markdown", contexts: ["page"] },
        { id: "harley-map-form", title: "Ask Harley: Map Form Fields (Safe)", contexts: ["page"] },
        { id: "harley-push-android", title: "Ask Harley: Send Selection to Android Push", contexts: ["selection"] },
      ];
      for (const item of items) {
        try { chrome.contextMenus.create(item); } catch { /* ignore duplicate */ }
      }
    });
  } catch {
    // Optional contextMenus permission not granted yet
  }
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const gatewayHttp = (state.bridgeUrl || DEFAULT_BRIDGE_URL)
      .replace(/^ws:/i, "http:")
      .replace(/^wss:/i, "https:")
      .replace(/\/ws\/bridge.*$/i, "");
    const sel = String(info.selectionText || "").trim();
    const pageUrl = tab?.url || info.pageUrl || "";
    try {
      if (info.menuItemId === "harley-push-android" && sel) {
        await fetch(`${gatewayHttp}/api/mobile/push-test`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: `Clipped from ${tab?.title || "Chrome"}`,
            body: sel.slice(0, 220),
            type: "info",
          }),
        });
      } else {
        const promptMap = {
          "harley-summarize": sel
            ? `Summarize and analyze this highlighted excerpt from ${pageUrl}: "${sel.slice(0, 800)}"`
            : `Extract and summarize the main article on ${pageUrl}`,
          "harley-article-md": `Use browser_extract_article_markdown on the active tab (${pageUrl}) and summarize key takeaways.`,
          "harley-map-form": `Use browser_map_form_fields on the active tab (${pageUrl}) and show non-sensitive fields matching my memory.md profile.`,
        };
        const prompt = promptMap[info.menuItemId];
        if (prompt) {
          await fetch(`${gatewayHttp}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt, source: "chrome_context_menu", target: "extension" }),
          });
        }
      }
    } catch {
      // Gateway offline
    }
  });
}

// Boot service worker immediately when awakened
loadState()
  .then(() => {
    chrome.alarms.create(ALARM_KEEPALIVE, { periodInMinutes: 0.5 });
    setupContextMenusIfPermitted();
    updateExtensionBadge();
    connectBridge().catch(() => {});
  })
  .catch(() => {});
