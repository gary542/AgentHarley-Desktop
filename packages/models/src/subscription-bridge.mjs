/**
 * Harley Model Hub — CLI & Subscription Bridge Probes / Runners
 *
 * Safely detects and bridges existing user AI subscriptions without requiring duplicate API billing:
 * - Claude Code / Pro-Max CLI (`claude`)
 * - OpenAI Codex / ChatGPT CLI (`codex`)
 * - Gemini CLI / Google One AI (`gemini`)
 * - GitHub Copilot (`gh auth token` / `GITHUB_TOKEN`)
 *
 * Uses `execFile` (strict argument array, zero shell interpolation) with tight timeouts.
 * Pure Node 23 ESM, zero third-party dependencies.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function runExecFile(binary, args, options = {}) {
  const timeout = options.timeoutMs ?? 2500;
  return new Promise((resolve) => {
    try {
      execFile(
        binary,
        args,
        {
          timeout,
          maxBuffer: options.maxBuffer ?? 2 * 1024 * 1024,
          env: options.env || process.env,
        },
        (error, stdout, stderr) => {
          resolve({
            ok: !error,
            code: error ? (error.code ?? 1) : 0,
            stdout: String(stdout || '').trim(),
            stderr: String(stderr || '').trim(),
            error: error ? error.message : null,
          });
        }
      );
    } catch (err) {
      resolve({ ok: false, code: -1, stdout: '', stderr: '', error: err.message });
    }
  });
}

function hasAnyPath(paths) {
  return paths.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

export async function probeClaudeCli(options = {}) {
  const exec = options.execFn || runExecFile;
  const home = options.homeDir || os.homedir();
  const ver = await exec('claude', ['--version'], { timeoutMs: options.timeoutMs ?? 2000 });
  const authDetected =
    ver.ok &&
    (Boolean(process.env.ANTHROPIC_API_KEY) ||
      hasAnyPath([
        path.join(home, '.claude'),
        path.join(home, '.claude.json'),
        path.join(home, '.config', 'claude'),
      ]));

  return {
    id: 'claude-cli',
    provider: 'claude-cli',
    name: 'Claude Code / Pro-Max CLI',
    binary: 'claude',
    installed: ver.ok,
    available: ver.ok && authDetected,
    authDetected,
    version: ver.ok ? ver.stdout.split('\n')[0] : null,
    reason: !ver.ok ? 'claude CLI not found on PATH' : authDetected ? 'Authenticated CLI detected' : 'CLI installed; run `claude login` to authenticate',
  };
}

export async function probeCodexCli(options = {}) {
  const exec = options.execFn || runExecFile;
  const home = options.homeDir || os.homedir();
  const ver = await exec('codex', ['--version'], { timeoutMs: options.timeoutMs ?? 2000 });
  const authDetected =
    ver.ok &&
    (Boolean(process.env.OPENAI_API_KEY) ||
      hasAnyPath([
        path.join(home, '.codex', 'auth.json'),
        path.join(home, '.codex'),
        path.join(home, '.config', 'codex'),
      ]));

  return {
    id: 'codex-cli',
    provider: 'codex-cli',
    name: 'OpenAI Codex / ChatGPT CLI',
    binary: 'codex',
    installed: ver.ok,
    available: ver.ok && authDetected,
    authDetected,
    version: ver.ok ? ver.stdout.split('\n')[0] : null,
    reason: !ver.ok ? 'codex CLI not found on PATH' : authDetected ? 'Authenticated CLI detected' : 'CLI installed; run `codex login` to authenticate',
  };
}

export async function probeGeminiCli(options = {}) {
  const exec = options.execFn || runExecFile;
  const home = options.homeDir || os.homedir();
  const ver = await exec('gemini', ['--version'], { timeoutMs: options.timeoutMs ?? 2000 });
  const authDetected =
    ver.ok &&
    (Boolean(process.env.GEMINI_API_KEY) ||
      hasAnyPath([
        path.join(home, '.gemini', 'oauth_creds.json'),
        path.join(home, '.gemini', 'settings.json'),
        path.join(home, '.config', 'gemini'),
      ]));

  return {
    id: 'gemini-cli',
    provider: 'gemini-cli',
    name: 'Gemini CLI / Google One AI',
    binary: 'gemini',
    installed: ver.ok,
    available: ver.ok && authDetected,
    authDetected,
    version: ver.ok ? ver.stdout.split('\n')[0] : null,
    reason: !ver.ok ? 'gemini CLI not found on PATH' : authDetected ? 'Authenticated CLI detected' : 'CLI installed; run `gemini` to sign in',
  };
}

export async function probeGithubCopilot(options = {}) {
  const exec = options.execFn || runExecFile;
  const envToken = options.githubToken || process.env.GITHUB_TOKEN || '';
  if (envToken) {
    return {
      id: 'github-copilot',
      provider: 'github-copilot',
      name: 'GitHub Copilot Subscription',
      binary: 'gh',
      installed: true,
      available: true,
      authDetected: true,
      version: 'token',
      reason: 'GitHub token configured via vault/env',
    };
  }

  const tokenRes = await exec('gh', ['auth', 'token'], { timeoutMs: options.timeoutMs ?? 2000 });
  const hasToken = tokenRes.ok && tokenRes.stdout.length > 10;

  return {
    id: 'github-copilot',
    provider: 'github-copilot',
    name: 'GitHub Copilot Subscription',
    binary: 'gh',
    installed: tokenRes.code !== 'ENOENT',
    available: hasToken,
    authDetected: hasToken,
    version: hasToken ? 'gh-auth' : null,
    reason: hasToken ? 'GitHub CLI authentication token detected' : 'Run `gh auth login` or set GITHUB_TOKEN',
  };
}

/**
 * Probe all 4 subscription bridges in parallel.
 */
export async function discoverSubscriptions(options = {}) {
  const [claude, codex, gemini, copilot] = await Promise.all([
    probeClaudeCli(options),
    probeCodexCli(options),
    probeGeminiCli(options),
    probeGithubCopilot(options),
  ]);
  return [claude, codex, gemini, copilot];
}

function messagesToSinglePrompt(messages = []) {
  return messages
    .map((m) => `${String(m.role || 'user').toUpperCase()}: ${typeof m.content === 'string' ? m.content : JSON.stringify(m.content)}`)
    .join('\n\n');
}

/**
 * Invoke a CLI subscription bridge non-interactively and normalize its response.
 */
export async function invokeSubscriptionBridge(providerId, {
  messages = [],
  prompt = '',
  model = '',
  githubToken = '',
  timeoutMs = 30_000,
  execFn = runExecFile,
  fetchImpl = globalThis.fetch,
} = {}) {
  const finalPrompt = prompt || messagesToSinglePrompt(messages);

  if (providerId === 'claude-cli') {
    const res = await execFn('claude', ['-p', finalPrompt, '--output-format', 'text'], { timeoutMs });
    if (!res.ok) throw new Error(`claude-cli failed: ${res.stderr || res.error || 'unknown error'}`);
    return {
      content: res.stdout,
      toolCalls: [],
      model: model || 'claude-cli',
      provider: 'claude-cli',
      usage: { promptTokens: 0, completionTokens: 0 },
    };
  }

  if (providerId === 'codex-cli') {
    const res = await execFn('codex', ['exec', finalPrompt], { timeoutMs });
    if (!res.ok) throw new Error(`codex-cli failed: ${res.stderr || res.error || 'unknown error'}`);
    return {
      content: res.stdout,
      toolCalls: [],
      model: model || 'codex-cli',
      provider: 'codex-cli',
      usage: { promptTokens: 0, completionTokens: 0 },
    };
  }

  if (providerId === 'gemini-cli') {
    const res = await execFn('gemini', ['-p', finalPrompt], { timeoutMs });
    if (!res.ok) throw new Error(`gemini-cli failed: ${res.stderr || res.error || 'unknown error'}`);
    return {
      content: res.stdout,
      toolCalls: [],
      model: model || 'gemini-cli',
      provider: 'gemini-cli',
      usage: { promptTokens: 0, completionTokens: 0 },
    };
  }

  if (providerId === 'github-copilot') {
    let token = githubToken || process.env.GITHUB_TOKEN || '';
    if (!token) {
      const gh = await execFn('gh', ['auth', 'token'], { timeoutMs: 3000 });
      if (gh.ok && gh.stdout) token = gh.stdout;
    }
    if (!token) {
      throw new Error('GitHub Copilot bridge requires `gh auth login` or GITHUB_TOKEN');
    }

    const resp = await fetchImpl('https://api.githubcopilot.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Editor-Version': 'Harley/1.0',
        'Copilot-Integration-Id': 'harley-desktop',
      },
      body: JSON.stringify({
        model: model && model !== 'github-copilot' ? model : 'gpt-4o',
        messages: messages.length ? messages : [{ role: 'user', content: finalPrompt }],
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`github-copilot HTTP ${resp.status}: ${errText.slice(0, 240)}`);
    }
    const data = await resp.json();
    const choice = data.choices?.[0]?.message || {};
    return {
      content: choice.content || '',
      toolCalls: (choice.tool_calls || []).map((tc) => ({
        id: tc.id,
        name: tc.function?.name,
        arguments: safeJsonParse(tc.function?.arguments),
      })),
      model: data.model || model || 'github-copilot',
      provider: 'github-copilot',
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
      },
    };
  }

  throw new Error(`Unknown subscription bridge provider: ${providerId}`);
}

function safeJsonParse(val) {
  if (val && typeof val === 'object') return val;
  try {
    return JSON.parse(String(val || '{}'));
  } catch {
    return {};
  }
}
