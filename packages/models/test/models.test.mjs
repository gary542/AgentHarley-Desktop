import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  PROVIDERS,
  MODEL_CATALOG,
  getCatalog,
  getProviders,
  getModelById,
  getModelsByTier,
  SecretVault,
  maskSecret,
  formatMessagesForOpenAI,
  formatMessagesForAnthropic,
  formatMessagesForGemini,
  invokeOpenAICompatible,
  invokeAnthropic,
  invokeGemini,
  invokeHarleyLocalCore,
  discoverLocalProviders,
  discoverSubscriptions,
  invokeSubscriptionBridge,
  ModelRouter,
  createModelRouter,
  normalizeConversationMessages,
  createAssistantToolMessage,
  createToolResultMessage,
} from '../src/index.mjs';

function makeMockResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

describe('Model Catalog completeness (Frontier, Subscription Bridges, Free & Local)', () => {
  it('contains all required Frontier, Subscription, Free, and Local models', () => {
    const requiredIds = [
      // Frontier
      'gpt-5',
      'gpt-4.1',
      'o3',
      'o4-mini',
      'gpt-4o',
      'whisper-1',
      'claude-opus-4-20250514',
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'grok-3',
      'grok-3-mini',
      'deepseek-reasoner',
      'deepseek-chat',
      'mistral-large-latest',
      'codestral-latest',
      'sonar-pro',
      'sonar-reasoning-pro',
      // Subscriptions
      'claude-cli',
      'codex-cli',
      'gemini-cli',
      'github-copilot',
      // Free tiers
      'gemini-2.5-flash-free',
      'gemini-2.0-flash-free',
      'llama-3.3-70b-versatile',
      'deepseek-r1-distill-llama-70b',
      'whisper-large-v3-turbo',
      'deepseek/deepseek-r1:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'qwen/qwen-2.5-72b-instruct:free',
      'google/gemma-3-27b-it:free',
      'mistralai/mistral-small-3.1-24b-instruct:free',
      'github-models/gpt-4o-mini',
      'github-models/llama-3.3-70b',
      'github-models/deepseek-r1',
      'github-models/phi-4',
      'cerebras/llama-3.3-70b',
      'hf/Qwen2.5-72B-Instruct',
      'hf/Meta-Llama-3.1-70B-Instruct',
      // Built-in local core
      'harley-local-core',
    ];

    for (const id of requiredIds) {
      const m = getModelById(id);
      assert.ok(m, `Expected model "${id}" in catalog`);
    }

    assert.ok(PROVIDERS.ollama);
    assert.ok(PROVIDERS.lmstudio);
    assert.ok(getProviders().length >= 18);
    assert.ok(getCatalog().length >= requiredIds.length);
    assert.ok(getModelsByTier('free').length >= 15);
    assert.ok(getModelsByTier('frontier').length >= 20);
    assert.ok(getModelsByTier('subscription').length === 4);
  });
});

describe('SecretVault (AES-256-GCM encryption at rest & env fallback)', () => {
  it('encrypts API keys on disk, reloads accurately, supports env fallback, and never leaks raw keys', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-vault-'));
    const vaultPath = path.join(tmpDir, 'vault.enc');
    const keyFilePath = path.join(tmpDir, '.vault.key');

    try {
      const fakeOpenAiKey = ['sk', 'test', '99887766554433221100'].join('-');
      const fakeGroqKey = ['gsk', 'envfallback', '1234567890'].join('_');

      const vault = new SecretVault({
        vaultPath,
        keyFilePath,
        env: { GROQ_API_KEY: fakeGroqKey },
      });

      const saved = vault.setKey('openai', fakeOpenAiKey);
      assert.equal(saved.configured, true);
      assert.equal(saved.source, 'vault');
      assert.notEqual(saved.masked, fakeOpenAiKey);
      assert.equal(saved.masked, maskSecret(fakeOpenAiKey));

      // Verify file on disk is AES-256-GCM encrypted and does NOT contain plaintext secret
      const diskContent = fs.readFileSync(vaultPath, 'utf8');
      assert.ok(diskContent.includes('"aes-256-gcm"'));
      assert.ok(!diskContent.includes(fakeOpenAiKey), 'Plaintext API key must never appear on disk');

      // Reload fresh vault instance from disk
      const reloaded = new SecretVault({
        vaultPath,
        keyFilePath,
        env: { GROQ_API_KEY: fakeGroqKey },
      });
      assert.equal(reloaded.getKey('openai'), fakeOpenAiKey);
      assert.equal(reloaded.getKey('groq'), fakeGroqKey);
      assert.equal(reloaded.getKeyInfo('groq').source, 'env:GROQ_API_KEY');

      // Ensure toJSON / listConfigured never expose raw secrets
      const serialized = JSON.stringify(reloaded.toJSON());
      assert.ok(!serialized.includes(fakeOpenAiKey));
      assert.ok(!serialized.includes(fakeGroqKey));

      // Delete key
      reloaded.deleteKey('openai');
      assert.equal(reloaded.getKey('openai'), null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Provider HTTP Adapters & Subscription Bridges', () => {
  it('invokes OpenAI-compatible, Anthropic, and Gemini APIs and normalizes tool calls', async () => {
    const openaiMockFetch = async (url, init) => {
      assert.ok(url.endsWith('/chat/completions'));
      assert.ok(init.headers.Authorization.startsWith('Bearer '));
      return makeMockResponse({
        model: 'gpt-4o',
        choices: [
          {
            message: {
              content: 'Checking tabs.',
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'browser_list_tabs', arguments: '{}' },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 12, completion_tokens: 8 },
      });
    };

    const oaiRes = await invokeOpenAICompatible({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-key',
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'List my tabs' }],
      tools: [{ name: 'browser_list_tabs', description: 'List open tabs' }],
      fetchImpl: openaiMockFetch,
    });
    assert.equal(oaiRes.content, 'Checking tabs.');
    assert.equal(oaiRes.toolCalls.length, 1);
    assert.equal(oaiRes.toolCalls[0].name, 'browser_list_tabs');

    const anthropicMockFetch = async (url, init) => {
      assert.ok(url.endsWith('/messages'));
      assert.equal(init.headers['x-api-key'], 'ant-test');
      return makeMockResponse({
        model: 'claude-sonnet-4-20250514',
        content: [
          { type: 'text', text: 'Navigating now.' },
          { type: 'tool_use', id: 'tu_1', name: 'browser_navigate', input: { url: 'https://example.com' } },
        ],
        usage: { input_tokens: 20, output_tokens: 15 },
      });
    };

    const antRes = await invokeAnthropic({
      apiKey: 'ant-test',
      model: 'claude-sonnet-4-20250514',
      messages: [
        { role: 'system', content: 'You are Harley.' },
        { role: 'user', content: 'Open example.com' },
      ],
      fetchImpl: anthropicMockFetch,
    });
    assert.equal(antRes.provider, 'anthropic');
    assert.equal(antRes.toolCalls[0].name, 'browser_navigate');
    assert.equal(antRes.toolCalls[0].arguments.url, 'https://example.com');

    const geminiMockFetch = async (url) => {
      assert.ok(url.includes(':generateContent?key=gem-test'));
      return makeMockResponse({
        candidates: [
          {
            content: {
              parts: [
                { text: 'Gemini reply' },
                { functionCall: { name: 'browser_a11y_snapshot', args: { tabId: 7 } } },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      });
    };

    const gemRes = await invokeGemini({
      apiKey: 'gem-test',
      model: 'gemini-2.5-flash',
      messages: [{ role: 'user', content: 'Read page' }],
      fetchImpl: geminiMockFetch,
    });
    assert.equal(gemRes.content, 'Gemini reply');
    assert.equal(gemRes.toolCalls[0].name, 'browser_a11y_snapshot');
  });

  it('discovers local Ollama and LM Studio models cleanly', async () => {
    const mockFetch = async (url) => {
      if (url.includes('11434/api/tags')) {
        return makeMockResponse({ models: [{ name: 'llama3.3:latest' }, { name: 'qwen2.5-coder:7b' }] });
      }
      if (url.includes('1234/v1/models')) {
        return makeMockResponse({ data: [{ id: 'mistral-nemo-12b' }] });
      }
      return makeMockResponse({}, 404);
    };

    const discovered = await discoverLocalProviders({ fetchImpl: mockFetch });
    assert.equal(discovered.models.length, 3);
    assert.ok(discovered.models.some((m) => m.id === 'ollama/llama3.3:latest'));
    assert.ok(discovered.models.some((m) => m.id === 'lmstudio/mistral-nemo-12b'));
  });

  it('probes and invokes CLI subscription bridges safely via injected execFn', async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-cli-home-'));
    try {
      fs.mkdirSync(path.join(tmpHome, '.claude'), { recursive: true });
      const fakeExec = async (bin, args) => {
        if (bin === 'claude' && args[0] === '--version') {
          return { ok: true, code: 0, stdout: '1.0.15 (Claude Code)', stderr: '', error: null };
        }
        if (bin === 'claude' && args[0] === '-p') {
          return { ok: true, code: 0, stdout: 'Hello from Claude CLI bridge!', stderr: '', error: null };
        }
        return { ok: false, code: 'ENOENT', stdout: '', stderr: 'not found', error: 'ENOENT' };
      };

      const subs = await discoverSubscriptions({ execFn: fakeExec, homeDir: tmpHome, githubToken: '' });
      const claudeSub = subs.find((s) => s.id === 'claude-cli');
      assert.equal(claudeSub.available, true);

      const out = await invokeSubscriptionBridge('claude-cli', {
        messages: [{ role: 'user', content: 'Say hi' }],
        execFn: fakeExec,
      });
      assert.equal(out.content, 'Hello from Claude CLI bridge!');
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('runs built-in Harley Local Core deterministic planner for tool calls and final summaries', async () => {
    const step1 = await invokeHarleyLocalCore({
      messages: [{ role: 'user', content: 'Please open https://nodejs.org' }],
      tools: [{ name: 'browser_navigate' }],
    });
    assert.equal(step1.toolCalls.length, 1);
    assert.equal(step1.toolCalls[0].name, 'browser_navigate');
    assert.equal(step1.toolCalls[0].arguments.url, 'https://nodejs.org');

    const step2 = await invokeHarleyLocalCore({
      messages: [
        { role: 'user', content: 'Please open https://nodejs.org' },
        { role: 'tool', content: 'Title: Node.js — Run JavaScript Everywhere' },
      ],
      tools: [{ name: 'browser_navigate' }],
    });
    assert.equal(step2.toolCalls.length, 0);
    assert.ok(step2.content.includes('Node.js'));
  });
});

describe('ModelRouter: Task-Aware Routing, Automatic Failover & Audio STT', () => {
  it('routes by mode (free-only, privacy-local, reasoning) and automatically fails over on 429 rate-limit', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-router-'));
    try {
      const vault = new SecretVault({
        vaultPath: path.join(tmpDir, 'vault.enc'),
        keyFilePath: path.join(tmpDir, '.vault.key'),
        env: {},
      });
      vault.setKey('openai', ['sk', 'test', 'openai', 'key', '1234567890'].join('-'));
      vault.setKey('groq', ['gsk', 'test', 'groq', 'key', '1234567890'].join('_'));

      const calledUrls = [];
      const mockFetch = async (url) => {
        calledUrls.push(url);
        if (url.includes('api.openai.com')) {
          return makeMockResponse({ error: { message: 'Rate limit exceeded' } }, 429);
        }
        if (url.includes('api.groq.com')) {
          return makeMockResponse({
            model: 'llama-3.3-70b-versatile',
            choices: [{ message: { content: 'Handled via Groq Free failover!' } }],
            usage: { prompt_tokens: 9, completion_tokens: 6 },
          });
        }
        return makeMockResponse({}, 500);
      };

      const router = createModelRouter({ vault, fetchImpl: mockFetch });

      // 1. Default reasoning task tries OpenAI first -> 429 -> fails over to Groq Free!
      const res = await router.complete({
        task: 'reasoning',
        messages: [{ role: 'user', content: 'Solve 2 + 2' }],
      });
      assert.equal(res.provider, 'groq');
      assert.equal(res.failoverUsed, true);
      assert.equal(res.content, 'Handled via Groq Free failover!');
      assert.ok(res.attempts.length >= 2);
      assert.equal(router.getHealth().openai.healthy, false);

      // 2. free-only mode NEVER calls paid OpenAI
      const freeCandidates = router.selectCandidates({ task: 'free-only' });
      assert.ok(freeCandidates.every((c) => c.free === true));
      assert.ok(!freeCandidates.some((c) => c.provider === 'openai'));

      // 3. privacy-local mode strictly stays local (harley-local-core when no Ollama/LM Studio running)
      const localCandidates = router.selectCandidates({ task: 'privacy-local' });
      assert.ok(localCandidates.every((c) => c.local === true));
      const localRes = await router.complete({
        task: 'privacy-local',
        messages: [{ role: 'user', content: 'Hello private mode' }],
      });
      assert.equal(localRes.provider, 'harley-local');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('transcribes audio using Groq Whisper Free when configured and falls back cleanly when offline', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harley-stt-'));
    try {
      const vault = new SecretVault({
        vaultPath: path.join(tmpDir, 'vault.enc'),
        keyFilePath: path.join(tmpDir, '.vault.key'),
        env: {},
      });

      // Offline fallback with zero keys
      const offlineRouter = createModelRouter({ vault });
      const fallbackRes = await offlineRouter.transcribeAudio({
        base64Audio: Buffer.from('fake-m4a-bytes').toString('base64'),
        transcriptHint: 'Open GitHub and check my notifications',
      });
      assert.equal(fallbackRes.engine, 'local-fallback');
      assert.equal(fallbackRes.text, 'Open GitHub and check my notifications');

      // Groq Whisper Free transcription
      vault.setKey('groq', ['gsk', 'free', 'whisper', 'key', '123456'].join('_'));
      const groqFetch = async (url) => {
        assert.ok(url.includes('api.groq.com/openai/v1/audio/transcriptions'));
        return makeMockResponse({ text: 'Check my calendar and summarize today' });
      };
      const groqRouter = createModelRouter({ vault, fetchImpl: groqFetch });
      const sttRes = await groqRouter.transcribeAudio({
        base64Audio: Buffer.from('fake-m4a-bytes').toString('base64'),
        mimeType: 'audio/m4a',
      });
      assert.equal(sttRes.provider, 'groq');
      assert.equal(sttRes.model, 'whisper-large-v3-turbo');
      assert.equal(sttRes.text, 'Check my calendar and summarize today');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('v2.0 True Multi-Turn Native Tool-Calling & Multi-Step Harley Local Core', () => {
  const sampleMultiTurnHistory = [
    { role: 'system', content: 'You are Harley v2.0.' },
    { role: 'user', content: 'Inspect https://example.com and extract the pricing table.' },
    {
      role: 'assistant',
      content: 'Navigating and taking a snapshot.',
      toolCalls: [
        { id: 'call_nav_1', name: 'browser_navigate', arguments: { url: 'https://example.com' } },
        { id: 'call_snap_2', name: 'browser_a11y_snapshot', arguments: { tabId: 1 } },
      ],
    },
    { role: 'tool', toolCallId: 'call_nav_1', name: 'browser_navigate', content: JSON.stringify({ ok: true, url: 'https://example.com' }) },
    { role: 'tool', toolCallId: 'call_snap_2', content: 'Heading: Pricing Plans' },
  ];

  it('serializes multi-turn assistant tool_calls and tool results for OpenAI-compatible APIs', async () => {
    const formatted = formatMessagesForOpenAI(sampleMultiTurnHistory);
    assert.equal(formatted.length, 5);
    assert.equal(formatted[2].role, 'assistant');
    assert.equal(formatted[2].tool_calls.length, 2);
    assert.equal(formatted[2].tool_calls[0].id, 'call_nav_1');
    assert.equal(formatted[2].tool_calls[0].type, 'function');
    assert.equal(formatted[2].tool_calls[0].function.name, 'browser_navigate');
    assert.equal(JSON.parse(formatted[2].tool_calls[0].function.arguments).url, 'https://example.com');
    assert.equal(formatted[3].role, 'tool');
    assert.equal(formatted[3].tool_call_id, 'call_nav_1');
    assert.equal(formatted[4].role, 'tool');
    assert.equal(formatted[4].tool_call_id, 'call_snap_2');

    let capturedBody = null;
    await invokeOpenAICompatible({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'test-oai',
      model: 'gpt-4.1',
      messages: sampleMultiTurnHistory,
      tools: [{ name: 'browser_extract_table', description: 'Extract table' }],
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(init.body);
        return makeMockResponse({
          model: 'gpt-4.1',
          choices: [{ message: { content: 'Done!' } }],
          usage: { prompt_tokens: 30, completion_tokens: 5 },
        });
      },
    });
    assert.equal(capturedBody.messages[2].tool_calls.length, 2);
    assert.equal(capturedBody.messages[3].tool_call_id, 'call_nav_1');
  });

  it('serializes multi-turn tool_use and merged tool_result blocks for Anthropic Messages API', async () => {
    const formatted = formatMessagesForAnthropic(sampleMultiTurnHistory);
    assert.equal(formatted.system, 'You are Harley v2.0.');
    // system extracted -> user, assistant(text + 2 tool_use), merged user(2 tool_result)
    assert.equal(formatted.messages.length, 3);
    const assistantMsg = formatted.messages[1];
    assert.equal(assistantMsg.role, 'assistant');
    assert.ok(Array.isArray(assistantMsg.content));
    assert.equal(assistantMsg.content[0].type, 'text');
    assert.equal(assistantMsg.content[1].type, 'tool_use');
    assert.equal(assistantMsg.content[1].id, 'call_nav_1');
    assert.equal(assistantMsg.content[1].name, 'browser_navigate');
    assert.deepEqual(assistantMsg.content[1].input, { url: 'https://example.com' });
    assert.equal(assistantMsg.content[2].type, 'tool_use');
    assert.equal(assistantMsg.content[2].id, 'call_snap_2');

    const toolResultMsg = formatted.messages[2];
    assert.equal(toolResultMsg.role, 'user');
    assert.equal(toolResultMsg.content.length, 2);
    assert.equal(toolResultMsg.content[0].type, 'tool_result');
    assert.equal(toolResultMsg.content[0].tool_use_id, 'call_nav_1');
    assert.equal(toolResultMsg.content[1].type, 'tool_result');
    assert.equal(toolResultMsg.content[1].tool_use_id, 'call_snap_2');

    let capturedBody = null;
    await invokeAnthropic({
      apiKey: 'test-ant',
      model: 'claude-sonnet-4-20250514',
      messages: sampleMultiTurnHistory,
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(init.body);
        return makeMockResponse({
          model: 'claude-sonnet-4-20250514',
          content: [{ type: 'text', text: 'Anthropic multi-turn OK' }],
          usage: { input_tokens: 40, output_tokens: 10 },
        });
      },
    });
    assert.equal(capturedBody.messages[1].content[1].type, 'tool_use');
    assert.equal(capturedBody.messages[2].content[0].type, 'tool_result');
  });

  it('serializes multi-turn functionCall and functionResponse parts for Google Gemini API', async () => {
    const formatted = formatMessagesForGemini(sampleMultiTurnHistory);
    assert.equal(formatted.systemInstruction.parts[0].text, 'You are Harley v2.0.');
    // user, model(text + 2 functionCall), merged user(2 functionResponse)
    assert.equal(formatted.contents.length, 3);
    const modelTurn = formatted.contents[1];
    assert.equal(modelTurn.role, 'model');
    assert.equal(modelTurn.parts[1].functionCall.name, 'browser_navigate');
    assert.deepEqual(modelTurn.parts[1].functionCall.args, { url: 'https://example.com' });
    assert.equal(modelTurn.parts[2].functionCall.name, 'browser_a11y_snapshot');

    const toolTurn = formatted.contents[2];
    assert.equal(toolTurn.role, 'user');
    assert.equal(toolTurn.parts.length, 2);
    assert.equal(toolTurn.parts[0].functionResponse.name, 'browser_navigate');
    assert.deepEqual(toolTurn.parts[0].functionResponse.response, { ok: true, url: 'https://example.com' });
    // Second tool result omitted `name` — should resolve `browser_a11y_snapshot` from call_snap_2!
    assert.equal(toolTurn.parts[1].functionResponse.name, 'browser_a11y_snapshot');
    assert.deepEqual(toolTurn.parts[1].functionResponse.response, { result: 'Heading: Pricing Plans' });

    let capturedBody = null;
    await invokeGemini({
      apiKey: 'test-gem',
      model: 'gemini-2.5-flash',
      messages: sampleMultiTurnHistory,
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(init.body);
        return makeMockResponse({
          candidates: [{ content: { parts: [{ text: 'Gemini multi-turn OK' }] } }],
          usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 8 },
        });
      },
    });
    assert.equal(capturedBody.contents[1].parts[1].functionCall.name, 'browser_navigate');
    assert.equal(capturedBody.contents[2].parts[1].functionResponse.name, 'browser_a11y_snapshot');
  });

  it('executes realistic multi-step form fill -> Tier-2 HITL submit -> summary in harley-local-core', async () => {
    const tools = [
      { name: 'browser_a11y_snapshot' },
      { name: 'browser_type' },
      { name: 'browser_click' },
    ];
    const conversation = [
      { role: 'system', content: '## Form Fill Profile\n- Name: Jordan Blake\n- Email: jordan@acme.dev' },
      { role: 'user', content: 'Fill out the contact form and submit it.' },
    ];

    // Turn 0: Snapshot
    const t0 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t0.toolCalls.length, 1);
    assert.equal(t0.toolCalls[0].name, 'browser_a11y_snapshot');
    conversation.push(createAssistantToolMessage(t0));
    conversation.push(
      createToolResultMessage({
        toolCallId: t0.toolCalls[0].id,
        name: 'browser_a11y_snapshot',
        content: JSON.stringify({ url: 'https://acme.dev/contact', elements: ['input[name="name"]', 'button[type="submit"]'] }),
      })
    );

    // Turn 1: Type form field using memory profile
    const t1 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t1.toolCalls.length, 1);
    assert.equal(t1.toolCalls[0].name, 'browser_type');
    assert.equal(t1.toolCalls[0].arguments.text, 'Jordan Blake');
    conversation.push(createAssistantToolMessage(t1));
    conversation.push(
      createToolResultMessage({
        toolCallId: t1.toolCalls[0].id,
        name: 'browser_type',
        content: JSON.stringify({ ok: true, typed: 'Jordan Blake' }),
      })
    );

    // Turn 2: State-mutating submit click with filledFields preview
    const t2 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t2.toolCalls.length, 1);
    assert.equal(t2.toolCalls[0].name, 'browser_click');
    assert.equal(t2.toolCalls[0].arguments.isStateMutating, true);
    assert.equal(t2.toolCalls[0].arguments.buttonLabel, 'Submit Form');
    assert.ok(Array.isArray(t2.toolCalls[0].arguments.filledFields));
    assert.equal(t2.toolCalls[0].arguments.filledFields[0].value, 'Jordan Blake');
    conversation.push(createAssistantToolMessage(t2));
    conversation.push(
      createToolResultMessage({
        toolCallId: t2.toolCalls[0].id,
        name: 'browser_click',
        content: JSON.stringify({ ok: true, submitted: true }),
      })
    );

    // Turn 3 (Final): Structured Markdown summary citing source
    const t3 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t3.toolCalls.length, 0);
    assert.ok(t3.content.includes('## Harley Autonomous Run Summary'));
    assert.ok(t3.content.includes('https://acme.dev/contact'));
  });

  it('executes realistic multi-step research -> table extract -> research_export -> Markdown summary in harley-local-core', async () => {
    const tools = [
      { name: 'browser_a11y_snapshot' },
      { name: 'browser_extract_table' },
      { name: 'browser_extract_links' },
      { name: 'research_export' },
    ];
    const conversation = [
      { role: 'user', content: 'Research the pricing table on this page and export it to CSV.' },
    ];

    // Turn 0: Snapshot
    const t0 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t0.toolCalls[0].name, 'browser_a11y_snapshot');
    conversation.push(createAssistantToolMessage(t0));
    conversation.push(
      createToolResultMessage({
        toolCallId: t0.toolCalls[0].id,
        name: 'browser_a11y_snapshot',
        content: JSON.stringify({ url: 'https://pricing.example.com/plans', title: 'Cloud Pricing' }),
      })
    );

    // Turn 1: Extract Table
    const t1 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t1.toolCalls[0].name, 'browser_extract_table');
    conversation.push(createAssistantToolMessage(t1));
    conversation.push(
      createToolResultMessage({
        toolCallId: t1.toolCalls[0].id,
        name: 'browser_extract_table',
        content: JSON.stringify({
          url: 'https://pricing.example.com/plans',
          rows: [
            { Plan: 'Starter', Price: '$0' },
            { Plan: 'Pro', Price: '$29' },
          ],
        }),
      })
    );

    // Turn 2: Research Export (CSV)
    const t2 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t2.toolCalls[0].name, 'research_export');
    assert.equal(t2.toolCalls[0].arguments.format, 'csv');
    assert.equal(t2.toolCalls[0].arguments.rows.length, 2);
    assert.ok(t2.toolCalls[0].arguments.sources.includes('https://pricing.example.com/plans'));
    conversation.push(createAssistantToolMessage(t2));
    conversation.push(
      createToolResultMessage({
        toolCallId: t2.toolCalls[0].id,
        name: 'research_export',
        content: JSON.stringify({ ok: true, exportId: 'exp_123', downloadUrl: '/api/exports/exp_123/download' }),
      })
    );

    // Turn 3 (Final): Structured Markdown summary citing sources & export link
    const t3 = await invokeHarleyLocalCore({ messages: conversation, tools });
    assert.equal(t3.toolCalls.length, 0);
    assert.ok(t3.content.includes('## Harley Autonomous Run Summary'));
    assert.ok(t3.content.includes('/api/exports/exp_123/download'));
    assert.ok(t3.content.includes('https://pricing.example.com/plans'));

    // Also verify normalizeConversationMessages preserves toolCalls/toolCallId cleanly
    const normalized = normalizeConversationMessages(conversation);
    assert.equal(normalized.filter((m) => m.role === 'tool').length, 3);
    assert.ok(normalized.some((m) => m.role === 'assistant' && m.toolCalls?.length === 1));
  });
});
