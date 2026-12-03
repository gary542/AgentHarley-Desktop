/**
 * @harley/models — Public Entrypoint
 *
 * Exports the unified Frontier, Subscription-Bridge & Free/Local Model Catalog,
 * AES-256-GCM SecretVault, HTTP/CLI provider adapters, Audio Transcription, and ModelRouter.
 */

export {
  PROVIDERS,
  MODEL_CATALOG,
  getCatalog,
  getProviders,
  getProviderMeta,
  getModelById,
  getModelsByTier,
  getModelsByCapability,
} from './catalog.mjs';

export {
  SecretVault,
  PROVIDER_ENV_MAP,
  maskSecret,
} from './vault.mjs';

export {
  formatMessagesForOpenAI,
  formatMessagesForAnthropic,
  formatMessagesForGemini,
  invokeOpenAICompatible,
  invokeAnthropic,
  invokeGemini,
  invokeHuggingFace,
  invokeHarleyLocalCore,
  transcribeAudioWithProvider,
  discoverLocalProviders,
} from './providers.mjs';

export {
  probeClaudeCli,
  probeCodexCli,
  probeGeminiCli,
  probeGithubCopilot,
  discoverSubscriptions,
  invokeSubscriptionBridge,
} from './subscription-bridge.mjs';

export {
  ModelRouter,
  createModelRouter,
  ROUTING_MODES,
  normalizeConversationMessages,
  createAssistantToolMessage,
  createToolResultMessage,
} from './router.mjs';
