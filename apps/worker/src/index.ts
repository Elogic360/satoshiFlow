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
export {
  buildWorkerRuntimeStores,
  createStubExpirePaymentsStore,
  createStubLightningWatchStore,
  createStubOnchainWatchStore,
  createStubOutboxRelayStore,
} from './runtime-stores.js';

import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { loadConfig } from '@satoshiflow/config';
import type { Worker } from 'bullmq';
import {
  createWebhookWorker,
  WEBHOOK_QUEUE,
  type AuditWriter,
} from './webhook-worker.js';
import {
  createOnchainConfirmationWorker,
  ONCHAIN_WATCH_QUEUE,
  type ConfirmationWatcherDeps,
} from './onchain/confirmation-watcher.js';
import {
  createLightningSettlementWorker,
  LIGHTNING_WATCH_QUEUE,
  type LightningSettlementWatcherDeps,
} from './lightning/settlement-watcher.js';
import {
  createOutboxRelayWorker,
  OUTBOX_RELAY_QUEUE,
  type OutboxRelayDeps,
} from './outbox/relay-worker.js';
import {
  createExpirePaymentsWorker,
  PAYMENTS_EXPIRE_QUEUE,
  type ExpirePaymentsDeps,
} from './payments/expire-worker.js';
import { startWorkerMetricsServer } from './metrics-server.js';
import { buildWorkerRuntimeStores } from './runtime-stores.js';

/** Queue names for the five consumers started by `startWorkerRuntime`. */
export const WORKER_CONSUMER_QUEUES = [
  ONCHAIN_WATCH_QUEUE,
  LIGHTNING_WATCH_QUEUE,
  WEBHOOK_QUEUE,
  PAYMENTS_EXPIRE_QUEUE,
  OUTBOX_RELAY_QUEUE,
] as const;

export type WorkerConsumerQueue = (typeof WORKER_CONSUMER_QUEUES)[number];

export function listWorkerQueues(): readonly string[] {
  return QUEUE_NAMES;
}

export interface WorkerRuntimeStores {
  onchain: ConfirmationWatcherDeps;
  lightning: LightningSettlementWatcherDeps;
  outbox: OutboxRelayDeps;
  expire: ExpirePaymentsDeps;
}

export interface WorkerRuntimeFactories {
  webhook: typeof createWebhookWorker;
  onchain: typeof createOnchainConfirmationWorker;
  lightning: typeof createLightningSettlementWorker;
  outbox: typeof createOutboxRelayWorker;
  expire: typeof createExpirePaymentsWorker;
}

export interface WorkerRuntime {
  /** All started BullMQ workers (always length 5). */
  workers: Worker[];
  /** Queue names the runtime is consuming. */
  queues: readonly WorkerConsumerQueue[];
  /** Close every worker (and optional side resources) gracefully. */
  shutdown: (signal?: string) => Promise<void>;
}

/**
 * Start all five queue consumers.
 * Stores are required so on-chain, Lightning, outbox, and expiry never stay as
 * unreferenced `void` imports.
 */
export function startWorkerRuntime(options: {
  redisUrl: string;
  stores: WorkerRuntimeStores;
  auditWriter?: AuditWriter;
  factories?: Partial<WorkerRuntimeFactories>;
  onShutdown?: () => Promise<void> | void;
}): WorkerRuntime {
  const connection = { url: options.redisUrl };
  const factories: WorkerRuntimeFactories = {
    webhook: options.factories?.webhook ?? createWebhookWorker,
    onchain: options.factories?.onchain ?? createOnchainConfirmationWorker,
    lightning: options.factories?.lightning ?? createLightningSettlementWorker,
    outbox: options.factories?.outbox ?? createOutboxRelayWorker,
    expire: options.factories?.expire ?? createExpirePaymentsWorker,
  };

  const auditWriter =
    options.auditWriter ??
    (async (audit) => {
      console.log(
        JSON.stringify({
          msg: 'webhook.delivery.audit',
          ...audit,
        }),
      );
    });

  const workers: Worker[] = [];

  const webhookWorker = factories.webhook({ connection, auditWriter });
  webhookWorker.on('completed', (job) => {
    console.log(`Webhook delivery ${job.id} completed`);
  });
  webhookWorker.on('failed', (job, error) => {
    console.error(`Webhook delivery ${job?.id} failed: ${error.message}`);
  });
  workers.push(webhookWorker);

  workers.push(factories.onchain({ connection, deps: options.stores.onchain }));
  workers.push(factories.lightning({ connection, deps: options.stores.lightning }));
  workers.push(factories.outbox({ connection, deps: options.stores.outbox }));
  workers.push(factories.expire({ connection, deps: options.stores.expire }));

  let shuttingDown = false;
  const shutdown = async (signal?: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (signal) {
      console.log(`SatoshiFlow worker shutting down (${signal})`);
    }
    await Promise.allSettled(workers.map((worker) => worker.close()));
    if (options.onShutdown) {
      await options.onShutdown();
    }
  };

  return {
    workers,
    queues: WORKER_CONSUMER_QUEUES,
    shutdown,
  };
}

export async function main(): Promise<void> {
  const config = loadConfig({ relaxForTests: process.env['NODE_ENV'] === 'test' });
  const metricsPort = Number(process.env['WORKER_METRICS_PORT'] ?? 9464);
  console.log(`SatoshiFlow worker starting. Queues: ${QUEUE_NAMES.join(', ')}`);
  console.log(`Redis: ${config.env.REDIS_URL}`);

  const metricsServer = startWorkerMetricsServer(metricsPort, {
    scrapeToken: config.env.METRICS_SCRAPE_TOKEN,
    requireTokenInProduction: config.isProduction,
  });
  console.log(`Worker metrics listening on :${metricsPort}/metrics`);

  const connection = { url: config.env.REDIS_URL };
  const stores = buildWorkerRuntimeStores({
    env: config.env,
    connection,
  });

  const runtime = startWorkerRuntime({
    redisUrl: config.env.REDIS_URL,
    stores,
    onShutdown: async () => {
      await Promise.allSettled([
        stores.outbox.webhookQueue.close(),
        new Promise<void>((resolve, reject) => {
          metricsServer.close((err) => (err ? reject(err) : resolve()));
        }),
      ]);
    },
  });

  console.log(`Consuming queues: ${runtime.queues.join(', ')}`);
  console.log(`Started ${runtime.workers.length} consumers`);

  const onSignal = (signal: string) => {
    void runtime.shutdown(signal).then(() => process.exit(0));
  };
  process.once('SIGINT', () => onSignal('SIGINT'));
  process.once('SIGTERM', () => onSignal('SIGTERM'));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
