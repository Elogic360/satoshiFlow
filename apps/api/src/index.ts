export { buildApp, type AppServices, type BuildAppOptions } from './app.js';
export {
  getHealthStatus,
  getReadinessStatus,
  type HealthStatus,
  type ReadinessResult,
} from './health.js';
export { MemoryStore } from './store/memory-store.js';
export type { AppStore } from './store/types.js';
export {
  hashPassword,
  verifyPassword,
  signWebhookPayload,
  verifyWebhookSignature,
  hashApiKey,
  encryptAesGcm,
  decryptAesGcm,
} from './lib/crypto.js';
export {
  ExchangeRateService,
  MockExchangeRateProvider,
  HttpExchangeRateProvider,
  MemoryRateCache,
  fiatMinorToSats,
  parseFiatAmountToMinor,
} from './services/exchange-rate.js';
export { WebhookService, buildSignedWebhookHeaders, WEBHOOK_QUEUE_NAME } from './services/webhooks.js';

import { buildApp } from './app.js';

export async function main(): Promise<void> {
  const app = await buildApp();
  const port = app.services.config.env.PORT;
  await app.listen({ port, host: '0.0.0.0' });
  app.log.info(`SatoshiFlow API listening on :${port}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
