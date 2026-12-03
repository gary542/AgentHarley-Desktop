/**
 * AgentHarley v2.1 — Chrome Side Panel Co-Pilot Controller
 */
const GATEWAY_BASE = "http://127.0.0.1:4789";

const statusPill = document.getElementById("spStatusPill");
const tabTitleEl = document.getElementById("spTabTitle");
const tabUrlEl = document.getElementById("spTabUrl");
const feedEl = document.getElementById("spFeed");
const formEl = document.getElementById("spForm");
const inputEl = document.getElementById("spInput");
const playbooksEl = document.getElementById("spPlaybooksList");
const recordBtn = document.getElementById("spBtnRecord");

let activeTab = null;
let isRecordingMacro = false;

function appendMessage(role, meta, text) {
  const div = document.createElement("div");
  div.className = `sp-msg ${role}`;
  const m = document.createElement("div");
  m.className = "sp-msg-meta";
  m.textContent = meta;
  const body = document.createElement("div");
  body.textContent = text;
  div.append(m, body);
  feedEl.appendChild(div);
  feedEl.scrollTop = feedEl.scrollHeight;
}

async function refreshTabAndHealth() {
  try {
    const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
    if (res?.activeTab) {
      activeTab = res.activeTab;
      tabTitleEl.textContent = activeTab.title || "Untitled Tab";
      tabUrlEl.textContent = activeTab.url || "—";
    }
  } catch {
    // ignore outside Chrome
  }

  try {
    const health = await fetch(`${GATEWAY_BASE}/api/health`).then((r) => r.json());
    if (health?.ok) {
      statusPill.textContent = `● Online · v${health.version || "2.0"}`;
      statusPill.className = "sp-status online";
    }
  } catch {
    statusPill.textContent = "● Gateway Offline";
    statusPill.className = "sp-status offline";
  }
}

async function loadPlaybooks() {
  try {
    const data = await fetch(`${GATEWAY_BASE}/api/playbooks`).then((r) => r.json());
    const list = Array.isArray(data?.playbooks) ? data.playbooks : [];
    playbooksEl.innerHTML = "";
    if (list.length === 0) {
      playbooksEl.innerHTML = '<span class="sp-muted">No saved playbooks yet.</span>';
      return;
    }
    for (const pb of list.slice(0, 6)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sp-chip";
      btn.textContent = `▶ ${pb.name}`;
      btn.addEventListener("click", async () => {
        appendMessage("user", "PLAYBOOK", `Running "${pb.name}"…`);
        const r = await fetch(`${GATEWAY_BASE}/api/playbooks/${encodeURIComponent(pb.id)}/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }).then((resp) => resp.json());
        appendMessage("assistant", `PLAYBOOK · ${r.status || "DONE"}`, r.reply || r.summary || "Completed.");
      });
      playbooksEl.appendChild(btn);
    }
  } catch {
    playbooksEl.innerHTML = '<span class="sp-muted">Gateway offline.</span>';
  }
}

async function runPrompt(promptText) {
  const clean = String(promptText || "").trim();
  if (!clean) return;
  appendMessage("user", "YOU", clean);
  try {
    const res = await fetch(`${GATEWAY_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: clean,
        source: "chrome_sidepanel",
        target: "extension",
        metadata: activeTab ? { tabId: activeTab.id, url: activeTab.url } : {},
      }),
    }).then((r) => r.json());
    const meta = `HARLEY · ${res.verdict || "ALLOW"} · ${res.modelUsed || "router"}`;
    appendMessage("assistant", meta, res.reply || res.error || "Done.");
  } catch (err) {
    appendMessage("assistant", "ERROR", err?.message || "Could not reach Harley Gateway on 127.0.0.1:4789.");
  }
}

async function runDirectBridgeTool(tool, params = {}) {
  appendMessage("user", "QUICK TOOL", `${tool}`);
  try {
    const res = await fetch(`${GATEWAY_BASE}/api/bridge/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool, target: "extension", args: { ...(activeTab?.id ? { tabId: activeTab.id } : {}), ...params } }),
    }).then((r) => r.json());
    const data = res.result?.data && typeof res.result.data === "object" ? res.result.data : res.result || {};
    const text = res.ok
      ? data.summary || JSON.stringify(data, null, 2).slice(0, 600)
      : res.error || (Array.isArray(res.reasons) && res.reasons.join("; ")) || "Tool blocked or failed.";
    appendMessage("assistant", `${tool} · ${res.verdict || (res.ok ? "OK" : "BLOCKED")}`, text);
    return res;
  } catch (err) {
    appendMessage("assistant", "ERROR", err?.message || "Gateway unreachable.");
    return { ok: false };
  }
}

document.getElementById("spBtnArticle").addEventListener("click", () => runDirectBridgeTool("browser_extract_article_markdown"));
document.getElementById("spBtnStruct").addEventListener("click", () => runDirectBridgeTool("browser_extract_structured_data"));
document.getElementById("spBtnMapForm").addEventListener("click", () => runDirectBridgeTool("browser_map_form_fields"));
document.getElementById("spBtnHighlight").addEventListener("click", () =>
  runDirectBridgeTool("browser_highlight_and_annotate", {
    annotations: [{ selector: "h1, h2", label: "HARLEY PIN", note: "Key heading highlighted from Side Panel" }],
    clearExisting: true,
  })
);
document.getElementById("spBtnA11yAudit")?.addEventListener("click", () => runDirectBridgeTool("browser_inspect_a11y_audit"));
document.getElementById("spBtnExportPdf")?.addEventListener("click", () => runDirectBridgeTool("browser_export_page_pdf", { title: activeTab?.title || "Page Archive" }));
document.getElementById("spBtnComparePricing")?.addEventListener("click", () => runDirectBridgeTool("browser_compare_tabs_pricing", { maxTabs: 8 }));
document.getElementById("spRefreshPlaybooks").addEventListener("click", loadPlaybooks);

recordBtn.addEventListener("click", async () => {
  if (!isRecordingMacro) {
    const res = await runDirectBridgeTool("browser_record_start", { name: activeTab?.title || "Side Panel Macro" });
    if (res?.ok) {
      isRecordingMacro = true;
      recordBtn.textContent = "■ Stop & Save";
      recordBtn.classList.add("recording");
    }
  } else {
    const res = await runDirectBridgeTool("browser_record_stop", {
      saveAsPlaybook: true,
      playbookName: `Macro · ${(activeTab?.title || "Tab").slice(0, 32)}`,
    });
    isRecordingMacro = false;
    recordBtn.textContent = "● Record Macro";
    recordBtn.classList.remove("recording");
    if (res?.ok) loadPlaybooks();
  }
});

formEl.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = inputEl.value.trim();
  if (!val) return;
  inputEl.value = "";
  runPrompt(val);
});

refreshTabAndHealth();
loadPlaybooks();
