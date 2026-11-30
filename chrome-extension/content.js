/**
 * Harley Extension Bridge — Scoped Content Script
 *
 * Injected dynamically ONLY into user-authorized tabs via chrome.scripting.
 * Responsibilities:
 *  1. Build OpenClaw-style compact Accessibility (a11y) Tree Snapshots with
 *     deterministic [ref=eN] handles, hidden-node stripping, and zero-width /
 *     bidirectional Unicode sanitization against indirect DOM prompt injection.
 *  2. Execute scoped DOM actions (click, type, scroll, extract_text,
 *     extract_links, page_metadata) by [ref=eN] handle or CSS selector.
 *  3. Render an isolated Shadow DOM Charcoal & Molten Amber floating activity
 *     pill ("HARLEY ACTIVE · <action>") with a glowing amber pulse and a
 *     one-click "Pause" button, smoothly fading out when idle.
 */

(() => {
  if (window.__HARLEY_CONTENT_BRIDGE_V1__) {
    return;
  }
  window.__HARLEY_CONTENT_BRIDGE_V1__ = true;

  const PILL_HOST_ID = "harley-activity-pill-host";

  // Maps ref handles ("e1", "e2", ...) from the latest a11y snapshot to live DOM Elements
  const refToElement = new Map();

  // Zero-width, invisible formatting, BiDi override, and Unicode tag chars used in DOM prompt injection
  const INVISIBLE_CHAR_REGEX =
    /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u061C\u180E]|\uDB40[\uDC00-\uDC7F]/g;

  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "IFRAME",
    "SVG",
    "CANVAS",
    "HEAD",
    "META",
    "LINK",
    "TITLE",
  ]);

  const INTERACTIVE_TAGS = new Set([
    "A",
    "BUTTON",
    "INPUT",
    "TEXTAREA",
    "SELECT",
    "OPTION",
    "SUMMARY",
    "DETAILS",
  ]);

  const INTERACTIVE_ROLES = new Set([
    "button",
    "link",
    "textbox",
    "searchbox",
    "combobox",
    "listbox",
    "option",
    "checkbox",
    "radio",
    "switch",
    "tab",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "slider",
    "spinbutton",
    "treeitem",
  ]);

  const LANDMARK_ROLES = new Set([
    "main",
    "navigation",
    "banner",
    "contentinfo",
    "complementary",
    "search",
    "form",
    "region",
    "dialog",
    "alertdialog",
    "article",
  ]);

  const SENSITIVE_AUTOCOMPLETE_TOKENS = new Set([
    "current-password",
    "new-password",
    "one-time-code",
    "cc-number",
    "cc-csc",
    "cc-exp",
    "cc-exp-month",
    "cc-exp-year",
  ]);

  // -------------------------------------------------------------------------
  // Text & Visibility Sanitization (Prompt-Injection Hardening)
  // -------------------------------------------------------------------------

  function sanitizeText(raw, maxLen = 160, stats = null) {
    if (!raw || typeof raw !== "string") return "";
    let stripped = 0;
    const cleaned = raw
      .replace(INVISIBLE_CHAR_REGEX, () => {
        stripped += 1;
        return "";
      })
      .replace(/\s+/g, " ")
      .trim();

    if (stats && stripped > 0) {
      stats.strippedZeroWidthCount += stripped;
    }
    if (cleaned.length > maxLen) {
      return `${cleaned.slice(0, Math.max(0, maxLen - 1))}…`;
    }
    return cleaned;
  }

  function isElementVisiblyHidden(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
    if (el.id === PILL_HOST_ID) return true;
    if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;

    const style = window.getComputedStyle(el);
    if (!style) return false;
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      parseFloat(style.opacity) === 0
    ) {
      return true;
    }

    // Detect microscopic / 1px clipped prompt-injection traps
    const fontSize = parseFloat(style.fontSize);
    if (!Number.isNaN(fontSize) && fontSize <= 0.5) return true;

    const rect = el.getBoundingClientRect();
    const isClippedTiny =
      rect.width <= 1 &&
      rect.height <= 1 &&
      (style.overflow === "hidden" || style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)");
    if (isClippedTiny) return true;

    // Off-screen negative positioning traps (e.g. left: -9999px)
    if (rect.right < -2000 || rect.bottom < -2000) return true;

    return false;
  }

  function isSensitiveField(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName;
    if (tag === "INPUT") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "password") return true;
    }
    const autocomplete = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
    for (const token of autocomplete) {
      if (SENSITIVE_AUTOCOMPLETE_TOKENS.has(token)) return true;
    }
    const nameOrId = `${el.getAttribute("name") || ""} ${el.id || ""}`.toLowerCase();
    if (/\b(password|passwd|passcode|cvv|cvc|ssn|pin_code|secret_key|api_key)\b/.test(nameOrId)) {
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Compact Accessibility (A11y) Tree Snapshot Engine
  // -------------------------------------------------------------------------

  function computeImplicitRole(el) {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit.trim().toLowerCase().split(/\s+/)[0];

    const tag = el.tagName;
    switch (tag) {
      case "A":
        return el.hasAttribute("href") ? "link" : null;
      case "BUTTON":
      case "SUMMARY":
        return "button";
      case "INPUT": {
        const type = (el.getAttribute("type") || "text").toLowerCase();
        if (type === "hidden") return null;
        if (type === "button" || type === "submit" || type === "reset") return "button";
        if (type === "checkbox") return "checkbox";
        if (type === "radio") return "radio";
        if (type === "search") return "searchbox";
        if (type === "range") return "slider";
        if (type === "number") return "spinbutton";
        return "textbox";
      }
      case "TEXTAREA":
        return "textbox";
      case "SELECT":
        return "combobox";
      case "H1":
      case "H2":
      case "H3":
      case "H4":
      case "H5":
      case "H6":
        return "heading";
      case "NAV":
        return "navigation";
      case "MAIN":
        return "main";
      case "HEADER":
        return "banner";
      case "FOOTER":
        return "contentinfo";
      case "ASIDE":
        return "complementary";
      case "ARTICLE":
        return "article";
      case "FORM":
        return "form";
      case "DIALOG":
        return "dialog";
      case "IMG":
        return "img";
      case "UL":
      case "OL":
        return "list";
      case "LI":
        return "listitem";
      case "TABLE":
        return "table";
      case "TR":
        return "row";
      case "TH":
        return "columnheader";
      case "TD":
        return "cell";
      case "P":
      case "BLOCKQUOTE":
        return "paragraph";
      default:
        return null;
    }
  }

  function isInteractiveElement(el, role) {
    if (INTERACTIVE_ROLES.has(role)) return true;
    if (INTERACTIVE_TAGS.has(el.tagName)) return true;
    if (el.isContentEditable) return true;
    const tabIndex = el.getAttribute("tabindex");
    if (tabIndex !== null && Number(tabIndex) >= 0) return true;
    if (typeof el.onclick === "function" || el.hasAttribute("onclick")) return true;
    return false;
  }

  function computeAccessibleName(el, maxLen, stats) {
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) return sanitizeText(ariaLabel, maxLen, stats);

    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || "")
        .filter(Boolean)
        .join(" ");
      if (parts.trim()) return sanitizeText(parts, maxLen, stats);
    }

    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label && !isElementVisiblyHidden(label)) {
        const text = sanitizeText(label.textContent || "", maxLen, stats);
        if (text) return text;
      }
    }

    const parentLabel = el.closest("label");
    if (parentLabel && parentLabel !== el && !isElementVisiblyHidden(parentLabel)) {
      const cloneText = sanitizeText(parentLabel.textContent || "", maxLen, stats);
      if (cloneText) return cloneText;
    }

    if (el.tagName === "IMG") {
      return sanitizeText(el.getAttribute("alt") || "", maxLen, stats);
    }

    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "submit" || type === "button" || type === "reset") {
        return sanitizeText(el.value || el.getAttribute("title") || "", maxLen, stats);
      }
      return sanitizeText(
        el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "",
        maxLen,
        stats
      );
    }

    const title = el.getAttribute("title");
    const directText = getDirectVisibleText(el, maxLen, stats);
    if (directText) return directText;

    // For buttons/links/headings, allow innerText fallback
    if (
      el.tagName === "BUTTON" ||
      el.tagName === "A" ||
      /^H[1-6]$/.test(el.tagName) ||
      el.tagName === "P" ||
      el.tagName === "LI" ||
      el.tagName === "TH" ||
      el.tagName === "TD"
    ) {
      const inner = sanitizeText(el.innerText || el.textContent || "", maxLen, stats);
      if (inner) return inner;
    }

    return sanitizeText(title || "", maxLen, stats);
  }

  function getDirectVisibleText(el, maxLen, stats) {
    let text = "";
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += ` ${child.nodeValue || ""}`;
      }
    }
    return sanitizeText(text, maxLen, stats);
  }

  function buildA11ySnapshot(params = {}) {
    const maxNodes = Math.min(600, Math.max(20, Number(params.maxNodes) || 250));
    const maxTextLength = Math.min(500, Math.max(40, Number(params.maxTextLength) || 160));
    const interactiveOnly = Boolean(params.interactiveOnly);

    refToElement.clear();
    let refCounter = 0;
    const nodes = [];
    const lines = [];
    const stats = {
      strippedZeroWidthCount: 0,
      skippedHiddenNodes: 0,
      truncated: false,
    };

    const pageTitle = sanitizeText(document.title || "Untitled", 140, stats);
    const pageUrl = window.location.href;
    lines.push(`[page] "${pageTitle}" (${pageUrl})`);

    function walk(el, depth) {
      if (nodes.length >= maxNodes) {
        stats.truncated = true;
        return;
      }
      if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
      if (SKIP_TAGS.has(el.tagName) || el.id === PILL_HOST_ID) return;

      if (isElementVisiblyHidden(el)) {
        stats.skippedHiddenNodes += 1;
        return;
      }

      const role = computeImplicitRole(el);
      const interactive = isInteractiveElement(el, role);
      const isHeading = role === "heading";
      const isLandmark = LANDMARK_ROLES.has(role);

      let emitted = false;

      if (interactive || (!interactiveOnly && (isHeading || isLandmark || role === "paragraph" || role === "img" || role === "listitem" || role === "cell" || role === "columnheader"))) {
        const name = computeAccessibleName(el, maxTextLength, stats);
        const shouldEmit =
          interactive ||
          isLandmark ||
          (isHeading && Boolean(name)) ||
          (role === "paragraph" && name.length >= 4) ||
          (role === "img" && Boolean(name)) ||
          ((role === "listitem" || role === "cell" || role === "columnheader") && Boolean(name));

        if (shouldEmit) {
          emitted = true;
          const node = {
            role: role || el.tagName.toLowerCase(),
            depth,
            interactive,
          };

          if (interactive) {
            refCounter += 1;
            const refId = `e${refCounter}`;
            refToElement.set(refId, el);
            node.ref = refId;
          }

          if (name) node.name = name;

          if (isHeading && /^H([1-6])$/.test(el.tagName)) {
            node.level = Number(el.tagName[1]);
          }

          // States & safe value inspection (never leak password field values!)
          const states = [];
          if (el.disabled || el.getAttribute("aria-disabled") === "true") states.push("disabled");
          if (el.checked || el.getAttribute("aria-checked") === "true") states.push("checked");
          if (el.getAttribute("aria-selected") === "true") states.push("selected");
          if (el.getAttribute("aria-expanded") === "true") states.push("expanded");
          if (el.getAttribute("aria-pressed") === "true") states.push("pressed");
          if (el.required || el.getAttribute("aria-required") === "true") states.push("required");
          if (el.readOnly) states.push("readonly");
          if (document.activeElement === el) states.push("focused");
          if (states.length > 0) node.states = states;

          if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
            const sensitive = isSensitiveField(el);
            if (sensitive) {
              node.sensitive = true;
              node.value = "[REDACTED_SENSITIVE_FIELD]";
            } else if (el.tagName === "SELECT") {
              const opt = el.options[el.selectedIndex];
              if (opt) node.value = sanitizeText(opt.text, 80, stats);
            } else if (el.value) {
              node.value = sanitizeText(String(el.value), 80, stats);
            }
          }

          if (el.tagName === "A" && el.href) {
            const href = el.href;
            if (href.startsWith("http://") || href.startsWith("https://")) {
              node.href = href.length > 140 ? `${href.slice(0, 139)}…` : href;
            }
          }

          nodes.push(node);

          // Format OpenClaw-style compact tree line
          const indent = "  ".repeat(Math.min(depth + 1, 8));
          const metaParts = [node.role];
          if (node.ref) metaParts.push(`ref=${node.ref}`);
          if (node.level) metaParts.push(`level=${node.level}`);
          if (node.states) metaParts.push(...node.states);
          if (node.sensitive) metaParts.push("sensitive");

          let line = `${indent}[${metaParts.join(" ")}]`;
          if (node.name) line += ` "${node.name}"`;
          if (node.value) line += ` value="${node.value}"`;
          if (node.href) line += ` -> ${node.href}`;
          lines.push(line);

          // Avoid duplicating inner text children of leaf interactive controls or headings/paragraphs
          if (
            el.tagName === "BUTTON" ||
            el.tagName === "A" ||
            el.tagName === "P" ||
            /^H[1-6]$/.test(el.tagName)
          ) {
            return;
          }
        }
      }

      const nextDepth = emitted ? depth + 1 : depth;
      for (const child of el.children) {
        if (nodes.length >= maxNodes) {
          stats.truncated = true;
          break;
        }
        walk(child, nextDepth);
      }
    }

    if (document.body) {
      walk(document.body, 0);
    }

    return {
      url: pageUrl,
      title: pageTitle,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
      },
      nodeCount: nodes.length,
      interactiveCount: refCounter,
      sanitizationStats: stats,
      compactTree: lines.join("\n"),
      nodes,
      summary: `Captured ${nodes.length} a11y nodes (${refCounter} interactive refs)`,
    };
  }

  // -------------------------------------------------------------------------
  // Element Resolution & Highlighting
  // -------------------------------------------------------------------------

  function resolveElement({ ref, selector }) {
    if (ref && typeof ref === "string") {
      const normalized = ref.trim().replace(/^\[?ref=/i, "").replace(/\]$/, "");
      const el = refToElement.get(normalized);
      if (el && document.contains(el)) {
        return { ok: true, element: el, via: `ref=${normalized}` };
      }
      return {
        ok: false,
        error: `Ref '${normalized}' not found or detached from DOM. Run browser_a11y_snapshot to refresh handles.`,
      };
    }

    if (selector && typeof selector === "string") {
      try {
        const el = document.querySelector(selector);
        if (!el || el.id === PILL_HOST_ID) {
          return { ok: false, error: `No element matched CSS selector: ${selector}` };
        }
        return { ok: true, element: el, via: selector };
      } catch (err) {
        return { ok: false, error: `Invalid CSS selector '${selector}': ${err.message}` };
      }
    }

    return { ok: false, error: "Provide either 'ref' (from browser_a11y_snapshot) or 'selector'." };
  }

  function flashAmberTargetRing(el) {
    try {
      const prevOutline = el.style.outline;
      const prevOffset = el.style.outlineOffset;
      const prevTransition = el.style.transition;
      el.style.transition = "outline-color 240ms ease";
      el.style.outline = "2px solid #F59E0B";
      el.style.outlineOffset = "2px";
      setTimeout(() => {
        el.style.outline = prevOutline;
        el.style.outlineOffset = prevOffset;
        el.style.transition = prevTransition;
      }, 650);
    } catch {
      // Non-fatal visual flourish
    }
  }

  // -------------------------------------------------------------------------
  // Scoped DOM Actions
  // -------------------------------------------------------------------------

  function performClick(params) {
    const resolved = resolveElement(params);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const el = resolved.element;

    if (isElementVisiblyHidden(el)) {
      return { ok: false, error: `Target element (${resolved.via}) is hidden and cannot be clicked.` };
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") {
      return { ok: false, error: `Target element (${resolved.via}) is disabled.` };
    }

    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    flashAmberTargetRing(el);

    const rect = el.getBoundingClientRect();
    const clientX = Math.round(rect.left + rect.width / 2);
    const clientY = Math.round(rect.top + rect.height / 2);

    const mouseInit = { bubbles: true, cancelable: true, view: window, clientX, clientY };
    el.dispatchEvent(new PointerEvent("pointerdown", mouseInit));
    el.dispatchEvent(new MouseEvent("mousedown", mouseInit));
    el.focus?.({ preventScroll: true });
    el.dispatchEvent(new PointerEvent("pointerup", mouseInit));
    el.dispatchEvent(new MouseEvent("mouseup", mouseInit));
    el.click();

    const label = sanitizeText(el.innerText || el.getAttribute("aria-label") || el.tagName, 80);
    return {
      ok: true,
      data: {
        clicked: true,
        target: resolved.via,
        tag: el.tagName.toLowerCase(),
        label,
        summary: `Clicked ${resolved.via} (${label || el.tagName.toLowerCase()})`,
      },
    };
  }

  function performType(params) {
    const resolved = resolveElement(params);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const el = resolved.element;

    if (isElementVisiblyHidden(el)) {
      return { ok: false, error: `Target element (${resolved.via}) is hidden.` };
    }
    if (el.disabled || el.readOnly) {
      return { ok: false, error: `Target element (${resolved.via}) is disabled or read-only.` };
    }
    if (isSensitiveField(el)) {
      return {
        ok: false,
        code: -32001,
        error:
          "FIREWALL_SENSITIVE_FIELD: Refusing to type into a password, OTP, or payment card field.",
      };
    }

    const text = typeof params.text === "string" ? params.text : "";
    const clearFirst = Boolean(params.clearFirst);
    const submit = Boolean(params.submit);

    el.scrollIntoView({ behavior: "smooth", block: "center" });
    flashAmberTargetRing(el);
    el.focus();

    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const proto =
        el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      const nextVal = clearFirst ? text : `${el.value || ""}${text}`;
      if (descriptor && typeof descriptor.set === "function") {
        descriptor.set.call(el, nextVal);
      } else {
        el.value = nextVal;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (el.isContentEditable) {
      if (clearFirst) {
        el.textContent = text;
      } else {
        el.textContent = `${el.textContent || ""}${text}`;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      return {
        ok: false,
        error: `Target element (${resolved.via}) is not an editable input, textarea, or contenteditable.`,
      };
    }

    if (submit) {
      el.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true })
      );
      el.dispatchEvent(
        new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true })
      );
      if (el.form && typeof el.form.requestSubmit === "function") {
        el.form.requestSubmit();
      }
    }

    return {
      ok: true,
      data: {
        typed: true,
        target: resolved.via,
        characters: text.length,
        submitted: submit,
        summary: `Typed ${text.length} chars into ${resolved.via}`,
      },
    };
  }

  function performScroll(params = {}) {
    if (params.ref || params.selector) {
      const resolved = resolveElement(params);
      if (!resolved.ok) return { ok: false, error: resolved.error };
      resolved.element.scrollIntoView({ behavior: "smooth", block: "center" });
      flashAmberTargetRing(resolved.element);
      return {
        ok: true,
        data: {
          scrolled: true,
          target: resolved.via,
          scrollX: Math.round(window.scrollX),
          scrollY: Math.round(window.scrollY),
          summary: `Scrolled ${resolved.via} into view`,
        },
      };
    }

    if (params.toTop || params.direction === "top") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (params.toBottom || params.direction === "bottom") {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
    } else {
      const amount = Math.min(5000, Math.max(50, Number(params.amount) || 500));
      const direction = params.direction || "down";
      const dx = direction === "right" ? amount : direction === "left" ? -amount : 0;
      const dy = direction === "down" ? amount : direction === "up" ? -amount : 0;
      window.scrollBy({ left: dx, top: dy, behavior: "smooth" });
    }

    return {
      ok: true,
      data: {
        scrolled: true,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
        scrollHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight,
        summary: `Scrolled ${params.toTop ? "to top" : params.toBottom ? "to bottom" : params.direction || "down"}`,
      },
    };
  }

  function performExtractText(params = {}) {
    const maxLength = Math.min(30000, Math.max(200, Number(params.maxLength) || 12000));
    let root = null;

    if (params.ref || params.selector) {
      const resolved = resolveElement(params);
      if (!resolved.ok) return { ok: false, error: resolved.error };
      root = resolved.element;
    } else {
      root =
        document.querySelector("main") ||
        document.querySelector("article") ||
        document.querySelector('[role="main"]') ||
        document.body;
    }

    if (!root) return { ok: false, error: "No extractable DOM container found." };

    const stats = { strippedZeroWidthCount: 0, skippedHiddenNodes: 0 };
    const chunks = [];
    let totalLen = 0;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || SKIP_TAGS.has(parent.tagName) || parent.closest(`#${PILL_HOST_ID}`)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (isElementVisiblyHidden(parent)) {
          stats.skippedHiddenNodes += 1;
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let current;
    while ((current = walker.nextNode())) {
      const piece = sanitizeText(current.nodeValue || "", 1000, stats);
      if (!piece) continue;
      if (totalLen + piece.length + 1 > maxLength) {
        const remaining = maxLength - totalLen;
        if (remaining > 10) chunks.push(`${piece.slice(0, remaining - 1)}…`);
        break;
      }
      chunks.push(piece);
      totalLen += piece.length + 1;
    }

    const text = chunks.join("\n");
    return {
      ok: true,
      data: {
        url: window.location.href,
        title: sanitizeText(document.title || "", 160, stats),
        length: text.length,
        truncated: totalLen >= maxLength,
        sanitizationStats: stats,
        text,
        summary: `Extracted ${text.length} chars of sanitized text`,
      },
    };
  }

  function performExtractLinks(params = {}) {
    const maxLinks = Math.min(300, Math.max(5, Number(params.maxLinks) || 100));
    const sameOriginOnly = Boolean(params.sameOriginOnly);
    const root = params.selector ? document.querySelector(params.selector) : document.body;
    if (!root) return { ok: false, error: "Target container not found." };

    const seen = new Set();
    const links = [];
    const stats = { strippedZeroWidthCount: 0 };
    const anchors = root.querySelectorAll("a[href]");

    for (const a of anchors) {
      if (links.length >= maxLinks) break;
      if (a.closest(`#${PILL_HOST_ID}`) || isElementVisiblyHidden(a)) continue;

      let parsed;
      try {
        parsed = new URL(a.href, window.location.href);
      } catch {
        continue;
      }

      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      const sameOrigin = parsed.origin === window.location.origin;
      if (sameOriginOnly && !sameOrigin) continue;

      const href = parsed.toString();
      if (seen.has(href)) continue;
      seen.add(href);

      const text = sanitizeText(
        a.innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "",
        120,
        stats
      );
      links.push({
        text: text || parsed.hostname + parsed.pathname,
        href,
        sameOrigin,
      });
    }

    return {
      ok: true,
      data: {
        url: window.location.href,
        count: links.length,
        links,
        sanitizationStats: stats,
        summary: `Clipped ${links.length} visible links`,
      },
    };
  }

  function performPageMetadata() {
    const stats = { strippedZeroWidthCount: 0 };
    const getMeta = (sel) => {
      const el = document.querySelector(sel);
      return el ? sanitizeText(el.getAttribute("content") || "", 320, stats) : "";
    };

    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
      .filter((h) => !h.closest(`#${PILL_HOST_ID}`) && !isElementVisiblyHidden(h))
      .slice(0, 25)
      .map((h) => ({
        level: Number(h.tagName[1]),
        text: sanitizeText(h.innerText || h.textContent || "", 120, stats),
      }))
      .filter((h) => h.text);

    const bodyText = sanitizeText(document.body?.innerText || "", 50000, stats);
    const wordCount = bodyText ? bodyText.split(/\s+/).filter(Boolean).length : 0;

    return {
      ok: true,
      data: {
        url: window.location.href,
        origin: window.location.origin,
        title: sanitizeText(document.title || "", 180, stats),
        lang: document.documentElement.lang || "",
        canonical: canonicalEl?.href || "",
        description:
          getMeta('meta[name="description"]') || getMeta('meta[property="og:description"]'),
        author: getMeta('meta[name="author"]') || getMeta('meta[property="article:author"]'),
        publishedTime:
          getMeta('meta[property="article:published_time"]') || getMeta('meta[name="date"]'),
        ogTitle: getMeta('meta[property="og:title"]'),
        ogSiteName: getMeta('meta[property="og:site_name"]'),
        ogImage: getMeta('meta[property="og:image"]'),
        headings,
        wordCount,
        sanitizationStats: stats,
        summary: `Clipped metadata (${headings.length} headings, ~${wordCount} words)`,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Charcoal & Molten Amber Floating Activity Indicator Pill (Shadow DOM)
  // -------------------------------------------------------------------------

  let pillHideTimer = null;
  let pillRefs = null;

  function ensureActivityPill() {
    if (pillRefs && document.contains(pillRefs.host)) {
      return pillRefs;
    }

    let host = document.getElementById(PILL_HOST_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = PILL_HOST_ID;
      host.setAttribute("aria-live", "polite");
      Object.assign(host.style, {
        position: "fixed",
        right: "18px",
        bottom: "18px",
        zIndex: "2147483647",
        pointerEvents: "none",
      });
      (document.documentElement || document.body).appendChild(host);
    }

    const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        @keyframes harleyPulse {
          0%, 100% { transform: scale(1); opacity: 0.95; box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.7); }
          50% { transform: scale(1.15); opacity: 1; box-shadow: 0 0 0 7px rgba(245, 158, 11, 0); }
        }
        .pill {
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px 8px 12px;
          border-radius: 999px;
          background: linear-gradient(135deg, rgba(18, 20, 25, 0.96), rgba(12, 13, 16, 0.97));
          border: 1px solid rgba(245, 158, 11, 0.55);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52), 0 0 22px rgba(245, 158, 11, 0.22);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          color: #F3F4F6;
          font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.02em;
          opacity: 0;
          transform: translateY(12px) scale(0.96);
          transition: opacity 280ms cubic-bezier(0.22, 1, 0.36, 1), transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
          user-select: none;
        }
        .pill.visible {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
        .beacon {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #FBBF24;
          animation: harleyPulse 1.6s ease-in-out infinite;
          flex-shrink: 0;
        }
        .claw-mark {
          width: 16px;
          height: 16px;
          flex-shrink: 0;
        }
        .label-wrap {
          display: flex;
          align-items: center;
          gap: 6px;
          white-space: nowrap;
        }
        .brand {
          color: #FBBF24;
          font-weight: 700;
          letter-spacing: 0.06em;
          font-size: 11px;
        }
        .sep {
          color: rgba(245, 158, 11, 0.55);
        }
        .action {
          color: #E5E7EB;
          font-weight: 500;
          max-width: 190px;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .pause-btn {
          appearance: none;
          border: 1px solid rgba(245, 158, 11, 0.45);
          background: rgba(245, 158, 11, 0.14);
          color: #FDE68A;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
          padding: 4px 10px;
          border-radius: 999px;
          cursor: pointer;
          transition: background 180ms ease, border-color 180ms ease, transform 120ms ease;
        }
        .pause-btn:hover {
          background: rgba(220, 38, 38, 0.85);
          border-color: #F87171;
          color: #FFFFFF;
        }
        .pause-btn:active {
          transform: scale(0.95);
        }
      </style>
      <div class="pill" id="pill">
        <span class="beacon"></span>
        <svg class="claw-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="6" fill="#1A1D24" stroke="#F59E0B" stroke-width="1.6"/>
          <rect x="6" y="7" width="4" height="3.2" rx="1.2" fill="#FBBF24"/>
          <rect x="14" y="7" width="4" height="3.2" rx="1.2" fill="#FBBF24"/>
          <polygon points="12,12.5 15,15.8 12,19 9,15.8" fill="#F59E0B"/>
        </svg>
        <span class="label-wrap">
          <span class="brand">HARLEY ACTIVE</span>
          <span class="sep">&middot;</span>
          <span class="action" id="actionText">Working</span>
        </span>
        <button class="pause-btn" id="pauseBtn" type="button" title="Immediately pause Harley automation">Pause</button>
      </div>
    `;

    const pillEl = shadow.getElementById("pill");
    const actionEl = shadow.getElementById("actionText");
    const pauseBtn = shadow.getElementById("pauseBtn");

    pauseBtn.addEventListener("click", () => {
      actionEl.textContent = "Pausing…";
      chrome.runtime.sendMessage({ type: "CONTENT_PAUSE_REQUEST" }).catch(() => {});
      hideActivityPill(true);
    });

    pillRefs = { host, pillEl, actionEl };
    return pillRefs;
  }

  function showActivityPill(actionLabel) {
    if (pillHideTimer) {
      clearTimeout(pillHideTimer);
      pillHideTimer = null;
    }
    const { pillEl, actionEl } = ensureActivityPill();
    actionEl.textContent = actionLabel || "Working";
    requestAnimationFrame(() => {
      pillEl.classList.add("visible");
    });
  }

  function hideActivityPill(immediate = false) {
    if (pillHideTimer) {
      clearTimeout(pillHideTimer);
      pillHideTimer = null;
    }
    if (!pillRefs) return;

    const doHide = () => {
      pillRefs?.pillEl?.classList.remove("visible");
    };

    if (immediate) {
      doHide();
    } else {
      pillHideTimer = setTimeout(doHide, 1800);
    }
  }

  // -------------------------------------------------------------------------
  // Runtime Message Listener from Background Service Worker
  // -------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") return;

    if (message.type === "HARLEY_PING") {
      sendResponse({ ok: true, version: "1.0.0" });
      return;
    }

    if (message.type === "HARLEY_ACTIVITY_START") {
      showActivityPill(message.action || "Executing");
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "HARLEY_ACTIVITY_END") {
      hideActivityPill(false);
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "HARLEY_ACTIVITY_FORCE_HIDE") {
      hideActivityPill(true);
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "HARLEY_TOOL_ACTION") {
      try {
        const { action, params } = message;
        let result;
        switch (action) {
          case "a11y_snapshot":
            result = { ok: true, data: buildA11ySnapshot(params) };
            break;
          case "click":
            result = performClick(params);
            break;
          case "type":
            result = performType(params);
            break;
          case "scroll":
            result = performScroll(params);
            break;
          case "extract_text":
            result = performExtractText(params);
            break;
          case "extract_links":
            result = performExtractLinks(params);
            break;
          case "page_metadata":
            result = performPageMetadata();
            break;
          default:
            result = { ok: false, error: `Unknown content tool action: ${String(action)}` };
        }
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    }
  });
})();
