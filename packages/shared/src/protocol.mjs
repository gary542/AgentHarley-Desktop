import crypto from 'node:crypto';

export const HARLEY_VERSION = '2.0.0';
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 4789;
export const JSONRPC_VERSION = '2.0';
export const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024; // 16 MiB

export const WS_PATHS = Object.freeze({
  BRIDGE: '/ws/bridge',
  DESKTOP: '/ws/desktop',
  MOBILE: '/ws/mobile',
});

export const FIREWALL_VERDICTS = Object.freeze({
  ALLOW: 'ALLOW',
  SANITIZE: 'SANITIZE',
  REQUIRE_APPROVAL: 'REQUIRE_APPROVAL',
  BLOCK: 'BLOCK',
});

export const FIREWALL_POLICIES = Object.freeze({
  STRICT: 'strict',
  BALANCED: 'balanced',
  AUDIT_ONLY: 'audit-only',
});

export const BRIDGE_METHODS = Object.freeze({
  BRIDGE_REGISTER: 'bridge.register',
  BRIDGE_HEARTBEAT: 'bridge.heartbeat',
  BRIDGE_PAUSE: 'bridge.pause',
  BRIDGE_TAB_SCOPE_UPDATE: 'bridge.tab_scope_update',

  BROWSER_A11Y_SNAPSHOT: 'browser_a11y_snapshot',
  BROWSER_NAVIGATE: 'browser_navigate',
  BROWSER_CLICK: 'browser_click',
  BROWSER_TYPE: 'browser_type',
  BROWSER_SCROLL: 'browser_scroll',
  BROWSER_EXTRACT_TEXT: 'browser_extract_text',
  BROWSER_EXTRACT_LINKS: 'browser_extract_links',
  BROWSER_PAGE_METADATA: 'browser_page_metadata',
  BROWSER_SCREENSHOT: 'browser_screenshot',
  BROWSER_LIST_TABS: 'browser_list_tabs',
  BROWSER_SWITCH_TAB: 'browser_switch_tab',
  BROWSER_EVAL_SAFE: 'browser_eval_safe',
  BROWSER_SELECT_OPTION: 'browser_select_option',
  BROWSER_PRESS_KEY: 'browser_press_key',
  BROWSER_WAIT_FOR: 'browser_wait_for',
  BROWSER_OPEN_TAB: 'browser_open_tab',
  BROWSER_CLOSE_TAB: 'browser_close_tab',
  BROWSER_EXTRACT_TABLE: 'browser_extract_table',
  BROWSER_EXTRACT_ARTICLE_MARKDOWN: 'browser_extract_article_markdown',
  BROWSER_EXTRACT_STRUCTURED_DATA: 'browser_extract_structured_data',
  BROWSER_PAGE_DIFF: 'browser_page_diff',
  BROWSER_EXTRACT_VIDEO_TRANSCRIPT: 'browser_extract_video_transcript',
  BROWSER_HIGHLIGHT_AND_ANNOTATE: 'browser_highlight_and_annotate',
  BROWSER_MAP_FORM_FIELDS: 'browser_map_form_fields',
  BROWSER_FILL_FORM_BATCH: 'browser_fill_form_batch',
  BROWSER_RECORD_START: 'browser_record_start',
  BROWSER_RECORD_STOP: 'browser_record_stop',
  // Wave 2 · Pack 5 (Workspace Orchestrator)
  BROWSER_GROUP_TABS: 'browser_group_tabs',
  BROWSER_DEDUPE_TABS: 'browser_dedupe_tabs',
  BROWSER_SAVE_WORKSPACE: 'browser_save_workspace',
  BROWSER_RESTORE_WORKSPACE: 'browser_restore_workspace',
  BROWSER_SEARCH_BOOKMARKS: 'browser_search_bookmarks',
  BROWSER_SEARCH_HISTORY: 'browser_search_history',
  // Wave 2 · Pack 7 Extended (PDF & Downloads)
  BROWSER_EXPORT_PAGE_PDF: 'browser_export_page_pdf',
  BROWSER_LIST_DOWNLOADS: 'browser_list_downloads',
  // Wave 2 · Pack 9 (DevTools Inspector)
  BROWSER_CAPTURE_CONSOLE: 'browser_capture_console',
  BROWSER_CAPTURE_NETWORK: 'browser_capture_network',
  BROWSER_INSPECT_A11Y_AUDIT: 'browser_inspect_a11y_audit',
  BROWSER_FULLPAGE_SCREENSHOT: 'browser_fullpage_screenshot',
  // Wave 3 · Pack 10 (Site Connectors)
  BROWSER_GITHUB_EXTRACT_PR_CONTEXT: 'browser_github_extract_pr_context',
  BROWSER_GITHUB_DRAFT_REVIEW: 'browser_github_draft_review',
  BROWSER_DOCS_EXTRACT_OUTLINE: 'browser_docs_extract_outline',
  BROWSER_COMPARE_TABS_PRICING: 'browser_compare_tabs_pricing',
  BROWSER_WEBMAIL_TRIAGE: 'browser_webmail_triage',
  RESEARCH_EXPORT: 'research_export',
});

export const BROWSER_TOOL_NAMES = Object.freeze([
  BRIDGE_METHODS.BROWSER_A11Y_SNAPSHOT,
  BRIDGE_METHODS.BROWSER_NAVIGATE,
  BRIDGE_METHODS.BROWSER_CLICK,
  BRIDGE_METHODS.BROWSER_TYPE,
  BRIDGE_METHODS.BROWSER_SCROLL,
  BRIDGE_METHODS.BROWSER_EXTRACT_TEXT,
  BRIDGE_METHODS.BROWSER_EXTRACT_LINKS,
  BRIDGE_METHODS.BROWSER_PAGE_METADATA,
  BRIDGE_METHODS.BROWSER_SCREENSHOT,
  BRIDGE_METHODS.BROWSER_LIST_TABS,
  BRIDGE_METHODS.BROWSER_SWITCH_TAB,
  BRIDGE_METHODS.BROWSER_EVAL_SAFE,
  BRIDGE_METHODS.BROWSER_SELECT_OPTION,
  BRIDGE_METHODS.BROWSER_PRESS_KEY,
  BRIDGE_METHODS.BROWSER_WAIT_FOR,
  BRIDGE_METHODS.BROWSER_OPEN_TAB,
  BRIDGE_METHODS.BROWSER_CLOSE_TAB,
  BRIDGE_METHODS.BROWSER_EXTRACT_TABLE,
  BRIDGE_METHODS.BROWSER_EXTRACT_ARTICLE_MARKDOWN,
  BRIDGE_METHODS.BROWSER_EXTRACT_STRUCTURED_DATA,
  BRIDGE_METHODS.BROWSER_PAGE_DIFF,
  BRIDGE_METHODS.BROWSER_EXTRACT_VIDEO_TRANSCRIPT,
  BRIDGE_METHODS.BROWSER_HIGHLIGHT_AND_ANNOTATE,
  BRIDGE_METHODS.BROWSER_MAP_FORM_FIELDS,
  BRIDGE_METHODS.BROWSER_FILL_FORM_BATCH,
  BRIDGE_METHODS.BROWSER_RECORD_START,
  BRIDGE_METHODS.BROWSER_RECORD_STOP,
  BRIDGE_METHODS.BROWSER_GROUP_TABS,
  BRIDGE_METHODS.BROWSER_DEDUPE_TABS,
  BRIDGE_METHODS.BROWSER_SAVE_WORKSPACE,
  BRIDGE_METHODS.BROWSER_RESTORE_WORKSPACE,
  BRIDGE_METHODS.BROWSER_SEARCH_BOOKMARKS,
  BRIDGE_METHODS.BROWSER_SEARCH_HISTORY,
  BRIDGE_METHODS.BROWSER_EXPORT_PAGE_PDF,
  BRIDGE_METHODS.BROWSER_LIST_DOWNLOADS,
  BRIDGE_METHODS.BROWSER_CAPTURE_CONSOLE,
  BRIDGE_METHODS.BROWSER_CAPTURE_NETWORK,
  BRIDGE_METHODS.BROWSER_INSPECT_A11Y_AUDIT,
  BRIDGE_METHODS.BROWSER_FULLPAGE_SCREENSHOT,
  BRIDGE_METHODS.BROWSER_GITHUB_EXTRACT_PR_CONTEXT,
  BRIDGE_METHODS.BROWSER_GITHUB_DRAFT_REVIEW,
  BRIDGE_METHODS.BROWSER_DOCS_EXTRACT_OUTLINE,
  BRIDGE_METHODS.BROWSER_COMPARE_TABS_PRICING,
  BRIDGE_METHODS.BROWSER_WEBMAIL_TRIAGE,
  BRIDGE_METHODS.RESEARCH_EXPORT,
]);

export const BROWSER_TOOL_SCHEMAS = Object.freeze({
  [BRIDGE_METHODS.BROWSER_A11Y_SNAPSHOT]: {
    description: 'Capture a compact, sanitized accessibility (a11y) tree snapshot of an authorized tab.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID (defaults to active allowed tab).' },
      maxNodes: { type: 'number', description: 'Maximum a11y nodes to return (default 250).' },
      includeText: { type: 'boolean', description: 'Include truncated visible text content.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_NAVIGATE]: {
    description: 'Navigate an authorized browser tab to an http/https URL.',
    required: ['url'],
    properties: {
      url: { type: 'string', description: 'Destination http(s) URL.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      waitUntil: { type: 'string', description: 'Load state hint: load | domcontentloaded.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_CLICK]: {
    description: 'Click an interactive element by a11y ref (e.g. e12) or CSS selector.',
    required: [],
    properties: {
      ref: { type: 'string', description: 'Accessibility ref handle from browser_a11y_snapshot.' },
      selector: { type: 'string', description: 'Fallback CSS selector.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_TYPE]: {
    description: 'Type text into an input or editable element.',
    required: ['text'],
    properties: {
      text: { type: 'string', description: 'Text to type.' },
      ref: { type: 'string', description: 'Accessibility ref handle.' },
      selector: { type: 'string', description: 'Fallback CSS selector.' },
      clearFirst: { type: 'boolean', description: 'Clear existing value before typing.' },
      submit: { type: 'boolean', description: 'Press Enter after typing.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SCROLL]: {
    description: 'Scroll the active viewport smoothly by pixel delta or direction.',
    required: [],
    properties: {
      direction: { type: 'string', description: 'up | down | top | bottom' },
      amount: { type: 'number', description: 'Pixel distance (default 500).' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_TEXT]: {
    description: 'Extract clean visible text from the page or a specific element.',
    required: [],
    properties: {
      selector: { type: 'string', description: 'Optional CSS selector to scope extraction.' },
      maxLength: { type: 'number', description: 'Maximum character count (default 12000).' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_LINKS]: {
    description: 'Extract visible hyperlinks with labels and hrefs from the current page.',
    required: [],
    properties: {
      maxLinks: { type: 'number', description: 'Maximum links to return (default 100).' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_PAGE_METADATA]: {
    description: 'Extract title, canonical URL, description, and OpenGraph metadata.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SCREENSHOT]: {
    description: 'Capture a PNG/JPEG viewport screenshot of an authorized tab.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      format: { type: 'string', description: 'png | jpeg' },
      quality: { type: 'number', description: 'JPEG quality 1-100.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_LIST_TABS]: {
    description: 'List currently open tabs and whether each tab is authorized for Harley.',
    required: [],
    properties: {
      onlyAllowed: { type: 'boolean', description: 'Return only user-authorized tabs.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SWITCH_TAB]: {
    description: 'Activate a specific authorized tab by tabId.',
    required: ['tabId'],
    properties: {
      tabId: { type: 'number', description: 'Target tab ID to activate.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EVAL_SAFE]: {
    description: 'Run a strictly read-only, firewall-vetted DOM query expression (no mutation/network).',
    required: ['expression'],
    properties: {
      expression: { type: 'string', description: 'Read-only inspection expression.' },
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SELECT_OPTION]: {
    description: 'Select an option from a native <select> or ARIA combobox/listbox by value or visible label.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      ref: { type: 'string', description: 'Accessibility ref handle from browser_a11y_snapshot.' },
      selector: { type: 'string', description: 'Fallback CSS selector.' },
      value: { type: 'string', description: 'Option value attribute to select.' },
      label: { type: 'string', description: 'Visible option label text to match.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_PRESS_KEY]: {
    description: 'Dispatch realistic keyboard events (keydown/keypress/keyup) on a focused or targeted element.',
    required: ['key'],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      key: { type: 'string', description: 'Key name (e.g. Enter, Tab, Escape, ArrowDown).' },
      ref: { type: 'string', description: 'Optional accessibility ref handle to focus first.' },
      selector: { type: 'string', description: 'Optional CSS selector to focus first.' },
      modifiers: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional modifier keys (Control, Shift, Alt, Meta).',
      },
    },
  },
  [BRIDGE_METHODS.BROWSER_WAIT_FOR]: {
    description: 'Wait until a CSS selector or visible text appears in the active tab (SPA-safe MutationObserver).',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      selector: { type: 'string', description: 'CSS selector to wait for.' },
      text: { type: 'string', description: 'Visible text substring to wait for.' },
      timeoutMs: { type: 'number', description: 'Maximum wait time in ms (default 8000, max 15000).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_OPEN_TAB]: {
    description: 'Open a new authorized browser tab at a safe http(s) URL.',
    required: ['url'],
    properties: {
      url: { type: 'string', description: 'Destination http(s) URL to open.' },
      active: { type: 'boolean', description: 'Whether to focus the new tab immediately (default true).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_CLOSE_TAB]: {
    description: 'Close a Harley-authorized browser tab by tabId.',
    required: ['tabId'],
    properties: {
      tabId: { type: 'number', description: 'Target authorized tab ID to close.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_TABLE]: {
    description: 'Extract structured table headers and rows from <table> or ARIA grid/table elements.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      selector: { type: 'string', description: 'Optional CSS selector targeting a specific table.' },
      maxRows: { type: 'number', description: 'Maximum rows to extract (default 100).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_ARTICLE_MARKDOWN]: {
    description: 'Readability-style extractor that strips navbars/ads and returns clean structured Markdown.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      maxLength: { type: 'number', description: 'Maximum Markdown length (default 16000).' },
      includeMetadata: { type: 'boolean', description: 'Include title, URL, author, and publish date header.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_STRUCTURED_DATA]: {
    description: 'Harvest JSON-LD, Schema.org Product/Price/Event/Job cards, OpenGraph, and microdata.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      includeOpenGraph: { type: 'boolean', description: 'Include OpenGraph and Twitter meta tags (default true).' },
      includeMicrodata: { type: 'boolean', description: 'Include Schema.org itemscope/itemprop microdata (default true).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_PAGE_DIFF]: {
    description: 'Snapshot a CSS selector or page body and compare against the previously stored baseline to detect changes.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      selector: { type: 'string', description: 'Optional CSS selector to monitor (defaults to main/body).' },
      baselineKey: { type: 'string', description: 'Optional custom baseline key (defaults to origin+pathname+selector).' },
      resetBaseline: { type: 'boolean', description: 'Overwrite stored baseline with current text (default false).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXTRACT_VIDEO_TRANSCRIPT]: {
    description: 'Extract captions, subtitle tracks, or transcript segments and chapter timestamps from YouTube/HTML5 video tabs.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      includeTimestamps: { type: 'boolean', description: 'Prefix transcript lines with [mm:ss] timestamps (default true).' },
      maxLength: { type: 'number', description: 'Maximum transcript length (default 18000).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_HIGHLIGHT_AND_ANNOTATE]: {
    description: 'Highlight matching text/elements directly on the page in Molten Amber with dismissible Shadow DOM annotation pins.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      annotations: {
        type: 'array',
        items: { type: 'object' },
        description: 'Array of { query?, selector?, ref?, note?, label? } pins to draw.',
      },
      clearExisting: { type: 'boolean', description: 'Remove prior Harley highlight pins first (default false).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_MAP_FORM_FIELDS]: {
    description: 'Scan all forms and ARIA inputs on the active tab and return a clean typed schema with sensitivity flags.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      formSelector: { type: 'string', description: 'Optional CSS selector to scope form mapping.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_FILL_FORM_BATCH]: {
    description: 'Atomically fill multiple non-sensitive form fields (React/SPA-safe). Blocks password/payment inputs and never auto-submits without HITL.',
    required: ['fields'],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      fields: {
        type: 'array',
        items: { type: 'object' },
        description: 'Array of { ref?, selector?, label?, value?, checked? } entries to fill.',
      },
      submit: { type: 'boolean', description: 'Never auto-executes without Layer 3B HITL confirmation (default false).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_RECORD_START]: {
    description: 'Start interactive Visual Macro Recording on an authorized tab (password/payment fields automatically masked/skipped).',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      name: { type: 'string', description: 'Optional recording session label.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_RECORD_STOP]: {
    description: 'Stop Visual Macro Recording, return captured semantic steps, and optionally save directly as a v2.0 Playbook.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      saveAsPlaybook: { type: 'boolean', description: 'Automatically persist recorded steps as a reusable Playbook.' },
      playbookName: { type: 'string', description: 'Playbook name when saveAsPlaybook is true.' },
      description: { type: 'string', description: 'Optional Playbook description.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_GROUP_TABS]: {
    description: 'Group user-authorized tabs into a color-coded Chrome Tab Group (scoped strictly to allowedTabIds).',
    required: ['title'],
    properties: {
      title: { type: 'string', description: 'Tab group title (e.g. "Amber · Research").' },
      color: { type: 'string', description: 'grey | blue | red | yellow | green | pink | purple | cyan | orange' },
      tabIds: { type: 'array', items: { type: 'number' }, description: 'Authorized tab IDs to group (defaults to all allowed tabs).' },
      collapsed: { type: 'boolean', description: 'Collapse the group after creating (default false).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_DEDUPE_TABS]: {
    description: 'Detect duplicate or stale authorized tabs and optionally close duplicates (dryRun defaults to true; never touches unauthorized tabs).',
    required: [],
    properties: {
      dryRun: { type: 'boolean', description: 'Preview duplicates without closing tabs (default true).' },
      ignoreHash: { type: 'boolean', description: 'Ignore URL #fragment when comparing duplicates (default true).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SAVE_WORKSPACE]: {
    description: 'Save current authorized non-sensitive tabs as a named workspace (automatically excludes banking/auth/sensitive portals).',
    required: ['name'],
    properties: {
      name: { type: 'string', description: 'Workspace name (e.g. "Q4 Competitor Pricing").' },
      saveToBookmarks: { type: 'boolean', description: 'Also mirror into a Chrome Bookmarks folder if bookmarks permission is granted.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_RESTORE_WORKSPACE]: {
    description: 'Restore a previously saved named workspace by opening its safe http(s) tabs and auto-scoping them.',
    required: ['name'],
    properties: {
      name: { type: 'string', description: 'Saved workspace name to restore (omit or pass listOnly:true to list saved workspaces).' },
      listOnly: { type: 'boolean', description: 'Return all saved workspace names without opening tabs.' },
      groupTabs: { type: 'boolean', description: 'Place restored tabs into a matching Tab Group (default true).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SEARCH_BOOKMARKS]: {
    description: 'Search Chrome bookmarks locally while stripping URL query-string tokens and filtering sensitive portals.',
    required: ['query'],
    properties: {
      query: { type: 'string', description: 'Keyword or URL fragment to search in Chrome bookmarks.' },
      limit: { type: 'number', description: 'Maximum results to return (default 20, max 50).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_SEARCH_HISTORY]: {
    description: 'Search recent Chrome browsing history locally while stripping URL tokens and filtering sensitive portals.',
    required: ['query'],
    properties: {
      query: { type: 'string', description: 'Keyword or domain to search in recent Chrome history.' },
      daysBack: { type: 'number', description: 'Lookback window in days (default 7, max 90).' },
      limit: { type: 'number', description: 'Maximum results to return (default 20, max 50).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_EXPORT_PAGE_PDF]: {
    description: 'Capture a clean PDF archive of an authorized tab (via CDP Page.printToPDF) and persist into .harley-data/exports/. Blocked on sensitive portals.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      title: { type: 'string', description: 'Optional title/filename for the exported PDF.' },
      landscape: { type: 'boolean', description: 'Use landscape orientation (default false).' },
      printBackground: { type: 'boolean', description: 'Include background colors/images (default true).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_LIST_DOWNLOADS]: {
    description: 'List recent Chrome downloads metadata (filename, mime, state, fileSize, startTime) without reading file contents.',
    required: [],
    properties: {
      query: { type: 'string', description: 'Optional filename filter.' },
      limit: { type: 'number', description: 'Maximum items to return (default 15, max 50).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_CAPTURE_CONSOLE]: {
    description: 'Capture console.error, console.warn, and uncaught exceptions from an authorized tab (DLP-scrubbed).',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      levels: { type: 'array', items: { type: 'string' }, description: 'Filter levels: error, warn, log (default ["error","warn"]).' },
      limit: { type: 'number', description: 'Maximum entries (default 50).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_CAPTURE_NETWORK]: {
    description: 'Capture failing XHR/Fetch requests (4xx/5xx, status, timing, sanitized URL). Strictly strips Authorization, Cookie, Set-Cookie, and API keys.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      onlyErrors: { type: 'boolean', description: 'Return only 4xx/5xx or network failures (default true).' },
      limit: { type: 'number', description: 'Maximum requests to return (default 40).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_INSPECT_A11Y_AUDIT]: {
    description: 'Run a read-only accessibility & Core Web Vitals audit (missing alt, unlabeled inputs, empty controls, heading skips, navigation/LCP/CLS metrics).',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_FULLPAGE_SCREENSHOT]: {
    description: 'Capture a full-scroll page screenshot via CDP Page.captureScreenshot (captureBeyondViewport). Blocked on sensitive portals.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      format: { type: 'string', description: 'png | jpeg (default png).' },
      quality: { type: 'number', description: 'JPEG quality 1-100.' },
    },
  },
  [BRIDGE_METHODS.BROWSER_GITHUB_EXTRACT_PR_CONTEXT]: {
    description: 'Extract GitHub PR/Issue title, branches, changed files, diff hunks, review threads, and CI check status (read-only, Layer 1B sanitized).',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      maxFiles: { type: 'number', description: 'Maximum changed files to include (default 25).' },
      maxComments: { type: 'number', description: 'Maximum review comments to include (default 30).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_GITHUB_DRAFT_REVIEW]: {
    description: 'Draft a GitHub PR/Issue comment or review into the visible comment textarea WITHOUT submitting or merging (Layer 3B HITL required if submit/merge requested).',
    required: ['body'],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      body: { type: 'string', description: 'Markdown comment/review body text to draft.' },
      selector: { type: 'string', description: 'Optional textarea CSS selector override.' },
      submit: { type: 'boolean', description: 'Never auto-submits without Layer 3B HITL approval (default false).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_DOCS_EXTRACT_OUTLINE]: {
    description: 'Extract structured document outlines (Google Docs, Notion, Confluence, MDN, Wikipedia headings/sections) or YouTube chapter timestamps.',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      maxHeadings: { type: 'number', description: 'Maximum headings/chapters to include (default 80).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_COMPARE_TABS_PRICING]: {
    description: 'Extract structured plans, prices, currencies, and features across multiple authorized open tabs and merge into a unified comparison table.',
    required: [],
    properties: {
      tabIds: { type: 'array', items: { type: 'number' }, description: 'Authorized tab IDs to compare (defaults to all allowed tabs).' },
      maxTabs: { type: 'number', description: 'Maximum tabs to scan (default 8).' },
    },
  },
  [BRIDGE_METHODS.BROWSER_WEBMAIL_TRIAGE]: {
    description: 'Summarize visible webmail threads (participants, deadlines, action items) or pre-fill a reply draft WITHOUT sending or deleting (Layer 3B HITL strictly gates Send/Delete).',
    required: [],
    properties: {
      tabId: { type: 'number', description: 'Optional target tab ID.' },
      mode: { type: 'string', enum: ['summarize', 'draft_reply'], description: 'Operation mode: summarize | draft_reply (default summarize).' },
      draftText: { type: 'string', description: 'Reply text to pre-fill when mode is draft_reply.' },
      send: { type: 'boolean', description: 'Never sends without Layer 3B HITL approval (default false).' },
      delete: { type: 'boolean', description: 'Never deletes without Layer 3B HITL approval (default false).' },
    },
  },
  [BRIDGE_METHODS.RESEARCH_EXPORT]: {
    description: 'Export structured research findings or tables to Markdown, CSV, or JSON in .harley-data/exports/.',
    required: ['title', 'format'],
    properties: {
      title: { type: 'string', description: 'Human-readable title for the research export.' },
      format: {
        type: 'string',
        enum: ['markdown', 'csv', 'json'],
        description: 'Output format: markdown | csv | json.',
      },
      rows: {
        type: 'array',
        items: { type: 'object' },
        description: 'Optional structured rows (array of objects or arrays) for table export.',
      },
      content: { type: 'string', description: 'Optional Markdown or raw text body content.' },
      sources: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional list of source URLs or citations.',
      },
    },
  },
});

export const DESKTOP_EVENTS = Object.freeze({
  CONNECTED: 'desktop.connected',
  AGENT_STEP: 'agent.step',
  AGENT_STEP_PROGRESS: 'agent.step_progress',
  AGENT_MESSAGE: 'agent.message',
  AGENT_COMPLETE: 'agent.complete',
  AGENT_ERROR: 'agent.error',
  BROWSER_COMMAND: 'desktop.browser.command',
  BROWSER_RESULT: 'desktop.browser.result',
  BRIDGE_STATUS: 'bridge.status',
  FIREWALL_EVENT: 'firewall.event',
  APPROVAL_REQUIRED: 'firewall.approval_required',
  APPROVAL_RESOLVED: 'firewall.approval_resolved',
  MOBILE_VOICE_RECEIVED: 'mobile.voice_received',
  MOBILE_PUSH_SENT: 'mobile.push_sent',
  MODEL_STATUS: 'models.status',
  SKILL_UPDATED: 'skills.updated',
  PLAYBOOK_SAVED: 'playbook.saved',
  PLAYBOOK_RUN_STARTED: 'playbook.run_started',
  PLAYBOOK_RUN_COMPLETED: 'playbook.run_completed',
  MEMORY_UPDATED: 'memory.updated',
  EXPORT_CREATED: 'export.created',
});

export const MUTATION_INTENT_KEYWORDS = Object.freeze([
  'submit',
  'send',
  'post',
  'publish',
  'confirm',
  'pay',
  'purchase',
  'checkout',
  'delete',
  'remove',
  'transfer',
  'authorize',
  'approve',
  'place order',
  'wire',
]);

export const RESEARCH_EXPORT_FORMATS = Object.freeze(['markdown', 'csv', 'json']);

export const MOBILE_PUSH_TYPES = Object.freeze({
  TASK_STARTED: 'task_started',
  TASK_PROGRESS: 'task_progress',
  APPROVAL_REQUIRED: 'approval_required',
  TASK_COMPLETED: 'task_completed',
  FIREWALL_ALERT: 'firewall_alert',
  VOICE_RECEIVED: 'voice_received',
  INFO: 'info',
});

export const RPC_ERRORS = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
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

export function isValidFirewallVerdict(verdict) {
  return Object.values(FIREWALL_VERDICTS).includes(verdict);
}

export function createRpcRequest(method, params = {}, id = crypto.randomUUID()) {
  if (typeof method !== 'string' || method.trim().length === 0) {
    throw new TypeError('JSON-RPC method must be a non-empty string');
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    id,
    method,
    params: params && typeof params === 'object' ? params : {},
  };
}

export function createRpcNotification(method, params = {}) {
  if (typeof method !== 'string' || method.trim().length === 0) {
    throw new TypeError('JSON-RPC method must be a non-empty string');
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    method,
    params: params && typeof params === 'object' ? params : {},
  };
}

export function createRpcResponse(id, result) {
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    result: result === undefined ? null : result,
  };
}

export function createRpcError(id, code, message, data) {
  const errObj = {
    code: typeof code === 'number' ? code : RPC_ERRORS.INTERNAL_ERROR,
    message: String(message || 'Internal error'),
  };
  if (data !== undefined) {
    errObj.data = data;
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    error: errObj,
  };
}

/**
 * Validate a JSON-RPC 2.0 message object.
 */
export function validateRpcMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { valid: false, type: null, error: 'Message must be a JSON object' };
  }
  if (msg.jsonrpc !== JSONRPC_VERSION) {
    return { valid: false, type: null, error: 'Invalid jsonrpc version (expected "2.0")' };
  }

  const hasMethod = typeof msg.method === 'string' && msg.method.length > 0;
  const hasId = msg.id !== undefined;
  const hasResult = Object.prototype.hasOwnProperty.call(msg, 'result');
  const hasError = Object.prototype.hasOwnProperty.call(msg, 'error');

  if (hasMethod) {
    if (msg.params !== undefined && (typeof msg.params !== 'object' || msg.params === null)) {
      return { valid: false, type: null, error: 'JSON-RPC params must be an object or array' };
    }
    return { valid: true, type: hasId ? 'request' : 'notification' };
  }

  if (hasResult && hasError) {
    return { valid: false, type: null, error: 'Response cannot contain both result and error' };
  }

  if (hasResult && hasId) {
    return { valid: true, type: 'response' };
  }

  if (hasError && hasId) {
    if (!msg.error || typeof msg.error.code !== 'number' || typeof msg.error.message !== 'string') {
      return { valid: false, type: null, error: 'Invalid JSON-RPC error object' };
    }
    return { valid: true, type: 'error' };
  }

  return { valid: false, type: null, error: 'Unrecognized JSON-RPC 2.0 frame shape' };
}

/**
 * Build a standardized Desktop WebSocket event envelope.
 */
export function createDesktopEvent(event, payload = {}, meta = {}) {
  if (typeof event !== 'string' || event.length === 0) {
    throw new TypeError('Desktop event name must be a non-empty string');
  }
  return {
    channel: 'desktop',
    id: crypto.randomUUID(),
    event,
    timestamp: new Date().toISOString(),
    payload,
    meta,
  };
}

export function validateDesktopEvent(msg) {
  if (!msg || typeof msg !== 'object') {
    return { valid: false, error: 'Desktop event must be an object' };
  }
  if (typeof msg.event !== 'string' || msg.event.length === 0) {
    return { valid: false, error: 'Missing event name' };
  }
  return { valid: true };
}

/**
 * Build a standardized Mobile Push Notification payload (delivered over /ws/mobile & SSE).
 */
export function createMobilePushPayload({
  id = crypto.randomUUID(),
  type = MOBILE_PUSH_TYPES.INFO,
  title = 'Harley',
  body = '',
  taskId = null,
  approvalId = null,
  riskScore = null,
  priority = 'normal',
  actions = [],
  data = {},
} = {}) {
  return {
    channel: 'mobile',
    id,
    type,
    title: String(title),
    body: String(body),
    taskId,
    approvalId,
    riskScore,
    priority,
    actions: Array.isArray(actions) ? actions : [],
    data: data && typeof data === 'object' ? data : {},
    timestamp: new Date().toISOString(),
  };
}

export function validateMobilePushPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Push payload must be an object' };
  }
  if (!Object.values(MOBILE_PUSH_TYPES).includes(payload.type)) {
    return { valid: false, error: `Unknown push type: ${payload.type}` };
  }
  if (typeof payload.title !== 'string' || payload.title.trim().length === 0) {
    return { valid: false, error: 'Push title must be a non-empty string' };
  }
  if (typeof payload.body !== 'string') {
    return { valid: false, error: 'Push body must be a string' };
  }
  return { valid: true };
}

/**
 * Build a standardized Mobile Voice Note payload.
 */
export function createVoiceNotePayload({
  id = crypto.randomUUID(),
  audioBase64 = '',
  mimeType = 'audio/mp4',
  durationMs = 0,
  transcript = '',
  deviceId = 'mobile-companion',
  language = 'en',
} = {}) {
  return {
    id,
    audioBase64: String(audioBase64 || ''),
    mimeType: String(mimeType || 'audio/mp4'),
    durationMs: Number(durationMs) || 0,
    transcript: String(transcript || ''),
    deviceId: String(deviceId || 'mobile-companion'),
    language: String(language || 'en'),
    receivedAt: new Date().toISOString(),
  };
}

export function validateVoiceNotePayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Voice note payload must be an object' };
  }
  const hasAudio = typeof payload.audioBase64 === 'string' && payload.audioBase64.length > 0;
  const hasTranscript = typeof payload.transcript === 'string' && payload.transcript.trim().length > 0;
  if (!hasAudio && !hasTranscript) {
    return { valid: false, error: 'Voice note must include audioBase64 or transcript' };
  }
  if (hasAudio && Buffer.byteLength(payload.audioBase64, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
    return { valid: false, error: 'Audio payload exceeds 16 MiB limit' };
  }
  return { valid: true };
}

export const PLAYBOOK_TARGETS = Object.freeze(['auto', 'chrome', 'desktop']);

/**
 * Build and normalize a standardized v2.0 Playbook record.
 */
export function createPlaybookSchema(input = {}) {
  const now = new Date().toISOString();
  const raw = input && typeof input === 'object' ? input : {};

  let scheduleIntervalMs = null;
  if (raw.scheduleIntervalMs !== undefined && raw.scheduleIntervalMs !== null && raw.scheduleIntervalMs !== '') {
    const num = Number(raw.scheduleIntervalMs);
    if (Number.isFinite(num) && num > 0) {
      scheduleIntervalMs = Math.floor(num);
    }
  } else if (typeof raw.scheduleCronOrIntervalMs === 'number' && Number.isFinite(raw.scheduleCronOrIntervalMs) && raw.scheduleCronOrIntervalMs > 0) {
    scheduleIntervalMs = Math.floor(raw.scheduleCronOrIntervalMs);
  }

  let scheduleCron = null;
  if (typeof raw.scheduleCron === 'string' && raw.scheduleCron.trim().length > 0) {
    scheduleCron = raw.scheduleCron.trim();
  } else if (typeof raw.scheduleCronOrIntervalMs === 'string' && raw.scheduleCronOrIntervalMs.trim().length > 0) {
    const numericCandidate = Number(raw.scheduleCronOrIntervalMs);
    if (Number.isFinite(numericCandidate) && numericCandidate > 0) {
      scheduleIntervalMs = Math.floor(numericCandidate);
    } else {
      scheduleCron = raw.scheduleCronOrIntervalMs.trim();
    }
  }

  const allowedDomains = Array.isArray(raw.allowedDomains)
    ? raw.allowedDomains
        .map((d) => String(d || '').trim().toLowerCase())
        .filter((d) => d.length > 0)
    : [];

  const steps = Array.isArray(raw.steps)
    ? raw.steps.map((s, idx) => {
        if (typeof s === 'string') {
          return { index: idx, instruction: s.trim() };
        }
        return s && typeof s === 'object' ? { ...s } : { index: idx, instruction: String(s) };
      })
    : [];

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim()
        : `pb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    name: String(raw.name || '').trim(),
    description: String(raw.description || '').trim(),
    prompt: String(raw.prompt || '').trim(),
    steps,
    target: PLAYBOOK_TARGETS.includes(raw.target) ? raw.target : 'auto',
    allowedDomains,
    scheduleIntervalMs,
    scheduleCron,
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : Boolean(scheduleIntervalMs || scheduleCron),
    failSafePause: raw.failSafePause !== undefined ? Boolean(raw.failSafePause) : true,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
    lastRunAt: raw.lastRunAt || null,
    runCount: Number.isFinite(Number(raw.runCount)) && Number(raw.runCount) >= 0 ? Math.floor(Number(raw.runCount)) : 0,
  };
}

/**
 * Validate a v2.0 Playbook definition object.
 */
export function validatePlaybook(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { valid: false, errors: ['Playbook must be a JSON object'], error: 'Playbook must be a JSON object' };
  }

  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) {
    errors.push('Playbook name must be a non-empty string');
  } else if (name.length > 160) {
    errors.push('Playbook name must be 160 characters or fewer');
  }

  const hasPrompt = typeof obj.prompt === 'string' && obj.prompt.trim().length > 0;
  const hasSteps = Array.isArray(obj.steps) && obj.steps.length > 0;
  if (!hasPrompt && !hasSteps) {
    errors.push('Playbook must include a non-empty prompt or at least one step');
  }

  if (obj.steps !== undefined && !Array.isArray(obj.steps)) {
    errors.push('Playbook steps must be an array');
  }

  if (obj.target !== undefined && !PLAYBOOK_TARGETS.includes(obj.target)) {
    errors.push(`Playbook target must be one of: ${PLAYBOOK_TARGETS.join(', ')}`);
  }

  if (obj.allowedDomains !== undefined) {
    if (!Array.isArray(obj.allowedDomains)) {
      errors.push('Playbook allowedDomains must be an array of domain strings');
    } else if (obj.allowedDomains.some((d) => typeof d !== 'string' || d.trim().length === 0)) {
      errors.push('Playbook allowedDomains entries must be non-empty strings');
    }
  }

  if (obj.scheduleIntervalMs !== undefined && obj.scheduleIntervalMs !== null) {
    const interval = Number(obj.scheduleIntervalMs);
    if (!Number.isFinite(interval) || interval <= 0) {
      errors.push('Playbook scheduleIntervalMs must be a positive number');
    }
  }

  if (obj.scheduleCron !== undefined && obj.scheduleCron !== null) {
    if (typeof obj.scheduleCron !== 'string' || obj.scheduleCron.trim().length === 0) {
      errors.push('Playbook scheduleCron must be a non-empty string');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    error: errors[0] || null,
  };
}
