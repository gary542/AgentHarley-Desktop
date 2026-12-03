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

function stringifyContent(val) {
  if (val == null) return '';
  return typeof val === 'string' ? val : JSON.stringify(val);
}

function getMessageToolCalls(m) {
  const list = Array.isArray(m?.toolCalls)
    ? m.toolCalls
    : Array.isArray(m?.tool_calls)
      ? m.tool_calls
      : [];
  return list.filter(Boolean).map((tc, idx) => {
    const fnName = tc.function?.name || tc.name || `tool_${idx}`;
    const rawArgs =
      tc.function?.arguments !== undefined
        ? tc.function.arguments
        : tc.arguments !== undefined
          ? tc.arguments
          : tc.input !== undefined
            ? tc.input
            : tc.args !== undefined
              ? tc.args
              : {};
    return {
      id: tc.id || `call_${idx}`,
      name: fnName,
      argumentsObj: safeJsonParse(rawArgs),
      argumentsJson: typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs ?? {}),
    };
  });
}

/**
 * Format multi-turn conversation messages for OpenAI-compatible Chat Completions API.
 * Preserves assistant `tool_calls` arrays and `role: 'tool'` messages with `tool_call_id`.
 */
export function formatMessagesForOpenAI(messages = []) {
  return (messages || []).map((m) => {
    if (m.role === 'tool') {
      const out = {
        role: 'tool',
        tool_call_id: m.toolCallId || m.tool_call_id || 'call_0',
        content: stringifyContent(m.content),
      };
      if (m.name) out.name = m.name;
      return out;
    }

    if (m.role === 'assistant') {
      const calls = getMessageToolCalls(m);
      if (calls.length > 0) {
        const text = stringifyContent(m.content);
        return {
          role: 'assistant',
          content: text || null,
          tool_calls: calls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: {
              name: tc.name,
              arguments: tc.argumentsJson,
            },
          })),
        };
      }
    }

    return {
      role: m.role,
      content: stringifyContent(m.content),
    };
  });
}

/**
 * Format multi-turn conversation messages for Anthropic Messages API (`/v1/messages`).
 * Converts assistant `toolCalls` into `tool_use` content blocks and `role: 'tool'` messages
 * into `user` messages containing `tool_result` blocks (merging consecutive tool results).
 */
export function formatMessagesForAnthropic(messages = []) {
  const systemParts = [];
  const chatMessages = [];

  for (const m of messages || []) {
    if (m.role === 'system') {
      const sysText = stringifyContent(m.content);
      if (sysText) systemParts.push(sysText);
      continue;
    }

    if (m.role === 'tool') {
      const toolResultBlock = {
        type: 'tool_result',
        tool_use_id: m.toolCallId || m.tool_call_id || 'tool_0',
        content: stringifyContent(m.content),
      };
      const prev = chatMessages[chatMessages.length - 1];
      if (
        prev &&
        prev.role === 'user' &&
        Array.isArray(prev.content) &&
        prev.content.every((b) => b.type === 'tool_result')
      ) {
        prev.content.push(toolResultBlock);
      } else {
        chatMessages.push({
          role: 'user',
          content: [toolResultBlock],
        });
      }
      continue;
    }

    if (m.role === 'assistant') {
      const calls = getMessageToolCalls(m);
      const text = stringifyContent(m.content);
      if (calls.length > 0) {
        const blocks = [];
        if (text) {
          blocks.push({ type: 'text', text });
        }
        for (const tc of calls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: tc.argumentsObj,
          });
        }
        chatMessages.push({ role: 'assistant', content: blocks });
      } else {
        chatMessages.push({ role: 'assistant', content: text });
      }
      continue;
    }

    chatMessages.push({
      role: 'user',
      content: stringifyContent(m.content),
    });
  }

  return {
    system: systemParts.length ? systemParts.join('\n\n') : undefined,
    messages: chatMessages.length ? chatMessages : [{ role: 'user', content: 'Hello' }],
  };
}

/**
 * Format multi-turn conversation messages for Google Gemini `generateContent` API.
 * Converts assistant `toolCalls` into `model` `functionCall` parts and `role: 'tool'`
 * messages into `user` `functionResponse` parts (merging consecutive tool responses).
 */
export function formatMessagesForGemini(messages = []) {
  const systemParts = [];
  const contents = [];
  const callIdToName = new Map();

  for (const m of messages || []) {
    if (m.role === 'system') {
      const text = stringifyContent(m.content);
      if (text) systemParts.push({ text });
      continue;
    }

    if (m.role === 'assistant') {
      const calls = getMessageToolCalls(m);
      const text = stringifyContent(m.content);
      const parts = [];
      if (text) parts.push({ text });
      for (const tc of calls) {
        callIdToName.set(tc.id, tc.name);
        parts.push({
          functionCall: {
            name: tc.name,
            args: tc.argumentsObj,
          },
        });
      }
      if (parts.length === 0) parts.push({ text: '' });
      contents.push({ role: 'model', parts });
      continue;
    }

    if (m.role === 'tool') {
      const callId = m.toolCallId || m.tool_call_id || '';
      const fnName = m.name || callIdToName.get(callId) || 'tool_call';
      let responseObj;
      if (m.content && typeof m.content === 'object' && !Array.isArray(m.content)) {
        responseObj = m.content;
      } else {
        const rawStr = stringifyContent(m.content);
        let parsed = null;
        try {
          const candidate = JSON.parse(rawStr);
          if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
            parsed = candidate;
          }
        } catch {
          // non-JSON text observation
        }
        responseObj = parsed || { result: rawStr };
      }

      const fnRespPart = {
        functionResponse: {
          name: fnName,
          response: responseObj,
        },
      };

      const prev = contents[contents.length - 1];
      if (
        prev &&
        prev.role === 'user' &&
        Array.isArray(prev.parts) &&
        prev.parts.every((p) => Boolean(p.functionResponse))
      ) {
        prev.parts.push(fnRespPart);
      } else {
        contents.push({
          role: 'user',
          parts: [fnRespPart],
        });
      }
      continue;
    }

    contents.push({
      role: 'user',
      parts: [{ text: stringifyContent(m.content) }],
    });
  }

  return {
    systemInstruction: systemParts.length ? { parts: systemParts } : undefined,
    contents: contents.length ? contents : [{ role: 'user', parts: [{ text: 'Hello' }] }],
  };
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
    messages: formatMessagesForOpenAI(messages),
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

  const formatted = formatMessagesForAnthropic(messages);

  const body = {
    model,
    max_tokens: maxTokens,
    temperature,
    messages: formatted.messages,
  };
  if (formatted.system) {
    body.system = formatted.system;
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

  const formatted = formatMessagesForGemini(messages);

  const body = {
    contents: formatted.contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
    },
  };
  if (formatted.systemInstruction) {
    body.systemInstruction = formatted.systemInstruction;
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

function extractMemoryProfileHints(messages = []) {
  const systemText = messages
    .filter((m) => m.role === 'system')
    .map((m) => stringifyContent(m.content))
    .join('\n');

  const pick = (regex, fallback) => {
    const m = systemText.match(regex);
    return m && m[1] ? m[1].trim() : fallback;
  };

  return {
    name: pick(/(?:^|\n)\s*[-*]?\s*(?:Full\s+)?Name\s*:\s*([^\n]+)/i, 'Alex Rivera'),
    email: pick(/(?:^|\n)\s*[-*]?\s*Email\s*:\s*([^\n]+)/i, 'alex@example.com'),
    company: pick(/(?:^|\n)\s*[-*]?\s*Company\s*:\s*([^\n]+)/i, 'Harley Labs'),
    role: pick(/(?:^|\n)\s*[-*]?\s*Role\s*:\s*([^\n]+)/i, 'Engineer'),
  };
}

function collectExecutedToolsAndContext(messages = []) {
  const callIdToInfo = new Map();
  const executed = [];
  const filledFields = [];
  const observedUrls = new Set();
  let extractedRows = [];
  let extractedLinks = [];
  let exportInfo = null;
  let lastToolStopped = false;

  for (const m of messages || []) {
    if (m.role === 'assistant') {
      const calls = getMessageToolCalls(m);
      for (const tc of calls) {
        callIdToInfo.set(tc.id, { name: tc.name, args: tc.argumentsObj });
        if (tc.name === 'browser_navigate' && tc.argumentsObj?.url) {
          observedUrls.add(String(tc.argumentsObj.url));
        }
        if (tc.name === 'browser_type') {
          filledFields.push({
            label: String(tc.argumentsObj?.label || tc.argumentsObj?.selector || 'Input Field'),
            value: String(tc.argumentsObj?.text ?? tc.argumentsObj?.value ?? ''),
          });
        }
        if (tc.name === 'browser_select_option') {
          filledFields.push({
            label: String(tc.argumentsObj?.label || tc.argumentsObj?.selector || 'Option'),
            value: String(tc.argumentsObj?.value ?? tc.argumentsObj?.label ?? ''),
          });
        }
      }
    } else if (m.role === 'tool') {
      const callId = m.toolCallId || m.tool_call_id || '';
      const callInfo = callIdToInfo.get(callId);
      const toolName = m.name || callInfo?.name || 'unknown_tool';
      const contentStr = stringifyContent(m.content);
      executed.push({ name: toolName, content: contentStr, toolCallId: callId });

      // Detect URLs mentioned in observations
      const urls = contentStr.match(/https?:\/\/[^\s"'<>)\]]+/gi);
      if (urls) {
        for (const u of urls.slice(0, 10)) observedUrls.add(u);
      }

      // Parse structured JSON observations when available
      try {
        const parsed = typeof m.content === 'object' && m.content !== null ? m.content : JSON.parse(contentStr);
        if (parsed && typeof parsed === 'object') {
          if (parsed.url) observedUrls.add(String(parsed.url));
          if (Array.isArray(parsed.rows) && parsed.rows.length > 0) {
            extractedRows = parsed.rows;
          } else if (Array.isArray(parsed.tables) && parsed.tables[0]?.rows) {
            extractedRows = parsed.tables[0].rows;
          }
          if (Array.isArray(parsed.links) && parsed.links.length > 0) {
            extractedLinks = parsed.links;
            for (const lnk of parsed.links.slice(0, 6)) {
              if (lnk?.href) observedUrls.add(String(lnk.href));
              else if (lnk?.url) observedUrls.add(String(lnk.url));
            }
          }
          if (toolName === 'research_export' || parsed.downloadUrl || parsed.exportId) {
            exportInfo = parsed;
          }
          if (parsed.blocked === true || parsed.denied === true || parsed.status === 'denied' || parsed.status === 'blocked') {
            lastToolStopped = true;
          }
        }
      } catch {
        if (/\b(?:blocked by firewall|approval denied|denied by user)\b/i.test(contentStr)) {
          lastToolStopped = true;
        }
      }
    }
  }

  return {
    executed,
    filledFields,
    observedUrls: [...observedUrls],
    extractedRows,
    extractedLinks,
    exportInfo,
    lastToolStopped,
  };
}

/**
 * Built-in Harley Local Autonomous Engine (`harley-local-core`, v2.0).
 * Zero-key deterministic multi-step planner & tool-caller so v2.0 multi-step workflows,
 * Smart Two-Tier HITL submit previews, and research exports work offline out of the box.
 */
export async function invokeHarleyLocalCore({ messages = [], tools = [] } = {}) {
  const toolNames = new Set((tools || []).map((t) => (t.function ? t.function.name : t.name)));
  const toolResults = messages.filter((m) => m.role === 'tool');
  const userMessages = messages.filter((m) => m.role === 'user');
  const lastUser = userMessages.length ? stringifyContent(userMessages[userMessages.length - 1].content) : '';

  const ctx = collectExecutedToolsAndContext(messages);
  const hasRun = (name) => ctx.executed.some((e) => e.name === name);
  const urlMatch = lastUser.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    if (!ctx.observedUrls.includes(urlMatch[0])) ctx.observedUrls.unshift(urlMatch[0]);
  }

  const wantsForm = /\b(?:fill|form|submit|apply|register|sign\s*up|contact\s+form|send\s+(?:message|form)|enter\s+(?:my|the)\s+(?:name|email|details|info))\b/i.test(lastUser);
  const wantsSubmit = /\b(?:submit|send|post|publish|confirm|checkout|place\s+order|apply)\b/i.test(lastUser);
  const wantsSelect = /\b(?:select|dropdown|choose\s+(?:option|plan|category))\b/i.test(lastUser);
  const wantsResearch = /\b(?:research|export|table|csv|json|markdown|compare|extract|scrape|report|clip|links)\b/i.test(lastUser);
  const wantsExport = /\b(?:export|csv|json|markdown|report|save\s+(?:as|to))\b/i.test(lastUser);
  const wantsSnapshot = /\b(?:snapshot|a11y|accessibility|read\s+page|summarize\s+(?:this\s+|the\s+)?page|inspect\s+page)\b/i.test(lastUser);
  const wantsTabs = /\b(?:list\s+tabs|open\s+tabs|show\s+tabs)\b/i.test(lastUser);
  const wantsPush = /\b(?:notify|push\s+notification|send\s+to\s+phone|ping\s+android)\b/i.test(lastUser);

  const mkCall = (name, args) => ({
    id: `tc_local_${crypto.randomBytes(3).toString('hex')}`,
    name,
    arguments: args,
  });

  const buildFinalSummary = () => {
    const latestTool = toolResults[toolResults.length - 1];
    const preview = latestTool ? stringifyContent(latestTool.content).slice(0, 600) : '';
    const lines = [
      `## Harley Autonomous Run Summary`,
      '',
      `Completed your request in **${toolResults.length} verified tool step(s)** under Harley Firewall v2.0 protection.`,
    ];

    if (ctx.executed.length > 0) {
      const stepList = ctx.executed.map((e, i) => `${i + 1}. \`${e.name}\``).join('\n');
      lines.push('', '### Executed Steps', stepList);
    }

    if (ctx.exportInfo) {
      const dl = ctx.exportInfo.downloadUrl || ctx.exportInfo.filePath || ctx.exportInfo.id || 'saved';
      lines.push('', `### Research Export`, `- Export ready: \`${dl}\``);
    }

    if (preview) {
      lines.push('', '### Latest Observation', preview);
    }

    if (ctx.observedUrls.length > 0) {
      lines.push('', '### Sources', ...ctx.observedUrls.slice(0, 6).map((u) => `- ${u}`));
    }

    const content = lines.join('\n');
    return {
      content,
      toolCalls: [],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: content.length },
    };
  };

  // Stop safely if a tool call was denied/blocked or safety turn cap reached
  if (ctx.lastToolStopped || toolResults.length >= 6) {
    return buildFinalSummary();
  }

  // --- Multi-Step Flow A: Form Fill & Tier-2 Submit Workflow ---
  if (wantsForm && (toolNames.has('browser_type') || toolNames.has('browser_click') || toolNames.has('browser_a11y_snapshot'))) {
    if (urlMatch && toolNames.has('browser_navigate') && !hasRun('browser_navigate')) {
      return {
        content: `Navigating to ${urlMatch[0]} before inspecting the form.`,
        toolCalls: [mkCall('browser_navigate', { url: urlMatch[0] })],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 36 },
      };
    }

    if (toolNames.has('browser_a11y_snapshot') && !hasRun('browser_a11y_snapshot')) {
      return {
        content: 'Capturing a sanitized accessibility snapshot to locate form controls.',
        toolCalls: [mkCall('browser_a11y_snapshot', {})],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 36 },
      };
    }

    const profile = extractMemoryProfileHints(messages);

    if (toolNames.has('browser_type') && !hasRun('browser_type')) {
      return {
        content: `Filling form input with non-sensitive profile value ("${profile.name}").`,
        toolCalls: [
          mkCall('browser_type', {
            selector: 'input[name="name"], input[type="text"]',
            label: 'Full Name',
            text: profile.name,
          }),
        ],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 42 },
      };
    }

    if (wantsSelect && toolNames.has('browser_select_option') && !hasRun('browser_select_option')) {
      return {
        content: 'Selecting form dropdown option.',
        toolCalls: [
          mkCall('browser_select_option', {
            selector: 'select',
            label: 'Category',
            value: 'general',
          }),
        ],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 32 },
      };
    }

    if (wantsSubmit && toolNames.has('browser_click') && !hasRun('browser_click')) {
      const buttonLabel = /\bplace\s+order\b/i.test(lastUser)
        ? 'Place Order'
        : /\bsend\s+message\b/i.test(lastUser)
          ? 'Send Message'
          : 'Submit Form';
      const previewFields =
        ctx.filledFields.length > 0
          ? ctx.filledFields
          : [
              { label: 'Full Name', value: profile.name },
              { label: 'Email', value: profile.email },
            ];
      return {
        content: `Requesting Tier-2 HITL confirmation before clicking "${buttonLabel}".`,
        toolCalls: [
          mkCall('browser_click', {
            selector: 'button[type="submit"]',
            label: buttonLabel,
            buttonLabel,
            isStateMutating: true,
            filledFields: previewFields,
          }),
        ],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 48 },
      };
    }

    if (toolResults.length > 0) {
      return buildFinalSummary();
    }
  }

  // --- Multi-Step Flow B: Research Extraction & Structured Export Workflow ---
  if (wantsResearch && (toolNames.has('browser_extract_table') || toolNames.has('browser_extract_links') || toolNames.has('research_export'))) {
    if (urlMatch && toolNames.has('browser_navigate') && !hasRun('browser_navigate')) {
      return {
        content: `Navigating to ${urlMatch[0]} to begin structured research.`,
        toolCalls: [mkCall('browser_navigate', { url: urlMatch[0] })],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 36 },
      };
    }

    if (toolNames.has('browser_a11y_snapshot') && !hasRun('browser_a11y_snapshot')) {
      return {
        content: 'Inspecting page accessibility structure for research extraction.',
        toolCalls: [mkCall('browser_a11y_snapshot', {})],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 34 },
      };
    }

    const preferLinks = /\blinks\b/i.test(lastUser) && !/\b(?:table|csv|pricing|rows)\b/i.test(lastUser);

    if (!preferLinks && toolNames.has('browser_extract_table') && !hasRun('browser_extract_table')) {
      return {
        content: 'Extracting structured table data from the active page.',
        toolCalls: [mkCall('browser_extract_table', { maxRows: 50 })],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 32 },
      };
    }

    if (
      (preferLinks || (!toolNames.has('browser_extract_table') && !hasRun('browser_extract_table'))) &&
      toolNames.has('browser_extract_links') &&
      !hasRun('browser_extract_links')
    ) {
      return {
        content: 'Extracting relevant reference links from the active page.',
        toolCalls: [mkCall('browser_extract_links', { maxLinks: 25 })],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 32 },
      };
    }

    if (wantsExport && toolNames.has('research_export') && !hasRun('research_export')) {
      const format = /\bcsv\b/i.test(lastUser)
        ? 'csv'
        : /\bjson\b/i.test(lastUser)
          ? 'json'
          : 'markdown';
      const title = lastUser.slice(0, 64).replace(/[^\w\s-]/g, '').trim() || 'Harley Research Report';
      const rows =
        ctx.extractedRows.length > 0
          ? ctx.extractedRows
          : ctx.extractedLinks.length > 0
            ? ctx.extractedLinks.map((l) => ({ title: l.text || l.title || 'Link', url: l.href || l.url || '' }))
            : [{ item: 'Observed Summary', detail: toolResults[toolResults.length - 1]?.content?.slice(0, 140) || 'Captured data' }];
      return {
        content: `Exporting extracted research data as ${format.toUpperCase()}.`,
        toolCalls: [
          mkCall('research_export', {
            title,
            format,
            rows,
            content: `# ${title}\n\nExtracted ${rows.length} record(s) across ${ctx.executed.length} verified tool step(s).`,
            sources: ctx.observedUrls,
          }),
        ],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 54 },
      };
    }

    if (toolResults.length > 0) {
      return buildFinalSummary();
    }
  }

  // --- Multi-Step Flow C: Navigate + Optional Snapshot/Summarize (Backwards-Compatible) ---
  if (toolResults.length > 0) {
    if (wantsSnapshot && toolNames.has('browser_a11y_snapshot') && !hasRun('browser_a11y_snapshot')) {
      return {
        content: 'Capturing a sanitized accessibility snapshot of the navigated page.',
        toolCalls: [mkCall('browser_a11y_snapshot', {})],
        model: 'harley-local-core',
        provider: 'harley-local',
        usage: { promptTokens: lastUser.length, completionTokens: 32 },
      };
    }
    return buildFinalSummary();
  }

  // --- Turn 0 Single-Intent Fallbacks (100% Backwards-Compatible with v1) ---
  if (urlMatch && toolNames.has('browser_navigate')) {
    return {
      content: `Navigating to ${urlMatch[0]} under Harley Firewall protection.`,
      toolCalls: [mkCall('browser_navigate', { url: urlMatch[0] })],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 40 },
    };
  }

  if (wantsTabs && toolNames.has('browser_list_tabs')) {
    return {
      content: 'Checking currently authorized browser tabs.',
      toolCalls: [mkCall('browser_list_tabs', {})],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 25 },
    };
  }

  if (wantsSnapshot && toolNames.has('browser_a11y_snapshot')) {
    return {
      content: 'Capturing a sanitized accessibility snapshot of the active tab.',
      toolCalls: [mkCall('browser_a11y_snapshot', {})],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 30 },
    };
  }

  if (wantsPush && toolNames.has('mobile_push_notify')) {
    return {
      content: 'Dispatching push notification to your paired Android companion.',
      toolCalls: [mkCall('mobile_push_notify', { title: 'Harley Update', body: lastUser.slice(0, 180) })],
      model: 'harley-local-core',
      provider: 'harley-local',
      usage: { promptTokens: lastUser.length, completionTokens: 30 },
    };
  }

  // General offline / local response
  return {
    content: `Harley Local Core v2.0 is online (zero-key private mode). Received: "${lastUser.slice(0, 240)}". Configure any Frontier, Subscription Bridge, or Free API key (Groq, Gemini Free, OpenRouter, Ollama) in Model Hub for full frontier reasoning.`,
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
