/**
 * AgentHarley v2.3 — Pack 10: Domain-Aware Site Connectors
 *
 * Semantic read & draft-only helpers for high-frequency web workflows:
 *  - GitHub Connector: extract PR/Issue diffs/threads + draft review comments (NEVER submits/merges)
 *  - Docs & YouTube Connector: extract structured document outlines & video chapters
 *  - Pricing & Product Snapshotter: extract structured plan/price/feature tiers for multi-tab comparison
 *  - Webmail Triage Helper: summarize visible email threads (deadlines/action items) & draft replies (NEVER sends/deletes)
 */
(() => {
  const root = (window.__HARLEY_PACKS__ = window.__HARLEY_PACKS__ || {});
  if (root.siteConnectors) return;

  const ZERO_WIDTH_RX = /[\u200B-\u200D\uFEFF\u2060]/g;
  const PRICE_RX = /(?:USD|EUR|GBP|CAD|AUD)?\s*([$€£¥]\s?\d{1,5}(?:[.,]\d{2})?(?:\s*\/\s*(?:mo|month|yr|year|seat|user))?|\bFree\b|\bCustom\b|\bEnterprise\b)/i;
  const DEADLINE_RX = /\b(?:by\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|EOD|COB|end\s+of\s+(?:day|week|month)|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z0-9,\s-]{0,24}|\b(?:due|deadline)\s*:?\s*[^\n.]{3,40})/gi;
  const ACTION_RX = /\b(?:please|action\s+item|todo|follow\s+up|can\s+you|need\s+to|review|approve|confirm|send|schedule|update)\b/i;

  function clean(s, maxLen = 300) {
    return String(s ?? "").replace(ZERO_WIDTH_RX, "").replace(/\s+/g, " ").trim().slice(0, maxLen);
  }

  function setReactSafeTextValue(el, value) {
    const str = String(value ?? "");
    if (el.isContentEditable) {
      el.focus();
      el.textContent = str;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: str, inputType: "insertText" }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    const prev = el.value;
    el.focus();
    if (setter) setter.call(el, str);
    else el.value = str;
    if (el._valueTracker && typeof el._valueTracker.setValue === "function") {
      el._valueTracker.setValue(prev);
    }
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: str, inputType: "insertText" }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // -------------------------------------------------------------------------
  // 1. GitHub PR & Issue Context Extractor (Read-Only)
  // -------------------------------------------------------------------------
  function githubExtractPrContext(params = {}) {
    const maxFiles = Math.min(60, Math.max(1, Number(params.maxFiles) || 25));
    const maxComments = Math.min(60, Math.max(1, Number(params.maxComments) || 30));

    const title = clean(
      document.querySelector(".js-issue-title, .gh-header-title .markdown-title, [data-testid='issue-title'], h1")?.innerText ||
        document.title,
      200
    );
    const numberText = clean(
      document.querySelector(".gh-header-number, .f1-light.color-fg-muted, [data-testid='pr-number']")?.innerText ||
        (location.pathname.match(/\/(?:pull|issues)\/(\d+)/)?.[1] ? `#${location.pathname.match(/\/(?:pull|issues)\/(\d+)/)[1]}` : ""),
      24
    );
    const state = clean(
      document.querySelector(".State, [data-testid='issue-state'], [data-harley-pr-state]")?.innerText || "open",
      40
    );
    const author = clean(
      document.querySelector(".gh-header-meta .author, [data-testid='pr-author'], .author")?.innerText || "",
      80
    );
    const branchRefs = Array.from(document.querySelectorAll(".commit-ref, .head-ref, .base-ref, [data-harley-branch]"))
      .map((el) => clean(el.innerText, 80))
      .filter(Boolean);

    // Changed files & diff hunks
    const files = [];
    const fileNodes = document.querySelectorAll(".file, [data-file-path], [data-harley-diff-file]");
    for (const node of Array.from(fileNodes).slice(0, maxFiles)) {
      const filename = clean(
        node.getAttribute("data-file-path") ||
          node.getAttribute("data-harley-diff-file") ||
          node.querySelector(".file-info a, .file-header [title], .file-header")?.getAttribute?.("title") ||
          node.querySelector(".file-info a, .file-header")?.innerText ||
          "",
        160
      );
      if (!filename) continue;
      const diffLines = Array.from(node.querySelectorAll(".blob-code-addition, .blob-code-deletion, .diff-line, pre code"))
        .map((l) => clean(l.innerText, 180))
        .filter(Boolean)
        .slice(0, 14);
      const additions = node.querySelectorAll(".blob-code-addition").length || Number(node.getAttribute("data-additions") || 0);
      const deletions = node.querySelectorAll(".blob-code-deletion").length || Number(node.getAttribute("data-deletions") || 0);
      files.push({ filename, additions, deletions, snippet: diffLines.join("\n").slice(0, 900) });
    }

    // Review comments / discussion timeline
    const comments = [];
    const commentNodes = document.querySelectorAll(".timeline-comment, .review-comment, [data-harley-review-comment]");
    for (const c of Array.from(commentNodes).slice(0, maxComments)) {
      const cAuthor = clean(c.querySelector(".author, [data-author]")?.innerText || c.getAttribute("data-author") || "reviewer", 60);
      const body = clean(c.querySelector(".comment-body, .markdown-body, [data-comment-body]")?.innerText || c.innerText, 400);
      if (body) comments.push({ author: cAuthor, body });
    }

    // CI checks summary
    const checks = Array.from(document.querySelectorAll(".merge-status-item, [data-harley-ci-check]"))
      .slice(0, 20)
      .map((el) => clean(el.innerText, 140))
      .filter(Boolean);

    return {
      ok: true,
      data: {
        connector: "github",
        url: location.href,
        title,
        number: numberText,
        state,
        author,
        branches: branchRefs.slice(0, 4),
        fileCount: files.length,
        files,
        commentCount: comments.length,
        comments,
        checks,
        summary: `GitHub ${numberText || "Page"} "${title}" (${state}) · ${files.length} file(s), ${comments.length} comment(s), ${checks.length} check(s)`,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 2. GitHub Review Comment Drafter (Draft-Only — NEVER submits or merges!)
  // -------------------------------------------------------------------------
  function githubDraftReview(params = {}) {
    const body = String(params.body || "").trim();
    if (!body) return { ok: false, error: "Review/comment 'body' text is required." };

    const selectors = [
      params.selector,
      "#new_comment_field",
      'textarea[name="comment[body]"]',
      'textarea[name="pull_request_review[body]"]',
      'textarea[aria-label*="comment" i]',
      'textarea[aria-label*="review" i]',
      "textarea",
    ].filter(Boolean);

    let target = null;
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el) { target = el; break; }
      } catch { /* ignore invalid selector */ }
    }
    if (!target) {
      return { ok: false, error: "No visible GitHub comment or review textarea found on this page." };
    }

    setReactSafeTextValue(target, body);
    return {
      ok: true,
      data: {
        connector: "github",
        drafted: true,
        submitted: false,
        charCount: body.length,
        selector: target.id ? `#${target.id}` : target.name || target.tagName.toLowerCase(),
        preview: body.slice(0, 180),
        summary: `Drafted GitHub review comment (${body.length} chars) without submitting (Layer 3B HITL gates final submit)`,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 3. Docs, Notion & YouTube Outline Extractor (Read-Only)
  // -------------------------------------------------------------------------
  function docsExtractOutline(params = {}) {
    const maxHeadings = Math.min(150, Math.max(5, Number(params.maxHeadings) || 80));

    // Check YouTube chapter markers first
    const chapters = [];
    const ytChapters = document.querySelectorAll("ytd-macro-markers-list-item-renderer, [data-harley-chapter]");
    for (const ch of Array.from(ytChapters).slice(0, maxHeadings)) {
      const ts = clean(ch.querySelector("#time, .chapter-time, [data-time]")?.innerText || ch.getAttribute("data-time") || "", 20);
      const label = clean(ch.querySelector("h4, .chapter-title, [data-title]")?.innerText || ch.innerText, 140);
      if (label) chapters.push({ timestamp: ts, title: label });
    }

    // Document headings across Google Docs, Notion, Confluence, Wikipedia, and semantic HTML
    const headingNodes = document.querySelectorAll(
      'h1, h2, h3, h4, h5, h6, [role="heading"], .notion-header-block, .notion-sub_header-block, .notion-sub_sub_header-block, .kix-paragraphrenderer [role="heading"]'
    );
    const outline = [];
    for (const h of Array.from(headingNodes)) {
      if (h.closest("nav, footer, aside, #harley-activity-pill-host")) continue;
      const text = clean(h.innerText || h.textContent, 160);
      if (!text) continue;
      let level = 2;
      if (/^H[1-6]$/.test(h.tagName)) level = Number(h.tagName.slice(1));
      else if (h.getAttribute("aria-level")) level = Math.min(6, Math.max(1, Number(h.getAttribute("aria-level")) || 2));
      else if (h.classList.contains("notion-header-block")) level = 1;
      else if (h.classList.contains("notion-sub_header-block")) level = 2;
      else if (h.classList.contains("notion-sub_sub_header-block")) level = 3;
      outline.push({ level, text });
      if (outline.length >= maxHeadings) break;
    }

    const markdownLines = [];
    if (chapters.length > 0) {
      markdownLines.push("## Video Chapters", ...chapters.map((c) => `- ${c.timestamp ? `[${c.timestamp}] ` : ""}${c.title}`));
    }
    if (outline.length > 0) {
      markdownLines.push(
        "## Document Outline",
        ...outline.map((item) => `${"  ".repeat(Math.max(0, item.level - 1))}- ${item.text}`)
      );
    }

    return {
      ok: true,
      data: {
        connector: chapters.length > 0 ? "youtube_docs" : "docs_outline",
        url: location.href,
        title: clean(document.title, 140),
        headingCount: outline.length,
        chapterCount: chapters.length,
        outline,
        chapters,
        markdownOutline: markdownLines.join("\n").slice(0, 16000),
        summary: `Extracted ${outline.length} outline heading(s) and ${chapters.length} video chapter(s) from "${clean(document.title, 60)}"`,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 4. Single-Tab Pricing & Product Snapshotter (used by multi-tab Comparator)
  // -------------------------------------------------------------------------
  function extractPricingSnapshot() {
    const tiers = [];

    // 4a. JSON-LD Product / Offer entries
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const parsed = JSON.parse(s.textContent || "");
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          if (!item || typeof item !== "object") continue;
          const offers = item.offers ? (Array.isArray(item.offers) ? item.offers : [item.offers]) : [];
          for (const off of offers) {
            if (off && (off.price !== undefined || off.lowPrice !== undefined)) {
              tiers.push({
                source: clean(document.title, 60),
                url: location.href,
                plan: clean(off.name || item.name || "Standard Plan", 80),
                price: `${off.priceCurrency || "$"}${off.price ?? off.lowPrice}`,
                features: clean(item.description || "", 160),
              });
            }
          }
        }
      } catch { /* ignore malformed JSON-LD */ }
    }

    // 4b. Visual Pricing Cards on DOM
    const cardSelectors = [
      "[data-harley-pricing-tier]",
      "[class*='pricing' i] [class*='card' i]",
      "[class*='plan' i][class*='card' i]",
      "[id*='pricing' i]",
      "section, article",
    ];
    const seenPlans = new Set(tiers.map((t) => `${t.plan}:${t.price}`));
    for (const sel of cardSelectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of Array.from(nodes).slice(0, 20)) {
        const txt = clean(el.innerText || el.textContent, 420);
        if (!txt || txt.length > 500) continue;
        const m = txt.match(PRICE_RX);
        if (!m) continue;
        const plan = clean(
          el.getAttribute("data-harley-pricing-tier") ||
            el.querySelector("h2, h3, h4, .plan-name, .tier-name")?.innerText ||
            document.title,
          70
        );
        const price = clean(m[0], 40);
        const key = `${plan}:${price}`;
        if (seenPlans.has(key)) continue;
        seenPlans.add(key);
        const feats = Array.from(el.querySelectorAll("li"))
          .map((li) => clean(li.innerText, 70))
          .filter(Boolean)
          .slice(0, 4)
          .join("; ");
        tiers.push({
          source: clean(document.title, 60),
          url: location.href,
          plan,
          price,
          features: feats || clean(txt.replace(price, ""), 140),
        });
      }
      if (tiers.length >= 6) break;
    }

    return {
      ok: true,
      data: {
        url: location.href,
        title: clean(document.title, 100),
        tierCount: tiers.length,
        tiers,
        summary: `Found ${tiers.length} pricing tier(s) on "${clean(document.title, 50)}"`,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 5. Webmail Triage Helper (Summarize & Draft-Only — NEVER clicks Send/Delete!)
  // -------------------------------------------------------------------------
  function webmailTriage(params = {}) {
    const mode = String(params.mode || "summarize").toLowerCase();

    // Hard in-DOM guard: never click Send or Delete autonomously
    if (params.send === true || params.delete === true || mode === "send" || mode === "delete") {
      return {
        ok: false,
        blocked: true,
        error: "Safety invariant: browser_webmail_triage never clicks Send or Delete autonomously (requires Layer 3B HITL approval).",
      };
    }

    if (mode === "draft_reply") {
      const draftText = String(params.draftText || params.body || "").trim();
      if (!draftText) return { ok: false, error: "draftText is required when mode is 'draft_reply'." };
      const composeSelectors = [
        params.selector,
        '[aria-label*="Message Body" i][contenteditable="true"]',
        '[role="textbox"][aria-label*="reply" i]',
        '[role="textbox"][contenteditable="true"]',
        'textarea[name*="reply" i]',
        'textarea[aria-label*="reply" i]',
        "textarea",
      ].filter(Boolean);
      let box = null;
      for (const sel of composeSelectors) {
        try {
          const el = document.querySelector(sel);
          if (el) { box = el; break; }
        } catch { /* ignore */ }
      }
      if (!box) return { ok: false, error: "No visible webmail compose/reply box found on this tab." };

      setReactSafeTextValue(box, draftText);
      return {
        ok: true,
        data: {
          connector: "webmail",
          mode: "draft_reply",
          drafted: true,
          sent: false,
          deleted: false,
          charCount: draftText.length,
          preview: draftText.slice(0, 180),
          summary: `Pre-filled webmail reply draft (${draftText.length} chars) — NOT sent (human review required)`,
        },
      };
    }

    // Default: read-only thread summarize (participants, deadlines, action items)
    const subject = clean(
      document.querySelector("h2.hP, [data-harley-mail-subject], [role='main'] h1, [role='main'] h2")?.innerText ||
        document.title,
      160
    );
    const participants = Array.from(
      new Set(
        Array.from(document.querySelectorAll(".gD, [email], [data-harley-mail-from]"))
          .map((el) => clean(el.getAttribute("email") || el.getAttribute("name") || el.innerText, 80))
          .filter(Boolean)
      )
    ).slice(0, 12);

    const msgNodes = document.querySelectorAll(".a3s, [data-harley-mail-body], [role='listitem'] .message-body, article");
    const messages = Array.from(msgNodes)
      .slice(0, 15)
      .map((el) => clean(el.innerText || el.textContent, 600))
      .filter(Boolean);

    const fullText = messages.join("\n") || clean(document.body?.innerText || "", 4000);
    const deadlines = Array.from(new Set((fullText.match(DEADLINE_RX) || []).map((d) => clean(d, 80)))).slice(0, 8);
    const actionItems = fullText
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => clean(s, 180))
      .filter((s) => s.length >= 12 && ACTION_RX.test(s))
      .slice(0, 8);

    return {
      ok: true,
      data: {
        connector: "webmail",
        mode: "summarize",
        url: location.href,
        subject,
        participants,
        messageCount: messages.length,
        deadlines,
        actionItems,
        summary: `Triaged thread "${subject}" (${participants.length} participant(s), ${deadlines.length} deadline(s), ${actionItems.length} action item(s))`,
      },
    };
  }

  root.siteConnectors = {
    githubExtractPrContext,
    githubDraftReview,
    docsExtractOutline,
    extractPricingSnapshot,
    webmailTriage,
  };
})();
