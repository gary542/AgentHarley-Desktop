/**
 * Harley Model Hub — Task-Aware ModelRouter with Automatic Failover Chain
 *
 * Supports routing modes:
 *   - `auto` / `reasoning` / `fast` / `coding` / `vision` / `audio`
 *   - `free-only` (strictly free cloud + local models; never spends paid API quota)
 *   - `privacy-local` (strictly local Ollama / LM Studio / Harley Local Core; zero external egress)
 *
 * Automatically fails over across Frontier -> Subscription -> Free -> Local on 429/5xx/error,
 * tracks per-provider health & cooldowns, and supports live provider/model discovery.
 *
 * Pure Node 23 ESM, zero third-party dependencies.
 */

import { PROVIDERS, MODEL_CATALOG, getProviderMeta } from './catalog.mjs';
import { SecretVault } from './vault.mjs';
import {
  invokeOpenAICompatible,
  invokeAnthropic,
  invokeGemini,
  invokeHuggingFace,
  invokeHarleyLocalCore,
  transcribeAudioWithProvider,
  discoverLocalProviders,
} from './providers.mjs';
import { discoverSubscriptions, invokeSubscriptionBridge } from './subscription-bridge.mjs';

const TIER_ORDER_DEFAULT = { frontier: 0, subscription: 1, free: 2, local: 3 };
const TIER_ORDER_FREE = { free: 0, local: 1, subscription: 99, frontier: 99 };
const TIER_ORDER_LOCAL = { local: 0, free: 99, subscription: 99, frontier: 99 };

export const ROUTING_MODES = Object.freeze([
  'auto',
  'reasoning',
  'fast',
  'coding',
  'vision',
  'audio',
  'free-only',
  'privacy-local',
]);

/**
 * Normalize multi-turn conversation messages so assistant `toolCalls` / `tool_calls`
 * and `role: 'tool'` results (`toolCallId`, `name`, `content`) pass consistently
 * to OpenAI-compatible, Anthropic, Gemini, and Harley Local Core adapters.
 */
export function normalizeConversationMessages(messages = []) {
  return (messages || []).filter(Boolean).map((m) => {
    if (m.role === 'tool') {
      const normalized = {
        role: 'tool',
        toolCallId: m.toolCallId || m.tool_call_id || 'call_0',
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''),
      };
      if (m.name) normalized.name = m.name;
      return normalized;
    }

    if (m.role === 'assistant') {
      const rawCalls = Array.isArray(m.toolCalls)
        ? m.toolCalls
        : Array.isArray(m.tool_calls)
          ? m.tool_calls
          : null;
      const normalized = {
        role: 'assistant',
        content: m.content == null ? '' : (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)),
      };
      if (rawCalls && rawCalls.length > 0) {
        normalized.toolCalls = rawCalls.map((tc, idx) => {
          const fnName = tc.function?.name || tc.name || `tool_${idx}`;
          const rawArgs = tc.function?.arguments ?? tc.arguments ?? tc.input ?? tc.args ?? {};
          let parsedArgs = rawArgs;
          if (typeof rawArgs === 'string') {
            try {
              parsedArgs = JSON.parse(rawArgs);
            } catch {
              parsedArgs = {};
            }
          }
          return {
            id: tc.id || `call_${idx}`,
            name: fnName,
            arguments: parsedArgs && typeof parsedArgs === 'object' ? parsedArgs : {},
          };
        });
      }
      return normalized;
    }

    return {
      role: m.role || 'user',
      content: m.content == null ? '' : (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)),
    };
  });
}

/**
 * Build a canonical multi-turn assistant message from a `router.complete()` response.
 */
export function createAssistantToolMessage(response = {}) {
  const msg = {
    role: 'assistant',
    content: response.content || '',
  };
  if (Array.isArray(response.toolCalls) && response.toolCalls.length > 0) {
    msg.toolCalls = response.toolCalls.map((tc) => ({
      id: tc.id,
      name: tc.name,
      arguments: tc.arguments || {},
    }));
  }
  return msg;
}

/**
 * Build a canonical multi-turn `role: 'tool'` observation message.
 */
export function createToolResultMessage({ toolCallId, name = '', content = '' } = {}) {
  const msg = {
    role: 'tool',
    toolCallId: toolCallId || 'call_0',
    content: typeof content === 'string' ? content : JSON.stringify(content ?? ''),
  };
  if (name) msg.name = name;
  return msg;
}

export class ModelRouter {
  constructor(options = {}) {
    this.vault = options.vault || new SecretVault(options.vaultOptions || {});
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.execFn = options.execFn || undefined;
    this.cooldownMs = options.cooldownMs ?? 60_000;

    /** @type {Array<object>} */
    this.discoveredLocalModels = [];
    /** @type {Map<string, object>} */
    this.subscriptionStatuses = new Map();
    /** @type {Map<string, { enabled?: boolean, baseUrl?: string, defaultModel?: string }>} */
    this.providerOverrides = new Map();
    /** @type {Map<string, { healthy: boolean, failures: number, lastError: string|null, cooldownUntil: number, lastLatencyMs: number|null }>} */
    this.health = new Map();

    this.routingConfig = {
      defaultMode: options.defaultMode || 'auto',
      preferredModelId: options.preferredModelId || null,
      fallbackOrder: options.fallbackOrder || ['frontier', 'subscription', 'free', 'local'],
      allowLocalFallback: options.allowLocalFallback !== false,
    };
  }

  _allModels() {
    return [...MODEL_CATALOG, ...this.discoveredLocalModels];
  }

  _getProviderConfig(providerId) {
    const base = PROVIDERS[providerId];
    if (!base) return null;
    const override = this.providerOverrides.get(providerId) || {};
    return {
      ...base,
      ...override,
      enabled: override.enabled !== false,
    };
  }

  _isProviderReady(providerId) {
    const cfg = this._getProviderConfig(providerId);
    if (!cfg || !cfg.enabled) return false;

    if (providerId === 'harley-local') return true;
    if (providerId === 'ollama' || providerId === 'lmstudio') {
      return this.discoveredLocalModels.some((m) => m.provider === providerId);
    }
    if (cfg.tier === 'subscription') {
      const sub = this.subscriptionStatuses.get(providerId);
      if (sub?.available) return true;
      if (providerId === 'github-copilot' && this.vault.hasKey('github-copilot')) return true;
      return false;
    }
    if (cfg.requiresKey) {
      return this.vault.hasKey(providerId);
    }
    return true;
  }

  _isInCooldown(providerId, now = Date.now()) {
    const h = this.health.get(providerId);
    if (!h) return false;
    return h.cooldownUntil > now;
  }

  _recordSuccess(providerId, latencyMs) {
    this.health.set(providerId, {
      healthy: true,
      failures: 0,
      lastError: null,
      cooldownUntil: 0,
      lastLatencyMs: latencyMs,
      lastCheckedAt: new Date().toISOString(),
    });
  }

  _recordFailure(providerId, error, isRateLimit = false) {
    const prev = this.health.get(providerId) || { failures: 0 };
    const failures = prev.failures + 1;
    const cooldownDuration = isRateLimit ? this.cooldownMs : Math.min(this.cooldownMs, failures * 15_000);
    this.health.set(providerId, {
      healthy: false,
      failures,
      lastError: error?.message || String(error),
      cooldownUntil: Date.now() + cooldownDuration,
      lastLatencyMs: prev.lastLatencyMs ?? null,
      lastCheckedAt: new Date().toISOString(),
    });
  }

  /**
   * Configure a provider's API key (encrypted in SecretVault), custom baseUrl, or enabled toggle.
   */
  configureProvider(providerId, { apiKey, baseUrl, enabled, defaultModel } = {}) {
    const id = String(providerId || '').trim().toLowerCase();
    if (!PROVIDERS[id]) {
      throw new Error(`Unknown provider: ${providerId}`);
    }

    let keyInfo = this.vault.getKeyInfo(id);
    if (apiKey !== undefined) {
      if (apiKey === null || apiKey === '') {
        this.vault.deleteKey(id);
        keyInfo = this.vault.getKeyInfo(id);
      } else {
        keyInfo = this.vault.setKey(id, apiKey);
      }
    }

    const prev = this.providerOverrides.get(id) || {};
    const next = { ...prev };
    if (baseUrl !== undefined) next.baseUrl = baseUrl;
    if (enabled !== undefined) next.enabled = Boolean(enabled);
    if (defaultModel !== undefined) next.defaultModel = defaultModel;
    this.providerOverrides.set(id, next);

    // Clear cooldown on fresh configuration
    this.health.delete(id);

    return {
      provider: id,
      configured: this._isProviderReady(id),
      keyInfo,
      overrides: next,
    };
  }

  getRoutingConfig() {
    return { ...this.routingConfig };
  }

  setRoutingConfig(patch = {}) {
    if (patch.defaultMode && ROUTING_MODES.includes(patch.defaultMode)) {
      this.routingConfig.defaultMode = patch.defaultMode;
    }
    if (patch.preferredModelId !== undefined) {
      this.routingConfig.preferredModelId = patch.preferredModelId || null;
    }
    if (Array.isArray(patch.fallbackOrder) && patch.fallbackOrder.length > 0) {
      this.routingConfig.fallbackOrder = patch.fallbackOrder;
    }
    if (patch.allowLocalFallback !== undefined) {
      this.routingConfig.allowLocalFallback = Boolean(patch.allowLocalFallback);
    }
    return this.getRoutingConfig();
  }

  /**
   * Discover local Ollama/LM Studio models and local CLI subscriptions in parallel.
   */
  async discoverAll(options = {}) {
    const [localRes, subs] = await Promise.all([
      discoverLocalProviders({
        ollamaUrl: this.providerOverrides.get('ollama')?.baseUrl?.replace(/\/v1$/, '') || options.ollamaUrl || 'http://127.0.0.1:11434',
        lmStudioUrl: this.providerOverrides.get('lmstudio')?.baseUrl?.replace(/\/v1$/, '') || options.lmStudioUrl || 'http://127.0.0.1:1234',
        timeoutMs: options.timeoutMs ?? 1500,
        fetchImpl: this.fetchImpl,
      }),
      discoverSubscriptions({
        timeoutMs: options.timeoutMs ?? 2000,
        execFn: this.execFn,
        githubToken: this.vault.getKey('github-copilot') || '',
      }),
    ]);

    this.discoveredLocalModels = localRes.models;
    this.subscriptionStatuses.clear();
    for (const sub of subs) {
      this.subscriptionStatuses.set(sub.id, sub);
    }

    return {
      localProviders: localRes.statuses,
      discoveredLocalModels: localRes.models,
      subscriptions: subs,
      totalAvailableModels: this.getModels({ configuredOnly: true }).length,
    };
  }

  /**
   * List all catalog + discovered models annotated with live availability & key status.
   */
  getModels({ tier = null, capability = null, configuredOnly = false } = {}) {
    let list = this._allModels().map((m) => {
      const pMeta = this._getProviderConfig(m.provider);
      const ready = this._isProviderReady(m.provider);
      const h = this.health.get(m.provider);
      return {
        ...m,
        providerName: pMeta?.name || m.provider,
        available: ready,
        healthy: h ? h.healthy : true,
        inCooldown: this._isInCooldown(m.provider),
        keyInfo: this.vault.getKeyInfo(m.provider),
      };
    });

    if (tier && tier !== 'all') {
      list = list.filter((m) => m.tier === tier);
    }
    if (capability) {
      list = list.filter((m) => m.capabilities.includes(capability));
    }
    if (configuredOnly) {
      list = list.filter((m) => m.available);
    }
    return list;
  }

  getProvidersStatus() {
    return Object.values(PROVIDERS).map((p) => {
      const cfg = this._getProviderConfig(p.id);
      const sub = this.subscriptionStatuses.get(p.id) || null;
      const health = this.health.get(p.id) || { healthy: true, failures: 0, lastError: null, cooldownUntil: 0 };
      const models = this._allModels().filter((m) => m.provider === p.id);
      return {
        id: p.id,
        name: p.name,
        tier: p.tier,
        free: p.free,
        local: Boolean(p.local),
        requiresKey: p.requiresKey,
        envVar: p.envVar || null,
        baseUrl: cfg.baseUrl || null,
        enabled: cfg.enabled,
        available: this._isProviderReady(p.id),
        keyInfo: this.vault.getKeyInfo(p.id),
        subscription: sub,
        health,
        modelCount: models.length,
        description: p.description,
      };
    });
  }

  /**
   * Build the ordered failover candidate chain for a given task / mode / preferred model.
   */
  selectCandidates({ task = 'auto', modelId = null, requireTools = false } = {}) {
    const mode = task || this.routingConfig.defaultMode || 'auto';
    const all = this._allModels();
    const candidates = [];
    const seen = new Set();

    const addCandidate = (model) => {
      if (!model || seen.has(model.id)) return;
      if (!this._isProviderReady(model.provider)) return;
      if (this._isInCooldown(model.provider) && model.id !== 'harley-local-core') return;
      seen.add(model.id);
      candidates.push(model);
    };

    // 1. Explicit model override first (if ready)
    const explicitId = modelId || this.routingConfig.preferredModelId;
    if (explicitId) {
      const explicit = all.find((m) => m.id === explicitId);
      if (explicit) {
        const permittedByMode =
          (mode !== 'free-only' || explicit.free) &&
          (mode !== 'privacy-local' || explicit.local);
        if (permittedByMode) addCandidate(explicit);
      }
    }

    // 2. Filter pool by mode & capability
    let pool = all.filter((m) => {
      if (!this._isProviderReady(m.provider)) return false;
      if (this._isInCooldown(m.provider) && m.id !== 'harley-local-core') return false;
      if (mode === 'free-only' && !m.free) return false;
      if (mode === 'privacy-local' && !m.local) return false;
      if (mode === 'audio') return m.capabilities.includes('audio');
      if (m.capabilities.length === 1 && m.capabilities[0] === 'audio') return false; // skip STT-only models for chat
      if (['reasoning', 'fast', 'coding', 'vision'].includes(mode) && !m.capabilities.includes(mode)) {
        return false;
      }
      if (requireTools && !m.capabilities.includes('tools') && m.id !== 'harley-local-core') {
        return false;
      }
      return true;
    });

    // If strict capability filter left nothing except fallback, relax to general chat models within privacy/free bounds
    if (pool.length === 0 && mode !== 'audio') {
      pool = all.filter((m) => {
        if (!this._isProviderReady(m.provider)) return false;
        if (mode === 'free-only' && !m.free) return false;
        if (mode === 'privacy-local' && !m.local) return false;
        return m.capabilities.includes('chat');
      });
    }

    const tierRank =
      mode === 'privacy-local'
        ? TIER_ORDER_LOCAL
        : mode === 'free-only'
          ? TIER_ORDER_FREE
          : Object.fromEntries(this.routingConfig.fallbackOrder.map((t, i) => [t, i]));

    pool.sort((a, b) => {
      const ta = tierRank[a.tier] ?? 50;
      const tb = tierRank[b.tier] ?? 50;
      if (ta !== tb) return ta - tb;
      return (b.priority || 0) - (a.priority || 0);
    });

    for (const m of pool) addCandidate(m);

    // Always append harley-local-core at the tail as guaranteed resilience fallback (for non-audio tasks)
    if (this.routingConfig.allowLocalFallback && mode !== 'audio') {
      const localCore = all.find((m) => m.id === 'harley-local-core');
      if (localCore) addCandidate(localCore);
    }

    return candidates;
  }

  async _invokeModel(model, { messages, tools, temperature, maxTokens, timeoutMs }) {
    const providerCfg = this._getProviderConfig(model.provider);
    if (!providerCfg) throw new Error(`Missing provider metadata for ${model.provider}`);

    if (providerCfg.apiFormat === 'local-core') {
      return invokeHarleyLocalCore({ messages, tools });
    }

    if (providerCfg.apiFormat === 'cli-bridge') {
      return invokeSubscriptionBridge(model.provider, {
        messages,
        model: model.apiModel,
        githubToken: this.vault.getKey('github-copilot') || '',
        timeoutMs,
        execFn: this.execFn,
        fetchImpl: this.fetchImpl,
      });
    }

    const apiKey = this.vault.getKey(model.provider) || '';
    if (providerCfg.apiFormat === 'anthropic') {
      return invokeAnthropic({
        baseUrl: providerCfg.baseUrl,
        apiKey,
        model: model.apiModel,
        messages,
        tools,
        temperature,
        maxTokens,
        timeoutMs,
        fetchImpl: this.fetchImpl,
      });
    }

    if (providerCfg.apiFormat === 'gemini') {
      return invokeGemini({
        baseUrl: providerCfg.baseUrl,
        apiKey,
        model: model.apiModel,
        messages,
        tools,
        temperature,
        maxTokens,
        provider: model.provider,
        timeoutMs,
        fetchImpl: this.fetchImpl,
      });
    }

    if (providerCfg.apiFormat === 'huggingface') {
      return invokeHuggingFace({
        baseUrl: providerCfg.baseUrl,
        apiKey,
        model: model.apiModel,
        messages,
        tools,
        temperature,
        maxTokens,
        timeoutMs,
        fetchImpl: this.fetchImpl,
      });
    }

    // Default: OpenAI-compatible
    return invokeOpenAICompatible({
      baseUrl: providerCfg.baseUrl,
      apiKey,
      model: model.apiModel,
      messages,
      tools,
      temperature,
      maxTokens,
      extraHeaders: providerCfg.extraHeaders || {},
      provider: model.provider,
      timeoutMs,
      fetchImpl: this.fetchImpl,
    });
  }

  /**
   * Execute a chat / tool-calling request with automatic failover across the candidate chain.
   */
  async complete({
    messages = [],
    tools = [],
    task = 'auto',
    modelId = null,
    temperature = 0.2,
    maxTokens = 2048,
    timeoutMs = 30_000,
    requireTools = false,
  } = {}) {
    const candidates = this.selectCandidates({ task, modelId, requireTools });
    if (candidates.length === 0) {
      throw new Error(`No available models found for routing mode "${task}"`);
    }

    const normalizedMessages = normalizeConversationMessages(messages);
    const attempts = [];
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const t0 = Date.now();
      try {
        const res = await this._invokeModel(candidate, {
          messages: normalizedMessages,
          tools,
          temperature,
          maxTokens,
          timeoutMs,
        });
        const latencyMs = Date.now() - t0;
        this._recordSuccess(candidate.provider, latencyMs);
        attempts.push({ model: candidate.id, provider: candidate.provider, ok: true, latencyMs });

        return {
          ...res,
          modelId: candidate.id,
          tier: candidate.tier,
          free: candidate.free,
          latencyMs,
          failoverUsed: i > 0,
          attempts,
        };
      } catch (err) {
        const latencyMs = Date.now() - t0;
        this._recordFailure(candidate.provider, err, Boolean(err.rateLimited || err.status === 429));
        attempts.push({
          model: candidate.id,
          provider: candidate.provider,
          ok: false,
          latencyMs,
          error: err.message,
        });
      }
    }

    const summary = attempts.map((a) => `${a.model}: ${a.error}`).join('; ');
    throw new Error(`All candidate models failed (${attempts.length} attempts): ${summary}`);
  }

  /**
   * Transcribe voice notes via Groq Whisper Free -> OpenAI Whisper -> Gemini Audio -> Local Fallback.
   */
  async transcribeAudio({
    audioBuffer = null,
    base64Audio = '',
    mimeType = 'audio/m4a',
    filename = 'voice-note.m4a',
    transcriptHint = '',
    preferredProvider = null,
    timeoutMs = 30_000,
  } = {}) {
    const chain = [];
    if (preferredProvider) chain.push(preferredProvider);
    for (const p of ['groq', 'openai', 'gemini-free', 'gemini']) {
      if (!chain.includes(p) && this.vault.hasKey(p)) {
        chain.push(p);
      }
    }
    chain.push('local');

    const attempts = [];
    for (const provider of chain) {
      const t0 = Date.now();
      try {
        const res = await transcribeAudioWithProvider({
          provider,
          apiKey: provider === 'local' ? '' : this.vault.getKey(provider) || '',
          audioBuffer,
          base64Audio,
          mimeType,
          filename,
          transcriptHint,
          timeoutMs,
          fetchImpl: this.fetchImpl,
        });
        const latencyMs = Date.now() - t0;
        if (provider !== 'local') this._recordSuccess(provider, latencyMs);
        return { ...res, latencyMs, attempts };
      } catch (err) {
        attempts.push({ provider, error: err.message });
        if (provider !== 'local') this._recordFailure(provider, err, false);
      }
    }

    return {
      text: transcriptHint || '',
      provider: 'harley-local',
      model: 'harley-local-stt-fallback',
      engine: 'local-fallback',
      attempts,
    };
  }

  /**
   * Test connectivity & credentials for a specific provider or model.
   */
  async testProvider(providerId, { modelId = null, timeoutMs = 15_000 } = {}) {
    const meta = getProviderMeta(providerId);
    if (!meta) {
      return { ok: false, provider: providerId, message: `Unknown provider: ${providerId}` };
    }
    if (!this._isProviderReady(providerId)) {
      return {
        ok: false,
        provider: providerId,
        message: meta.requiresKey
          ? `Missing API key for ${meta.name} (${meta.envVar || 'configure in vault'})`
          : `${meta.name} is not currently detected/running`,
      };
    }

    const model =
      (modelId && this._allModels().find((m) => m.id === modelId)) ||
      this._allModels().find((m) => m.provider === providerId && m.capabilities.includes('chat'));

    if (!model) {
      return { ok: false, provider: providerId, message: `No chat-capable model found for ${providerId}` };
    }

    const t0 = Date.now();
    try {
      const res = await this._invokeModel(model, {
        messages: [{ role: 'user', content: 'Respond with OK.' }],
        tools: [],
        temperature: 0,
        maxTokens: 16,
        timeoutMs,
      });
      const latencyMs = Date.now() - t0;
      this._recordSuccess(providerId, latencyMs);
      return {
        ok: true,
        provider: providerId,
        model: model.id,
        latencyMs,
        sample: String(res.content || '').slice(0, 80),
        message: `Connected to ${meta.name} (${model.id}) in ${latencyMs}ms`,
      };
    } catch (err) {
      const latencyMs = Date.now() - t0;
      this._recordFailure(providerId, err, Boolean(err.rateLimited));
      return {
        ok: false,
        provider: providerId,
        model: model.id,
        latencyMs,
        message: err.message,
      };
    }
  }

  getHealth() {
    const out = {};
    for (const [k, v] of this.health.entries()) {
      out[k] = { ...v, inCooldown: this._isInCooldown(k) };
    }
    return out;
  }
}

export function createModelRouter(options = {}) {
  return new ModelRouter(options);
}
