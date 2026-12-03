import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

function makeId(prefix = 'pb') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Lightweight zero-dependency schedule parser.
 * Accepts:
 *  - numeric ms interval (e.g., 60000)
 *  - shorthand string ("every 5m", "every 1h", "every 30s", "60000")
 *  - simple 5-field cron expression ("*\/5 * * * *", "0 9 * * *", "30 * * * *")
 * Returns `{ intervalMs, cron, nextRunAt }`.
 */
export function parsePlaybookSchedule(scheduleInput, fromMs = Date.now()) {
  if (scheduleInput === null || scheduleInput === undefined || scheduleInput === '') {
    return { intervalMs: null, cron: null, nextRunAt: null };
  }

  if (typeof scheduleInput === 'number' && Number.isFinite(scheduleInput) && scheduleInput > 0) {
    const intervalMs = Math.max(1000, Math.floor(scheduleInput));
    return {
      intervalMs,
      cron: null,
      nextRunAt: new Date(fromMs + intervalMs).toISOString(),
    };
  }

  const raw = String(scheduleInput).trim();
  if (!raw) {
    return { intervalMs: null, cron: null, nextRunAt: null };
  }

  // Pure numeric string -> ms
  if (/^\d+$/.test(raw)) {
    const intervalMs = Math.max(1000, Number(raw));
    return {
      intervalMs,
      cron: null,
      nextRunAt: new Date(fromMs + intervalMs).toISOString(),
    };
  }

  // Human shorthand: "every 5m", "15m", "2h", "30s", "1d"
  const humanMatch = raw.match(/^(?:every\s+)?(\d+)\s*(ms|s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/i);
  if (humanMatch) {
    const value = Number(humanMatch[1]);
    const unit = humanMatch[2].toLowerCase();
    let mult = 1000;
    if (unit === 'ms') mult = 1;
    else if (unit.startsWith('s')) mult = 1000;
    else if (unit.startsWith('m')) mult = 60 * 1000;
    else if (unit.startsWith('h')) mult = 60 * 60 * 1000;
    else if (unit.startsWith('d')) mult = 24 * 60 * 60 * 1000;
    const intervalMs = Math.max(1000, value * mult);
    return {
      intervalMs,
      cron: null,
      nextRunAt: new Date(fromMs + intervalMs).toISOString(),
    };
  }

  // Basic 5-field cron expression: min hour dom mon dow
  const parts = raw.split(/\s+/);
  if (parts.length === 5) {
    const [minField, hourField] = parts;
    const stepMin = minField.match(/^\*\/(\d+)$/);
    if (stepMin && hourField === '*') {
      const intervalMs = Math.max(60_000, Number(stepMin[1]) * 60_000);
      return {
        intervalMs,
        cron: raw,
        nextRunAt: new Date(fromMs + intervalMs).toISOString(),
      };
    }
    const stepHour = hourField.match(/^\*\/(\d+)$/);
    if (stepHour) {
      const intervalMs = Math.max(60 * 60_000, Number(stepHour[1]) * 60 * 60_000);
      return {
        intervalMs,
        cron: raw,
        nextRunAt: new Date(fromMs + intervalMs).toISOString(),
      };
    }
    // Fixed minute/hour daily schedule
    const next = computeNextDailyCron(minField, hourField, fromMs);
    return {
      intervalMs: null,
      cron: raw,
      nextRunAt: next.toISOString(),
    };
  }

  return { intervalMs: null, cron: raw, nextRunAt: null };
}

function computeNextDailyCron(minField, hourField, fromMs) {
  const base = new Date(fromMs + 60_000);
  base.setSeconds(0, 0);
  const targetMin = /^\d+$/.test(minField) ? Math.min(59, Math.max(0, Number(minField))) : base.getMinutes();
  const targetHour = /^\d+$/.test(hourField) ? Math.min(23, Math.max(0, Number(hourField))) : null;

  const candidate = new Date(base.getTime());
  candidate.setMinutes(targetMin, 0, 0);
  if (targetHour !== null) {
    candidate.setHours(targetHour);
    if (candidate.getTime() <= fromMs) {
      candidate.setDate(candidate.getDate() + 1);
    }
  } else if (candidate.getTime() <= fromMs) {
    candidate.setHours(candidate.getHours() + 1);
  }
  return candidate;
}

function extractDomainsFromStrings(values = []) {
  const domains = new Set();
  for (const val of values) {
    if (!val || typeof val !== 'string') continue;
    const matches = val.matchAll(/https?:\/\/([^/\s"'<>:]+)/gi);
    for (const m of matches) {
      if (m[1]) domains.add(m[1].toLowerCase());
    }
  }
  return Array.from(domains);
}

/**
 * PlaybookScheduler manages reusable AgentHarley v2.0 browser workflows ("Playbooks"),
 * durable run history, and a zero-dependency interval/cron ticker with Fail-Safe Pause
 * enforcement for unattended scheduled runs.
 */
export class PlaybookScheduler extends EventEmitter {
  constructor(options = {}) {
    super();
    this.storage = options.storage || null;
    this.orchestrator = options.orchestrator || null;
    this.bridgeHub = options.bridgeHub || null;
    this.mobileRelay = options.mobileRelay || null;
    this.tickIntervalMs = Math.max(250, Number(options.tickIntervalMs || 15_000));

    /** @type {Map<string, object>} */
    this.playbooks = new Map();
    /** @type {Array<object>} */
    this.runs = [];
    /** @type {Set<string>} */
    this._runningIds = new Set();
    /** @type {any} */
    this._timer = null;

    if (this.storage) {
      this.hydrateFromStorage(this.storage);
    }
    if (options.autoStart) {
      this.start();
    }
  }

  attachStorage(storage) {
    this.storage = storage || null;
    if (this.storage) {
      this.hydrateFromStorage(this.storage);
    }
  }

  hydrateFromStorage(storage = this.storage) {
    if (!storage) return;
    try {
      if (typeof storage.listPlaybooks === 'function') {
        const saved = storage.listPlaybooks() || [];
        for (const pb of saved) {
          if (pb?.id) {
            this.playbooks.set(pb.id, pb);
          }
        }
      }
      if (typeof storage.listPlaybookRuns === 'function') {
        const savedRuns = storage.listPlaybookRuns(null, 200) || [];
        const existingIds = new Set(this.runs.map((r) => r.id));
        for (const run of savedRuns) {
          if (run?.id && !existingIds.has(run.id)) {
            existingIds.add(run.id);
            this.runs.push(run);
          }
        }
        this.runs.sort((a, b) => Date.parse(b.startedAt || 0) - Date.parse(a.startedAt || 0));
        if (this.runs.length > 300) this.runs.length = 300;
      }
    } catch {
      // ignore hydration errors to keep startup resilient
    }
  }

  /**
   * Create or update a reusable Playbook.
   */
  savePlaybook({
    id = null,
    name,
    description = '',
    prompt,
    steps = [],
    target = 'auto',
    scheduleCronOrIntervalMs = null,
    scheduleIntervalMs = null,
    scheduleCron = null,
    schedule = null,
    enabled = undefined,
    scheduleEnabled = undefined,
    allowedDomains = [],
    failSafePause = true,
  } = {}) {
    const cleanName = String(name || '').trim();
    const cleanPrompt = String(prompt || '').trim();
    if (!cleanName) {
      throw Object.assign(new Error('Playbook name is required'), { statusCode: 400 });
    }
    if (!cleanPrompt) {
      throw Object.assign(new Error('Playbook prompt is required'), { statusCode: 400 });
    }

    const now = new Date().toISOString();
    const existing = id ? this.playbooks.get(id) : null;
    const playbookId = existing?.id || id || makeId('pb');

    const rawSchedule =
      scheduleCronOrIntervalMs ?? scheduleIntervalMs ?? scheduleCron ?? schedule ?? existing?.scheduleCronOrIntervalMs ?? null;
    const parsedSchedule = parsePlaybookSchedule(rawSchedule);

    const explicitEnabled = typeof enabled === 'boolean' ? enabled : typeof scheduleEnabled === 'boolean' ? scheduleEnabled : undefined;
    const isScheduledEnabled =
      typeof explicitEnabled === 'boolean'
        ? explicitEnabled
        : existing
          ? Boolean(existing.enabled)
          : Boolean(parsedSchedule.intervalMs || parsedSchedule.cron);

    const normalizedDomains = Array.isArray(allowedDomains)
      ? Array.from(new Set(allowedDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean)))
      : [];

    const playbook = {
      id: playbookId,
      name: cleanName.slice(0, 120),
      description: String(description || '').slice(0, 500),
      prompt: cleanPrompt,
      steps: Array.isArray(steps) ? steps : [],
      target: String(target || 'auto'),
      allowedDomains:
        normalizedDomains.length > 0 ? normalizedDomains : extractDomainsFromStrings([cleanPrompt]),
      scheduleCronOrIntervalMs: rawSchedule,
      scheduleIntervalMs: parsedSchedule.intervalMs,
      scheduleCron: parsedSchedule.cron,
      enabled: isScheduledEnabled,
      failSafePause: failSafePause !== false,
      nextRunAt: isScheduledEnabled ? parsedSchedule.nextRunAt : null,
      lastRunAt: existing?.lastRunAt || null,
      lastRunStatus: existing?.lastRunStatus || null,
      runCount: existing?.runCount || 0,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    this.playbooks.set(playbookId, playbook);
    this._persistPlaybook(playbook);

    if (this.bridgeHub) {
      this.bridgeHub.broadcastToDesktop({
        type: 'playbook.saved',
        playbook,
        timestamp: now,
      });
    }

    this.emit('playbook_saved', playbook);
    return playbook;
  }

  /**
   * Convert an existing completed task or chat session into a reusable Playbook.
   */
  createPlaybookFromTask(
    taskIdOrSessionId,
    { name = null, description = '', scheduleIntervalMs = null, scheduleCronOrIntervalMs = null, allowedDomains = [] } = {}
  ) {
    if (!taskIdOrSessionId) {
      throw Object.assign(new Error('taskId or sessionId is required'), { statusCode: 400 });
    }
    const trace = this.orchestrator?.findTaskTrace?.(taskIdOrSessionId) || null;
    if (!trace) {
      throw Object.assign(new Error(`Task or session "${taskIdOrSessionId}" not found`), { statusCode: 404 });
    }

    const toolSteps = (trace.steps || [])
      .filter((s) => s.kind === 'tool_call' && s.tool)
      .map((s) => ({
        tool: s.tool,
        args: s.args || {},
        summary: s.summary || '',
      }));

    const inferredDomains = extractDomainsFromStrings([
      trace.prompt || '',
      ...toolSteps.map((s) => s.args?.url || s.args?.targetUrl || ''),
    ]);

    const finalName =
      (name && String(name).trim()) ||
      `Playbook: ${String(trace.prompt || 'Saved Workflow').slice(0, 48)}`;

    const finalDesc =
      description ||
      `Saved from ${trace.taskId ? `task ${trace.taskId}` : `session ${trace.sessionId}`} (${toolSteps.length} recorded step${toolSteps.length === 1 ? '' : 's'}).`;

    return this.savePlaybook({
      name: finalName,
      description: finalDesc,
      prompt: trace.prompt,
      steps: toolSteps,
      target: trace.target || 'auto',
      scheduleCronOrIntervalMs: scheduleCronOrIntervalMs ?? scheduleIntervalMs ?? null,
      allowedDomains: allowedDomains.length > 0 ? allowedDomains : inferredDomains,
    });
  }

  getPlaybook(id) {
    if (!id) return null;
    return this.playbooks.get(id) || this.storage?.getPlaybook?.(id) || null;
  }

  listPlaybooks() {
    return Array.from(this.playbooks.values())
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0))
      .map((pb) => ({
        ...pb,
        recentRuns: this.listPlaybookRuns(pb.id, 5),
      }));
  }

  deletePlaybook(id) {
    const existed = this.playbooks.delete(id);
    if (this.storage && typeof this.storage.deletePlaybook === 'function') {
      try {
        this.storage.deletePlaybook(id);
      } catch {
        // ignore
      }
    }
    return existed;
  }

  /**
   * Update schedule interval/cron and enabled status for a Playbook.
   */
  schedulePlaybook(
    playbookId,
    { enabled, scheduleEnabled, scheduleCronOrIntervalMs, scheduleIntervalMs, scheduleCron, schedule } = {}
  ) {
    const existing = this.getPlaybook(playbookId);
    if (!existing) {
      return null;
    }

    const hasScheduleUpdate =
      scheduleCronOrIntervalMs !== undefined ||
      scheduleIntervalMs !== undefined ||
      scheduleCron !== undefined ||
      schedule !== undefined;

    const rawSchedule = hasScheduleUpdate
      ? (scheduleCronOrIntervalMs ?? scheduleIntervalMs ?? scheduleCron ?? schedule ?? null)
      : existing.scheduleCronOrIntervalMs;

    const parsed = parsePlaybookSchedule(rawSchedule);
    const explicitEnabled = typeof enabled === 'boolean' ? enabled : typeof scheduleEnabled === 'boolean' ? scheduleEnabled : undefined;
    const nextEnabled =
      typeof explicitEnabled === 'boolean'
        ? explicitEnabled
        : Boolean(parsed.intervalMs || parsed.cron);

    const updated = {
      ...existing,
      scheduleCronOrIntervalMs: rawSchedule,
      scheduleIntervalMs: parsed.intervalMs,
      scheduleCron: parsed.cron,
      enabled: nextEnabled,
      nextRunAt: nextEnabled ? parsed.nextRunAt : null,
      updatedAt: new Date().toISOString(),
    };

    this.playbooks.set(playbookId, updated);
    this._persistPlaybook(updated);

    if (this.bridgeHub) {
      this.bridgeHub.broadcastToDesktop({
        type: 'playbook.saved',
        playbook: updated,
        timestamp: updated.updatedAt,
      });
    }

    return updated;
  }

  /**
   * Execute a Playbook through AgentOrchestrator.
   * When `isScheduled: true`, enforces Fail-Safe Pause + Mobile Push via Firewall.
   */
  async runPlaybook(playbookId, { isScheduled = false, target = null, model = null, provider = null } = {}) {
    const playbook = this.getPlaybook(playbookId);
    if (!playbook) {
      return { ok: false, statusCode: 404, error: `Playbook "${playbookId}" not found` };
    }
    if (!this.orchestrator) {
      return { ok: false, statusCode: 503, error: 'AgentOrchestrator not initialized' };
    }

    const startedAtMs = Date.now();
    const startedAt = new Date(startedAtMs).toISOString();
    const runRecord = {
      id: makeId('pbrun'),
      playbookId: playbook.id,
      playbookName: playbook.name,
      isScheduled: Boolean(isScheduled),
      status: 'running',
      taskId: null,
      sessionId: null,
      approvalId: null,
      verdict: null,
      summary: '',
      stepCount: 0,
      startedAt,
      completedAt: null,
      durationMs: 0,
    };

    this._runningIds.add(playbook.id);
    this._recordRun(runRecord);

    if (this.bridgeHub) {
      this.bridgeHub.broadcastToDesktop({
        type: 'playbook.run_started',
        playbookId: playbook.id,
        playbookName: playbook.name,
        runId: runRecord.id,
        isScheduled: Boolean(isScheduled),
        timestamp: startedAt,
      });
    }

    try {
      const taskResult = await this.orchestrator.runTask({
        prompt: playbook.prompt,
        source: isScheduled ? 'playbook_scheduler' : 'playbook_manual',
        target: target || playbook.target || 'auto',
        model,
        provider,
        isScheduled: Boolean(isScheduled),
        metadata: {
          playbookId: playbook.id,
          playbookName: playbook.name,
          runId: runRecord.id,
          isScheduled: Boolean(isScheduled),
          playbookSteps: playbook.steps || [],
          allowedDomains: playbook.allowedDomains || [],
        },
      });

      const completedAt = new Date().toISOString();
      runRecord.status = taskResult.status || (taskResult.ok ? 'completed' : 'error');
      runRecord.taskId = taskResult.taskId || null;
      runRecord.sessionId = taskResult.sessionId || null;
      runRecord.approvalId = taskResult.approvalId || null;
      runRecord.verdict = taskResult.verdict || null;
      runRecord.summary = String(taskResult.reply || taskResult.error || '').slice(0, 500);
      runRecord.stepCount = Array.isArray(taskResult.steps) ? taskResult.steps.length : 0;
      runRecord.mutationPreview = taskResult.mutationPreview || null;
      runRecord.completedAt = completedAt;
      runRecord.durationMs = Date.now() - startedAtMs;

      this._recordRun(runRecord);

      // Update playbook run stats & nextRunAt
      const refreshedSchedule = playbook.enabled
        ? parsePlaybookSchedule(playbook.scheduleCronOrIntervalMs, Date.now())
        : { nextRunAt: null };
      playbook.lastRunAt = completedAt;
      playbook.lastRunStatus = runRecord.status;
      playbook.runCount = Number(playbook.runCount || 0) + 1;
      playbook.nextRunAt = playbook.enabled ? refreshedSchedule.nextRunAt : null;
      playbook.updatedAt = completedAt;
      this.playbooks.set(playbook.id, playbook);
      this._persistPlaybook(playbook);

      if (this.bridgeHub) {
        this.bridgeHub.broadcastToDesktop({
          type: 'playbook.run_completed',
          playbookId: playbook.id,
          playbookName: playbook.name,
          run: runRecord,
          isScheduled: Boolean(isScheduled),
          timestamp: completedAt,
        });
      }

      return {
        ok: Boolean(taskResult.ok),
        status: runRecord.status,
        requiresApproval: Boolean(taskResult.requiresApproval),
        approvalId: taskResult.approvalId || null,
        reply: taskResult.reply || '',
        summary: runRecord.summary,
        mutationPreview: taskResult.mutationPreview || null,
        playbook,
        run: runRecord,
        taskResult,
      };
    } catch (err) {
      const completedAt = new Date().toISOString();
      runRecord.status = 'error';
      runRecord.summary = err?.message || 'Playbook execution failed';
      runRecord.completedAt = completedAt;
      runRecord.durationMs = Date.now() - startedAtMs;
      this._recordRun(runRecord);

      return {
        ok: false,
        error: runRecord.summary,
        playbook,
        run: runRecord,
      };
    } finally {
      this._runningIds.delete(playbook.id);
    }
  }

  listPlaybookRuns(playbookId = null, limit = 50) {
    const max = Math.min(Math.max(Number(limit) || 50, 1), 200);
    if (this.storage && typeof this.storage.listPlaybookRuns === 'function') {
      try {
        const stored = this.storage.listPlaybookRuns(playbookId, max);
        if (Array.isArray(stored) && stored.length > 0) {
          return stored;
        }
      } catch {
        // fallback to in-memory
      }
    }
    const filtered = playbookId
      ? this.runs.filter((r) => r.playbookId === playbookId)
      : this.runs;
    return filtered.slice(0, max);
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.tick().catch(() => {
        // swallow unhandled rejection in background ticker
      });
    }, this.tickIntervalMs);
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  async tick(nowMs = Date.now()) {
    const triggered = [];
    for (const pb of this.playbooks.values()) {
      if (!pb.enabled || !pb.nextRunAt) continue;
      if (this._runningIds.has(pb.id)) continue;
      const dueMs = Date.parse(pb.nextRunAt);
      if (Number.isNaN(dueMs) || nowMs < dueMs) continue;

      // Advance nextRunAt immediately so overlapping ticks won't double-fire
      const next = parsePlaybookSchedule(pb.scheduleCronOrIntervalMs, nowMs);
      pb.nextRunAt = next.nextRunAt;
      this._persistPlaybook(pb);

      triggered.push(this.runPlaybook(pb.id, { isScheduled: true }));
    }
    if (triggered.length > 0) {
      return Promise.allSettled(triggered);
    }
    return [];
  }

  _persistPlaybook(playbook) {
    if (this.storage && typeof this.storage.savePlaybook === 'function') {
      try {
        this.storage.savePlaybook(playbook);
      } catch {
        // non-fatal
      }
    }
  }

  _recordRun(runRecord) {
    const idx = this.runs.findIndex((r) => r.id === runRecord.id);
    if (idx >= 0) {
      this.runs[idx] = { ...runRecord };
    } else {
      this.runs.unshift({ ...runRecord });
      if (this.runs.length > 300) this.runs.length = 300;
    }
    if (this.storage && typeof this.storage.savePlaybookRun === 'function') {
      try {
        this.storage.savePlaybookRun(runRecord);
      } catch {
        // non-fatal
      }
    }
  }
}
