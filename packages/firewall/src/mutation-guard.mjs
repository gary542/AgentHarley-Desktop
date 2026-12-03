/**
 * Harley Agent Firewall v2.0 — Layer 3b: Smart Two-Tier Autonomy Mutation Gate
 *
 * Implements AgentHarley's two-tier autonomy model:
 *   - Tier 1 (Autonomous): Read-only inspection, safe navigation, search-box typing,
 *     non-submit clicks, scrolling, extraction, waiting, tab management -> ALLOW.
 *   - Tier 2 (HITL Confirmation): Final state-mutating clicks/submissions (Submit, Send,
 *     Post, Publish, Confirm, Pay, Purchase, Checkout, Place Order, Delete, Remove,
 *     Transfer, Wire, Authorize, Approve, button/input[type="submit"], or pressing Enter
 *     on a form with filled fields) -> REQUIRE_APPROVAL (`L3B-MUTATION-SUBMIT-01`, riskScore: 65)
 *     with a DLP-redacted `mutationPreview` attached to the HITL ticket.
 *   - Scheduled / Unattended Playbooks (`isScheduled === true` or `source === 'playbook_scheduler'`):
 *     Enforces Fail-Safe Pause before ANY state-mutating action or sensitive portal.
 *
 * Zero third-party dependencies (Node 23 ESM).
 */

import { redactSecrets } from './egress-policy.mjs';

export const MUTATION_INTENT_KEYWORDS = Object.freeze([
  'submit',
  'send',
  'post',
  'publish',
  'confirm',
  'pay',
  'purchase',
  'checkout',
  'place order',
  'delete',
  'remove',
  'transfer',
  'wire',
  'authorize',
  'approve',
]);

export const AUTONOMOUS_READ_TOOLS = Object.freeze([
  'browser_navigate',
  'browser_a11y_snapshot',
  'browser_scroll',
  'browser_extract_text',
  'browser_extract_links',
  'browser_extract_table',
  'browser_extract_article_markdown',
  'browser_extract_structured_data',
  'browser_page_diff',
  'browser_extract_video_transcript',
  'browser_highlight_and_annotate',
  'browser_map_form_fields',
  'browser_record_start',
  'browser_record_stop',
  'browser_group_tabs',
  'browser_dedupe_tabs',
  'browser_save_workspace',
  'browser_restore_workspace',
  'browser_search_bookmarks',
  'browser_search_history',
  'browser_export_page_pdf',
  'browser_list_downloads',
  'browser_capture_console',
  'browser_capture_network',
  'browser_inspect_a11y_audit',
  'browser_fullpage_screenshot',
  'browser_github_extract_pr_context',
  'browser_docs_extract_outline',
  'browser_compare_tabs_pricing',
  'browser_wait_for',
  'browser_list_tabs',
  'browser_open_tab',
  'browser_close_tab',
  'browser_switch_tab',
  'browser_page_metadata',
  'browser_screenshot',
  'research_export',
]);

export const MUTATION_GUARDED_TOOLS = Object.freeze([
  'browser_click',
  'browser_type',
  'browser_press_key',
  'browser_select_option',
  'browser_fill_form_batch',
  'browser_github_draft_review',
  'browser_webmail_triage',
]);

const MUTATION_KEYWORD_REGEX = new RegExp(
  `\\b(?:${MUTATION_INTENT_KEYWORDS.map((kw) => kw.replace(/\s+/g, '\\s+')).join('|')})\\b`,
  'i'
);

const SUBMIT_SELECTOR_REGEX = /(?:button|input)?\s*\[\s*type\s*=\s*["']?submit["']?\s*\]|\bform\b[^\n]*\bsubmit\b/i;

const SENSITIVE_FIELD_NAME_REGEX = /\b(?:password|passwd|passphrase|secret|api[_-]?key|token|cvv|cvc|ssn|social[_-]?security|credit[_-]?card|card[_-]?number|pin|private[_-]?key)\b/i;

const SEARCH_CONTEXT_REGEX = /\b(?:search|query|filter|find|lookup)\b/i;

const PLAYBOOK_FAILSAFE_REASON =
  '[PlaybookFailSafe] Unattended scheduled run paused before state-mutating action';

function extractDomain(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return (parsed.hostname || parsed.host || '').toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Normalize and DLP-redact `filledFields` so no secret/password/API key/card value
 * ever leaks into a HITL approval preview, desktop UI card, or mobile push notification.
 *
 * Accepts:
 *   - Array of `{ label?, name?, field?, selector?, value?, valuePreview?, text? }`
 *   - Array of strings
 *   - Plain object map `{ "Full Name": "Alex", "API Key": "sk-..." }`
 *
 * @param {Array<object|string>|Record<string, unknown>|null|undefined} filledFields
 * @returns {Array<{ label: string, value: string }>}
 */
export function sanitizeFilledFields(filledFields) {
  if (!filledFields) return [];

  const entries = [];
  if (Array.isArray(filledFields)) {
    for (const item of filledFields) {
      if (item == null) continue;
      if (typeof item === 'string') {
        const redacted = redactSecrets(item);
        entries.push({ label: 'Field', value: redacted.slice(0, 160) });
      } else if (typeof item === 'object') {
        const label = String(
          item.label || item.name || item.field || item.selector || 'Field'
        ).trim();
        const rawVal =
          item.value !== undefined
            ? item.value
            : item.valuePreview !== undefined
              ? item.valuePreview
              : item.text !== undefined
                ? item.text
                : '';
        const strVal = rawVal == null ? '' : String(rawVal);
        const isSensitiveLabel = SENSITIVE_FIELD_NAME_REGEX.test(label);
        const safeValue = isSensitiveLabel
          ? '[REDACTED_SENSITIVE_FIELD]'
          : redactSecrets(strVal).slice(0, 160);
        entries.push({ label, value: safeValue });
      }
    }
    return entries;
  }

  if (typeof filledFields === 'object') {
    for (const [key, val] of Object.entries(filledFields)) {
      const label = String(key).trim();
      const strVal = val == null ? '' : String(val);
      const isSensitiveLabel = SENSITIVE_FIELD_NAME_REGEX.test(label);
      const safeValue = isSensitiveLabel
        ? '[REDACTED_SENSITIVE_FIELD]'
        : redactSecrets(strVal).slice(0, 160);
      entries.push({ label, value: safeValue });
    }
  }

  return entries;
}

/**
 * Inspect a browser tool call to determine whether it represents a Tier-2 state-mutating action.
 *
 * @param {string} toolName
 * @param {object|null} args
 * @returns {{ isMutating: boolean, buttonLabel: string, matchedIntent: string|null }}
 */
export function isMutationIntent(toolName, args = null) {
  const safeArgs = args && typeof args === 'object' ? args : {};
  const labelCandidates = [
    safeArgs.buttonLabel,
    safeArgs.label,
    safeArgs.ariaLabel,
    safeArgs.aria_label,
    safeArgs.name,
  ]
    .filter((v) => typeof v === 'string' && v.trim())
    .map((v) => v.trim());

  const selectorStr = typeof safeArgs.selector === 'string' ? safeArgs.selector.trim() : '';
  const textStr = typeof safeArgs.text === 'string' ? safeArgs.text.trim() : '';

  const fallbackLabel =
    labelCandidates[0] ||
    (toolName === 'browser_click' && textStr ? textStr : '') ||
    selectorStr ||
    (toolName === 'browser_press_key' ? `Press ${safeArgs.key || 'Enter'}` : toolName || 'Action');

  // Explicit state-mutating flag always triggers Tier-2 confirmation
  if (safeArgs.isStateMutating === true) {
    return {
      isMutating: true,
      buttonLabel: redactSecrets(fallbackLabel).slice(0, 120),
      matchedIntent: 'explicit_flag',
    };
  }

  // Only inspect browser mutation tools (click, type, press_key, select_option)
  if (!MUTATION_GUARDED_TOOLS.includes(toolName)) {
    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 1. browser_click: inspect label, buttonLabel, selector, text for submit/mutation intents
  if (toolName === 'browser_click') {
    if (selectorStr && SUBMIT_SELECTOR_REGEX.test(selectorStr)) {
      return {
        isMutating: true,
        buttonLabel: redactSecrets(fallbackLabel).slice(0, 120),
        matchedIntent: 'submit_selector',
      };
    }

    const inspectFields = [...labelCandidates, textStr, selectorStr].filter(Boolean);
    for (const field of inspectFields) {
      const m = field.match(MUTATION_KEYWORD_REGEX);
      if (m) {
        return {
          isMutating: true,
          buttonLabel: redactSecrets(fallbackLabel).slice(0, 120),
          matchedIntent: m[0].toLowerCase(),
        };
      }
    }

    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 2. browser_press_key: pressing Enter on a form with filled fields (excluding pure search inputs)
  if (toolName === 'browser_press_key') {
    const key = String(safeArgs.key || '').trim().toLowerCase();
    const isEnter = key === 'enter' || key === 'return';
    if (!isEnter) {
      return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
    }

    const filledCount = Array.isArray(safeArgs.filledFields)
      ? safeArgs.filledFields.length
      : safeArgs.filledFields && typeof safeArgs.filledFields === 'object'
        ? Object.keys(safeArgs.filledFields).length
        : 0;

    const isExplicitSearch =
      safeArgs.isSearch === true ||
      (filledCount === 0 &&
        !safeArgs.inForm &&
        !safeArgs.formFilled &&
        SEARCH_CONTEXT_REGEX.test([selectorStr, ...labelCandidates].join(' ')));

    if (isExplicitSearch) {
      return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
    }

    const selectorIsSubmit = Boolean(selectorStr && SUBMIT_SELECTOR_REGEX.test(selectorStr));
    const labelIsMutating = labelCandidates.some((l) => MUTATION_KEYWORD_REGEX.test(l));

    if (filledCount > 0 || safeArgs.inForm === true || safeArgs.formFilled === true || selectorIsSubmit || labelIsMutating) {
      return {
        isMutating: true,
        buttonLabel: redactSecrets(
          safeArgs.buttonLabel || safeArgs.label || `Submit via Enter (${selectorStr || 'form'})`
        ).slice(0, 120),
        matchedIntent: 'enter_on_filled_form',
      };
    }

    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 3. browser_type: safe for search boxes & normal form filling; pause only if auto-submitting a filled form
  if (toolName === 'browser_type') {
    const isSearchBox =
      safeArgs.isSearch === true ||
      SEARCH_CONTEXT_REGEX.test([selectorStr, ...labelCandidates].join(' '));

    if ((safeArgs.submit === true || safeArgs.pressEnter === true) && !isSearchBox) {
      const filledCount = Array.isArray(safeArgs.filledFields)
        ? safeArgs.filledFields.length
        : safeArgs.filledFields && typeof safeArgs.filledFields === 'object'
          ? Object.keys(safeArgs.filledFields).length
          : 0;
      if (safeArgs.submit === true || filledCount > 0 || safeArgs.inForm === true) {
        return {
          isMutating: true,
          buttonLabel: redactSecrets(
            safeArgs.buttonLabel || safeArgs.label || 'Submit Form (browser_type)'
          ).slice(0, 120),
          matchedIntent: 'type_and_submit',
        };
      }
    }

    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 4. browser_fill_form_batch: autonomous for non-sensitive fields; pause if submit requested
  if (toolName === 'browser_fill_form_batch') {
    if (safeArgs.submit === true) {
      return {
        isMutating: true,
        buttonLabel: redactSecrets(
          safeArgs.buttonLabel || safeArgs.label || 'Submit Form (browser_fill_form_batch)'
        ).slice(0, 120),
        matchedIntent: 'batch_fill_and_submit',
      };
    }
    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 5. browser_github_draft_review: safe local draft unless submit/merge/approve is requested
  if (toolName === 'browser_github_draft_review') {
    if (safeArgs.submit === true || safeArgs.merge === true || safeArgs.approve === true) {
      return {
        isMutating: true,
        buttonLabel: redactSecrets(
          safeArgs.buttonLabel || (safeArgs.merge ? 'Merge GitHub Pull Request' : 'Submit GitHub Review / Comment')
        ).slice(0, 120),
        matchedIntent: safeArgs.merge ? 'github_merge' : 'github_review_submit',
      };
    }
    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 6. browser_webmail_triage: read-only summarize or local draft only; hard HITL gate on Send or Delete
  if (toolName === 'browser_webmail_triage') {
    const mode = String(safeArgs.mode || 'summarize').toLowerCase();
    if (safeArgs.send === true || safeArgs.delete === true || mode === 'send' || mode === 'delete') {
      return {
        isMutating: true,
        buttonLabel: redactSecrets(
          safeArgs.buttonLabel || (safeArgs.delete || mode === 'delete' ? 'Delete Email Thread' : 'Send Email Reply')
        ).slice(0, 120),
        matchedIntent: safeArgs.delete || mode === 'delete' ? 'webmail_delete' : 'webmail_send',
      };
    }
    return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
  }

  // 7. browser_select_option: autonomous unless explicitly flagged `isStateMutating: true` (handled above)
  return { isMutating: false, buttonLabel: fallbackLabel, matchedIntent: null };
}

/**
 * Evaluate a browser or playbook action through Layer 3b Smart Two-Tier Autonomy Mutation Gate.
 *
 * @param {object} action
 * @param {string} [action.source]
 * @param {string} [action.toolName]
 * @param {string} [action.targetUrl]
 * @param {object|null} [action.args]
 * @param {boolean} [action.isScheduled]
 * @param {object|null} [action.metadata]
 * @param {object} [options]
 * @param {(url: string) => { sensitive: boolean, category?: string, reason?: string }} [options.isSensitivePortal]
 * @returns {{
 *   verdict: 'ALLOW' | 'REQUIRE_APPROVAL',
 *   requiresApproval: boolean,
 *   riskScore: number,
 *   ruleId: string | null,
 *   findings: Array<object>,
 *   reasons: string[],
 *   mutationPreview: object | null,
 *   isScheduled: boolean,
 * }}
 */
export function evaluateMutationGate(action = {}, options = {}) {
  const {
    source = 'agent',
    toolName = '',
    targetUrl = '',
    args = null,
    isScheduled = false,
    metadata = null,
  } = action;

  const scheduled = Boolean(
    isScheduled ||
      source === 'playbook_scheduler' ||
      metadata?.isScheduled === true
  );

  const safeArgs = args && typeof args === 'object' ? args : {};
  const effectiveUrl =
    targetUrl || safeArgs.url || safeArgs.targetUrl || safeArgs.href || '';
  const domain = extractDomain(effectiveUrl);

  // Hard-block sensitive credential fields inside browser_fill_form_batch
  if (toolName === 'browser_fill_form_batch' && Array.isArray(safeArgs.fields)) {
    const blockedFields = [];
    for (const field of safeArgs.fields) {
      if (!field || typeof field !== 'object') continue;
      const descriptor = [field.label, field.name, field.selector, field.type, field.autocomplete]
        .filter((v) => typeof v === 'string' && v.trim())
        .join(' ');
      if (SENSITIVE_FIELD_NAME_REGEX.test(descriptor)) {
        blockedFields.push(field.label || field.name || field.selector || 'sensitive_field');
      }
    }
    if (blockedFields.length > 0) {
      return {
        verdict: 'BLOCK',
        hardBlock: true,
        requiresApproval: false,
        riskScore: 95,
        ruleId: 'L3B-BATCH-SENSITIVE-FIELD-01',
        findings: [
          {
            ruleId: 'L3B-BATCH-SENSITIVE-FIELD-01',
            category: 'sensitive_form_field_block',
            severity: 'critical',
            score: 95,
            match: blockedFields.join(', ').slice(0, 120),
            detail: `browser_fill_form_batch refused sensitive credential/payment field(s): ${blockedFields.join(', ')}`,
          },
        ],
        reasons: [
          `[MutationGate:L3B-BATCH-SENSITIVE-FIELD-01] Blocked batch form fill targeting sensitive field(s): ${blockedFields.join(', ')}`,
        ],
        mutationPreview: null,
        isScheduled: scheduled,
      };
    }
  }

  const mutationCheck = isMutationIntent(toolName, safeArgs);
  const sensitiveCheck =
    scheduled && effectiveUrl && typeof options.isSensitivePortal === 'function'
      ? options.isSensitivePortal(effectiveUrl)
      : { sensitive: false };

  if (!mutationCheck.isMutating && !sensitiveCheck.sensitive) {
    return {
      verdict: 'ALLOW',
      hardBlock: false,
      requiresApproval: false,
      riskScore: 0,
      ruleId: null,
      findings: [],
      reasons: [],
      mutationPreview: null,
      isScheduled: scheduled,
    };
  }

  const filledFields = sanitizeFilledFields(
    safeArgs.filledFields || (toolName === 'browser_fill_form_batch' ? safeArgs.fields : null)
  );
  const buttonLabel = mutationCheck.isMutating
    ? mutationCheck.buttonLabel
    : sensitiveCheck.sensitive
      ? `Sensitive Portal (${sensitiveCheck.category || 'restricted'})`
      : toolName || 'Action';

  const targetDisplay = domain || effectiveUrl || 'current page';
  const summary = scheduled
    ? `${PLAYBOOK_FAILSAFE_REASON}: "${buttonLabel}" on ${targetDisplay}` +
      (filledFields.length > 0 ? ` (${filledFields.length} filled field(s))` : '')
    : `Confirm state-mutating action "${buttonLabel}" on ${targetDisplay}` +
      (filledFields.length > 0 ? ` with ${filledFields.length} filled field(s)` : '');

  const mutationPreview = {
    buttonLabel,
    targetUrl: effectiveUrl || '',
    domain,
    filledFields,
    isScheduled: scheduled,
    summary,
  };

  const findings = [];
  const reasons = [];
  let riskScore = 65;
  const primaryRuleId = 'L3B-MUTATION-SUBMIT-01';

  if (mutationCheck.isMutating) {
    findings.push({
      ruleId: primaryRuleId,
      category: 'state_mutating_action',
      severity: 'medium',
      score: 65,
      match: buttonLabel,
      detail: scheduled
        ? `${PLAYBOOK_FAILSAFE_REASON} (${buttonLabel})`
        : `Two-tier autonomy gate paused state-mutating action "${buttonLabel}" (intent: ${mutationCheck.matchedIntent}) for human confirmation`,
    });
    reasons.push(
      scheduled
        ? `${PLAYBOOK_FAILSAFE_REASON} (${buttonLabel})`
        : `[MutationGate:${primaryRuleId}] State-mutating action "${buttonLabel}" requires human approval before execution`
    );
  }

  if (scheduled && sensitiveCheck.sensitive) {
    riskScore = Math.max(riskScore, 70);
    findings.push({
      ruleId: 'L3B-PLAYBOOK-FAILSAFE-01',
      category: 'playbook_failsafe_sensitive_portal',
      severity: 'high',
      score: 70,
      match: domain || effectiveUrl,
      detail: `${PLAYBOOK_FAILSAFE_REASON}: sensitive portal (${sensitiveCheck.category || domain})`,
    });
    if (!reasons.some((r) => r.includes(PLAYBOOK_FAILSAFE_REASON))) {
      reasons.push(
        `${PLAYBOOK_FAILSAFE_REASON} on sensitive portal (${domain || effectiveUrl})`
      );
    }
  }

  return {
    verdict: 'REQUIRE_APPROVAL',
    requiresApproval: true,
    riskScore,
    ruleId: primaryRuleId,
    findings,
    reasons,
    mutationPreview,
    isScheduled: scheduled,
  };
}
