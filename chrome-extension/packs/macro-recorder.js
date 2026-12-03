/**
 * AgentHarley v2.1 — Pack 8: Visual Macro Recorder ("Show Harley Once")
 *
 * Captures user clicks, selects, and non-sensitive inputs on an authorized tab
 * into semantic Playbook steps (automatically masking/skipping password, OTP,
 * and payment fields!).
 */
(() => {
  const root = (window.__HARLEY_PACKS__ = window.__HARLEY_PACKS__ || {});
  if (root.macroRecorder) return;

  const SENSITIVE_RX = /password|passwd|otp|one-time-code|cvv|cvc|cc-number|cc-csc|ssn|pin|secret|token/i;
  let recording = false;
  let sessionName = "";
  let startedAt = null;
  let recordedSteps = [];
  let listenersAttached = false;

  function isSensitive(el) {
    if (!el) return false;
    if ((el.getAttribute?.("type") || "").toLowerCase() === "password") return true;
    const text = [el.getAttribute?.("autocomplete"), el.getAttribute?.("name"), el.id, el.getAttribute?.("aria-label")]
      .filter(Boolean)
      .join(" ");
    return SENSITIVE_RX.test(text);
  }

  function selectorFor(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id) return `#${el.id}`;
    const name = el.getAttribute("name");
    if (name) return `${el.tagName.toLowerCase()}[name="${name.replace(/"/g, '\\"')}"]`;
    const aria = el.getAttribute("aria-label");
    if (aria) return `${el.tagName.toLowerCase()}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
    return el.tagName.toLowerCase();
  }

  function labelFor(el) {
    if (!el) return "";
    return (
      el.getAttribute?.("aria-label") ||
      el.getAttribute?.("placeholder") ||
      el.innerText?.trim() ||
      el.getAttribute?.("name") ||
      el.id ||
      el.tagName
    ).slice(0, 80);
  }

  function onClickCapture(e) {
    if (!recording) return;
    const target = e.target?.closest?.("button, a, [role='button'], [role='tab'], input[type='submit'], input[type='checkbox'], input[type='radio']") || e.target;
    if (!target || target.closest?.("#harley-activity-pill-host, #harley-annotations-overlay-host")) return;
    const label = labelFor(target);
    const isSubmit =
      (target.getAttribute?.("type") || "").toLowerCase() === "submit" ||
      /\b(submit|send|post|publish|confirm|pay|checkout|delete)\b/i.test(label);
    recordedSteps.push({
      tool: "browser_click",
      args: {
        selector: selectorFor(target),
        buttonLabel: label,
        ...(isSubmit ? { isStateMutating: true } : {}),
      },
      url: location.href,
      recordedAt: new Date().toISOString(),
    });
  }

  function onChangeCapture(e) {
    if (!recording) return;
    const el = e.target;
    if (!el || el.nodeType !== 1) return;
    const tag = el.tagName.toLowerCase();
    if (!["input", "textarea", "select"].includes(tag)) return;

    if (isSensitive(el)) {
      recordedSteps.push({
        tool: "note_sensitive_skipped",
        args: { label: labelFor(el), reason: "Sensitive password/payment field automatically excluded from macro recording" },
        url: location.href,
        recordedAt: new Date().toISOString(),
      });
      return;
    }

    if (tag === "select") {
      recordedSteps.push({
        tool: "browser_select_option",
        args: { selector: selectorFor(el), value: el.value, label: el.options?.[el.selectedIndex]?.textContent?.trim() || el.value },
        url: location.href,
        recordedAt: new Date().toISOString(),
      });
      return;
    }

    recordedSteps.push({
      tool: "browser_type",
      args: { selector: selectorFor(el), label: labelFor(el), text: String(el.value || "").slice(0, 160), clearFirst: true },
      url: location.href,
      recordedAt: new Date().toISOString(),
    });
  }

  function attachListeners() {
    if (listenersAttached) return;
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("change", onChangeCapture, true);
    listenersAttached = true;
  }

  function detachListeners() {
    if (!listenersAttached) return;
    document.removeEventListener("click", onClickCapture, true);
    document.removeEventListener("change", onChangeCapture, true);
    listenersAttached = false;
  }

  function recordStart(params = {}) {
    recording = true;
    sessionName = (typeof params.name === "string" && params.name.trim()) || `Macro on ${location.hostname}`;
    startedAt = new Date().toISOString();
    recordedSteps = [
      {
        tool: "browser_navigate",
        args: { url: location.href },
        url: location.href,
        recordedAt: startedAt,
      },
    ];
    attachListeners();
    return {
      ok: true,
      data: {
        recording: true,
        name: sessionName,
        startUrl: location.href,
        startedAt,
        summary: `Macro recording started on "${location.hostname}" (password & payment fields automatically masked)`,
      },
    };
  }

  function recordStop(params = {}) {
    const wasRecording = recording;
    recording = false;
    detachListeners();
    const steps = recordedSteps.filter((s) => s.tool !== "note_sensitive_skipped");
    const skippedSensitiveCount = recordedSteps.filter((s) => s.tool === "note_sensitive_skipped").length;
    const playbookName = (typeof params.playbookName === "string" && params.playbookName.trim()) || sessionName || `Recorded Playbook (${location.hostname})`;
    const description =
      (typeof params.description === "string" && params.description.trim()) ||
      `Recorded ${steps.length} semantic step(s) on ${location.hostname}`;
    const generatedPrompt = `Replay recorded macro "${playbookName}" starting at ${location.href}: ${steps
      .map((s, i) => `${i + 1}) ${s.tool}(${JSON.stringify(s.args)})`)
      .join(" -> ")}`;

    const payload = {
      recording: false,
      wasRecording,
      playbookName,
      description,
      startUrl: location.href,
      stepCount: steps.length,
      skippedSensitiveCount,
      steps,
      generatedPrompt,
      stoppedAt: new Date().toISOString(),
      summary: `Captured ${steps.length} replayable macro step(s) (${skippedSensitiveCount} sensitive field(s) excluded)`,
    };
    recordedSteps = [];
    return { ok: true, data: payload };
  }

  root.macroRecorder = {
    recordStart,
    recordStop,
    isRecording: () => recording,
  };
})();
