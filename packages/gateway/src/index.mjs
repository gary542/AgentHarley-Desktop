import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGatewayServer } from './server.mjs';
import { BridgeHub } from './bridge-hub.mjs';
import { MobileRelay } from './mobile-relay.mjs';
import { SkillRegistry } from './skill-registry.mjs';
import { AgentOrchestrator } from './agent-orchestrator.mjs';
import { PlaybookScheduler } from './playbook-scheduler.mjs';

export {
  createGatewayServer,
  BridgeHub,
  MobileRelay,
  SkillRegistry,
  AgentOrchestrator,
  PlaybookScheduler,
};

/**
 * Convenience helper to create and immediately start the Harley Gateway.
 */
export async function startGateway(options = {}) {
  const gateway = createGatewayServer(options);
  const info = await gateway.start();
  return { ...gateway, info };
}

// Run directly when executed as main CLI script (`node packages/gateway/src/index.mjs`)
const isDirectMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectMain) {
  const gateway = createGatewayServer();
  gateway
    .start()
    .then((info) => {
      const pairing = gateway.mobileRelay.getPairingInfo(`${info.host}:${info.port}`);
      console.log(`[Harley Gateway] Listening on ${info.url}`);
      console.log(`[Harley Gateway] Desktop UI:       ${info.url}/`);
      console.log(`[Harley Gateway] Mobile PWA:       ${info.url}/mobile`);
      console.log(`[Harley Gateway] Extension Bridge: ${info.wsBridgeUrl}`);
      console.log(`[Harley Gateway] Mobile Pairing:   ${pairing.code} (fingerprint ${pairing.fingerprint})`);
    })
    .catch((err) => {
      console.error('[Harley Gateway] Failed to start:', err);
      process.exit(1);
    });

  const shutdown = async () => {
    await gateway.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
