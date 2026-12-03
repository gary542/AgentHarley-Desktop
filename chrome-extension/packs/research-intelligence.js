/**
 * AgentHarley v2.1 — Pack 6: Research Intelligence
 *
 * Zero-extra-permission DOM intelligence tools:
 *  - extract_article_markdown: Readability-style cleaner -> structured Markdown
 *  - extract_structured_data: JSON-LD, Schema.org Product/Event/Job microdata & OpenGraph
 *  - page_diff: Element/page snapshot baseline comparison for change monitoring
 *  - extract_video_transcript: YouTube/HTML5 captions, tracks & chapter timestamps
 *  - highlight_and_annotate: Molten Amber Shadow DOM highlight pins on live pages
 */
(() => {
  const root = (window.__HARLEY_PACKS__ = window.__HARLEY_PACKS__ || {});
  if (root.researchIntelligence) return;

  const INVISIBLE_RX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u061C\u180E]|\uDB40[\uDC00-\uDC7F]/g;
  const DIFF_STORAGE_PREFIX = "__harley_page_diff_v1__:";
  const PIN_HOST_ID = "harley-annotations-overlay-host";
  const HIGHLIGHT_CLASS = "harley-amber-highlight-mark";
  const memoryDiffStore = new Map();

  function cleanText(raw, maxLen = 10000) {
    if (!raw || typeof raw !== "string") return "";
    const cleaned = raw.replace(INVISIBLE_RX, "").replace(/\s+/g, " ").trim();
    return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    return true;
  }

  function pickMainContainer() {
    const candidates = [
      document.querySelector("article"),
      document.querySelector("main"),
      document.querySelector('[role="main"]'),
      document.querySelector(".markdown-body, .post-content, .article-content, .entry-content"),
      document.body,
    ].filter(Boolean);
    let best = candidates[0] || document.body;
    let bestLen = 0;
    for (const el of candidates) {
      const len = (el.innerText || "").trim().length;
      if (len > bestLen) {
        best = el;
        bestLen = len;
      }
    }
    return best;
  }

  function nodeToMarkdown(node, depth = 0) {
    if (!node || depth > 14) return "";
    if (node.nodeType === 3) {
      return cleanText(node.nodeValue || "", 4000);
    }
    if (node.nodeType !== 1) return "";
    const tag = node.tagName;
    if (["SCRIPT", "STYLE", "NOSCRIPT", "NAV", "FOOTER", "ASIDE", "SVG", "IFRAME", "FORM", "BUTTON"].includes(tag)) {
      return "";
    }
    if (!isVisible(node)) return "";

    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const txt = cleanText(node.innerText || "", 300);
      return txt ? `\n\n${"#".repeat(level)} ${txt}\n\n` : "";
    }
    if (tag === "PRE") {
      const code = (node.innerText || "").replace(INVISIBLE_RX, "").trim();
      return code ? `\n\n\`\`\`\n${code.slice(0, 4000)}\n\`\`\`\n\n` : "";
    }
    if (tag === "CODE") {
      const code = cleanText(node.innerText || "", 300);
      return code ? `\`${code}\`` : "";
    }
    if (tag === "A") {
      const txt = cleanText(node.innerText || "", 200);
      const href = node.getAttribute("href") || "";
      if (!txt) return "";
      if (href && /^https?:\/\//i.test(href)) return `[${txt}](${href})`;
      return txt;
    }
    if (tag === "LI") {
      const parts = Array.from(node.childNodes).map((c) => nodeToMarkdown(c, depth + 1)).filter(Boolean).join(" ").trim();
      return parts ? `\n- ${parts}` : "";
    }
    if (tag === "BLOCKQUOTE") {
      const txt = cleanText(node.innerText || "", 1200);
      return txt ? `\n\n> ${txt}\n\n` : "";
    }
    if (tag === "P" || tag === "SECTION" || tag === "ARTICLE" || tag === "DIV") {
      const children = Array.from(node.childNodes).map((c) => nodeToMarkdown(c, depth + 1)).filter(Boolean);
      const joined = children.join(tag === "P" ? " " : "\n").trim();
      return joined ? (tag === "P" ? `\n\n${joined}\n\n` : `\n${joined}\n`) : "";
    }
    return Array.from(node.childNodes).map((c) => nodeToMarkdown(c, depth + 1)).filter(Boolean).join(" ");
  }

  function extractArticleMarkdown(params = {}) {
    const maxLength = Math.min(40000, Math.max(500, Number(params.maxLength) || 16000));
    const includeMetadata = params.includeMetadata !== false;
    const container = pickMainContainer();
    const title = cleanText(document.title || "", 240);
    const author = cleanText(
      document.querySelector('meta[name="author"]')?.content ||
      document.querySelector('[rel="author"], .author')?.textContent || "",
      120
    );
    const published = cleanText(
      document.querySelector('meta[property="article:published_time"]')?.content ||
      document.querySelector("time[datetime]")?.getAttribute("datetime") || "",
      64
    );

    let body = nodeToMarkdown(container)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (!body) {
      body = cleanText(container?.innerText || document.body?.innerText || "", maxLength);
    }

    const headerLines = [];
    if (includeMetadata) {
      if (title) headerLines.push(`# ${title}`);
      headerLines.push(`> **Source:** ${location.href}`);
      if (author) headerLines.push(`> **Author:** ${author}`);
      if (published) headerLines.push(`> **Published:** ${published}`);
      headerLines.push("");
    }

    const full = `${headerLines.join("\n")}${body}`;
    const markdown = full.length > maxLength ? `${full.slice(0, maxLength - 1)}…` : full;
    const wordCount = markdown.split(/\s+/).filter(Boolean).length;

    return {
      ok: true,
      data: {
        url: location.href,
        title,
        author: author || null,
        published: published || null,
        wordCount,
        markdown,
        summary: `Extracted ${wordCount} words of clean Markdown from "${title || location.hostname}"`,
      },
    };
  }

  function extractStructuredData(params = {}) {
    const includeOpenGraph = params.includeOpenGraph !== false;
    const includeMicrodata = params.includeMicrodata !== false;

    const jsonLd = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
      try {
        const parsed = JSON.parse(script.textContent || "");
        jsonLd.push(parsed);
      } catch {
        // Ignore malformed JSON-LD blocks
      }
    });

    const openGraph = {};
    if (includeOpenGraph) {
      document.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]').forEach((meta) => {
        const key = meta.getAttribute("property") || meta.getAttribute("name");
        const val = cleanText(meta.getAttribute("content") || "", 400);
        if (key && val) openGraph[key] = val;
      });
    }

    const microdata = [];
    if (includeMicrodata) {
      document.querySelectorAll("[itemscope][itemtype]").forEach((scopeEl) => {
        if (microdata.length >= 25) return;
        const item = { type: cleanText(scopeEl.getAttribute("itemtype") || "", 200), props: {} };
        scopeEl.querySelectorAll("[itemprop]").forEach((propEl) => {
          const name = cleanText(propEl.getAttribute("itemprop") || "", 80);
          if (!name) return;
          const val = cleanText(
            propEl.getAttribute("content") || propEl.getAttribute("href") || propEl.textContent || "",
            240
          );
          if (val) item.props[name] = val;
        });
        if (Object.keys(item.props).length > 0) microdata.push(item);
      });
    }

    return {
      ok: true,
      data: {
        url: location.href,
        title: cleanText(document.title || "", 200),
        jsonLdCount: jsonLd.length,
        jsonLd: jsonLd.slice(0, 15),
        openGraph,
        microdata,
        summary: `Harvested ${jsonLd.length} JSON-LD block(s), ${Object.keys(openGraph).length} OG/Twitter tag(s), and ${microdata.length} microdata item(s)`,
      },
    };
  }

  function simpleLineDiff(prevText, nextText) {
    const prevLines = prevText.split("\n").map((l) => l.trim()).filter(Boolean);
    const nextLines = nextText.split("\n").map((l) => l.trim()).filter(Boolean);
    const prevSet = new Set(prevLines);
    const nextSet = new Set(nextLines);
    const added = nextLines.filter((l) => !prevSet.has(l)).slice(0, 60);
    const removed = prevLines.filter((l) => !nextSet.has(l)).slice(0, 60);
    return { added, removed };
  }

  function readDiffBaseline(key) {
    try {
      const raw = window.localStorage?.getItem(DIFF_STORAGE_PREFIX + key);
      if (raw) return JSON.parse(raw);
    } catch {
      // Fallback to in-memory store
    }
    return memoryDiffStore.get(key) || null;
  }

  function writeDiffBaseline(key, payload) {
    memoryDiffStore.set(key, payload);
    try {
      window.localStorage?.setItem(DIFF_STORAGE_PREFIX + key, JSON.stringify(payload));
    } catch {
      // Ignore quota / sandboxed storage errors
    }
  }

  function pageDiff(params = {}) {
    const selector = typeof params.selector === "string" && params.selector.trim() ? params.selector.trim() : null;
    const targetEl = selector ? document.querySelector(selector) : pickMainContainer();
    if (!targetEl) {
      return { ok: false, error: `No element matched selector "${selector}" for browser_page_diff.` };
    }

    const currentText = (targetEl.innerText || targetEl.textContent || "")
      .replace(INVISIBLE_RX, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{2,}/g, "\n")
      .trim()
      .slice(0, 16000);

    const baselineKey =
      (typeof params.baselineKey === "string" && params.baselineKey.trim()) ||
      `${location.origin}${location.pathname}::${selector || "main"}`;

    const prev = readDiffBaseline(baselineKey);
    const nowIso = new Date().toISOString();

    if (!prev || params.resetBaseline === true) {
      writeDiffBaseline(baselineKey, { text: currentText, capturedAt: nowIso, url: location.href, selector });
      return {
        ok: true,
        data: {
          baselineKey,
          selector: selector || "main",
          status: prev ? "baseline_reset" : "baseline_created",
          changed: false,
          added: [],
          removed: [],
          currentPreview: currentText.slice(0, 500),
          capturedAt: nowIso,
          summary: `Stored baseline snapshot for "${baselineKey}" (${currentText.length} chars)`,
        },
      };
    }

    const { added, removed } = simpleLineDiff(prev.text || "", currentText);
    const changed = added.length > 0 || removed.length > 0 || prev.text !== currentText;
    writeDiffBaseline(baselineKey, { text: currentText, capturedAt: nowIso, url: location.href, selector });

    return {
      ok: true,
      data: {
        baselineKey,
        selector: selector || "main",
        status: changed ? "changed" : "unchanged",
        changed,
        previousCapturedAt: prev.capturedAt,
        capturedAt: nowIso,
        addedCount: added.length,
        removedCount: removed.length,
        added,
        removed,
        summary: changed
          ? `Detected page change on "${selector || "main"}": +${added.length} added, -${removed.length} removed line(s)`
          : `No changes detected on "${selector || "main"}" since ${prev.capturedAt}`,
      },
    };
  }

  function formatSec(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function extractVideoTranscript(params = {}) {
    const includeTimestamps = params.includeTimestamps !== false;
    const maxLength = Math.min(30000, Math.max(500, Number(params.maxLength) || 18000));
    const segments = [];

    // 1. YouTube transcript panel segments (ytd-transcript-segment-renderer)
    document.querySelectorAll("ytd-transcript-segment-renderer").forEach((seg) => {
      const ts = cleanText(seg.querySelector(".segment-timestamp")?.textContent || "", 20);
      const text = cleanText(seg.querySelector(".segment-text")?.textContent || "", 400);
      if (text) segments.push({ timestamp: ts || null, text });
    });

    // 2. HTML5 <video> TextTracks cues
    if (segments.length === 0) {
      document.querySelectorAll("video").forEach((video) => {
        const tracks = video.textTracks ? Array.from(video.textTracks) : [];
        for (const track of tracks) {
          if (track.cues && track.cues.length > 0) {
            for (const cue of Array.from(track.cues)) {
              const text = cleanText(cue.text || "", 400);
              if (text) segments.push({ timestamp: formatSec(cue.startTime), text });
            }
            if (segments.length > 0) break;
          }
        }
      });
    }

    // 3. Visible caption/subtitle overlay or chapter list fallback
    const chapters = [];
    document.querySelectorAll("ytd-macro-markers-list-item-renderer, [data-chapter-title]").forEach((ch) => {
      const chTitle = cleanText(ch.querySelector("h4, #details h4")?.textContent || ch.getAttribute("data-chapter-title") || "", 120);
      const chTime = cleanText(ch.querySelector("#time")?.textContent || "", 20);
      if (chTitle) chapters.push({ timestamp: chTime || null, title: chTitle });
    });

    const lines = segments.map((s) => (includeTimestamps && s.timestamp ? `[${s.timestamp}] ${s.text}` : s.text));
    const fullTranscript = lines.join("\n");
    const transcript = fullTranscript.length > maxLength ? `${fullTranscript.slice(0, maxLength - 1)}…` : fullTranscript;

    return {
      ok: true,
      data: {
        url: location.href,
        title: cleanText(document.title || "", 200),
        hasVideo: document.querySelectorAll("video").length > 0 || /youtube\.com|youtu\.be/i.test(location.hostname),
        segmentCount: segments.length,
        chapters: chapters.slice(0, 40),
        transcript,
        summary: segments.length > 0
          ? `Extracted ${segments.length} transcript segment(s) (${transcript.length} chars)`
          : "No active transcript/caption tracks found on page (open captions or YouTube transcript panel to extract full cues).",
      },
    };
  }

  function clearAnnotations() {
    document.getElementById(PIN_HOST_ID)?.remove();
    document.querySelectorAll(`.${HIGHLIGHT_CLASS}`).forEach((el) => {
      el.classList.remove(HIGHLIGHT_CLASS);
      el.style.removeProperty("outline");
      el.style.removeProperty("background-color");
      el.style.removeProperty("box-shadow");
    });
  }

  function ensureOverlayHost() {
    let host = document.getElementById(PIN_HOST_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = PIN_HOST_ID;
      host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483645;";
      const shadow = host.attachShadow({ mode: "open" });
      shadow.innerHTML = `
        <style>
          .pin { position: fixed; pointer-events: auto; background: rgba(18, 20, 25, 0.96); color: #F3F4F6;
                 border: 1px solid rgba(245, 158, 11, 0.72); border-radius: 10px; padding: 8px 12px;
                 font: 500 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                 max-width: 260px; box-shadow: 0 10px 30px rgba(0,0,0,0.55), 0 0 16px rgba(245,158,11,0.18); }
          .pin-head { display: flex; align-items: center; justify-content: space-between; gap: 8px;
                      color: #FBBF24; font-weight: 700; font-size: 11px; letter-spacing: 0.04em; margin-bottom: 3px; }
          .pin-close { background: none; border: none; color: #9CA3AF; cursor: pointer; font-size: 13px; padding: 0 2px; }
          .pin-close:hover { color: #FBBF24; }
        </style>
        <div id="pins-root"></div>
      `;
      (document.documentElement || document.body).appendChild(host);
    }
    return host.shadowRoot.getElementById("pins-root");
  }

  function highlightAndAnnotate(params = {}, helpers = {}) {
    if (params.clearExisting === true || params.clear === true) {
      clearAnnotations();
    }
    const items = Array.isArray(params.annotations)
      ? params.annotations
      : params.selector || params.ref || params.query
        ? [{ selector: params.selector, ref: params.ref, query: params.query, label: params.label, note: params.note }]
        : [];
    if (items.length === 0) {
      clearAnnotations();
      return { ok: true, data: { highlightedCount: 0, cleared: true, summary: "Cleared Harley page annotations" } };
    }

    const pinsRoot = ensureOverlayHost();
    const applied = [];

    for (let i = 0; i < Math.min(items.length, 15); i++) {
      const ann = items[i];
      if (!ann || typeof ann !== "object") continue;
      let el = null;
      if (ann.ref && typeof helpers.resolveElement === "function") {
        const res = helpers.resolveElement({ ref: ann.ref, selector: ann.selector });
        el = res?.element || null;
      } else if (ann.selector) {
        try { el = document.querySelector(ann.selector); } catch { /* invalid selector */ }
      }
      if (!el && typeof ann.query === "string" && ann.query.trim()) {
        const needle = ann.query.trim().toLowerCase();
        const candidates = document.querySelectorAll("h1,h2,h3,h4,p,li,td,th,span,div,article,section");
        for (const node of candidates) {
          if (!isVisible(node)) continue;
          const txt = (node.innerText || "").trim();
          if (txt.length > 0 && txt.length < 600 && txt.toLowerCase().includes(needle)) {
            el = node;
            break;
          }
        }
      }
      if (!el) continue;

      el.classList.add(HIGHLIGHT_CLASS);
      el.style.setProperty("outline", "2px solid #F59E0B", "important");
      el.style.setProperty("background-color", "rgba(245, 158, 11, 0.16)", "important");
      el.style.setProperty("box-shadow", "0 0 18px rgba(245, 158, 11, 0.28)", "important");
      if (i === 0) {
        try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch { /* ignore */ }
      }

      const rect = el.getBoundingClientRect();
      const pin = document.createElement("div");
      pin.className = "pin";
      pin.style.top = `${Math.max(12, Math.min(window.innerHeight - 90, rect.top + 8))}px`;
      pin.style.left = `${Math.max(12, Math.min(window.innerWidth - 280, rect.right - 220))}px`;

      const head = document.createElement("div");
      head.className = "pin-head";
      const title = document.createElement("span");
      title.textContent = cleanText(ann.label || `HARLEY FINDING #${i + 1}`, 48);
      const closeBtn = document.createElement("button");
      closeBtn.className = "pin-close";
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", () => pin.remove());
      head.append(title, closeBtn);

      const body = document.createElement("div");
      body.textContent = cleanText(ann.note || ann.query || el.innerText || "Highlighted by Harley", 200);
      pin.append(head, body);
      pinsRoot.appendChild(pin);

      applied.push({
        index: i + 1,
        label: title.textContent,
        note: body.textContent,
        matchedTag: el.tagName.toLowerCase(),
      });
    }

    return {
      ok: true,
      data: {
        highlightedCount: applied.length,
        applied,
        summary: `Highlighted ${applied.length} passage(s) in Molten Amber with dismissible annotations`,
      },
    };
  }

  root.researchIntelligence = {
    extractArticleMarkdown,
    extractStructuredData,
    pageDiff,
    extractVideoTranscript,
    highlightAndAnnotate,
  };
})();
