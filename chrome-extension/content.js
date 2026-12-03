/**
 * AgentHarley v2.0 Extension Bridge — Scoped Content Script
 *
 * Injected dynamically ONLY into user-authorized tabs via chrome.scripting.
 * Responsibilities:
 *  1. Build OpenClaw-style compact Accessibility (a11y) Tree Snapshots with
 *     deterministic [ref=eN] handles, hidden-node stripping, and zero-width /
 *     bidirectional Unicode sanitization against indirect DOM prompt injection.
 *  2. Execute React/Vue/Angular SPA-safe scoped DOM actions (click, type,
 *     select_option, press_key, wait_for, scroll, extract_text, extract_links,
 *     extract_table, page_metadata) by [ref=eN] handle or CSS selector.
 *  3. Track non-sensitive session-filled form fields and detect state-mutating
 *     submit intent for Two-Tier HITL previews (never storing passwords/secrets).
 *  4. Render an isolated Shadow DOM Charcoal & Molten Amber floating activity
 *     pill ("HARLEY v2 · <action>") with a glowing amber pulse and a
 *     one-click "Pause" button, smoothly fading out when idle.
 */

(() => {
  if (window.__HARLEY_CONTENT_BRIDGE_V2__) {
    return;
  }
  window.__HARLEY_CONTENT_BRIDGE_V2__ = true;
  window.__HARLEY_CONTENT_BRIDGE_V1__ = true;

  const CONTENT_BRIDGE_VERSION = "2.0.0";
  const PILL_HOST_ID = "harley-activity-pill-host";

  // Maps ref handles ("e1", "e2", ...) from the latest a11y snapshot to live DOM Elements
  const refToElement = new Map();

  // Tracks non-sensitive form fields typed/selected during this tab session for
  // Two-Tier mutation previews. Passwords, OTPs, payment fields & secrets are NEVER stored.
  const recentFilledFields = new Map();
  const MAX_TRACKED_FILLED_FIELDS = 25;

  const MUTATION_INTENT_REGEX =
    /\b(submit|send|post|publish|confirm|pay|purchase|checkout|place\s+order|delete|remove|transfer|wire|authorize|approve)\b/i;

  const SECRET_VALUE_REGEX =
    /^(sk-[a-zA-Z0-9_-]{16,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)|\b(?:\d[ -]*?){13,19}\b/;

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
  // Two-Tier Mutation Detection & Non-Sensitive Form Field Tracking
  // -------------------------------------------------------------------------

  function getFieldDisplayLabel(el, fallback = "field") {
    const accessible = computeAccessibleName(el, 80, null);
    if (accessible) return accessible;
    const attr =
      el.getAttribute("name") ||
      el.getAttribute("placeholder") ||
      el.id ||
      fallback;
    return sanitizeText(String(attr || fallback), 80) || fallback;
  }

  function recordFilledField(el, rawValue, fallbackKey = "field") {
    if (!el || isSensitiveField(el)) return;
    const strVal = typeof rawValue === "string" ? rawValue : String(rawValue ?? "");
    if (!strVal.trim()) return;
    // Defense-in-depth: never store credential-like tokens or card numbers in preview history
    if (SECRET_VALUE_REGEX.test(strVal.trim())) return;

    const label = getFieldDisplayLabel(el, fallbackKey);
    const key =
      el.getAttribute("name") ||
      el.id ||
      label.toLowerCase() ||
      fallbackKey;

    const valuePreview = sanitizeText(strVal, 80);
    if (!valuePreview) return;

    // Refresh insertion order so most recently filled fields stay at the tail
    if (recentFilledFields.has(key)) {
      recentFilledFields.delete(key);
    }
    recentFilledFields.set(key, { label, valuePreview });

    while (recentFilledFields.size > MAX_TRACKED_FILLED_FIELDS) {
      const oldestKey = recentFilledFields.keys().next().value;
      recentFilledFields.delete(oldestKey);
    }
  }

  function getFilledFieldsSnapshot() {
    return Array.from(recentFilledFields.values()).map(({ label, valuePreview }) => ({
      label,
      valuePreview,
    }));
  }

  function detectStateMutatingTarget(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) {
      return { isStateMutating: false, buttonLabel: "" };
    }

    const trigger =
      el.closest('button, input[type="submit"], input[type="button"], [role="button"], a[href]') ||
      el;

    const tag = trigger.tagName;
    const inputType = (trigger.getAttribute("type") || "").toLowerCase();

    const rawLabel =
      trigger.getAttribute("aria-label") ||
      (tag === "INPUT" ? trigger.value : "") ||
      trigger.innerText ||
      trigger.textContent ||
      trigger.getAttribute("title") ||
      el.innerText ||
      el.getAttribute("aria-label") ||
      trigger.tagName;
    const buttonLabel = sanitizeText(String(rawLabel || ""), 80);

    const isExplicitSubmit =
      (tag === "BUTTON" && inputType === "submit") ||
      (tag === "INPUT" && inputType === "submit") ||
      (tag === "BUTTON" && !trigger.hasAttribute("type") && Boolean(trigger.closest("form")));

    const matchesIntentText = MUTATION_INTENT_REGEX.test(buttonLabel);
    const isStateMutating = Boolean(isExplicitSubmit || matchesIntentText);

    return { isStateMutating, buttonLabel };
  }

  function dispatchSpaInputEvents(el, { data = null, inputType = "insertText", blur = true } = {}) {
    let inputEvt;
    try {
      inputEvt = new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        composed: true,
        data,
        inputType,
      });
    } catch {
      inputEvt = new Event("input", { bubbles: true, cancelable: true });
    }
    el.dispatchEvent(inputEvt);
    el.dispatchEvent(new Event("change", { bubbles: true, cancelable: true }));
    if (blur) {
      el.dispatchEvent(new FocusEvent("blur", { bubbles: true, cancelable: false }));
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

    const mutationInfo = detectStateMutatingTarget(el);
    const filledFields = getFilledFieldsSnapshot();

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

    const label =
      mutationInfo.buttonLabel ||
      sanitizeText(el.innerText || el.getAttribute("aria-label") || el.tagName, 80);

    return {
      ok: true,
      data: {
        clicked: true,
        target: resolved.via,
        tag: el.tagName.toLowerCase(),
        label,
        buttonLabel: label,
        isStateMutating: mutationInfo.isStateMutating,
        filledFields,
        summary: `Clicked ${resolved.via} (${label || el.tagName.toLowerCase()})${mutationInfo.isStateMutating ? " [state-mutating]" : ""}`,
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

    let finalValue = text;

    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const proto =
        el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      const prevVal = el.value || "";
      finalValue = clearFirst ? text : `${prevVal}${text}`;

      if (descriptor && typeof descriptor.set === "function") {
        descriptor.set.call(el, finalValue);
      } else {
        el.value = finalValue;
      }

      // Notify React 16+ internal value tracker so controlled inputs always fire onChange
      const tracker = el._valueTracker;
      if (tracker && typeof tracker.setValue === "function") {
        tracker.setValue(prevVal);
      }

      dispatchSpaInputEvents(el, {
        data: text,
        inputType: clearFirst ? "insertReplacementText" : "insertText",
        blur: !submit,
      });
    } else if (el.isContentEditable) {
      finalValue = clearFirst ? text : `${el.textContent || ""}${text}`;
      el.textContent = finalValue;
      dispatchSpaInputEvents(el, {
        data: text,
        inputType: clearFirst ? "insertReplacementText" : "insertText",
        blur: !submit,
      });
    } else {
      return {
        ok: false,
        error: `Target element (${resolved.via}) is not an editable input, textarea, or contenteditable.`,
      };
    }

    // Track non-sensitive form field value for Two-Tier mutation previews
    recordFilledField(el, finalValue, resolved.via);

    if (submit) {
      const enterInit = {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      };
      el.dispatchEvent(new KeyboardEvent("keydown", enterInit));
      el.dispatchEvent(new KeyboardEvent("keypress", enterInit));
      el.dispatchEvent(new KeyboardEvent("keyup", enterInit));
      if (el.form && typeof el.form.requestSubmit === "function") {
        el.form.requestSubmit();
      }
      el.dispatchEvent(new FocusEvent("blur", { bubbles: true, cancelable: false }));
    }

    const fieldLabel = getFieldDisplayLabel(el, resolved.via);
    return {
      ok: true,
      data: {
        typed: true,
        target: resolved.via,
        label: fieldLabel,
        characters: text.length,
        submitted: submit,
        isStateMutating: submit,
        filledFields: getFilledFieldsSnapshot(),
        summary: `Typed ${text.length} chars into ${fieldLabel || resolved.via}`,
      },
    };
  }

  function findAriaOptionElement(trigger, wantedValue, wantedLabel) {
    const normValue = wantedValue ? wantedValue.trim().toLowerCase() : "";
    const normLabel = wantedLabel ? wantedLabel.trim().toLowerCase() : "";

    const containers = [];
    const controlsId = trigger.getAttribute("aria-controls") || trigger.getAttribute("aria-owns");
    if (controlsId) {
      for (const id of controlsId.split(/\s+/)) {
        const node = document.getElementById(id);
        if (node) containers.push(node);
      }
    }
    const ownRole = (trigger.getAttribute("role") || "").toLowerCase();
    if (ownRole === "listbox") {
      containers.push(trigger);
    }
    if (containers.length === 0) {
      document.querySelectorAll('[role="listbox"], [role="menu"]').forEach((node) => {
        if (!isElementVisiblyHidden(node) && !node.closest(`#${PILL_HOST_ID}`)) {
          containers.push(node);
        }
      });
    }

    const candidates = [];
    for (const container of containers) {
      const opts = container.querySelectorAll('[role="option"], [role="menuitem"], li, option');
      for (const opt of opts) {
        if (!isElementVisiblyHidden(opt) && !opt.closest(`#${PILL_HOST_ID}`)) {
          candidates.push(opt);
        }
      }
    }

    const matchCandidate = (exact) => {
      for (const opt of candidates) {
        const optText = sanitizeText(opt.innerText || opt.textContent || opt.getAttribute("aria-label") || "", 120).toLowerCase();
        const optVal = (opt.getAttribute("data-value") || opt.getAttribute("value") || "").trim().toLowerCase();
        if (exact) {
          if (normValue && (optVal === normValue || optText === normValue)) return opt;
          if (normLabel && optText === normLabel) return opt;
        } else {
          if (normValue && (optVal.includes(normValue) || optText.includes(normValue))) return opt;
          if (normLabel && optText.includes(normLabel)) return opt;
        }
      }
      return null;
    };

    return matchCandidate(true) || matchCandidate(false);
  }

  async function performSelectOption(params = {}) {
    const resolved = resolveElement(params);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const el = resolved.element;

    if (isElementVisiblyHidden(el)) {
      return { ok: false, error: `Target element (${resolved.via}) is hidden.` };
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") {
      return { ok: false, error: `Target element (${resolved.via}) is disabled.` };
    }
    if (isSensitiveField(el)) {
      return {
        ok: false,
        code: -32001,
        error: "FIREWALL_SENSITIVE_FIELD: Refusing to modify a sensitive field.",
      };
    }

    const wantedValue =
      typeof params.value === "string" || typeof params.value === "number"
        ? String(params.value)
        : "";
    const wantedLabel =
      typeof params.label === "string"
        ? params.label
        : typeof params.option === "string"
          ? params.option
          : typeof params.text === "string"
            ? params.text
            : "";

    if (!wantedValue && !wantedLabel) {
      return { ok: false, error: "Provide 'value' or 'label' to select an option." };
    }

    el.scrollIntoView({ behavior: "smooth", block: "center" });
    flashAmberTargetRing(el);
    el.focus();

    // Native <select> element (React/Vue/Angular-safe prototype value setter)
    if (el.tagName === "SELECT") {
      const options = Array.from(el.options);
      const normValue = wantedValue.trim().toLowerCase();
      const normLabel = wantedLabel.trim().toLowerCase();

      let matched = null;
      if (wantedValue) {
        matched =
          options.find((o) => o.value === wantedValue) ||
          options.find((o) => o.value.trim().toLowerCase() === normValue);
      }
      if (!matched && wantedLabel) {
        matched =
          options.find((o) => sanitizeText(o.label || o.text || "", 120).toLowerCase() === normLabel) ||
          options.find((o) => sanitizeText(o.label || o.text || "", 120).toLowerCase().includes(normLabel));
      }
      if (!matched && wantedValue) {
        matched = options.find((o) =>
          sanitizeText(o.label || o.text || "", 120).toLowerCase().includes(normValue)
        );
      }

      if (!matched) {
        const available = options
          .slice(0, 12)
          .map((o) => `${o.value} (${sanitizeText(o.text, 40)})`)
          .join(", ");
        return {
          ok: false,
          error: `No matching <option> found for value="${wantedValue}" label="${wantedLabel}". Available: ${available}`,
        };
      }
      if (matched.disabled) {
        return { ok: false, error: `Matched option "${matched.text}" is disabled.` };
      }

      const prevVal = el.value;
      const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
      if (descriptor && typeof descriptor.set === "function") {
        descriptor.set.call(el, matched.value);
      } else {
        el.value = matched.value;
      }
      matched.selected = true;

      const tracker = el._valueTracker;
      if (tracker && typeof tracker.setValue === "function") {
        tracker.setValue(prevVal);
      }

      dispatchSpaInputEvents(el, {
        data: matched.value,
        inputType: "insertReplacementText",
        blur: true,
      });

      const selectedText = sanitizeText(matched.text || matched.label || matched.value, 80);
      recordFilledField(el, selectedText, resolved.via);

      return {
        ok: true,
        data: {
          selected: true,
          target: resolved.via,
          value: matched.value,
          label: selectedText,
          filledFields: getFilledFieldsSnapshot(),
          summary: `Selected "${selectedText}" in ${resolved.via}`,
        },
      };
    }

    // ARIA combobox / listbox / custom dropdown
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (role === "combobox" || role === "listbox" || el.getAttribute("aria-haspopup")) {
      let optEl = findAriaOptionElement(el, wantedValue, wantedLabel);
      if (!optEl && el.getAttribute("aria-expanded") !== "true") {
        el.click();
        // Wait briefly for SPA dropdown menu to render
        const deadline = Date.now() + 350;
        while (!optEl && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 50));
          optEl = findAriaOptionElement(el, wantedValue, wantedLabel);
        }
      }

      if (!optEl) {
        return {
          ok: false,
          error: `No ARIA option matched value="${wantedValue}" label="${wantedLabel}" for ${resolved.via}.`,
        };
      }

      flashAmberTargetRing(optEl);
      optEl.click();
      dispatchSpaInputEvents(el, {
        data: wantedValue || wantedLabel,
        inputType: "insertReplacementText",
        blur: false,
      });

      const selectedText = sanitizeText(
        optEl.innerText || optEl.textContent || optEl.getAttribute("aria-label") || wantedLabel || wantedValue,
        80
      );
      const selectedVal = optEl.getAttribute("data-value") || optEl.getAttribute("value") || selectedText;
      recordFilledField(el, selectedText, resolved.via);

      return {
        ok: true,
        data: {
          selected: true,
          via: "aria",
          target: resolved.via,
          value: selectedVal,
          label: selectedText,
          filledFields: getFilledFieldsSnapshot(),
          summary: `Selected ARIA option "${selectedText}" in ${resolved.via}`,
        },
      };
    }

    return {
      ok: false,
      error: `Target element (${resolved.via}) is not a <select> or ARIA combobox/listbox.`,
    };
  }

  const KEY_METADATA = {
    enter: { key: "Enter", code: "Enter", keyCode: 13, keypress: true },
    tab: { key: "Tab", code: "Tab", keyCode: 9, keypress: false },
    escape: { key: "Escape", code: "Escape", keyCode: 27, keypress: false },
    esc: { key: "Escape", code: "Escape", keyCode: 27, keypress: false },
    backspace: { key: "Backspace", code: "Backspace", keyCode: 8, keypress: false },
    delete: { key: "Delete", code: "Delete", keyCode: 46, keypress: false },
    space: { key: " ", code: "Space", keyCode: 32, keypress: true },
    " ": { key: " ", code: "Space", keyCode: 32, keypress: true },
    arrowup: { key: "ArrowUp", code: "ArrowUp", keyCode: 38, keypress: false },
    arrowdown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40, keypress: false },
    arrowleft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37, keypress: false },
    arrowright: { key: "ArrowRight", code: "ArrowRight", keyCode: 39, keypress: false },
    home: { key: "Home", code: "Home", keyCode: 36, keypress: false },
    end: { key: "End", code: "End", keyCode: 35, keypress: false },
    pageup: { key: "PageUp", code: "PageUp", keyCode: 33, keypress: false },
    pagedown: { key: "PageDown", code: "PageDown", keyCode: 34, keypress: false },
  };

  function parseKeyModifiers(rawModifiers) {
    const flags = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
    const names = [];
    if (Array.isArray(rawModifiers)) {
      for (const mod of rawModifiers) {
        const lower = String(mod || "").trim().toLowerCase();
        if (lower === "ctrl" || lower === "control") {
          flags.ctrlKey = true;
          names.push("Control");
        } else if (lower === "shift") {
          flags.shiftKey = true;
          names.push("Shift");
        } else if (lower === "alt" || lower === "option") {
          flags.altKey = true;
          names.push("Alt");
        } else if (lower === "meta" || lower === "cmd" || lower === "command") {
          flags.metaKey = true;
          names.push("Meta");
        }
      }
    } else if (rawModifiers && typeof rawModifiers === "object") {
      if (rawModifiers.ctrlKey || rawModifiers.ctrl) {
        flags.ctrlKey = true;
        names.push("Control");
      }
      if (rawModifiers.shiftKey || rawModifiers.shift) {
        flags.shiftKey = true;
        names.push("Shift");
      }
      if (rawModifiers.altKey || rawModifiers.alt) {
        flags.altKey = true;
        names.push("Alt");
      }
      if (rawModifiers.metaKey || rawModifiers.meta) {
        flags.metaKey = true;
        names.push("Meta");
      }
    }
    return { flags, names };
  }

  function performPressKey(params = {}) {
    const rawKey = typeof params.key === "string" ? params.key : "";
    if (!rawKey) {
      return { ok: false, error: "Missing required 'key' parameter for browser_press_key." };
    }

    let targetEl = null;
    let via = "activeElement";
    if (params.ref || params.selector) {
      const resolved = resolveElement(params);
      if (!resolved.ok) return { ok: false, error: resolved.error };
      targetEl = resolved.element;
      via = resolved.via;
      if (isElementVisiblyHidden(targetEl)) {
        return { ok: false, error: `Target element (${via}) is hidden.` };
      }
      if (targetEl.disabled || targetEl.getAttribute("aria-disabled") === "true") {
        return { ok: false, error: `Target element (${via}) is disabled.` };
      }
      targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      flashAmberTargetRing(targetEl);
      targetEl.focus?.();
    } else {
      targetEl =
        (document.activeElement && document.activeElement !== document.documentElement
          ? document.activeElement
          : document.body) || document.documentElement;
    }

    const mapped = KEY_METADATA[rawKey.toLowerCase()];
    const key = mapped ? mapped.key : rawKey;
    const code =
      mapped?.code ||
      (rawKey.length === 1 && /[a-z]/i.test(rawKey)
        ? `Key${rawKey.toUpperCase()}`
        : rawKey.length === 1 && /[0-9]/.test(rawKey)
          ? `Digit${rawKey}`
          : rawKey);
    const keyCode = mapped?.keyCode ?? (rawKey.length === 1 ? rawKey.toUpperCase().charCodeAt(0) : 0);
    const shouldFireKeypress = mapped ? mapped.keypress : rawKey.length === 1;
    const { flags, names: activeModifiers } = parseKeyModifiers(params.modifiers);

    const filledFields = getFilledFieldsSnapshot();
    const mutationInfo = detectStateMutatingTarget(targetEl);
    const isFormEnter =
      key === "Enter" &&
      Boolean(targetEl?.closest?.("form")) &&
      (filledFields.length > 0 || mutationInfo.isStateMutating);
    const isStateMutating = Boolean(
      isFormEnter || (key === "Enter" && mutationInfo.isStateMutating)
    );

    const eventInit = {
      key,
      code,
      keyCode,
      which: keyCode,
      charCode: shouldFireKeypress ? (key === "Enter" ? 13 : key.charCodeAt(0)) : 0,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      ...flags,
    };

    const keydownOk = targetEl.dispatchEvent(new KeyboardEvent("keydown", eventInit));
    if (shouldFireKeypress && keydownOk) {
      targetEl.dispatchEvent(new KeyboardEvent("keypress", eventInit));
    }

    // Realistic default key activations if not prevented by page JS
    if (keydownOk && !flags.ctrlKey && !flags.metaKey && !flags.altKey) {
      if (key === "Enter") {
        if (targetEl.tagName === "BUTTON" || targetEl.tagName === "A") {
          targetEl.click();
        } else if (
          targetEl.tagName === "INPUT" &&
          targetEl.form &&
          typeof targetEl.form.requestSubmit === "function"
        ) {
          targetEl.form.requestSubmit();
        }
      } else if (key === "Tab") {
        const focusables = Array.from(
          document.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((node) => !isElementVisiblyHidden(node) && !node.closest(`#${PILL_HOST_ID}`));
        const idx = focusables.indexOf(targetEl);
        if (focusables.length > 0) {
          const nextIdx =
            idx === -1
              ? 0
              : (idx + (flags.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
          focusables[nextIdx]?.focus?.();
        }
      }
    }

    targetEl.dispatchEvent(new KeyboardEvent("keyup", eventInit));

    return {
      ok: true,
      data: {
        pressed: true,
        key,
        code,
        modifiers: activeModifiers,
        target: via,
        tag: targetEl?.tagName?.toLowerCase() || "document",
        isStateMutating,
        buttonLabel: mutationInfo.buttonLabel || (isFormEnter ? "Enter (Submit Form)" : ""),
        filledFields,
        summary: `Pressed ${activeModifiers.length ? `${activeModifiers.join("+")}+` : ""}${key} on ${via}`,
      },
    };
  }

  function performWaitFor(params = {}) {
    const selector = typeof params.selector === "string" ? params.selector.trim() : "";
    const text = typeof params.text === "string" ? params.text.trim() : "";

    if (!selector && !text) {
      return Promise.resolve({
        ok: false,
        error: "Provide at least 'selector' or 'text' for browser_wait_for.",
      });
    }

    const timeoutMs = Math.min(15000, Math.max(250, Number(params.timeoutMs) || 8000));
    const startedAt = Date.now();
    const needle = text.toLowerCase();

    function checkMatch() {
      if (selector) {
        let matches;
        try {
          matches = document.querySelectorAll(selector);
        } catch (err) {
          return { invalidSelector: `Invalid CSS selector '${selector}': ${err.message}` };
        }
        for (const el of matches) {
          if (el.id === PILL_HOST_ID || el.closest(`#${PILL_HOST_ID}`)) continue;
          if (isElementVisiblyHidden(el)) continue;
          if (needle) {
            const content = sanitizeText(el.innerText || el.textContent || "", 2000).toLowerCase();
            if (!content.includes(needle)) continue;
          }
          return { matched: true, element: el };
        }
        return null;
      }

      // Text-only search across visible page text (excluding activity pill)
      if (document.body) {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            const parent = node.parentElement;
            if (!parent || SKIP_TAGS.has(parent.tagName) || parent.closest(`#${PILL_HOST_ID}`)) {
              return NodeFilter.FILTER_REJECT;
            }
            if (isElementVisiblyHidden(parent)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          },
        });
        let node;
        let accumulated = "";
        while ((node = walker.nextNode())) {
          const piece = sanitizeText(node.nodeValue || "", 1000);
          if (!piece) continue;
          if (piece.toLowerCase().includes(needle)) {
            return { matched: true, element: node.parentElement };
          }
          accumulated += ` ${piece}`;
          if (accumulated.length > 25000) {
            accumulated = accumulated.slice(-4000);
          }
          if (accumulated.toLowerCase().includes(needle)) {
            return { matched: true, element: node.parentElement };
          }
        }
      }
      return null;
    }

    const immediate = checkMatch();
    if (immediate?.invalidSelector) {
      return Promise.resolve({ ok: false, error: immediate.invalidSelector });
    }
    if (immediate?.matched) {
      if (immediate.element) flashAmberTargetRing(immediate.element);
      return Promise.resolve({
        ok: true,
        data: {
          matched: true,
          selector: selector || null,
          text: text || null,
          elapsedMs: Date.now() - startedAt,
          matchedTag: immediate.element?.tagName?.toLowerCase() || null,
          matchedText: sanitizeText(immediate.element?.innerText || immediate.element?.textContent || "", 120),
          summary: `Matched ${selector || `"${text}"`} immediately`,
        },
      });
    }

    return new Promise((resolve) => {
      let settled = false;
      let observer = null;
      let pollInterval = null;
      let timeoutHandle = null;

      const cleanup = () => {
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        if (pollInterval) {
          clearInterval(pollInterval);
          pollInterval = null;
        }
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }
      };

      const evaluate = () => {
        if (settled) return;
        const found = checkMatch();
        if (found?.invalidSelector) {
          settled = true;
          cleanup();
          resolve({ ok: false, error: found.invalidSelector });
          return;
        }
        if (found?.matched) {
          settled = true;
          cleanup();
          if (found.element) flashAmberTargetRing(found.element);
          const elapsedMs = Date.now() - startedAt;
          resolve({
            ok: true,
            data: {
              matched: true,
              selector: selector || null,
              text: text || null,
              elapsedMs,
              matchedTag: found.element?.tagName?.toLowerCase() || null,
              matchedText: sanitizeText(found.element?.innerText || found.element?.textContent || "", 120),
              summary: `Matched ${selector || `"${text}"`} after ${elapsedMs}ms`,
            },
          });
        }
      };

      try {
        observer = new MutationObserver(() => evaluate());
        observer.observe(document.documentElement || document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true,
        });
      } catch {
        // Fallback to polling interval if observer fails
      }

      pollInterval = setInterval(evaluate, 200);

      timeoutHandle = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: false,
          code: -32006,
          error: `WAIT_TIMEOUT: Timed out after ${timeoutMs}ms waiting for ${selector ? `selector '${selector}'` : ""}${selector && text ? " with " : ""}${text ? `text "${text}"` : ""}.`,
        });
      }, timeoutMs);
    });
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

  function extractSingleTable(tableEl, maxRows, stats) {
    const isNativeTable = tableEl.tagName === "TABLE";
    let caption = "";
    let headers = [];
    const rows = [];

    if (isNativeTable) {
      const capEl = tableEl.querySelector("caption");
      if (capEl && !isElementVisiblyHidden(capEl)) {
        caption = sanitizeText(capEl.innerText || capEl.textContent || "", 140, stats);
      }

      const theadRows = Array.from(tableEl.querySelectorAll("thead tr")).filter(
        (tr) => !isElementVisiblyHidden(tr)
      );
      let allRows = Array.from(tableEl.querySelectorAll("tr")).filter(
        (tr) => !isElementVisiblyHidden(tr) && tr.closest("table") === tableEl
      );

      let headerRow = null;
      if (theadRows.length > 0) {
        headerRow = theadRows[theadRows.length - 1];
      } else if (allRows.length > 0 && allRows[0].querySelector("th")) {
        headerRow = allRows[0];
      }

      if (headerRow) {
        const headerCells = Array.from(headerRow.querySelectorAll("th, td"));
        headers = headerCells.map((cell, idx) => {
          const text = sanitizeText(cell.innerText || cell.textContent || "", 120, stats);
          return text || `Column ${idx + 1}`;
        });
      }

      const bodyRows = tableEl.tBodies && tableEl.tBodies.length > 0
        ? Array.from(tableEl.tBodies).flatMap((tb) =>
            Array.from(tb.rows).filter((tr) => !isElementVisiblyHidden(tr))
          )
        : allRows;

      for (const tr of bodyRows) {
        if (tr === headerRow) continue;
        if (rows.length >= maxRows) break;
        const cells = Array.from(tr.children).filter(
          (c) => (c.tagName === "TD" || c.tagName === "TH") && !isElementVisiblyHidden(c)
        );
        if (cells.length === 0) continue;
        const rowValues = cells.map((c) =>
          sanitizeText(c.innerText || c.textContent || "", 240, stats)
        );
        if (rowValues.some(Boolean)) {
          rows.push(rowValues);
        }
      }
    } else {
      // ARIA [role="table"] or [role="grid"]
      caption = sanitizeText(tableEl.getAttribute("aria-label") || "", 140, stats);
      const roleRows = Array.from(tableEl.querySelectorAll('[role="row"]')).filter(
        (r) => !isElementVisiblyHidden(r) && r.closest('[role="table"], [role="grid"]') === tableEl
      );

      const headerEls = Array.from(tableEl.querySelectorAll('[role="columnheader"]')).filter(
        (h) => !isElementVisiblyHidden(h) && h.closest('[role="table"], [role="grid"]') === tableEl
      );
      if (headerEls.length > 0) {
        headers = headerEls.map((h, idx) => {
          const text = sanitizeText(h.innerText || h.textContent || "", 120, stats);
          return text || `Column ${idx + 1}`;
        });
      }

      for (const r of roleRows) {
        if (rows.length >= maxRows) break;
        const cells = Array.from(
          r.querySelectorAll('[role="cell"], [role="gridcell"], [role="rowheader"]')
        ).filter((c) => !isElementVisiblyHidden(c) && c.closest('[role="row"]') === r);
        if (cells.length === 0) continue;
        const rowValues = cells.map((c) =>
          sanitizeText(c.innerText || c.textContent || "", 240, stats)
        );
        if (rowValues.some(Boolean)) {
          rows.push(rowValues);
        }
      }
    }

    // If no explicit headers were detected, synthesize column names from first row width
    if (headers.length === 0 && rows.length > 0) {
      headers = rows[0].map((_, idx) => `Column ${idx + 1}`);
    }

    const records = rows.map((row) => {
      const rec = {};
      const colCount = Math.max(headers.length, row.length);
      for (let i = 0; i < colCount; i += 1) {
        const key = headers[i] || `Column ${i + 1}`;
        rec[key] = row[i] ?? "";
      }
      return rec;
    });

    return {
      caption,
      headers,
      rows,
      records,
      rowCount: rows.length,
      columnCount: headers.length,
    };
  }

  function performExtractTable(params = {}) {
    const maxRows = Math.min(500, Math.max(1, Number(params.maxRows) || 100));
    const stats = { strippedZeroWidthCount: 0 };
    const tableEls = [];

    if (params.ref || params.selector) {
      const resolved = resolveElement(params);
      if (!resolved.ok) return { ok: false, error: resolved.error };
      const el = resolved.element;
      const role = (el.getAttribute("role") || "").toLowerCase();
      if (el.tagName === "TABLE" || role === "table" || role === "grid") {
        tableEls.push(el);
      } else {
        el.querySelectorAll('table, [role="table"], [role="grid"]').forEach((t) => {
          if (!isElementVisiblyHidden(t) && !t.closest(`#${PILL_HOST_ID}`)) {
            tableEls.push(t);
          }
        });
      }
    } else {
      document.querySelectorAll('table, [role="table"], [role="grid"]').forEach((t) => {
        if (!isElementVisiblyHidden(t) && !t.closest(`#${PILL_HOST_ID}`)) {
          tableEls.push(t);
        }
      });
    }

    if (tableEls.length === 0) {
      return {
        ok: true,
        data: {
          url: window.location.href,
          title: sanitizeText(document.title || "", 160, stats),
          tableCount: 0,
          headers: [],
          rows: [],
          records: [],
          tables: [],
          rowCount: 0,
          sanitizationStats: stats,
          summary: "No visible tables found on page",
        },
      };
    }

    const extracted = tableEls
      .slice(0, 10)
      .map((t, index) => ({
        index,
        ...extractSingleTable(t, maxRows, stats),
      }))
      .filter((t) => t.headers.length > 0 || t.rows.length > 0);

    // Pick primary table (largest non-empty table, or first when targeted explicitly)
    const primary =
      params.ref || params.selector
        ? extracted[0]
        : extracted.reduce(
            (best, cur) => (!best || cur.rowCount > best.rowCount ? cur : best),
            null
          );

    const headers = primary?.headers || [];
    const rows = primary?.rows || [];
    const records = primary?.records || [];

    return {
      ok: true,
      data: {
        url: window.location.href,
        title: sanitizeText(document.title || "", 160, stats),
        tableCount: extracted.length,
        headers,
        rows,
        records,
        rowCount: rows.length,
        tables: extracted,
        sanitizationStats: stats,
        summary: `Extracted ${extracted.length} table(s) (${rows.length} rows, ${headers.length} cols)`,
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
          <span class="brand">HARLEY v2</span>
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

  async function runContentToolAction(action, params) {
    switch (action) {
      case "a11y_snapshot":
        return { ok: true, data: buildA11ySnapshot(params) };
      case "click":
        return performClick(params);
      case "type":
        return performType(params);
      case "select_option":
        return await performSelectOption(params);
      case "press_key":
        return performPressKey(params);
      case "wait_for":
        return await performWaitFor(params);
      case "scroll":
        return performScroll(params);
      case "extract_text":
        return performExtractText(params);
      case "extract_links":
        return performExtractLinks(params);
      case "extract_table":
        return performExtractTable(params);
      case "page_metadata":
        return performPageMetadata();
      case "extract_article_markdown":
        return window.__HARLEY_PACKS__?.researchIntelligence
          ? window.__HARLEY_PACKS__.researchIntelligence.extractArticleMarkdown(params)
          : { ok: false, error: "Research Intelligence pack not loaded." };
      case "extract_structured_data":
        return window.__HARLEY_PACKS__?.researchIntelligence
          ? window.__HARLEY_PACKS__.researchIntelligence.extractStructuredData(params)
          : { ok: false, error: "Research Intelligence pack not loaded." };
      case "page_diff":
        return window.__HARLEY_PACKS__?.researchIntelligence
          ? window.__HARLEY_PACKS__.researchIntelligence.pageDiff(params)
          : { ok: false, error: "Research Intelligence pack not loaded." };
      case "extract_video_transcript":
        return window.__HARLEY_PACKS__?.researchIntelligence
          ? window.__HARLEY_PACKS__.researchIntelligence.extractVideoTranscript(params)
          : { ok: false, error: "Research Intelligence pack not loaded." };
      case "highlight_and_annotate":
        return window.__HARLEY_PACKS__?.researchIntelligence
          ? window.__HARLEY_PACKS__.researchIntelligence.highlightAndAnnotate(params, { resolveElement })
          : { ok: false, error: "Research Intelligence pack not loaded." };
      case "map_form_fields":
        return window.__HARLEY_PACKS__?.formCopilot
          ? window.__HARLEY_PACKS__.formCopilot.mapFormFields(params)
          : { ok: false, error: "Form Copilot pack not loaded." };
      case "fill_form_batch":
        return window.__HARLEY_PACKS__?.formCopilot
          ? window.__HARLEY_PACKS__.formCopilot.fillFormBatch(params, { resolveElement, recordFilledField })
          : { ok: false, error: "Form Copilot pack not loaded." };
      case "record_start":
        return window.__HARLEY_PACKS__?.macroRecorder
          ? window.__HARLEY_PACKS__.macroRecorder.recordStart(params)
          : { ok: false, error: "Macro Recorder pack not loaded." };
      case "record_stop":
        return window.__HARLEY_PACKS__?.macroRecorder
          ? window.__HARLEY_PACKS__.macroRecorder.recordStop(params)
          : { ok: false, error: "Macro Recorder pack not loaded." };
      case "capture_console":
        return window.__HARLEY_PACKS__?.devtoolsInspector
          ? window.__HARLEY_PACKS__.devtoolsInspector.captureConsole(params)
          : { ok: false, error: "DevTools Inspector pack not loaded." };
      case "capture_network":
        return window.__HARLEY_PACKS__?.devtoolsInspector
          ? window.__HARLEY_PACKS__.devtoolsInspector.captureNetwork(params)
          : { ok: false, error: "DevTools Inspector pack not loaded." };
      case "inspect_a11y_audit":
        return window.__HARLEY_PACKS__?.devtoolsInspector
          ? window.__HARLEY_PACKS__.devtoolsInspector.inspectA11yAudit(params)
          : { ok: false, error: "DevTools Inspector pack not loaded." };
      case "github_extract_pr_context":
        return window.__HARLEY_PACKS__?.siteConnectors
          ? window.__HARLEY_PACKS__.siteConnectors.githubExtractPrContext(params)
          : { ok: false, error: "Site Connectors pack not loaded." };
      case "github_draft_review":
        return window.__HARLEY_PACKS__?.siteConnectors
          ? window.__HARLEY_PACKS__.siteConnectors.githubDraftReview(params)
          : { ok: false, error: "Site Connectors pack not loaded." };
      case "docs_extract_outline":
        return window.__HARLEY_PACKS__?.siteConnectors
          ? window.__HARLEY_PACKS__.siteConnectors.docsExtractOutline(params)
          : { ok: false, error: "Site Connectors pack not loaded." };
      case "extract_pricing_snapshot":
        return window.__HARLEY_PACKS__?.siteConnectors
          ? window.__HARLEY_PACKS__.siteConnectors.extractPricingSnapshot(params)
          : { ok: false, error: "Site Connectors pack not loaded." };
      case "webmail_triage":
        return window.__HARLEY_PACKS__?.siteConnectors
          ? window.__HARLEY_PACKS__.siteConnectors.webmailTriage(params)
          : { ok: false, error: "Site Connectors pack not loaded." };
      default:
        return { ok: false, error: `Unknown content tool action: ${String(action)}` };
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") return;

    if (message.type === "HARLEY_PING") {
      sendResponse({ ok: true, version: CONTENT_BRIDGE_VERSION });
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
      runContentToolAction(message.action, message.params)
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
      return true; // Keep async response channel open for wait_for & select_option
    }
  });
})();
