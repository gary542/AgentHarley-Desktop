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
  invokeOpenAICompatible,
  invokeAnthropic,
  invokeGemini,
  invokeHarleyLocalCore,
  discoverLocalProviders,
  discoverSubscriptions,
  invokeSubscriptionBridge,
  ModelRouter,
  createModelRouter,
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
      vault.setKey('openai', 'sk-test-openai-key-1234567890');
      vault.setKey('groq', 'gsk_test_groq_key_1234567890');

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
      vault.setKey('groq', 'gsk_free_whisper_key_123456');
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
