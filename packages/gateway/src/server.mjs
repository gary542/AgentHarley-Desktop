import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PORT,
  HARLEY_VERSION,
  MinimalWebSocketServer,
} from '../../shared/src/index.mjs';
import { createStorage, createMemoryStore } from '../../storage/src/index.mjs';
import { createFirewall } from '../../firewall/src/index.mjs';
import { createModelRouter } from '../../models/src/index.mjs';
import { SkillRegistry } from './skill-registry.mjs';
import { BridgeHub } from './bridge-hub.mjs';
import { MobileRelay } from './mobile-relay.mjs';
import { AgentOrchestrator } from './agent-orchestrator.mjs';
import { PlaybookScheduler } from './playbook-scheduler.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const MAX_BODY_BYTES = 20 * 1024 * 1024; // 20 MB (supports voice notes & screenshots)

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

const ALLOWED_GOVERNANCE_DOCS = new Set(['bestpractices.md', 'security.md', 'skills.md']);

function isLoopbackAddress(addr = '') {
  const s = String(addr);
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1' || s === 'localhost';
}

function setCommonHeaders(res, req) {
  const origin = req?.headers?.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Harley-Token, X-Harley-Signature, X-Harley-Timestamp, X-Harley-Client, X-Harley-Transcript, X-Harley-Duration-Ms, X-Harley-Device-Id'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(res, statusCode, data, req = null) {
  setCommonHeaders(res, req);
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readRawBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readRawBody(req);
  if (!raw || raw.length === 0) return {};
  const text = raw.toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON request body'), { statusCode: 400 });
  }
}

/**
 * Minimal zero-dependency multipart/form-data parser for Android OkHttp audio uploads.
 */
function parseMultipartFormData(buffer, contentType) {
  const boundaryMatch = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  if (!boundaryMatch) return { fields: {}, files: {} };
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const delimiter = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = {};

  let pos = buffer.indexOf(delimiter);
  while (pos !== -1) {
    pos += delimiter.length;
    // Check for closing "--"
    if (buffer[pos] === 45 && buffer[pos + 1] === 45) break;
    // Skip leading CRLF
    if (buffer[pos] === 13 && buffer[pos + 1] === 10) pos += 2;

    const nextPos = buffer.indexOf(delimiter, pos);
    if (nextPos === -1) break;

    const part = buffer.subarray(pos, nextPos - 2); // trim trailing CRLF before next boundary
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const headerStr = part.subarray(0, headerEnd).toString('utf8');
      const bodyBuf = part.subarray(headerEnd + 4);
      const dispMatch = headerStr.match(/Content-Disposition:\s*form-data;([^\r\n]+)/i);
      const nameMatch = dispMatch?.[1]?.match(/name="([^"]+)"/i);
      const fileMatch = dispMatch?.[1]?.match(/filename="([^"]*)"/i);
      const typeMatch = headerStr.match(/Content-Type:\s*([^\r\n]+)/i);

      if (nameMatch) {
        const fieldName = nameMatch[1];
        if (fileMatch) {
          files[fieldName] = {
            filename: fileMatch[1],
            mimeType: (typeMatch?.[1] || 'application/octet-stream').trim(),
            buffer: bodyBuf,
          };
        } else {
          fields[fieldName] = bodyBuf.toString('utf8');
        }
      }
    }
    pos = nextPos;
  }

  return { fields, files };
}

/**
 * Safely resolve a static file inside `rootDir` with strict path-traversal protection.
 */
function resolveSafeStaticPath(rootDir, relativeUrlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(relativeUrlPath || '');
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  const cleanRel = decoded.replace(/^\/+/, '');
  const segments = cleanRel.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.startsWith('.')) {
      return null;
    }
  }

  const rootResolved = path.resolve(rootDir);
  const target = path.resolve(rootResolved, segments.join('/'));
  if (target !== rootResolved && !target.startsWith(rootResolved + path.sep)) {
    return null;
  }

  return target;
}

function serveStaticFile(req, res, rootDir, relativePath, fallbackIndex = true) {
  let resolved = resolveSafeStaticPath(rootDir, relativePath);
  if (!resolved) {
    sendJson(res, 403, { ok: false, error: 'Forbidden path' }, req);
    return true;
  }

  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      if (fallbackIndex) {
        resolved = path.join(resolved, 'index.html');
      } else {
        sendJson(res, 404, { ok: false, error: 'Not found' }, req);
        return true;
      }
    }

    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return false;
    }

    const ext = path.extname(resolved).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const content = fs.readFileSync(resolved);

    setCommonHeaders(res, req);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': content.length,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    res.end(content);
    return true;
  } catch {
    return false;
  }
}

/**
 * Create the unified Harley Gateway HTTP + WebSocket Server.
 */
export function createGatewayServer(options = {}) {
  const repoRoot = options.repoRoot || options.rootDir || DEFAULT_REPO_ROOT;
  const host = options.host || process.env.HARLEY_HOST || '127.0.0.1';
  const port = Number(options.port ?? process.env.HARLEY_PORT ?? DEFAULT_PORT);
  const dataDir = options.dataDir || path.join(repoRoot, '.harley-data');
  const skillsDir = options.skillsDir || path.join(repoRoot, 'skills');
  const startedAt = Date.now();

  fs.mkdirSync(dataDir, { recursive: true });

  // Core subsystems (allow DI for tests or custom wiring)
  const storage =
    options.storage ||
    createStorage({
      dataDir,
      forceBackend: options.storageBackend,
    });

  const firewall =
    options.firewall ||
    createFirewall({
      policyMode: options.policyMode || 'balanced',
      auditLogPath: options.auditLogPath ?? path.join(dataDir, 'firewall-audit.jsonl'),
    });

  const memoryDlpGuard = (markdownContent) => {
    if (firewall && typeof firewall.scanMemoryWrite === 'function') {
      return firewall.scanMemoryWrite(markdownContent);
    }
    return { allowed: true, findings: [], redactedText: markdownContent };
  };

  const memoryStore =
    options.memoryStore ||
    createMemoryStore({
      dataDir,
      dlpGuard: memoryDlpGuard,
    });
  // Ensure default .harley-data/memory.md is loaded on startup
  memoryStore.readMemory();

  const modelRouter =
    options.modelRouter ||
    createModelRouter({
      vaultOptions: { dataDir },
      allowLocalFallback: true,
    });

  const skillRegistry =
    options.skillRegistry ||
    new SkillRegistry({
      skillsDir,
      firewall,
    });
  skillRegistry.loadAll();

  const bridgeHub =
    options.bridgeHub ||
    new BridgeHub({
      firewall,
      pairingToken: options.bridgePairingToken,
      requireAuth: options.requireBridgeAuth !== false,
    });

  const mobileRelay =
    options.mobileRelay ||
    new MobileRelay({
      dataDir,
      storage,
      firewall,
      modelRouter,
      bridgeHub,
      host,
      port,
    });

  const orchestrator =
    options.orchestrator ||
    new AgentOrchestrator({
      dataDir,
      storage,
      memoryStore,
      firewall,
      modelRouter,
      bridgeHub,
      skillRegistry,
      mobileRelay,
      maxSteps: options.maxSteps || 18,
    });

  const playbookScheduler =
    options.playbookScheduler ||
    new PlaybookScheduler({
      storage,
      orchestrator,
      bridgeHub,
      mobileRelay,
      tickIntervalMs: options.schedulerTickMs || 15_000,
      autoStart: false,
    });

  mobileRelay.setOrchestrator(orchestrator);
  orchestrator.setPlaybookScheduler(playbookScheduler);

  // Wire mobile WebSocket inline approval decisions directly into Firewall + Orchestrator
  mobileRelay.on('approval_decision', async ({ approvalId, approved, actor }) => {
    const fwRes = firewall.resolveApproval(approvalId, approved, actor || 'mobile');
    if (fwRes.ok) {
      await orchestrator.handleApprovalDecision(approvalId, approved, actor || 'mobile');
    }
  });

  // Static directories
  const assetsDir = path.join(repoRoot, 'assets');
  const mobileWebDir = path.join(repoRoot, 'mobile-web');
  const desktopRendererDir = path.join(repoRoot, 'desktop-app', 'renderer');

  // --- HTTP Request Handler ---
  const httpServer = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        setCommonHeaders(res, req);
        res.writeHead(204);
        res.end();
        return;
      }

      const urlObj = new URL(req.url || '/', `http://${req.headers.host || `${host}:${port}`}`);
      const pathname = urlObj.pathname;
      const method = req.method || 'GET';

      // =========================================================
      // 1. HEALTH & SYSTEM STATUS
      // =========================================================
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(
          res,
          200,
          {
            ok: true,
            status: 'healthy',
            service: 'harley-gateway',
            version: HARLEY_VERSION || '2.0.0',
            persistenceBackend: storage?.backend || 'memory',
            firewall: firewall.policy?.mode || 'balanced',
            bridgeConnected: bridgeHub.extensionClients.size > 0,
            uptimeMs: Date.now() - startedAt,
            timestamp: new Date().toISOString(),
          },
          req
        );
      }

      if (method === 'GET' && pathname === '/api/status') {
        const fwStatus = firewall.getStatus();
        const skills = skillRegistry.listSkills();
        const modelSummary = getModelCatalogSafe(modelRouter);
        const memorySnapshot = memoryStore ? memoryStore.readMemory() : null;
        const playbooksList = playbookScheduler ? playbookScheduler.listPlaybooks() : [];
        const exportsList = orchestrator.listExports(200);
        const docsStatus = Array.from(ALLOWED_GOVERNANCE_DOCS).map((docName) => {
          const full = path.join(repoRoot, docName);
          const exists = fs.existsSync(full);
          return {
            name: docName,
            exists,
            bytes: exists ? fs.statSync(full).size : 0,
          };
        });

        return sendJson(
          res,
          200,
          {
            ok: true,
            service: 'harley-gateway',
            version: HARLEY_VERSION || '2.0.0',
            persistenceBackend: storage?.backend || 'memory',
            storage: typeof storage?.getStats === 'function' ? storage.getStats() : null,
            playbookCount: playbooksList.length,
            exportsCount: exportsList.length,
            memoryLoaded: Boolean(memorySnapshot && typeof memorySnapshot.content === 'string'),
            host,
            port: getActualPort(),
            uptimeMs: Date.now() - startedAt,
            firewall: fwStatus,
            bridge: bridgeHub.getStatus(host, getActualPort()),
            mobile: mobileRelay.getStatus(),
            skills: {
              total: skills.length,
              enabled: skills.filter((s) => s.enabled).length,
              verified: skills.filter((s) => s.verified).length,
              allVerified: Boolean(skillRegistry.lastVerification?.allVerified),
            },
            models: {
              totalModels: modelSummary.models?.length || 0,
              configuredProviders: modelSummary.configuredProviders || [],
              activeDefault: modelSummary.defaultModel || 'harley-local-core',
            },
            sessionsCount: orchestrator.sessions.size,
            docs: docsStatus,
            timestamp: new Date().toISOString(),
          },
          req
        );
      }

      // =========================================================
      // 2. AGENT CHAT & SESSIONS
      // =========================================================
      if (method === 'POST' && pathname === '/api/chat') {
        const body = await readJsonBody(req);
        const normalizedModel = normalizeModelId(body.model, modelRouter);
        const result = await orchestrator.runTask({
          prompt: body.prompt ?? body.message ?? '',
          source: body.source || 'desktop_chat',
          sessionId: body.sessionId || null,
          model: normalizedModel,
          provider: body.provider || null,
          mode: body.mode || body.taskType || body.route || null,
          target: body.target || body.browserTarget || 'auto',
          isScheduled: Boolean(body.isScheduled),
          metadata: body.metadata || {},
        });
        const statusCode = result.blocked ? 200 : result.error ? 400 : 200;
        return sendJson(res, statusCode, { ...result, model: result.modelUsed || null }, req);
      }

      if (method === 'GET' && pathname === '/api/sessions') {
        return sendJson(
          res,
          200,
          {
            ok: true,
            sessions: orchestrator.listSessions(),
          },
          req
        );
      }

      // =========================================================
      // 3. SKILLS REGISTRY & SUPPLY-CHAIN VERIFICATION
      // =========================================================
      if (method === 'GET' && pathname === '/api/skills') {
        return sendJson(
          res,
          200,
          {
            ok: true,
            skills: skillRegistry.listSkills(),
            verification: skillRegistry.lastVerification,
          },
          req
        );
      }

      if (method === 'POST' && pathname === '/api/skills/verify') {
        const report = skillRegistry.verifyAll();
        return sendJson(res, 200, report, req);
      }

      const skillToggleMatch = pathname.match(/^\/api\/skills\/([^/]+)\/toggle$/);
      if (method === 'POST' && skillToggleMatch) {
        const skillName = decodeURIComponent(skillToggleMatch[1]);
        const body = await readJsonBody(req);
        try {
          const updated = skillRegistry.toggleSkill(
            skillName,
            typeof body.enabled === 'boolean' ? body.enabled : undefined
          );
          if (!updated) {
            return sendJson(res, 404, { ok: false, error: `Skill "${skillName}" not found` }, req);
          }
          return sendJson(res, 200, { ok: true, skill: updated }, req);
        } catch (err) {
          return sendJson(res, 403, { ok: false, error: err.message }, req);
        }
      }

      // =========================================================
      // 4. FRONTIER / SUBSCRIPTION / FREE MODEL HUB
      // =========================================================
      if (method === 'GET' && pathname === '/api/models') {
        const catalog = getModelCatalogSafe(modelRouter);
        return sendJson(res, 200, { ok: true, ...catalog }, req);
      }

      if (method === 'POST' && pathname === '/api/models/config') {
        const body = await readJsonBody(req);
        if (!modelRouter) {
          return sendJson(res, 503, { ok: false, error: 'ModelRouter not initialized' }, req);
        }
        const configured = await configureModelRouterSafe(modelRouter, body);
        return sendJson(res, 200, { ok: true, ...configured }, req);
      }

      if (method === 'POST' && pathname === '/api/models/test') {
        const body = await readJsonBody(req);
        if (!modelRouter) {
          return sendJson(res, 503, { ok: false, error: 'ModelRouter not initialized' }, req);
        }
        const testRes = await testModelRouterSafe(modelRouter, body);
        return sendJson(res, 200, { ok: true, ...testRes }, req);
      }

      if (method === 'POST' && pathname === '/api/models/route') {
        const body = await readJsonBody(req);
        if (!modelRouter) {
          return sendJson(res, 503, { ok: false, error: 'ModelRouter not initialized' }, req);
        }
        const routeRes = await routeModelSafe(modelRouter, body);
        return sendJson(res, 200, { ok: true, ...routeRes }, req);
      }

      if (method === 'GET' && pathname === '/api/models/discover') {
        if (!modelRouter) {
          return sendJson(res, 200, { ok: true, localProviders: [], subscriptions: [] }, req);
        }
        const discovered = await discoverModelsSafe(modelRouter);
        return sendJson(res, 200, { ok: true, ...discovered }, req);
      }

      // =========================================================
      // 5. HARLEY AGENT FIREWALL API
      // =========================================================
      if (method === 'GET' && pathname === '/api/firewall/status') {
        return sendJson(res, 200, { ok: true, ...firewall.getStatus() }, req);
      }

      if (method === 'GET' && pathname === '/api/firewall/audit') {
        const limit = Number(urlObj.searchParams.get('limit') || 100);
        const verdictFilter = urlObj.searchParams.get('verdict') || undefined;
        const entries = firewall.getAuditLog({ limit, verdict: verdictFilter });
        const integrity = firewall.verifyAuditIntegrity();
        return sendJson(
          res,
          200,
          {
            ok: true,
            chainValid: Boolean(integrity?.valid ?? integrity?.ok ?? true),
            integrity,
            entries,
          },
          req
        );
      }

      if (method === 'GET' && pathname === '/api/firewall/approvals') {
        const statusParam = urlObj.searchParams.get('status') || null;
        const rawPending = firewall.listPendingApprovals();
        const rawAll = typeof firewall.listApprovals === 'function'
          ? firewall.listApprovals({ status: statusParam, limit: 50 })
          : rawPending;
        const pending = rawPending.map(enrichApprovalRecord);
        const all = rawAll.map(enrichApprovalRecord);
        return sendJson(
          res,
          200,
          {
            ok: true,
            pending,
            approvals: statusParam ? all : pending,
            all,
          },
          req
        );
      }

      const approvalMatch = pathname.match(/^\/api\/firewall\/approvals\/([^/]+)\/decision$/);
      if (method === 'POST' && approvalMatch) {
        const approvalId = decodeURIComponent(approvalMatch[1]);
        const body = await readJsonBody(req);
        const approved =
          typeof body.approved === 'boolean'
            ? body.approved
            : String(body.decision || '').toLowerCase() === 'approve' ||
              String(body.decision || '').toLowerCase() === 'approved';
        const actor = String(body.actor || body.decidedBy || 'user');

        const fwRes = firewall.resolveApproval(approvalId, approved, actor);
        if (!fwRes.ok) {
          return sendJson(res, 404, fwRes, req);
        }

        const resumeRes = await orchestrator.handleApprovalDecision(approvalId, approved, actor);
        return sendJson(
          res,
          200,
          {
            ok: true,
            id: approvalId,
            status: approved ? 'approved' : 'denied',
            approval: enrichApprovalRecord(fwRes.approval),
            approved,
            resumed: resumeRes.resumed,
            taskResult: resumeRes.taskResult || null,
          },
          req
        );
      }

      if (method === 'POST' && pathname === '/api/firewall/policy') {
        const body = await readJsonBody(req);
        const mode =
          body.mode ||
          body.policyMode ||
          (typeof body.policy === 'string' ? body.policy : undefined);
        const overrides = {};
        if (body.layers && typeof body.layers === 'object') {
          const mappedLayers = { ...body.layers };
          if ('indirectDomGuard' in mappedLayers) {
            mappedLayers.domGuard = Boolean(mappedLayers.indirectDomGuard);
            delete mappedLayers.indirectDomGuard;
          }
          if ('egressDlp' in mappedLayers) {
            const flag = Boolean(mappedLayers.egressDlp);
            mappedLayers.egress = flag;
            mappedLayers.dlp = flag;
            mappedLayers.redLines = flag;
            delete mappedLayers.egressDlp;
          }
          if ('sensitivePause' in mappedLayers) {
            overrides.sensitivePortalPause = Boolean(mappedLayers.sensitivePause);
            delete mappedLayers.sensitivePause;
          }
          overrides.layers = mappedLayers;
        }
        if (typeof body.sensitivePortalPause === 'boolean') overrides.sensitivePortalPause = body.sensitivePortalPause;
        if (typeof body.sensitivePause === 'boolean') overrides.sensitivePortalPause = body.sensitivePause;
        if (typeof body.enforceAllowlistOnly === 'boolean') overrides.enforceAllowlistOnly = body.enforceAllowlistOnly;
        if (Array.isArray(body.allowlist)) {
          for (const d of body.allowlist) firewall.addAllowedDomain(d);
        }
        if (Array.isArray(body.denylist)) {
          for (const d of body.denylist) firewall.addDeniedDomain(d);
        }
        const updated = firewall.setPolicy(mode, overrides);
        bridgeHub.broadcastToDesktop({
          type: 'firewall.policy_updated',
          policy: updated,
          timestamp: new Date().toISOString(),
        });
        return sendJson(res, 200, { ok: true, mode: updated.mode, policy: updated }, req);
      }

      if (method === 'POST' && pathname === '/api/firewall/scan') {
        const body = await readJsonBody(req);
        const result = firewall.evaluateAction({
          source: body.source || 'scanner',
          type: body.type || 'prompt',
          content: body.content ?? body.text ?? '',
          targetUrl: body.targetUrl ?? body.url ?? '',
          toolName: body.toolName ?? body.tool ?? '',
          args: body.args ?? null,
          skillId: body.skillId ?? null,
          isScheduled: Boolean(body.isScheduled),
        });
        return sendJson(res, 200, { ok: true, ...result }, req);
      }

      // =========================================================
      // 5B. PERSISTENT MEMORY (`.harley-data/memory.md` + DLP GUARD)
      // =========================================================
      if (method === 'GET' && pathname === '/api/memory') {
        const mem = memoryStore.readMemory();
        return sendJson(
          res,
          200,
          {
            ok: true,
            dlpProtected: true,
            ...mem,
          },
          req
        );
      }

      if (method === 'PUT' && pathname === '/api/memory') {
        const body = await readJsonBody(req);
        const content = body.content ?? body.markdown;
        if (typeof content !== 'string') {
          return sendJson(res, 400, { ok: false, error: 'Memory content must be a markdown string' }, req);
        }

        const dlpCheck = memoryDlpGuard(content);
        if (
          dlpCheck &&
          (dlpCheck.allowed === false ||
            dlpCheck.blocked === true ||
            (Array.isArray(dlpCheck.findings) && dlpCheck.findings.length > 0))
        ) {
          return sendJson(
            res,
            400,
            {
              ok: false,
              blocked: true,
              error: 'Blocked by Harley Firewall Memory DLP Guard: sensitive secrets cannot be saved into memory.md',
              findings: dlpCheck.findings || [],
              redactedText: dlpCheck.redactedText || undefined,
            },
            req
          );
        }

        const writeRes = memoryStore.writeMemory(content, { dlpGuard: memoryDlpGuard });
        if (!writeRes.ok || writeRes.blocked) {
          return sendJson(
            res,
            400,
            {
              ok: false,
              blocked: true,
              error: writeRes.reason || 'Blocked by Harley Firewall Memory DLP Guard',
              findings: writeRes.findings || [],
            },
            req
          );
        }

        bridgeHub.broadcastToDesktop({
          type: 'memory.updated',
          updatedAt: writeRes.updatedAt,
          formProfile: writeRes.formProfile,
          timestamp: new Date().toISOString(),
        });

        return sendJson(res, 200, { ok: true, dlpProtected: true, ...writeRes }, req);
      }

      // =========================================================
      // 5C. PLAYBOOKS & FAIL-SAFE SCHEDULER
      // =========================================================
      if (method === 'GET' && pathname === '/api/playbooks') {
        const limit = Number(urlObj.searchParams.get('runsLimit') || 30);
        return sendJson(
          res,
          200,
          {
            ok: true,
            playbooks: playbookScheduler.listPlaybooks(),
            runs: playbookScheduler.listPlaybookRuns(null, limit),
          },
          req
        );
      }

      if (method === 'POST' && pathname === '/api/playbooks') {
        const body = await readJsonBody(req);
        const playbook = playbookScheduler.savePlaybook(body);
        return sendJson(res, 200, { ok: true, playbook }, req);
      }

      if (method === 'POST' && pathname === '/api/playbooks/from-task') {
        const body = await readJsonBody(req);
        const refId = body.taskId || body.sessionId || body.taskIdOrSessionId;
        const playbook = playbookScheduler.createPlaybookFromTask(refId, {
          name: body.name,
          description: body.description,
          scheduleIntervalMs: body.scheduleIntervalMs,
          scheduleCronOrIntervalMs: body.scheduleCronOrIntervalMs,
          allowedDomains: body.allowedDomains,
        });
        return sendJson(res, 200, { ok: true, playbook }, req);
      }

      const playbookRunMatch = pathname.match(/^\/api\/playbooks\/([^/]+)\/run$/);
      if (method === 'POST' && playbookRunMatch) {
        const playbookId = decodeURIComponent(playbookRunMatch[1]);
        const body = await readJsonBody(req);
        const runRes = await playbookScheduler.runPlaybook(playbookId, {
          isScheduled: Boolean(body.isScheduled),
          target: body.target || null,
          model: normalizeModelId(body.model, modelRouter),
          provider: body.provider || null,
        });
        return sendJson(res, runRes.statusCode || 200, runRes, req);
      }

      const playbookScheduleMatch = pathname.match(/^\/api\/playbooks\/([^/]+)\/schedule$/);
      if (method === 'POST' && playbookScheduleMatch) {
        const playbookId = decodeURIComponent(playbookScheduleMatch[1]);
        const body = await readJsonBody(req);
        const updated = playbookScheduler.schedulePlaybook(playbookId, body);
        if (!updated) {
          return sendJson(res, 404, { ok: false, error: `Playbook "${playbookId}" not found` }, req);
        }
        return sendJson(res, 200, { ok: true, playbook: updated }, req);
      }

      const playbookItemMatch = pathname.match(/^\/api\/playbooks\/([^/]+)$/);
      if (method === 'DELETE' && playbookItemMatch) {
        const playbookId = decodeURIComponent(playbookItemMatch[1]);
        const deleted = playbookScheduler.deletePlaybook(playbookId);
        if (!deleted) {
          return sendJson(res, 404, { ok: false, error: `Playbook "${playbookId}" not found` }, req);
        }
        return sendJson(res, 200, { ok: true, deleted: true, id: playbookId }, req);
      }

      // =========================================================
      // 5D. RESEARCH EXPORTS (.md / .csv / .json)
      // =========================================================
      if (method === 'GET' && pathname === '/api/exports') {
        const limit = Number(urlObj.searchParams.get('limit') || 50);
        return sendJson(
          res,
          200,
          {
            ok: true,
            exports: orchestrator.listExports(limit),
          },
          req
        );
      }

      if (method === 'POST' && pathname === '/api/exports') {
        const body = await readJsonBody(req);
        const record = orchestrator.createExport(body, {
          taskId: body.taskId || null,
          sessionId: body.sessionId || null,
        });
        return sendJson(res, 200, { ok: true, export: record }, req);
      }

      const exportDownloadMatch = pathname.match(/^\/api\/exports\/([^/]+)\/download$/);
      if (method === 'GET' && exportDownloadMatch) {
        const exportId = decodeURIComponent(exportDownloadMatch[1]);
        const record = orchestrator.getExport(exportId);
        if (!record || !record.filePath) {
          return sendJson(res, 404, { ok: false, error: `Export "${exportId}" not found` }, req);
        }
        const resolvedExportsDir = path.resolve(orchestrator.exportsDir);
        const resolvedFile = path.resolve(record.filePath);
        if (
          !resolvedFile.startsWith(resolvedExportsDir + path.sep) ||
          !fs.existsSync(resolvedFile) ||
          !fs.statSync(resolvedFile).isFile()
        ) {
          return sendJson(res, 404, { ok: false, error: 'Export file not found on disk' }, req);
        }
        const content = fs.readFileSync(resolvedFile);
        const safeDownloadName = path.basename(record.filename || resolvedFile).replace(/["\r\n]/g, '');
        setCommonHeaders(res, req);
        res.writeHead(200, {
          'Content-Type': record.mimeType || 'application/octet-stream',
          'Content-Length': content.length,
          'Content-Disposition': `attachment; filename="${safeDownloadName}"`,
          'Cache-Control': 'no-cache',
        });
        res.end(content);
        return;
      }

      // =========================================================
      // 6. CHROME EXTENSION & BUILT-IN BROWSER BRIDGE API
      // =========================================================
      if (method === 'GET' && pathname === '/api/bridge/status') {
        return sendJson(res, 200, { ok: true, ...bridgeHub.getStatus(host, getActualPort()) }, req);
      }

      if (method === 'POST' && pathname === '/api/bridge/pairing-token') {
        const token = bridgeHub.rotatePairingToken();
        return sendJson(
          res,
          200,
          {
            ok: true,
            token,
            pairingToken: token,
            wsUrl: `ws://${host}:${getActualPort()}/ws/bridge?token=${encodeURIComponent(token)}`,
          },
          req
        );
      }

      if (method === 'POST' && pathname === '/api/bridge/command') {
        const body = await readJsonBody(req);
        const toolName = body.tool || body.method || body.command;
        if (!toolName) {
          return sendJson(res, 400, { ok: false, error: 'Missing tool or method name' }, req);
        }
        const params = body.params || body.args || {};
        const result = await bridgeHub.executeTool(toolName, params, {
          target: body.target || 'auto',
          clientId: body.clientId || null,
          source: body.source || 'desktop_api',
          timeoutMs: body.timeoutMs,
          bypassApprovalId: body.approvalId || null,
        });

        // Wave 1 · Pack 8: Auto-save macro recording to Playbooks when requested via Side Panel or Bridge API
        if (
          toolName === 'browser_record_stop' &&
          result.ok &&
          params.saveAsPlaybook === true &&
          playbookScheduler &&
          typeof playbookScheduler.savePlaybook === 'function'
        ) {
          const rawRecorded = result.result && typeof result.result === 'object' ? result.result : {};
          const recorded = rawRecorded.data && typeof rawRecorded.data === 'object' ? rawRecorded.data : rawRecorded;
          const steps = Array.isArray(recorded.steps) ? recorded.steps : [];
          const pbName = String(
            params.playbookName ||
              params.name ||
              recorded.playbookName ||
              recorded.name ||
              `Recorded Macro (${new Date().toISOString().slice(0, 16)})`
          ).trim();
          const startUrl = recorded.startUrl || recorded.url || 'active tab';
          let domain = recorded.domain || '';
          if (!domain && typeof startUrl === 'string' && /^https?:\/\//i.test(startUrl)) {
            try { domain = new URL(startUrl).hostname; } catch { /* noop */ }
          }
          const pbPrompt =
            String(recorded.generatedPrompt || recorded.suggestedPrompt || '').trim() ||
            `Replay recorded browser macro "${pbName}" (${steps.length} steps) on ${startUrl}.`;
          try {
            const savedPlaybook = playbookScheduler.savePlaybook({
              name: pbName,
              description: recorded.description || `Recorded via Chrome Macro Recorder (${steps.length} sanitized steps)`,
              prompt: pbPrompt,
              steps,
              target: body.target || 'extension',
              allowedDomains: domain ? [domain] : [],
            });
            if (result.result && typeof result.result === 'object') {
              result.result.savedPlaybook = savedPlaybook;
            }
            result.savedPlaybook = savedPlaybook;
            bridgeHub.broadcastToDesktop({
              type: 'playbook.created',
              playbook: savedPlaybook,
              source: 'macro_recorder',
              timestamp: new Date().toISOString(),
            });
          } catch (err) {
            result.playbookSaveError = err.message;
          }
        }

        // Wave 2 · Pack 7 Extended: Auto-persist PDF archive returned by browser_export_page_pdf
        if (toolName === 'browser_export_page_pdf' && result.ok && result.result?.pdfBase64) {
          try {
            const savedExport = orchestrator.savePdfExport({
              title: params.title || result.result.title || 'Harley Page Archive',
              pdfBase64: result.result.pdfBase64,
              url: result.result.url || '',
            });
            result.savedExport = savedExport;
            result.result = {
              ...result.result,
              pdfBase64: undefined,
              savedExport,
              downloadUrl: savedExport.downloadUrl,
            };
          } catch (err) {
            result.exportSaveError = err.message;
          }
        }

        return sendJson(res, 200, result, req);
      }

      // =========================================================
      // 7. ANDROID COMPANION & MOBILE PWA RELAY API
      // =========================================================
      if (method === 'GET' && pathname === '/api/mobile/pairing-info') {
        if (urlObj.searchParams.get('rotate') === 'true') {
          mobileRelay.rotatePairingCode();
        }
        const reqHost = req.headers.host || `${host}:${getActualPort()}`;
        return sendJson(res, 200, { ok: true, ...mobileRelay.getPairingInfo(reqHost) }, req);
      }

      if (method === 'POST' && pathname === '/api/mobile/pair') {
        const body = await readJsonBody(req);
        const result = mobileRelay.pairDevice(body);
        return sendJson(res, result.ok ? 200 : 401, result, req);
      }

      if (method === 'POST' && pathname === '/api/mobile/voice-note') {
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        const authHeader = String(req.headers.authorization || '');
        const bearerToken = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || urlObj.searchParams.get('token') || '';
        const verifiedDevice = bearerToken ? mobileRelay.verifyDeviceToken(bearerToken) : null;

        let payload = {
          deviceId: verifiedDevice?.did || req.headers['x-harley-device-id'] || 'mobile-companion',
        };

        if (contentType.includes('application/json')) {
          const json = await readJsonBody(req);
          payload = {
            ...payload,
            audioBase64: json.audioBase64 || json.audio || null,
            mimeType: json.mimeType || 'audio/m4a',
            durationMs: json.durationMs || 0,
            transcript: json.transcript || json.text || '',
            deviceId: verifiedDevice?.did || json.deviceId || payload.deviceId,
            sessionId: json.sessionId || null,
            target: json.target || 'auto',
          };
        } else if (contentType.includes('multipart/form-data')) {
          const rawBuf = await readRawBody(req);
          const { fields, files } = parseMultipartFormData(rawBuf, req.headers['content-type']);
          const audioFile = files.audio || files.file || files.voice || Object.values(files)[0];
          payload = {
            ...payload,
            audioBuffer: audioFile?.buffer || null,
            mimeType: audioFile?.mimeType || fields.mimeType || 'audio/m4a',
            durationMs: Number(fields.durationMs || 0),
            transcript: fields.transcript || fields.text || '',
            deviceId: verifiedDevice?.did || fields.deviceId || payload.deviceId,
            sessionId: fields.sessionId || null,
            target: fields.target || 'auto',
          };
        } else {
          // Raw audio binary upload
          const rawBuf = await readRawBody(req);
          payload = {
            ...payload,
            audioBuffer: rawBuf,
            mimeType: contentType || 'audio/m4a',
            durationMs: Number(req.headers['x-harley-duration-ms'] || urlObj.searchParams.get('durationMs') || 0),
            transcript: String(req.headers['x-harley-transcript'] || urlObj.searchParams.get('transcript') || ''),
            sessionId: urlObj.searchParams.get('sessionId') || null,
            target: urlObj.searchParams.get('target') || 'auto',
          };
        }

        const result = await mobileRelay.ingestVoiceNote(payload);
        return sendJson(res, 200, result, req);
      }

      if (method === 'GET' && pathname === '/api/mobile/messages') {
        const since = urlObj.searchParams.get('since') || undefined;
        const limit = Number(urlObj.searchParams.get('limit') || 50);
        return sendJson(
          res,
          200,
          {
            ok: true,
            messages: mobileRelay.getMessages({ since, limit }),
          },
          req
        );
      }

      if (method === 'GET' && pathname === '/api/mobile/events') {
        const token = urlObj.searchParams.get('token') || '';
        const decoded = token ? mobileRelay.verifyDeviceToken(token) : null;
        mobileRelay.attachSseClient(req, res, decoded?.did || 'mobile-sse');
        return;
      }

      if (method === 'POST' && pathname === '/api/mobile/push-test') {
        const body = await readJsonBody(req);
        const notification = mobileRelay.pushNotification({
          type: body.type || 'info',
          title: body.title || 'Harley Push Test',
          body: body.body || 'Real-time push notifications from Harley Desktop are active and healthy.',
          taskId: body.taskId || null,
          metadata: { test: true, ...(body.metadata || {}) },
        });
        return sendJson(res, 200, { ok: true, notification }, req);
      }

      // =========================================================
      // 8. GOVERNANCE DOCS READER (whitelisted .md files only)
      // =========================================================
      if (method === 'GET' && pathname === '/api/docs') {
        const docs = Array.from(ALLOWED_GOVERNANCE_DOCS).map((name) => {
          const full = path.join(repoRoot, name);
          const exists = fs.existsSync(full);
          return { name, exists, bytes: exists ? fs.statSync(full).size : 0 };
        });
        return sendJson(res, 200, { ok: true, docs }, req);
      }

      const docMatch = pathname.match(/^\/api\/docs\/([^/]+)$/);
      if (method === 'GET' && docMatch) {
        const docName = decodeURIComponent(docMatch[1]);
        if (!ALLOWED_GOVERNANCE_DOCS.has(docName)) {
          return sendJson(res, 404, { ok: false, error: 'Document not found' }, req);
        }
        const full = path.join(repoRoot, docName);
        if (!fs.existsSync(full)) {
          return sendJson(res, 404, { ok: false, error: 'Document not yet generated' }, req);
        }
        return sendJson(
          res,
          200,
          {
            ok: true,
            name: docName,
            content: fs.readFileSync(full, 'utf8'),
          },
          req
        );
      }

      const rawDocMatch = pathname.match(/^\/docs\/([^/]+)$/);
      if (method === 'GET' && rawDocMatch) {
        const docName = decodeURIComponent(rawDocMatch[1]);
        if (!ALLOWED_GOVERNANCE_DOCS.has(docName)) {
          return sendJson(res, 404, { ok: false, error: 'Document not found' }, req);
        }
        const full = path.join(repoRoot, docName);
        if (!fs.existsSync(full)) {
          return sendJson(res, 404, { ok: false, error: 'Document not yet generated' }, req);
        }
        const markdown = fs.readFileSync(full, 'utf8');
        setCommonHeaders(res, req);
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Length': Buffer.byteLength(markdown),
          'Cache-Control': 'no-cache',
        });
        res.end(markdown);
        return;
      }

      // =========================================================
      // 9. STATIC FILE SERVING (Strict Path-Traversal Protection)
      // =========================================================
      if (method === 'GET' || method === 'HEAD') {
        if (pathname.startsWith('/assets/')) {
          const rel = pathname.slice('/assets/'.length);
          if (serveStaticFile(req, res, assetsDir, rel, false)) return;
        }

        if (pathname === '/mobile' || pathname.startsWith('/mobile/')) {
          const rel = pathname === '/mobile' ? 'index.html' : pathname.slice('/mobile/'.length) || 'index.html';
          if (serveStaticFile(req, res, mobileWebDir, rel, true)) return;
        }

        if (pathname === '/' || pathname === '/desktop' || pathname.startsWith('/desktop/') || !pathname.startsWith('/api/')) {
          const rel =
            pathname === '/' || pathname === '/desktop' || pathname === '/desktop/'
              ? 'index.html'
              : pathname.startsWith('/desktop/')
                ? pathname.slice('/desktop/'.length)
                : pathname.slice(1);
          if (serveStaticFile(req, res, desktopRendererDir, rel, true)) return;
        }
      }

      return sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` }, req);
    } catch (err) {
      const status = err?.statusCode || 500;
      return sendJson(res, status, { ok: false, error: err?.message || 'Internal Server Error' }, req);
    }
  });

  // --- WebSocket Server attached to the same HTTP server ---
  const wss = new MinimalWebSocketServer({
    server: httpServer,
    paths: ['/ws/bridge', '/ws/desktop', '/ws/mobile'],
    verifyClient: (info) => {
      if (info.path === '/ws/bridge') {
        if (bridgeHub.requireAuth && !bridgeHub.verifyBridgeToken(info.token || info.query?.token || '')) {
          return { allowed: false, statusCode: 401, reason: 'Invalid bridge pairing token' };
        }
      }
      return { allowed: true };
    },
  });

  wss.onPath('/ws/bridge', (ws, _req, info) => {
    bridgeHub.handleBridgeConnection(ws, {
      token: info.token || info.query?.token || '',
      clientId: info.query?.clientId,
      name: info.query?.name,
    });
  });

  wss.onPath('/ws/desktop', (ws, _req, info) => {
    bridgeHub.handleDesktopConnection(ws, {
      clientId: info.query?.clientId,
      name: info.query?.name,
    });
  });

  wss.onPath('/ws/mobile', (ws, _req, info) => {
    mobileRelay.handleMobileWsConnection(ws, {
      token: info.token || info.query?.token || '',
      isLoopback: isLoopbackAddress(info.remoteAddress),
    });
  });

  function getActualPort() {
    const addr = httpServer.address();
    return addr && typeof addr === 'object' ? addr.port : port;
  }

  async function start() {
    if (!httpServer.listening) {
      await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          const boundPort = getActualPort();
          mobileRelay.setPort(boundPort);
          resolve();
        });
      });
    }
    const boundPort = getActualPort();
    mobileRelay.setPort(boundPort);
    if (options.enableScheduler !== false) {
      playbookScheduler.start();
    }
    return {
      host,
      port: boundPort,
      url: `http://${host}:${boundPort}`,
      wsBridgeUrl: `ws://${host}:${boundPort}/ws/bridge`,
      wsDesktopUrl: `ws://${host}:${boundPort}/ws/desktop`,
      wsMobileUrl: `ws://${host}:${boundPort}/ws/mobile`,
      version: HARLEY_VERSION || '2.0.0',
      persistenceBackend: storage?.backend || 'memory',
    };
  }

  async function stop() {
    playbookScheduler.stop();
    // Close SSE streams cleanly
    for (const client of mobileRelay.sseClients) {
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    mobileRelay.sseClients.clear();
    wss.close();
    await new Promise((resolve) => {
      if (!httpServer.listening) return resolve();
      httpServer.close(() => resolve());
    });
    if (storage && typeof storage.close === 'function') {
      try {
        storage.close();
      } catch {
        // ignore already closed storage
      }
    }
  }

  return {
    httpServer,
    wss,
    storage,
    memoryStore,
    firewall,
    modelRouter,
    skillRegistry,
    bridgeHub,
    mobileRelay,
    orchestrator,
    playbookScheduler,
    start,
    stop,
    close: stop,
    getAddress: () => ({ host, port: getActualPort() }),
  };
}

// --- Helper utilities & ModelRouter adapters ---

function normalizeModelId(rawModel, modelRouter) {
  if (!rawModel || typeof rawModel !== 'string') return null;
  const trimmed = rawModel.trim();
  if (!trimmed) return null;

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0) return trimmed;

  const prefix = trimmed.slice(0, colonIdx);
  const rest = trimmed.slice(colonIdx + 1);
  // Preserve OpenRouter suffixes like `deepseek/deepseek-r1:free`
  if (!rest || rest === 'free' || prefix.includes('/')) {
    return trimmed;
  }

  const knownProviders = new Set([
    'openai',
    'anthropic',
    'google',
    'gemini',
    'gemini-free',
    'xai',
    'deepseek',
    'mistral',
    'perplexity',
    'groq',
    'openrouter',
    'github-models',
    'cerebras',
    'huggingface',
    'ollama',
    'lmstudio',
    'harley-local',
    'claude-cli',
    'codex-cli',
    'gemini-cli',
    'github-copilot',
  ]);
  if (modelRouter && typeof modelRouter.getProvidersStatus === 'function') {
    for (const p of modelRouter.getProvidersStatus()) {
      if (p?.id) knownProviders.add(p.id);
    }
  }

  return knownProviders.has(prefix) ? rest : trimmed;
}

function enrichApprovalRecord(record) {
  if (!record || typeof record !== 'object') return record;
  const actionObj = record.action && typeof record.action === 'object' ? record.action : {};
  const argsObj = actionObj.args && typeof actionObj.args === 'object' ? actionObj.args : {};
  const reasonsArr = Array.isArray(record.reasons) ? record.reasons : [];
  const reasonText = reasonsArr.join('; ') || actionObj.contentPreview || 'Action requires Human-in-the-Loop approval';
  const riskScore = Number(record.riskScore ?? 50);
  const severity = riskScore >= 80 ? 'critical' : riskScore >= 60 ? 'high' : riskScore >= 35 ? 'medium' : 'low';
  const toolName = actionObj.toolName || actionObj.type || 'agent_action';
  const targetUrl = actionObj.targetUrl || argsObj.url || argsObj.targetUrl || '';
  const isScheduled = Boolean(
    record.isScheduled ||
      actionObj.isScheduled ||
      actionObj.source === 'playbook_scheduler' ||
      record.mutationPreview?.isScheduled
  );

  let mutationPreview = record.mutationPreview || actionObj.mutationPreview || null;
  if (!mutationPreview && (argsObj.buttonLabel || argsObj.label || argsObj.filledFields || argsObj.isStateMutating || isScheduled)) {
    let domain = '';
    try {
      if (targetUrl) domain = new URL(targetUrl).hostname;
    } catch {
      domain = '';
    }
    mutationPreview = {
      buttonLabel: argsObj.buttonLabel || argsObj.label || argsObj.selector || toolName,
      targetUrl,
      domain,
      filledFields: Array.isArray(argsObj.filledFields) ? argsObj.filledFields : [],
      isScheduled,
      summary: reasonText,
    };
  } else if (mutationPreview && typeof mutationPreview === 'object') {
    mutationPreview = {
      ...mutationPreview,
      targetUrl: mutationPreview.targetUrl || targetUrl,
      isScheduled: Boolean(mutationPreview.isScheduled ?? isScheduled),
      filledFields: Array.isArray(mutationPreview.filledFields) ? mutationPreview.filledFields : [],
    };
  }

  return {
    ...record,
    approvalId: record.id,
    toolName,
    tool: toolName,
    targetUrl,
    target: targetUrl,
    reason: reasonText,
    summary: reasonText,
    threatScore: riskScore,
    severity,
    isScheduled,
    mutationPreview,
    requestedAt: record.createdAt,
    source: actionObj.source || 'agent',
  };
}

function getModelCatalogSafe(modelRouter) {
  if (!modelRouter) {
    return {
      models: [{ id: 'harley-local-core', provider: 'harley-local', tier: 'free', name: 'Harley Local Core' }],
      providers: [{ id: 'harley-local', name: 'Harley Local Core', configured: true, available: true, models: ['harley-local-core'] }],
      configuredProviders: ['harley-local'],
      defaultModel: 'harley-local-core',
      activeModel: 'harley-local-core',
    };
  }
  const models = typeof modelRouter.getModels === 'function' ? modelRouter.getModels({}) : [];
  const rawProviders = typeof modelRouter.getProvidersStatus === 'function' ? modelRouter.getProvidersStatus() : [];
  const providers = Array.isArray(rawProviders)
    ? rawProviders.map((p) => {
        const providerId = p.id || p.provider;
        const providerModels = Array.isArray(p.models) && p.models.length > 0
          ? p.models
          : models.filter((m) => m.provider === providerId).map((m) => m.id);
        return {
          ...p,
          id: providerId,
          configured: Boolean(p.available || p.configured),
          models: providerModels,
        };
      })
    : [];
  const routing = typeof modelRouter.getRoutingConfig === 'function' ? modelRouter.getRoutingConfig() : {};
  const health = typeof modelRouter.getHealth === 'function' ? modelRouter.getHealth() : {};
  const configuredProviders = providers
    .filter((p) => p.configured || p.available)
    .map((p) => p.id || p.provider);
  const activeModel = routing.preferredModelId || 'harley-local-core';

  return {
    models,
    providers,
    configuredProviders,
    routing,
    health,
    defaultModel: activeModel,
    activeModel,
  };
}

async function configureModelRouterSafe(modelRouter, body) {
  const providerId = body.provider || body.providerId;
  if (!providerId) {
    throw Object.assign(new Error('Missing provider or providerId'), { statusCode: 400 });
  }
  if (typeof modelRouter.configureProvider === 'function') {
    const result = await modelRouter.configureProvider(providerId, {
      apiKey: body.apiKey,
      baseUrl: body.baseUrl,
      enabled: body.enabled,
      defaultModel: body.defaultModel,
    });
    return {
      provider: providerId,
      result,
      providers: typeof modelRouter.getProvidersStatus === 'function' ? modelRouter.getProvidersStatus() : undefined,
    };
  }
  return { saved: false, error: 'Unsupported config operation on ModelRouter' };
}

async function testModelRouterSafe(modelRouter, body) {
  const providerId = body.provider || body.providerId || 'harley-local';
  if (typeof modelRouter.testProvider === 'function') {
    return await modelRouter.testProvider(providerId, {
      modelId: body.modelId || body.model,
    });
  }
  return { healthy: true, provider: providerId };
}

async function routeModelSafe(modelRouter, body) {
  let routingConfig = typeof modelRouter.getRoutingConfig === 'function' ? modelRouter.getRoutingConfig() : {};

  if (
    typeof modelRouter.setRoutingConfig === 'function' &&
    (body.defaultMode !== undefined ||
      body.preferredModelId !== undefined ||
      body.fallbackOrder !== undefined ||
      body.allowLocalFallback !== undefined)
  ) {
    routingConfig = modelRouter.setRoutingConfig({
      ...(body.defaultMode !== undefined ? { defaultMode: body.defaultMode } : {}),
      ...(body.preferredModelId !== undefined ? { preferredModelId: body.preferredModelId } : {}),
      ...(body.fallbackOrder !== undefined ? { fallbackOrder: body.fallbackOrder } : {}),
      ...(body.allowLocalFallback !== undefined ? { allowLocalFallback: body.allowLocalFallback } : {}),
    });
  }

  const candidates =
    typeof modelRouter.selectCandidates === 'function'
      ? modelRouter.selectCandidates({
          task: body.task || body.taskType || body.mode || routingConfig.defaultMode || 'auto',
          modelId: body.modelId || body.model || undefined,
          requireTools: Boolean(body.requireTools),
        })
      : [];

  return {
    routing: routingConfig,
    selected: candidates[0] || null,
    candidates,
  };
}

async function discoverModelsSafe(modelRouter) {
  if (typeof modelRouter.discoverAll === 'function') {
    const res = await modelRouter.discoverAll({ timeoutMs: 2500 });
    const discovered = [
      ...(Array.isArray(res?.discoveredLocalModels) ? res.discoveredLocalModels : []),
      ...(Array.isArray(res?.subscriptions) ? res.subscriptions.filter((s) => s?.available) : []),
    ];
    return { ...res, discovered };
  }
  return { localProviders: [], discoveredLocalModels: [], subscriptions: [], discovered: [], totalAvailableModels: 0 };
}
