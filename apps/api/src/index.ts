export { buildApp, type AppServices, type BuildAppOptions } from './app.js';
export {
  getHealthStatus,
  getReadinessStatus,
  type HealthStatus,
  type ReadinessResult,
} from './health.js';
export { MemoryStore } from './store/memory-store.js';
export { PrismaStore } from './store/prisma-store.js';
export { createAppStore, type CreateAppStoreResult } from './store/create-store.js';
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

import { Queue } from 'bullmq';
import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { buildApp } from './app.js';
import { createAppStore } from './store/create-store.js';
import type { WebhookDeliveryJob } from './services/webhooks.js';

export async function main(): Promise<void> {
  const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  const connection = { url: redisUrl };
  const webhookQueue = new Queue<WebhookDeliveryJob>(QUEUE_NAMES[2], { connection });
  const onchainWatchQueue = new Queue(QUEUE_NAMES[0], { connection });
  const lightningWatchQueue = new Queue(QUEUE_NAMES[1], { connection });
  const created = await createAppStore({
    DATABASE_URL: process.env['DATABASE_URL'] ?? '',
  });
  const app = await buildApp({
    store: created.store,
    webhookQueue,
    onchainWatchQueue,
    lightningWatchQueue,
  });
  app.addHook('onClose', async () => {
    if (created.disconnect) {
      await created.disconnect();
    }
  });
  const port = app.services.config.env.PORT;
  await app.listen({ port, host: '0.0.0.0' });
  app.log.info(`SatoshiFlow API listening on :${port} (store=${created.kind})`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
