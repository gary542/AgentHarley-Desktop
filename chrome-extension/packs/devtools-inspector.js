/**
 * AgentHarley v2.2 — Pack 9: DevTools Inspector (Console, Network & A11y/Web Vitals)
 *
 * Security invariants:
 *  - Strictly read-only DOM/telemetry inspection.
 *  - NEVER returns Authorization, Cookie, Set-Cookie, X-Api-Key, or query-string tokens.
 *  - Redacts obvious API keys/JWTs before leaving the browser tab.
 */
(() => {
  const root = (window.__HARLEY_PACKS__ = window.__HARLEY_PACKS__ || {});
  if (root.devtoolsInspector) return;

  const MAX_CONSOLE = 80;
  const MAX_NETWORK = 80;
  const SENSITIVE_QUERY_RX = /^(?:token|access_token|id_token|refresh_token|auth|key|apikey|api_key|secret|code|session|sig|password|jwt)$/i;
  const SECRET_VALUE_RX = /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{35}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g;

  const consoleBuffer = [];
  const networkBuffer = [];

  function scrubText(input, maxLen = 400) {
    return String(input ?? "")
      .replace(SECRET_VALUE_RX, "[REDACTED_SECRET]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLen);
  }

  function scrubUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const u = new URL(raw, location.href);
      u.username = "";
      u.password = "";
      for (const k of Array.from(u.searchParams.keys())) {
        if (SENSITIVE_QUERY_RX.test(k)) {
          u.searchParams.set(k, "[REDACTED]");
        }
      }
      return scrubText(u.toString(), 300);
    } catch {
      return scrubText(raw, 300);
    }
  }

  function pushBounded(buf, item, max) {
    buf.push(item);
    if (buf.length > max) buf.splice(0, buf.length - max);
  }

  // Passive error & warning observer (safe, non-destructive)
  try {
    window.addEventListener("error", (ev) => {
      pushBounded(
        consoleBuffer,
        {
          level: "error",
          source: "window.error",
          message: scrubText(ev.message || "Uncaught script error"),
          filename: scrubUrl(ev.filename || ""),
          line: ev.lineno || 0,
          timestamp: new Date().toISOString(),
        },
        MAX_CONSOLE
      );
    });

    window.addEventListener("unhandledrejection", (ev) => {
      const reason = ev.reason?.message || String(ev.reason || "Unhandled promise rejection");
      pushBounded(
        consoleBuffer,
        {
          level: "error",
          source: "unhandledrejection",
          message: scrubText(reason),
          timestamp: new Date().toISOString(),
        },
        MAX_CONSOLE
      );
    });

    for (const lvl of ["error", "warn"]) {
      const orig = console[lvl];
      if (typeof orig === "function" && !orig.__harleyWrapped) {
        const wrapped = function (...args) {
          try {
            const msg = args
              .map((a) => {
                if (a instanceof Error) return `${a.name}: ${a.message}`;
                if (typeof a === "object" && a !== null) {
                  try { return JSON.stringify(a); } catch { return String(a); }
                }
                return String(a);
              })
              .join(" ");
            pushBounded(
              consoleBuffer,
              {
                level: lvl,
                source: `console.${lvl}`,
                message: scrubText(msg),
                timestamp: new Date().toISOString(),
              },
              MAX_CONSOLE
            );
          } catch {
            // never disrupt host console
          }
          return orig.apply(this, args);
        };
        wrapped.__harleyWrapped = true;
        console[lvl] = wrapped;
      }
    }

    // Lightweight fetch failure observer (headers & bodies NEVER recorded)
    if (typeof window.fetch === "function" && !window.fetch.__harleyWrapped) {
      const origFetch = window.fetch.bind(window);
      const wrappedFetch = async function (input, init) {
        const started = performance.now();
        const rawUrl = typeof input === "string" ? input : input?.url || "";
        const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
        try {
          const resp = await origFetch(input, init);
          if (resp.status >= 400 || networkBuffer.length < 20) {
            pushBounded(
              networkBuffer,
              {
                method,
                url: scrubUrl(rawUrl),
                status: resp.status,
                ok: resp.ok,
                durationMs: Math.round(performance.now() - started),
                timestamp: new Date().toISOString(),
              },
              MAX_NETWORK
            );
          }
          return resp;
        } catch (err) {
          pushBounded(
            networkBuffer,
            {
              method,
              url: scrubUrl(rawUrl),
              status: 0,
              ok: false,
              error: scrubText(err?.message || "Network fetch failed", 180),
              durationMs: Math.round(performance.now() - started),
              timestamp: new Date().toISOString(),
            },
            MAX_NETWORK
          );
          throw err;
        }
      };
      wrappedFetch.__harleyWrapped = true;
      window.fetch = wrappedFetch;
    }
  } catch {
    // ignore observer setup errors in strict CSP pages
  }

  function captureConsole(params = {}) {
    const levels = Array.isArray(params.levels) && params.levels.length > 0
      ? new Set(params.levels.map((l) => String(l).toLowerCase()))
      : new Set(["error", "warn"]);
    const limit = Math.min(80, Math.max(1, Number(params.limit) || 50));
    const filtered = consoleBuffer.filter((e) => levels.has(e.level)).slice(-limit);
    return {
      ok: true,
      data: {
        url: scrubUrl(location.href),
        title: scrubText(document.title, 140),
        totalCaptured: filtered.length,
        errorCount: filtered.filter((e) => e.level === "error").length,
        warnCount: filtered.filter((e) => e.level === "warn").length,
        entries: filtered,
        summary: `Captured ${filtered.length} console entry/entries (${filtered.filter((e) => e.level === "error").length} error, ${filtered.filter((e) => e.level === "warn").length} warn)`,
      },
    };
  }

  function captureNetwork(params = {}) {
    const onlyErrors = params.onlyErrors !== false;
    const limit = Math.min(80, Math.max(1, Number(params.limit) || 40));

    let entries = networkBuffer.slice();
    // Supplement with PerformanceResourceTiming entries when buffer is empty
    if (entries.length === 0 && typeof performance?.getEntriesByType === "function") {
      const perfEntries = performance.getEntriesByType("resource") || [];
      for (const r of perfEntries.slice(-limit)) {
        const status = typeof r.responseStatus === "number" ? r.responseStatus : 200;
        entries.push({
          method: "GET",
          initiatorType: r.initiatorType || "resource",
          url: scrubUrl(r.name),
          status,
          ok: status === 0 || (status >= 200 && status < 400),
          durationMs: Math.round(r.duration || 0),
        });
      }
    }

    if (onlyErrors) {
      entries = entries.filter((e) => e.ok === false || (typeof e.status === "number" && e.status >= 400));
    }
    const sliced = entries.slice(-limit);
    return {
      ok: true,
      data: {
        url: scrubUrl(location.href),
        onlyErrors,
        count: sliced.length,
        headersStripped: true,
        requests: sliced,
        summary: `Captured ${sliced.length} ${onlyErrors ? "failing " : ""}network request(s) (auth/cookie headers stripped)`,
      },
    };
  }

  function inspectA11yAudit() {
    const issues = [];

    // 1. Document title & lang
    if (!document.title?.trim()) {
      issues.push({ severity: "high", rule: "doc-title", message: "Document is missing a non-empty <title>." });
    }
    if (!document.documentElement?.getAttribute("lang")) {
      issues.push({ severity: "medium", rule: "html-lang", message: "<html> element is missing a lang attribute." });
    }

    // 2. Images missing alt or broken
    const imgs = Array.from(document.querySelectorAll("img"));
    const missingAlt = imgs.filter((img) => !img.hasAttribute("alt")).length;
    const brokenImgs = imgs.filter((img) => img.complete && img.naturalWidth === 0).length;
    if (missingAlt > 0) {
      issues.push({ severity: "high", rule: "img-alt", count: missingAlt, message: `${missingAlt} <img> element(s) missing alt attribute.` });
    }
    if (brokenImgs > 0) {
      issues.push({ severity: "medium", rule: "img-broken", count: brokenImgs, message: `${brokenImgs} <img> element(s) failed to load (naturalWidth === 0).` });
    }

    // 3. Unlabeled interactive controls & form inputs
    const inputs = Array.from(document.querySelectorAll("input:not([type='hidden']):not([type='submit']):not([type='button']), select, textarea"));
    let unlabeledInputs = 0;
    for (const el of inputs) {
      const hasFor = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      const hasWrap = Boolean(el.closest("label"));
      const hasAria = Boolean(el.getAttribute("aria-label") || el.getAttribute("aria-labelledby"));
      if (!hasFor && !hasWrap && !hasAria) unlabeledInputs += 1;
    }
    if (unlabeledInputs > 0) {
      issues.push({ severity: "high", rule: "input-label", count: unlabeledInputs, message: `${unlabeledInputs} form input(s) lack an associated <label> or ARIA label.` });
    }

    const buttons = Array.from(document.querySelectorAll("button, a[href], [role='button']"));
    const emptyControls = buttons.filter((b) => {
      const txt = (b.innerText || b.textContent || b.getAttribute("aria-label") || b.getAttribute("title") || "").trim();
      const imgAlt = b.querySelector("img[alt]")?.getAttribute("alt")?.trim();
      return !txt && !imgAlt;
    }).length;
    if (emptyControls > 0) {
      issues.push({ severity: "high", rule: "control-name", count: emptyControls, message: `${emptyControls} button/link control(s) have no accessible name.` });
    }

    // 4. Heading hierarchy check
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((h) => Number(h.tagName.slice(1)));
    let headingSkips = 0;
    for (let i = 1; i < headings.length; i++) {
      if (headings[i] - headings[i - 1] > 1) headingSkips += 1;
    }
    if (headingSkips > 0) {
      issues.push({ severity: "low", rule: "heading-order", count: headingSkips, message: `${headingSkips} skipped heading level jump(s) detected.` });
    }

    // 5. Core Web Vitals / Navigation Timing snapshot
    const nav = performance?.getEntriesByType?.("navigation")?.[0];
    const fcp = performance?.getEntriesByName?.("first-contentful-paint")?.[0];
    const vitals = {
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
      ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      fcpMs: fcp ? Math.round(fcp.startTime) : null,
      domNodeCount: document.querySelectorAll("*").length,
    };

    const penalty = issues.reduce((acc, it) => acc + (it.severity === "high" ? 15 : it.severity === "medium" ? 8 : 4), 0);
    const score = Math.max(0, 100 - penalty);

    return {
      ok: true,
      data: {
        url: scrubUrl(location.href),
        title: scrubText(document.title, 140),
        a11yScore: score,
        issueCount: issues.length,
        issues,
        vitals,
        summary: `A11y & Web Vitals Audit: score ${score}/100 · ${issues.length} issue(s) · ${vitals.domNodeCount} DOM nodes`,
      },
    };
  }

  root.devtoolsInspector = {
    captureConsole,
    captureNetwork,
    inspectA11yAudit,
  };
})();
