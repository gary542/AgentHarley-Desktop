/**
 * Harley Extension Bridge — Popup Controller
 *
 * Syncs with background.js via chrome.runtime.sendMessage, enforces explicit
 * per-tab opt-in (including origin-scoped host permission requests inside the
 * user gesture handler), controls modular tool packs, emergency pause, and
 * renders the live tool execution & firewall feed.
 */

const els = {
  connectionPill: document.getElementById("connectionPill"),
  connectionLabel: document.getElementById("connectionLabel"),
  pauseBtn: document.getElementById("pauseBtn"),
  pauseIcon: document.getElementById("pauseIcon"),
  pauseTitle: document.getElementById("pauseTitle"),
  pauseSub: document.getElementById("pauseSub"),
  allowedCountBadge: document.getElementById("allowedCountBadge"),
  revokeAllBtn: document.getElementById("revokeAllBtn"),
  tabTitle: document.getElementById("tabTitle"),
  tabUrl: document.getElementById("tabUrl"),
  tabSecurityBadge: document.getElementById("tabSecurityBadge"),
  tabWarningBanner: document.getElementById("tabWarningBanner"),
  allowTabToggle: document.getElementById("allowTabToggle"),
  allowTabHint: document.getElementById("allowTabHint"),
  sensitiveConfirmBox: document.getElementById("sensitiveConfirmBox"),
  sensitiveConfirmText: document.getElementById("sensitiveConfirmText"),
  confirmSensitiveBtn: document.getElementById("confirmSensitiveBtn"),
  cancelSensitiveBtn: document.getElementById("cancelSensitiveBtn"),
  enabledToolsCount: document.getElementById("enabledToolsCount"),
  toggleConfigBtn: document.getElementById("toggleConfigBtn"),
  configForm: document.getElementById("configForm"),
  bridgeUrlInput: document.getElementById("bridgeUrlInput"),
  pairingTokenInput: document.getElementById("pairingTokenInput"),
  toggleTokenVisBtn: document.getElementById("toggleTokenVisBtn"),
  saveConfigBtn: document.getElementById("saveConfigBtn"),
  configStatusMsg: document.getElementById("configStatusMsg"),
  connectionErrorBanner: document.getElementById("connectionErrorBanner"),
  statAllowed: document.getElementById("statAllowed"),
  statBlocked: document.getElementById("statBlocked"),
  clearLogsBtn: document.getElementById("clearLogsBtn"),
  executionFeed: document.getElementById("executionFeed"),
};

const PACK_TOOL_COUNTS = {
  navigator: 5,
  a11yVision: 3,
  domAction: 6,
  researchClipper: 3,
  researchIntelligence: 5,
  formCopilot: 4,
  macroRecorder: 2,
  workspaceOrchestrator: 6,
  devtoolsInspector: 4,
  siteConnectors: 5,
};

let currentState = null;
let currentActiveTab = null;
let configDirty = false;
let configExpanded = true;

function formatRelativeTime(iso) {
  if (!iso) return "";
  const deltaSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (deltaSec < 5) return "just now";
  if (deltaSec < 60) return `${deltaSec}s ago`;
  const mins = Math.floor(deltaSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

function getOriginPattern(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return `${parsed.origin}/*`;
    }
  } catch {
    // ignore
  }
  return null;
}

async function requestOriginPermissionIfNeeded(rawUrl) {
  const pattern = getOriginPattern(rawUrl);
  if (!pattern || !chrome.permissions?.request) return true;

  try {
    const already = await chrome.permissions.contains({ origins: [pattern] });
    if (already) return true;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    return Boolean(granted);
  } catch {
    // Some Chrome policies or loopback origins don't require interactive prompt
    return true;
  }
}

function renderConnection(state) {
  const rawStatus = state.paused ? "paused" : state.connectionState?.status || "disconnected";
  const labelMap = {
    connected: "Connected",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    paused: "Paused",
    auth_error: "Auth Error",
    disconnected: "Disconnected",
  };

  els.connectionPill.className = `status-pill status-${rawStatus}`;
  els.connectionLabel.textContent = labelMap[rawStatus] || "Disconnected";

  const err = state.connectionState?.lastError;
  if (err && rawStatus !== "connected") {
    els.connectionErrorBanner.textContent = err;
    els.connectionErrorBanner.classList.remove("hidden");
  } else {
    els.connectionErrorBanner.classList.add("hidden");
  }

  // Collapse config form automatically when connected cleanly (user can expand via Configure)
  if (!configDirty) {
    els.bridgeUrlInput.value = state.bridgeUrl || "ws://127.0.0.1:4789/ws/bridge";
    els.pairingTokenInput.value = state.pairingToken || "";
  }
}

function renderPauseControl(state) {
  if (state.paused) {
    els.pauseBtn.classList.add("is-paused");
    els.pauseIcon.textContent = "▶";
    els.pauseTitle.textContent = "AUTOMATION PAUSED · Click to Resume";
    els.pauseSub.textContent = "All Harley tool calls are blocked until resumed";
  } else {
    els.pauseBtn.classList.remove("is-paused");
    els.pauseIcon.textContent = "II";
    els.pauseTitle.textContent = "Emergency Pause / Reclaim Control";
    els.pauseSub.textContent = "Instantly blocks all gateway tool calls";
  }
}

function renderActiveTab(state, activeTab) {
  const count = Array.isArray(state.allowedTabIds) ? state.allowedTabIds.length : 0;
  els.allowedCountBadge.textContent = `${count} allowed`;
  els.revokeAllBtn.disabled = count === 0;

  if (!activeTab) {
    els.tabTitle.textContent = "No active browser tab";
    els.tabUrl.textContent = "—";
    els.tabSecurityBadge.className = "sec-badge sec-blocked";
    els.tabSecurityBadge.textContent = "None";
    els.allowTabToggle.checked = false;
    els.allowTabToggle.disabled = true;
    els.tabWarningBanner.classList.add("hidden");
    els.sensitiveConfirmBox.classList.add("hidden");
    return;
  }

  els.tabTitle.textContent = activeTab.title || "Untitled Tab";
  els.tabUrl.textContent = activeTab.url || "(empty url)";

  const sec = activeTab.security || { level: "blocked", reason: "Unknown URL" };
  els.tabSecurityBadge.className = `sec-badge sec-${sec.level}`;
  els.tabSecurityBadge.textContent =
    sec.level === "safe" ? "Safe" : sec.level === "sensitive" ? "Protected" : "Blocked";

  els.allowTabToggle.checked = Boolean(activeTab.authorized);

  if (sec.level === "blocked") {
    els.allowTabToggle.disabled = true;
    els.allowTabHint.textContent = "Chrome internal & restricted URLs cannot be automated";
    els.tabWarningBanner.textContent = sec.reason;
    els.tabWarningBanner.classList.remove("hidden");
    els.sensitiveConfirmBox.classList.add("hidden");
  } else if (sec.level === "sensitive") {
    els.allowTabToggle.disabled = false;
    els.allowTabHint.textContent = activeTab.authorized
      ? "Explicitly overridden for this protected tab"
      : "Protected banking/auth page — blocked by default";
    els.tabWarningBanner.textContent = `Security Guard: ${sec.reason}`;
    els.tabWarningBanner.classList.remove("hidden");
  } else {
    els.allowTabToggle.disabled = false;
    els.allowTabHint.textContent = activeTab.authorized
      ? "Harley can run enabled tool packs on this tab"
      : "Explicit per-tab opt-in (zero global access)";
    els.tabWarningBanner.classList.add("hidden");
    els.sensitiveConfirmBox.classList.add("hidden");
  }
}

function renderToolPacks(state) {
  const packs = state.toolPacks || {};
  let activeTools = 0;
  for (const [packId, count] of Object.entries(PACK_TOOL_COUNTS)) {
    const enabled = packs[packId] !== false;
    if (enabled) activeTools += count;

    const input = document.querySelector(`input[data-pack-toggle="${packId}"]`);
    const tile = document.querySelector(`.pack-tile[data-pack="${packId}"]`);
    if (input) input.checked = enabled;
    if (tile) tile.classList.toggle("disabled", !enabled);
  }
  els.enabledToolsCount.textContent = `${activeTools} tool${activeTools === 1 ? "" : "s"} active`;
}

function renderExecutionFeed(state) {
  const stats = state.securityStats || { totalAllowed: 0, totalBlocked: 0 };
  els.statAllowed.textContent = String(stats.totalAllowed || 0);
  els.statBlocked.textContent = String(stats.totalBlocked || 0);

  const logs = Array.isArray(state.executionLog) ? state.executionLog : [];
  els.executionFeed.innerHTML = "";

  if (logs.length === 0) {
    const empty = document.createElement("li");
    empty.className = "feed-empty";
    empty.textContent =
      "No tool calls recorded yet. Authorize a tab and send a task from Harley Desktop.";
    els.executionFeed.appendChild(empty);
    return;
  }

  for (const item of logs.slice(0, 18)) {
    const li = document.createElement("li");
    li.className = "feed-item";

    const top = document.createElement("div");
    top.className = "feed-item-top";

    const toolSpan = document.createElement("span");
    toolSpan.className = "feed-tool";
    toolSpan.textContent = item.tool;

    const pill = document.createElement("span");
    pill.className = `feed-pill pill-${item.status}`;
    pill.textContent =
      item.status === "ok"
        ? "ALLOW"
        : item.status === "blocked"
          ? "BLOCKED"
          : item.status === "paused"
            ? "PAUSED"
            : "ERR";

    top.append(toolSpan, pill);

    const detail = document.createElement("div");
    detail.className = "feed-detail";
    detail.textContent = item.reason || item.summary || item.url || "Executed";
    detail.title = detail.textContent;

    const meta = document.createElement("div");
    meta.className = "feed-meta-line";
    const leftMeta = document.createElement("span");
    leftMeta.textContent = item.tabId ? `Tab #${item.tabId} · ${item.durationMs || 0}ms` : `${item.durationMs || 0}ms`;
    const rightMeta = document.createElement("span");
    rightMeta.textContent = formatRelativeTime(item.timestamp);
    meta.append(leftMeta, rightMeta);

    li.append(top, detail, meta);
    els.executionFeed.appendChild(li);
  }
}

function renderAll(state, activeTab) {
  currentState = state;
  if (activeTab !== undefined) {
    currentActiveTab = activeTab;
  }
  renderConnection(state);
  renderPauseControl(state);
  renderActiveTab(state, currentActiveTab);
  renderToolPacks(state);
  renderExecutionFeed(state);
}

async function refreshState() {
  const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  if (res?.ok) {
    // Auto-collapse config panel on first load if already connected
    if (!currentState && res.state.connectionState?.status === "connected") {
      configExpanded = false;
      els.configForm.classList.add("collapsed");
      els.toggleConfigBtn.textContent = "Configure";
    }
    renderAll(res.state, res.activeTab);
  }
}

// ---------------------------------------------------------------------------
// Event Handlers
// ---------------------------------------------------------------------------

els.connectionPill.addEventListener("click", async () => {
  els.connectionLabel.textContent = "Reconnecting…";
  await chrome.runtime.sendMessage({ type: "RECONNECT" });
  setTimeout(refreshState, 350);
});

els.pauseBtn.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "TOGGLE_PAUSE" });
  if (res?.ok && res.state) {
    renderAll(res.state);
  }
});

els.allowTabToggle.addEventListener("change", async () => {
  if (!currentActiveTab) return;
  const wantAllow = els.allowTabToggle.checked;

  if (wantAllow && currentActiveTab.security?.level === "sensitive") {
    // Require explicit user confirmation for sensitive banking/auth pages
    els.allowTabToggle.checked = false;
    els.sensitiveConfirmText.textContent = `${currentActiveTab.security.reason} Only override if you intentionally want Harley to inspect this tab.`;
    els.sensitiveConfirmBox.classList.remove("hidden");
    return;
  }

  if (wantAllow) {
    const granted = await requestOriginPermissionIfNeeded(currentActiveTab.url);
    if (!granted) {
      els.allowTabToggle.checked = false;
      els.tabWarningBanner.textContent =
        "Chrome host permission was declined. Harley cannot access this origin without permission.";
      els.tabWarningBanner.classList.remove("hidden");
      return;
    }
  }

  const res = await chrome.runtime.sendMessage({
    type: "TOGGLE_TAB_AUTH",
    tabId: currentActiveTab.id,
    allow: wantAllow,
    allowSensitiveOverride: false,
  });

  if (!res?.ok) {
    els.allowTabToggle.checked = !wantAllow;
    if (res?.error) {
      els.tabWarningBanner.textContent = res.error;
      els.tabWarningBanner.classList.remove("hidden");
    }
    return;
  }

  await refreshState();
});

els.confirmSensitiveBtn.addEventListener("click", async () => {
  if (!currentActiveTab) return;
  const granted = await requestOriginPermissionIfNeeded(currentActiveTab.url);
  if (!granted) {
    els.sensitiveConfirmBox.classList.add("hidden");
    return;
  }

  await chrome.runtime.sendMessage({
    type: "TOGGLE_TAB_AUTH",
    tabId: currentActiveTab.id,
    allow: true,
    allowSensitiveOverride: true,
  });
  els.sensitiveConfirmBox.classList.add("hidden");
  await refreshState();
});

els.cancelSensitiveBtn.addEventListener("click", () => {
  els.sensitiveConfirmBox.classList.add("hidden");
  els.allowTabToggle.checked = false;
});

els.revokeAllBtn.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "REVOKE_ALL_TABS" });
  await refreshState();
});

document.querySelectorAll("input[data-pack-toggle]").forEach((checkbox) => {
  checkbox.addEventListener("change", async () => {
    const packId = checkbox.getAttribute("data-pack-toggle");
    const res = await chrome.runtime.sendMessage({
      type: "TOGGLE_TOOL_PACK",
      packId,
      enabled: checkbox.checked,
    });
    if (res?.ok && res.state) {
      renderAll(res.state);
    }
  });
});

els.toggleConfigBtn.addEventListener("click", () => {
  configExpanded = !configExpanded;
  els.configForm.classList.toggle("collapsed", !configExpanded);
  els.toggleConfigBtn.textContent = configExpanded ? "Hide" : "Configure";
});

els.bridgeUrlInput.addEventListener("input", () => {
  configDirty = true;
});
els.pairingTokenInput.addEventListener("input", () => {
  configDirty = true;
});

els.toggleTokenVisBtn.addEventListener("click", () => {
  const isPwd = els.pairingTokenInput.type === "password";
  els.pairingTokenInput.type = isPwd ? "text" : "password";
  els.toggleTokenVisBtn.textContent = isPwd ? "Hide" : "Show";
});

els.configForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const bridgeUrl = els.bridgeUrlInput.value.trim() || "ws://127.0.0.1:4789/ws/bridge";
  const pairingToken = els.pairingTokenInput.value.trim();

  els.configStatusMsg.textContent = "Connecting…";
  const res = await chrome.runtime.sendMessage({
    type: "UPDATE_CONFIG",
    bridgeUrl,
    pairingToken,
  });

  if (!res?.ok) {
    els.configStatusMsg.textContent = "";
    els.connectionErrorBanner.textContent = res?.error || "Invalid configuration.";
    els.connectionErrorBanner.classList.remove("hidden");
    return;
  }

  configDirty = false;
  els.configStatusMsg.textContent = "Saved · Connecting";
  setTimeout(() => {
    els.configStatusMsg.textContent = "";
    refreshState();
  }, 800);
});

els.clearLogsBtn.addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "CLEAR_LOGS" });
  if (res?.ok && res.state) {
    renderAll(res.state);
  }
});

// Listen for real-time background state pushes while popup is open
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "STATE_UPDATED" && msg.state) {
    refreshState().catch(() => {
      renderAll(msg.state);
    });
  }
});

const openSidePanelBtn = document.getElementById("openSidePanelBtn");
if (openSidePanelBtn) {
  openSidePanelBtn.addEventListener("click", async () => {
    try {
      if (chrome.permissions?.request) {
        await chrome.permissions.request({ permissions: ["sidePanel"] }).catch(() => {});
      }
      await chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL" });
    } catch {
      // ignore if sidePanel unsupported
    }
  });
}

// Initial load
els.toggleConfigBtn.textContent = configExpanded ? "Hide" : "Configure";
refreshState().catch(() => {});
