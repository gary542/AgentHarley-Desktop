import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { sha256, constantTimeEqual } from './crypto-utils.mjs';

export const TRUST_LEVELS = Object.freeze({
  BUILTIN: 'builtin',
  VERIFIED: 'verified',
  COMMUNITY: 'community',
  UNTRUSTED: 'untrusted',
});

export const CAPABILITY_SCOPES = Object.freeze({
  BROWSER_READ: 'browser:read',
  BROWSER_NAVIGATE: 'browser:navigate',
  BROWSER_INTERACT: 'browser:interact',
  BROWSER_SCREENSHOT: 'browser:screenshot',
  BROWSER_TABS: 'browser:tabs',
  BUILTIN_BROWSER: 'builtin-browser:control',
  MOBILE_NOTIFY: 'mobile:notify',
  MOBILE_VOICE_READ: 'mobile:voice:read',
  FIREWALL_INSPECT: 'firewall:inspect',
  FIREWALL_APPROVAL_REQUEST: 'firewall:approval:request',
  RESEARCH_EXTRACT: 'research:extract',
  MODEL_INFER: 'model:infer',
});

const VALID_SCOPE_SET = new Set(Object.values(CAPABILITY_SCOPES));

function parseScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    return splitInlineItems(inner).map((item) => parseScalar(item));
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function splitInlineItems(str) {
  const items = [];
  let current = '';
  let quote = null;
  let depth = 0;

  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (quote) {
      current += ch;
      if (ch === quote && str[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[' || ch === '{') depth += 1;
    if (ch === ']' || ch === '}') depth -= 1;
    if (ch === ',' && depth === 0) {
      items.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim().length > 0) {
    items.push(current.trim());
  }
  return items;
}

function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Lightweight zero-dependency YAML subset parser for OpenClaw/Harley SKILL.md frontmatter.
 * Supports nested mappings, lists, lists of objects, inline arrays, and scalar types.
 */
export function parseSimpleYaml(yamlText) {
  const rawLines = String(yamlText || '').replace(/\r\n/g, '\n').split('\n');
  const lines = [];
  for (const raw of rawLines) {
    const cleaned = stripYamlComment(raw);
    if (cleaned.trim().length === 0) continue;
    const indent = cleaned.match(/^ */)[0].length;
    lines.push({ indent, text: cleaned.trim() });
  }

  let cursor = 0;

  function parseBlock(minIndent) {
    if (cursor >= lines.length) return {};
    if (lines[cursor].text.startsWith('- ') || lines[cursor].text === '-') {
      return parseList(lines[cursor].indent);
    }
    return parseMapping(minIndent);
  }

  function parseList(listIndent) {
    const result = [];
    while (cursor < lines.length) {
      const line = lines[cursor];
      if (line.indent < listIndent) break;
      if (line.indent > listIndent || (!line.text.startsWith('- ') && line.text !== '-')) break;

      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      cursor += 1;

      if (!rest) {
        if (cursor < lines.length && lines[cursor].indent > listIndent) {
          result.push(parseBlock(lines[cursor].indent));
        } else {
          result.push(null);
        }
        continue;
      }

      const kvMatch = rest.match(/^([A-Za-z0-9_.-]+):(?:\s+(.*)|)$/);
      if (kvMatch && !rest.startsWith('"') && !rest.startsWith("'")) {
        const obj = {};
        const key = kvMatch[1];
        const valRaw = (kvMatch[2] || '').trim();
        if (valRaw) {
          obj[key] = parseScalar(valRaw);
        } else if (cursor < lines.length && lines[cursor].indent > listIndent + 2) {
          obj[key] = parseBlock(lines[cursor].indent);
        } else {
          obj[key] = null;
        }
        if (cursor < lines.length && lines[cursor].indent > listIndent) {
          const extra = parseMapping(lines[cursor].indent);
          Object.assign(obj, extra);
        }
        result.push(obj);
      } else {
        result.push(parseScalar(rest));
      }
    }
    return result;
  }

  function parseMapping(mapIndent) {
    const obj = {};
    while (cursor < lines.length) {
      const line = lines[cursor];
      if (line.indent < mapIndent) break;
      if (line.indent > mapIndent) {
        cursor += 1;
        continue;
      }
      if (line.text.startsWith('- ') || line.text === '-') break;

      const colonIdx = line.text.indexOf(':');
      if (colonIdx === -1) {
        cursor += 1;
        continue;
      }

      const key = line.text.slice(0, colonIdx).trim();
      const valRaw = line.text.slice(colonIdx + 1).trim();
      cursor += 1;

      if (valRaw === '|' || valRaw === '>') {
        const blockLines = [];
        while (cursor < lines.length && lines[cursor].indent > mapIndent) {
          blockLines.push(lines[cursor].text);
          cursor += 1;
        }
        obj[key] = valRaw === '|' ? blockLines.join('\n') : blockLines.join(' ');
      } else if (valRaw.length > 0) {
        obj[key] = parseScalar(valRaw);
      } else if (cursor < lines.length && lines[cursor].indent > mapIndent) {
        obj[key] = parseBlock(lines[cursor].indent);
      } else {
        obj[key] = null;
      }
    }
    return obj;
  }

  return parseBlock(0);
}

/**
 * Extract YAML frontmatter (`--- ... ---`) and Markdown body from a SKILL.md string.
 */
export function parseYamlFrontmatter(markdown) {
  const normalized = String(markdown || '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return {
      hasFrontmatter: false,
      rawFrontmatter: '',
      frontmatter: {},
      body: normalized.trim(),
    };
  }
  const rawFrontmatter = match[1];
  const body = match[2].trim();
  const frontmatter = parseSimpleYaml(rawFrontmatter);
  return {
    hasFrontmatter: true,
    rawFrontmatter,
    frontmatter: frontmatter && typeof frontmatter === 'object' ? frontmatter : {},
    body,
  };
}

/**
 * Parse a Harley/OpenClaw skill markdown document and compute its SHA-256 integrity hash.
 */
export function parseSkillMarkdown(markdown, sourcePath = '') {
  const text = String(markdown || '');
  const { hasFrontmatter, frontmatter, body } = parseYamlFrontmatter(text);
  const hash = sha256(text);

  const inferredName = sourcePath
    ? path.basename(path.dirname(sourcePath)) === 'skills'
      ? path.basename(sourcePath, path.extname(sourcePath))
      : path.basename(path.dirname(sourcePath))
    : 'unnamed-skill';

  const scopes = Array.isArray(frontmatter.scopes)
    ? frontmatter.scopes
    : Array.isArray(frontmatter.capabilities)
      ? frontmatter.capabilities
      : [];

  const tools = Array.isArray(frontmatter.tools)
    ? frontmatter.tools.map((t) =>
        typeof t === 'string' ? { name: t, description: '', parameters: {} } : t
      )
    : [];

  return {
    name: String(frontmatter.name || inferredName),
    version: String(frontmatter.version || '1.0.0'),
    description: String(frontmatter.description || ''),
    author: String(frontmatter.author || 'harley-core'),
    trustLevel: String(frontmatter.trustLevel || frontmatter.trust_level || TRUST_LEVELS.COMMUNITY),
    scopes,
    tools,
    tags: Array.isArray(frontmatter.tags) ? frontmatter.tags : [],
    enabledByDefault: frontmatter.enabled !== false,
    hasFrontmatter,
    instructions: body,
    frontmatter,
    hash,
    sourcePath,
  };
}

export function parseSkillFileSync(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return parseSkillMarkdown(content, filePath);
}

export async function parseSkillFile(filePath) {
  const content = await fsp.readFile(filePath, 'utf8');
  return parseSkillMarkdown(content, filePath);
}

/**
 * Validate capability scopes against Harley's least-privilege policy.
 * Rejects wildcard scopes (e.g. `*`, `browser:*`, `shell:*`) to prevent escalation.
 */
export function validateCapabilityScopes(scopes, allowedScopes = null) {
  const errors = [];
  const invalidScopes = [];
  let wildcardDetected = false;

  if (!Array.isArray(scopes)) {
    return {
      valid: false,
      invalidScopes: [],
      wildcardDetected: false,
      errors: ['Scopes must be an array of strings'],
    };
  }

  const allowSet = Array.isArray(allowedScopes) ? new Set(allowedScopes) : VALID_SCOPE_SET;

  for (const scope of scopes) {
    if (typeof scope !== 'string' || scope.trim().length === 0) {
      errors.push('Scope entry must be a non-empty string');
      continue;
    }
    if (scope.includes('*')) {
      wildcardDetected = true;
      invalidScopes.push(scope);
      errors.push(`Wildcard scope forbidden by least-privilege policy: "${scope}"`);
      continue;
    }
    if (!allowSet.has(scope)) {
      invalidScopes.push(scope);
      errors.push(`Unknown or disallowed capability scope: "${scope}"`);
    }
  }

  return {
    valid: errors.length === 0,
    invalidScopes,
    wildcardDetected,
    errors,
  };
}

/**
 * Validate a tool parameter schema definition.
 */
export function validateToolSchema(toolDef) {
  const errors = [];
  if (!toolDef || typeof toolDef !== 'object') {
    return { valid: false, errors: ['Tool definition must be an object'] };
  }
  if (typeof toolDef.name !== 'string' || !/^[a-z][a-z0-9_.-]{1,63}$/.test(toolDef.name)) {
    errors.push(`Invalid tool name: "${toolDef.name}"`);
  }
  if (toolDef.parameters !== undefined && (typeof toolDef.parameters !== 'object' || toolDef.parameters === null)) {
    errors.push('Tool parameters must be an object');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Validate runtime tool arguments against a JSON-schema-like parameter descriptor.
 */
export function validateToolArgs(schema, args = {}) {
  const errors = [];
  if (!schema || typeof schema !== 'object') {
    return { valid: true, errors: [] };
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return { valid: false, errors: ['Tool arguments must be a JSON object'] };
  }

  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (args[key] === undefined || args[key] === null || args[key] === '') {
      errors.push(`Missing required parameter: "${key}"`);
    }
  }

  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  for (const [key, spec] of Object.entries(props)) {
    if (args[key] === undefined) continue;
    const expectedType = spec?.type;
    if (!expectedType) continue;
    const val = args[key];
    if (expectedType === 'array') {
      if (!Array.isArray(val)) errors.push(`Parameter "${key}" must be an array`);
    } else if (expectedType === 'object') {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        errors.push(`Parameter "${key}" must be an object`);
      }
    } else if (typeof val !== expectedType) {
      errors.push(`Parameter "${key}" expected ${expectedType}, got ${typeof val}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a parsed skill descriptor (name, trust level, scopes, tools, instructions).
 */
export function validateSkillDescriptor(skill, allowedScopes = null) {
  const errors = [];
  const warnings = [];

  if (!skill || typeof skill !== 'object') {
    return { valid: false, errors: ['Skill descriptor is missing'], warnings };
  }
  if (!skill.name || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(skill.name)) {
    errors.push(`Invalid skill name "${skill.name}" (use lowercase slug)`);
  }
  if (!Object.values(TRUST_LEVELS).includes(skill.trustLevel)) {
    errors.push(`Invalid trustLevel "${skill.trustLevel}"`);
  }
  if (!skill.hasFrontmatter) {
    warnings.push('Skill file is missing YAML frontmatter block');
  }
  if (!skill.instructions || skill.instructions.length < 10) {
    warnings.push('Skill instructions body is very short or empty');
  }

  const scopeCheck = validateCapabilityScopes(skill.scopes, allowedScopes);
  errors.push(...scopeCheck.errors);

  if (Array.isArray(skill.tools)) {
    for (const tool of skill.tools) {
      const toolCheck = validateToolSchema(tool);
      errors.push(...toolCheck.errors);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Verify a skill's SHA-256 integrity hash against a pinned baseline hash.
 */
export function verifySkillHash(markdownOrHash, expectedHash) {
  if (typeof expectedHash !== 'string' || !/^[0-9a-fA-F]{64}$/.test(expectedHash)) {
    return { verified: false, actualHash: null, expectedHash, reason: 'Invalid expected SHA-256 hash' };
  }
  const actualHash =
    typeof markdownOrHash === 'string' && /^[0-9a-fA-F]{64}$/.test(markdownOrHash)
      ? markdownOrHash.toLowerCase()
      : sha256(markdownOrHash);
  const verified = constantTimeEqual(actualHash, expectedHash.toLowerCase());
  return {
    verified,
    actualHash,
    expectedHash: expectedHash.toLowerCase(),
    reason: verified ? null : 'SHA-256 integrity mismatch (possible supply-chain tampering)',
  };
}
