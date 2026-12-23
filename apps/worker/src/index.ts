export {
  createWebhookWorker,
  deliverWebhookJob,
  webhookBackoffDelay,
  WEBHOOK_QUEUE,
  type AuditWriter,
  type WebhookDeliveryAudit,
  type WebhookDeliveryJobData,
} from './webhook-worker.js';
export {
  buildDeliveryHeaders,
  signWebhookPayload,
  verifyWebhookSignature,
} from './webhook-signing.js';
export { startWorkerMetricsServer } from './metrics-server.js';
export {
  createOnchainConfirmationWorker,
  processOnchainWatchJob,
  ONCHAIN_WATCH_QUEUE,
  type ConfirmationWatcherDeps,
  type OnchainWatchJobData,
  type OnchainWatchStore,
  type PaymentPaidEnqueuer,
  type WatchBitcoinAttempt,
  type WatchPaymentRecord,
} from './onchain/confirmation-watcher.js';
export {
  createLightningSettlementWorker,
  processLightningWatchJob,
  LIGHTNING_WATCH_QUEUE,
  type LightningSettlementWatcherDeps,
  type LightningWatchAttempt,
  type LightningWatchJobData,
  type LightningWatchPaymentRecord,
  type LightningWatchStore,
} from './lightning/settlement-watcher.js';
export {
  createOutboxRelayWorker,
  processOutboxRelayJob,
  OUTBOX_RELAY_QUEUE,
  WEBHOOK_DELIVER_QUEUE,
  type OutboxRelayDeps,
  type OutboxRelayJobData,
  type OutboxRelayStore,
} from './outbox/relay-worker.js';
export {
  createExpirePaymentsWorker,
  processExpirePaymentsJob,
  PAYMENTS_EXPIRE_QUEUE,
  type ExpirePaymentsDeps,
  type ExpirePaymentsJobData,
  type ExpirePaymentsStore,
} from './payments/expire-worker.js';

import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { loadConfig } from '@satoshiflow/config';
import type { Worker } from 'bullmq';
import { createWebhookWorker } from './webhook-worker.js';
import {
  createOnchainConfirmationWorker,
  type ConfirmationWatcherDeps,
} from './onchain/confirmation-watcher.js';
import {
  createLightningSettlementWorker,
  type LightningSettlementWatcherDeps,
} from './lightning/settlement-watcher.js';
import { createOutboxRelayWorker, type OutboxRelayDeps } from './outbox/relay-worker.js';
import { createExpirePaymentsWorker, type ExpirePaymentsDeps } from './payments/expire-worker.js';
import { startWorkerMetricsServer } from './metrics-server.js';

export function listWorkerQueues(): readonly string[] {
  return QUEUE_NAMES;
}

export interface WorkerRuntimeStores {
  onchain?: ConfirmationWatcherDeps;
  lightning?: LightningSettlementWatcherDeps;
  outbox?: OutboxRelayDeps;
  expire?: ExpirePaymentsDeps;
}

/**
 * Start queue consumers that have the stores they need.
 * Webhook delivery does not need a payment store (job payload is self-contained).
 */
export function startWorkerRuntime(options: {
  redisUrl: string;
  stores?: WorkerRuntimeStores;
}): Worker[] {
  const connection = { url: options.redisUrl };
  const workers: Worker[] = [];

  const webhookWorker = createWebhookWorker({
    connection,
    auditWriter: async (audit) => {
      console.log(
        JSON.stringify({
          msg: 'webhook.delivery.audit',
          ...audit,
        }),
      );
    },
  });
  webhookWorker.on('completed', (job) => {
    console.log(`Webhook delivery ${job.id} completed`);
  });
  webhookWorker.on('failed', (job, error) => {
    console.error(`Webhook delivery ${job?.id} failed: ${error.message}`);
  });
  workers.push(webhookWorker);

  if (options.stores?.onchain) {
    workers.push(createOnchainConfirmationWorker({ connection, deps: options.stores.onchain }));
  }
  if (options.stores?.lightning) {
    workers.push(
      createLightningSettlementWorker({ connection, deps: options.stores.lightning }),
    );
  }
  if (options.stores?.outbox) {
    workers.push(createOutboxRelayWorker({ connection, deps: options.stores.outbox }));
  }
  if (options.stores?.expire) {
    workers.push(createExpirePaymentsWorker({ connection, deps: options.stores.expire }));
  }

  return workers;
}

export async function main(): Promise<void> {
  const config = loadConfig({ relaxForTests: process.env['NODE_ENV'] === 'test' });
  const metricsPort = Number(process.env['WORKER_METRICS_PORT'] ?? 9464);
  console.log(`SatoshiFlow worker starting. Queues: ${QUEUE_NAMES.join(', ')}`);
  console.log(`Redis: ${config.env.REDIS_URL}`);

  startWorkerMetricsServer(metricsPort);
  console.log(`Worker metrics listening on :${metricsPort}/metrics`);

  const workers = startWorkerRuntime({ redisUrl: config.env.REDIS_URL });
  const started = ['sf.webhooks.deliver'];
  console.log(`Consuming queues: ${started.join(', ')}`);
  console.log(
    'On-chain, Lightning, outbox, and expiry consumers start when startWorkerRuntime is given the matching stores.',
  );
  void workers;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
