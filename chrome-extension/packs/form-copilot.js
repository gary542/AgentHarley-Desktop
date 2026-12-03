/**
 * AgentHarley v2.1 — Pack 7: Form Copilot
 *
 * Zero-extra-permission smart form mapping & atomic React-safe batch filling:
 *  - map_form_fields: Scans forms & ARIA inputs, returning typed schema + sensitivity flags
 *  - fill_form_batch: Atomically fills multiple non-sensitive fields (React/Vue/Angular-safe)
 *    while blocking passwords/OTPs/payment cards and NEVER auto-submitting.
 */
(() => {
  const root = (window.__HARLEY_PACKS__ = window.__HARLEY_PACKS__ || {});
  if (root.formCopilot) return;

  const SENSITIVE_FIELD_RX = /password|passwd|passphrase|otp|one-time-code|cvv|cvc|cc-number|cc-csc|cc-exp|card[-_\s]?num|ssn|social[-_\s]?security|pin|secret|api[-_\s]?key/i;

  function isFieldSensitive(el) {
    if (!el) return false;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "password") return true;
    const attrs = [
      el.getAttribute("autocomplete"),
      el.getAttribute("name"),
      el.id,
      el.getAttribute("aria-label"),
      el.getAttribute("placeholder"),
    ]
      .filter(Boolean)
      .join(" ");
    return SENSITIVE_FIELD_RX.test(attrs);
  }

  function findLabelForElement(el) {
    if (!el) return "";
    const aria = el.getAttribute("aria-label");
    if (aria) return aria.trim();
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const txt = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() || "")
        .filter(Boolean)
        .join(" ");
      if (txt) return txt;
    }
    if (el.id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl?.textContent) return lbl.textContent.trim();
      } catch {
        // ignore invalid id selector
      }
    }
    const parentLabel = el.closest("label");
    if (parentLabel?.textContent) return parentLabel.textContent.trim().slice(0, 80);
    return (el.getAttribute("placeholder") || el.getAttribute("name") || el.id || el.tagName).trim();
  }

  function buildSelectorHint(el) {
    if (el.id) return `#${el.id}`;
    const name = el.getAttribute("name");
    if (name) return `${el.tagName.toLowerCase()}[name="${name.replace(/"/g, '\\"')}"]`;
    const aria = el.getAttribute("aria-label");
    if (aria) return `${el.tagName.toLowerCase()}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
    return el.tagName.toLowerCase();
  }

  function mapFormFields(params = {}) {
    const scope =
      typeof params.formSelector === "string" && params.formSelector.trim()
        ? document.querySelector(params.formSelector.trim())
        : document;

    if (!scope) {
      return { ok: false, error: `No form matched selector "${params.formSelector}".` };
    }

    const controls = Array.from(
      scope.querySelectorAll('input:not([type="hidden"]), textarea, select, [role="textbox"], [role="combobox"], [role="checkbox"], [role="switch"]')
    );

    const fields = [];
    for (let i = 0; i < controls.length; i++) {
      const el = controls[i];
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;

      const sensitive = isFieldSensitive(el);
      const tag = el.tagName.toLowerCase();
      const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
      const options =
        tag === "select"
          ? Array.from(el.options).slice(0, 50).map((o) => ({ value: o.value, label: (o.textContent || "").trim() }))
          : undefined;

      let currentValue = "";
      if (sensitive) {
        currentValue = "[REDACTED_SENSITIVE_FIELD]";
      } else if (inputType === "checkbox" || inputType === "radio") {
        currentValue = Boolean(el.checked);
      } else {
        currentValue = String(el.value ?? el.textContent ?? "").slice(0, 160);
      }

      fields.push({
        index: fields.length + 1,
        selector: buildSelectorHint(el),
        label: findLabelForElement(el),
        name: el.getAttribute("name") || null,
        type: inputType,
        required: Boolean(el.required || el.getAttribute("aria-required") === "true"),
        disabled: Boolean(el.disabled),
        isSensitive: sensitive,
        currentValue,
        ...(options ? { options } : {}),
      });
    }

    const submitButtons = Array.from(
      scope.querySelectorAll('button[type="submit"], input[type="submit"], button:not([type])')
    )
      .filter((b) => window.getComputedStyle(b).display !== "none")
      .slice(0, 10)
      .map((b) => ({
        selector: buildSelectorHint(b),
        label: (b.innerText || b.getAttribute("value") || b.getAttribute("aria-label") || "Submit").trim().slice(0, 80),
        isStateMutating: true,
      }));

    return {
      ok: true,
      data: {
        url: location.href,
        fieldCount: fields.length,
        sensitiveCount: fields.filter((f) => f.isSensitive).length,
        fields,
        submitButtons,
        summary: `Mapped ${fields.length} form field(s) (${fields.filter((f) => f.isSensitive).length} sensitive protected) and ${submitButtons.length} submit control(s)`,
      },
    };
  }

  function setNativeValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
  }

  function fillFormBatch(params = {}, helpers = {}) {
    const entries = Array.isArray(params.fields) ? params.fields : [];
    if (entries.length === 0) {
      return { ok: false, error: "browser_fill_form_batch requires a non-empty 'fields' array." };
    }

    const filled = [];
    const skipped = [];

    for (const item of entries) {
      if (!item || typeof item !== "object") continue;
      let el = null;

      if ((item.ref || item.selector) && typeof helpers.resolveElement === "function") {
        const res = helpers.resolveElement({ ref: item.ref, selector: item.selector });
        el = res?.element || null;
      } else if (item.selector) {
        try { el = document.querySelector(item.selector); } catch { /* ignore */ }
      }

      if (!el && typeof item.label === "string" && item.label.trim()) {
        const needle = item.label.trim().toLowerCase();
        const all = document.querySelectorAll("input, textarea, select");
        for (const cand of all) {
          if (findLabelForElement(cand).toLowerCase().includes(needle)) {
            el = cand;
            break;
          }
        }
      }

      if (!el) {
        skipped.push({ label: item.label || item.selector || item.ref || "unknown", reason: "element_not_found" });
        continue;
      }

      if (isFieldSensitive(el)) {
        return {
          ok: false,
          rpcCode: -32001,
          error: `FIREWALL_BLOCKED: Refusing to batch-fill sensitive password/OTP/payment field "${findLabelForElement(el)}".`,
        };
      }

      const tag = el.tagName.toLowerCase();
      const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
      const label = findLabelForElement(el);

      if (inputType === "checkbox" || inputType === "radio") {
        const nextChecked = item.checked !== undefined ? Boolean(item.checked) : Boolean(item.value);
        el.checked = nextChecked;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        filled.push({ label, value: String(nextChecked), type: inputType });
      } else if (tag === "select") {
        const targetVal = String(item.value ?? "");
        const opt = Array.from(el.options).find(
          (o) => o.value === targetVal || (o.textContent || "").trim().toLowerCase() === targetVal.toLowerCase()
        );
        if (!opt) {
          skipped.push({ label, reason: `option_not_found:${targetVal}` });
          continue;
        }
        setNativeValue(el, opt.value);
        filled.push({ label, value: opt.textContent?.trim() || opt.value, type: "select" });
      } else {
        const val = String(item.value ?? "");
        setNativeValue(el, val);
        filled.push({ label, value: val.slice(0, 120), type: inputType });
      }

      if (typeof helpers.recordFilledField === "function") {
        helpers.recordFilledField(label, filled[filled.length - 1]?.value || "");
      }
    }

    return {
      ok: true,
      data: {
        filledCount: filled.length,
        skippedCount: skipped.length,
        filledFields: filled,
        skipped,
        submitted: false,
        summary: `Atomically filled ${filled.length} field(s) (React-safe, not submitted — Two-Tier HITL guards final submit)`,
      },
    };
  }

  root.formCopilot = {
    mapFormFields,
    fillFormBatch,
  };
})();
