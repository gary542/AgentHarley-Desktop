/**
 * Harley Model Hub — Real HTTP Provider Adapters, Audio Transcription & Harley Local Core
 *
 * Zero third-party dependencies (Node 23 native `fetch`, `FormData`, `Blob`).
 */

import crypto from 'node:crypto';

function safeJsonParse(val) {
  if (val && typeof val === 'object') return val;
  try {
    return JSON.parse(String(val || '{}'));
  } catch {
    return {};
  }
}

async function fetchWithTimeout(fetchImpl, url, init = {}, timeoutMs = 30_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeToolsForOpenAI(tools = []) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((t) => {
    if (t.type === 'function' && t.function) return t;
    return {
      type: 'function',
      function: {
        name: t.name,
        description: t.description || '',
        parameters: t.parameters || t.inputSchema || { type: 'object', properties: {} },
      },
    };
  });
}

function normalizeToolsForAnthropic(tools = []) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((t) => {
    const fn = t.function || t;
    return {
      name: fn.name,
      description: fn.description || '',
      input_schema: fn.parameters || fn.inputSchema || { type: 'object', properties: {} },
    };
  });
}

function normalizeToolsForGemini(tools = []) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return [
    {
      functionDeclarations: tools.map((t) => {
        const fn = t.function || t;
        return {
          name: fn.name,
          description: fn.description || '',
          parameters: fn.parameters || fn.inputSchema || { type: 'object', properties: {} },
        };
      }),
    },
  ];
}

/**
 * OpenAI-Compatible Chat Completions adapter
 * Supports: OpenAI, xAI, DeepSeek, Groq, OpenRouter, Mistral, Perplexity,
 *           GitHub Models, Cerebras, Ollama, LM Studio.
 */
export async function invokeOpenAICompatible({
  baseUrl,
  apiKey = '',
  model,
  messages = [],
  tools = [],
  temperature = 0.2,
  maxTokens = 2048,
  extraHeaders = {},
  provider = 'openai',
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
}) {
  const cleanBase = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : `${cleanBase}/chat/completions`;

  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const body = {
    model,
    messages: messages.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool',
          tool_call_id: m.toolCallId || m.tool_call_id || 'call_0',
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        };
      }
      return {
        role: m.role,
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      };
    }),
  };

  // Reasoning models (o3, o4-mini, deepseek-reasoner) may disallow temperature
  if (!/^(?:o1|o3|o4|deepseek-reasoner)/i.test(model)) {
    body.temperature = temperature;
  }
  if (maxTokens) {
    body.max_tokens = maxTokens;
  }

  const normalizedTools = normalizeToolsForOpenAI(tools);
  if (normalizedTools) {
    body.tools = normalizedTools;
    body.tool_choice = 'auto';
  }

  const resp = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    { method: 'POST', headers, body: JSON.stringify(body) },
    timeoutMs
  );

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`${provider} HTTP ${resp.status}: ${errText.slice(0, 300)}`);
    err.status = resp.status;
    err.rateLimited = resp.status === 429;
    throw err;
  }

  const data = await resp.json();
  const msg = data.choices?.[0]?.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc) => ({
    id: tc.id || `tc_${crypto.randomBytes(4).toString('hex')}`,
    name: tc.function?.name,
    arguments: safeJsonParse(tc.function?.arguments),
  }));

  return {
    content: msg.content || '',
    reasoning: msg.reasoning_content || null,
    toolCalls,
    model: data.model || model,
    provider,
    usage: {
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
    },
  };
}

/**
 * Anthropic Messages API adapter (`POST /v1/messages`).
 */
export async function invokeAnthropic({
  baseUrl = 'https://api.anthropic.com/v1',
  apiKey,
  model,
  messages = [],
  tools = [],
  temperature = 0.2,
  maxTokens = 2048,
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) throw new Error('Anthropic API key is required');

  const systemParts = [];
  const chatMessages = [];
  for (const m of messages) {
    if (m.role === 'system') {
      systemParts.push(typeof m.content === 'string' ? m.content : JSON.stringify(m.content));
    } else if (m.role === 'tool') {
      chatMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: m.toolCallId || m.tool_call_id || 'tool_0',
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
          },
        ],
      });
    } else {
      chatMessages.push({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      });
    }
  }

  const body = {
    model,
    max_tokens: maxTokens,
    temperature,
    messages: chatMessages.length ? chatMessages : [{ role: 'user', content: 'Hello' }],
  };
  if (systemParts.length) {
    body.system = systemParts.join('\n\n');
  }
  const anthropicTools = normalizeToolsForAnthropic(tools);
  if (anthropicTools) {
    body.tools = anthropicTools;
  }

  const endpoint = `${String(baseUrl).replace(/\/+$/, '')}/messages`;
  const resp = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    },
    timeoutMs
  );

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`anthropic HTTP ${resp.status}: ${errText.slice(0, 300)}`);
    err.status = resp.status;
    err.rateLimited = resp.status === 429;
    throw err;
  }

  const data = await resp.json();
  const blocks = Array.isArray(data.content) ? data.content : [];
  const textParts = [];
  const toolCalls = [];

  for (const b of blocks) {
    if (b.type === 'text' && b.text) {
      textParts.push(b.text);
    } else if (b.type === 'tool_use') {
      toolCalls.push({
        id: b.id || `tc_${crypto.randomBytes(4).toString('hex')}`,
        name: b.name,
        arguments: b.input || {},
      });
    }
  }

  return {
    content: textParts.join('\n'),
    toolCalls,
    model: data.model || model,
    provider: 'anthropic',
    usage: {
      promptTokens: data.usage?.input_tokens ?? 0,
      completionTokens: data.usage?.output_tokens ?? 0,
    },
  };
}

/**
 * Google Gemini `generateContent` API adapter (used by both Gemini Paid & Gemini Free Tier).
 */
export async function invokeGemini({
  baseUrl = 'https://generativelanguage.googleapis.com/v1beta',
  apiKey,
  model,
  messages = [],
  tools = [],
  temperature = 0.2,
  maxTokens = 2048,
  provider = 'gemini',
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) throw new Error('Gemini API key is required');

  const systemParts = [];
  const contents = [];
  for (const m of messages) {
    const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
    if (m.role === 'system') {
      systemParts.push({ text });
    } else if (m.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [{ text: `[Tool Result ${m.name || ''}]: ${text}` }],
      });
    } else {
      contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text }],
      });
    }
  }

  const body = {
    contents: contents.length ? contents : [{ role: 'user', parts: [{ text: 'Hello' }] }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
    },
  };
  if (systemParts.length) {
    body.systemInstruction = { parts: systemParts };
  }
  const geminiTools = normalizeToolsForGemini(tools);
  if (geminiTools) {
    body.tools = geminiTools;
  }

  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const endpoint = `${cleanBase}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const resp = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    timeoutMs
  );

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`${provider} HTTP ${resp.status}: ${errText.slice(0, 300)}`);
    err.status = resp.status;
    err.rateLimited = resp.status === 429;
    throw err;
  }

  const data = await resp.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const textParts = [];
  const toolCalls = [];

  for (const p of parts) {
    if (p.text) textParts.push(p.text);
    if (p.functionCall) {
      toolCalls.push({
        id: `tc_${crypto.randomBytes(4).toString('hex')}`,
        name: p.functionCall.name,
        arguments: p.functionCall.args || {},
      });
    }
  }

  return {
    content: textParts.join('\n'),
    toolCalls,
    model,
    provider,
    usage: {
      promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
      completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
    },
  };
}

/**
 * Hugging Face Serverless Inference API adapter (OpenAI-compatible router endpoint).
 */
export async function invokeHuggingFace({
  baseUrl = 'https://router.huggingface.co/v1',
  apiKey,
  model,
  messages = [],
  tools = [],
  temperature = 0.2,
  maxTokens = 1024,
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey) throw new Error('Hugging Face HF_TOKEN is required');
  return invokeOpenAICompatible({
    baseUrl,
    apiKey,
    model,
    messages,
    tools,
    temperature,
    maxTokens,
    provider: 'huggingface',
    timeoutMs,
    fetchImpl,
  });
}

/**
 * Built-in Harley Local Autonomous Engine (`harley-local-core`).
 * Zero-key deterministic planner & tool-caller so Harley works out of the box
 * for offline demos, local testing, and emergency fallback.
 */
export async function invokeHarleyLocalCore({ messages = [], tools = [] } = {}) {
  const toolNames = new Set((tools || []).map((t) => (t.function ? t.function.name : t.name)));
  const toolResults = messages.filter((m) => m.role === 'tool');
  const userMessages = messages.filter((m) => m.role === 'user');
  const lastUser = userMessages.length ? String(userMessages[userMessages.length - 1].content || '') : '';

  // If tool results already returned, synthesize a crisp final summary without looping
  if (toolResults.length > 0) {
    const latestTool = toolResults[toolResults.length - 1];
    const preview =
      typeof latestTool.content === 'string'
        ? latestTool.content.slice(0, 600)
        : JSON.stringify(latestTool.content).slice(0, 600);
    return {
      content: `Harley completed your request using ${toolResults.length} verified tool step(s).\n\nLatest result:\n${preview}`,
      toolCalls: [],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: preview.length },
    };
  }

  // Deterministic intent-to-tool planning for browser & mobile tasks
  const urlMatch = lastUser.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch && toolNames.has('browser_navigate')) {
    return {
      content: `Navigating to ${urlMatch[0]} under Harley Firewall protection.`,
      toolCalls: [
        {
          id: `tc_local_${crypto.randomBytes(3).toString('hex')}`,
          name: 'browser_navigate',
          arguments: { url: urlMatch[0] },
        },
      ],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 40 },
    };
  }

  if (/\b(?:list\s+tabs|open\s+tabs|show\s+tabs)\b/i.test(lastUser) && toolNames.has('browser_list_tabs')) {
    return {
      content: 'Checking currently authorized browser tabs.',
      toolCalls: [
        {
          id: `tc_local_${crypto.randomBytes(3).toString('hex')}`,
          name: 'browser_list_tabs',
          arguments: {},
        },
      ],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 25 },
    };
  }

  if (/\b(?:snapshot|a11y|accessibility|read\s+page|summarize\s+(?:this\s+)?page)\b/i.test(lastUser) && toolNames.has('browser_a11y_snapshot')) {
    return {
      content: 'Capturing a sanitized accessibility snapshot of the active tab.',
      toolCalls: [
        {
          id: `tc_local_${crypto.randomBytes(3).toString('hex')}`,
          name: 'browser_a11y_snapshot',
          arguments: {},
        },
      ],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 30 },
    };
  }

  if (/\b(?:notify|push\s+notification|send\s+to\s+phone|ping\s+android)\b/i.test(lastUser) && toolNames.has('mobile_push_notify')) {
    return {
      content: 'Dispatching push notification to your paired Android companion.',
      toolCalls: [
        {
          id: `tc_local_${crypto.randomBytes(3).toString('hex')}`,
          name: 'mobile_push_notify',
          arguments: { title: 'Harley Update', body: lastUser.slice(0, 180) },
        },
      ],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 30 },
    };
  }

  // General offline / local response
  return {
    content: `Harley Local Core is online (zero-key private mode). Received: "${lastUser.slice(0, 240)}". Configure any Frontier, Subscription Bridge, or Free API key (Groq, Gemini Free, OpenRouter, Ollama) in Model Hub for full frontier reasoning.`,
    toolCalls: [],
    model: 'harley-local-core',
    provider: 'harley-local',
    usage: { promptTokens: lastUser.length, completionTokens: 64 },
  };
}

/**
 * Audio Transcription Adapter:
 * - Groq Whisper Free (`whisper-large-v3-turbo`)
 * - OpenAI Whisper (`whisper-1`)
 * - Google Gemini Audio (`gemini-2.5-flash` inlineData)
 * - Deterministic local fallback (uses `transcriptHint` when provided or offline notice)
 */
export async function transcribeAudioWithProvider({
  provider = 'local',
  apiKey = '',
  model = '',
  audioBuffer = null,
  base64Audio = '',
  mimeType = 'audio/m4a',
  filename = 'voice-note.m4a',
  transcriptHint = '',
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  const buf = audioBuffer
    ? (Buffer.isBuffer(audioBuffer) ? audioBuffer : Buffer.from(audioBuffer))
    : (base64Audio ? Buffer.from(base64Audio, 'base64') : null);

  if (provider === 'groq' || provider === 'openai') {
    if (!apiKey) throw new Error(`${provider} API key required for Whisper transcription`);
    if (!buf || buf.length === 0) {
      if (transcriptHint) {
        return { text: transcriptHint, provider, model: model || 'hint-passthrough', engine: 'hint' };
      }
      throw new Error('Audio buffer or base64Audio is required for Whisper transcription');
    }

    const endpoint =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1/audio/transcriptions'
        : 'https://api.openai.com/v1/audio/transcriptions';
    const targetModel = model || (provider === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1');

    const form = new FormData();
    form.append('model', targetModel);
    form.append('file', new Blob([buf], { type: mimeType }), filename);

    const resp = await fetchWithTimeout(
      fetchImpl,
      endpoint,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      },
      timeoutMs
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`${provider} Whisper HTTP ${resp.status}: ${errText.slice(0, 240)}`);
    }
    const data = await resp.json();
    return {
      text: data.text || '',
      provider,
      model: targetModel,
      engine: `${provider}-whisper`,
      language: data.language || null,
    };
  }

  if (provider === 'gemini' || provider === 'gemini-free') {
    if (!apiKey) throw new Error('Gemini API key required for audio transcription');
    const b64 = base64Audio || (buf ? buf.toString('base64') : '');
    if (!b64) {
      if (transcriptHint) {
        return { text: transcriptHint, provider, model: model || 'gemini-2.5-flash', engine: 'hint' };
      }
      throw new Error('Audio payload required for Gemini transcription');
    }

    const targetModel = model || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetchWithTimeout(
      fetchImpl,
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: 'Transcribe this voice note accurately. Return only the transcript text.' },
                { inlineData: { mimeType, data: b64 } },
              ],
            },
          ],
        }),
      },
      timeoutMs
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Gemini Audio HTTP ${resp.status}: ${errText.slice(0, 240)}`);
    }
    const data = await resp.json();
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(' ').trim();
    return {
      text,
      provider,
      model: targetModel,
      engine: 'gemini-audio',
    };
  }

  // Deterministic Local Fallback
  return {
    text: transcriptHint || `[Voice note received (${buf ? buf.length : 0} bytes, ${mimeType}) — configure GROQ_API_KEY (free Whisper v3 Turbo), OPENAI_API_KEY, or GEMINI_API_KEY for cloud speech-to-text]`,
    provider: 'harley-local',
    model: 'harley-local-stt-fallback',
    engine: 'local-fallback',
  };
}

/**
 * Auto-discover locally running Ollama (`127.0.0.1:11434/api/tags`) and
 * LM Studio (`127.0.0.1:1234/v1/models`) models cleanly with short timeouts.
 */
export async function discoverLocalProviders({
  ollamaUrl = 'http://127.0.0.1:11434',
  lmStudioUrl = 'http://127.0.0.1:1234',
  timeoutMs = 1500,
  fetchImpl = globalThis.fetch,
} = {}) {
  const discoveredModels = [];
  const statuses = [];

  // 1. Ollama discovery
  try {
    const resp = await fetchWithTimeout(fetchImpl, `${ollamaUrl.replace(/\/+$/, '')}/api/tags`, {}, timeoutMs);
    if (resp.ok) {
      const data = await resp.json();
      const models = Array.isArray(data.models) ? data.models : [];
      for (const m of models) {
        const name = m.name || m.model;
        if (!name) continue;
        discoveredModels.push({
          id: `ollama/${name}`,
          apiModel: name,
          provider: 'ollama',
          name: `${name} (Ollama Local)`,
          tier: 'local',
          free: true,
          local: true,
          contextWindow: 32768,
          capabilities: ['chat', 'coding', 'reasoning', 'fast', 'tools', 'privacy-local'],
          priority: 55,
        });
      }
      statuses.push({ provider: 'ollama', online: true, modelCount: models.length, endpoint: ollamaUrl });
    } else {
      statuses.push({ provider: 'ollama', online: false, modelCount: 0, endpoint: ollamaUrl, reason: `HTTP ${resp.status}` });
    }
  } catch (err) {
    statuses.push({ provider: 'ollama', online: false, modelCount: 0, endpoint: ollamaUrl, reason: err.message });
  }

  // 2. LM Studio discovery
  try {
    const resp = await fetchWithTimeout(fetchImpl, `${lmStudioUrl.replace(/\/+$/, '')}/v1/models`, {}, timeoutMs);
    if (resp.ok) {
      const data = await resp.json();
      const models = Array.isArray(data.data) ? data.data : [];
      for (const m of models) {
        const id = m.id;
        if (!id) continue;
        discoveredModels.push({
          id: `lmstudio/${id}`,
          apiModel: id,
          provider: 'lmstudio',
          name: `${id} (LM Studio Local)`,
          tier: 'local',
          free: true,
          local: true,
          contextWindow: 32768,
          capabilities: ['chat', 'coding', 'fast', 'tools', 'privacy-local'],
          priority: 54,
        });
      }
      statuses.push({ provider: 'lmstudio', online: true, modelCount: models.length, endpoint: lmStudioUrl });
    } else {
      statuses.push({ provider: 'lmstudio', online: false, modelCount: 0, endpoint: lmStudioUrl, reason: `HTTP ${resp.status}` });
    }
  } catch (err) {
    statuses.push({ provider: 'lmstudio', online: false, modelCount: 0, endpoint: lmStudioUrl, reason: err.message });
  }

  return { statuses, models: discoveredModels };
}
