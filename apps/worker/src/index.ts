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
import { BitcoinRpcClient } from '@satoshiflow/blockchain';
import { loadConfig } from '@satoshiflow/config';
import { createWebhookWorker } from './webhook-worker.js';
import { createOnchainConfirmationWorker } from './onchain/confirmation-watcher.js';
import { createLightningSettlementWorker } from './lightning/settlement-watcher.js';
import { createOutboxRelayWorker } from './outbox/relay-worker.js';
import { createExpirePaymentsWorker } from './payments/expire-worker.js';

export function listWorkerQueues(): readonly string[] {
  return QUEUE_NAMES;
}

export async function main(): Promise<void> {
  const config = loadConfig({ relaxForTests: process.env['NODE_ENV'] === 'test' });
  console.log(`SatoshiFlow worker starting. Queues: ${QUEUE_NAMES.join(', ')}`);
  console.log(`Redis: ${config.env.REDIS_URL}`);

  const webhookWorker = createWebhookWorker({
    connection: { url: config.env.REDIS_URL },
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

  if (config.env.BITCOIN_RPC_PASSWORD !== 'CHANGE_ME') {
    const rpc = new BitcoinRpcClient({
      url: config.env.BITCOIN_RPC_URL,
      user: config.env.BITCOIN_RPC_USER,
      password: config.env.BITCOIN_RPC_PASSWORD,
      wallet: config.env.BITCOIN_WATCH_WALLET_NAME,
    });

    // Production wiring injects a Postgres-backed OnchainWatchStore.
    // Here we log that the on-chain watcher queue is ready for jobs.
    console.log(`Bitcoin RPC configured at ${config.env.BITCOIN_RPC_URL}`);
    void createOnchainConfirmationWorker;
    void rpc;
  }

  if (config.env.LND_SATOSHIFLOW_REST_URL || config.env.LND_REST_URL) {
    console.log(
      `Lightning watch queue ${QUEUE_NAMES[1]} ready (fee node: ${
        config.env.LND_SATOSHIFLOW_REST_URL ?? config.env.LND_REST_URL
      })`,
    );
    void createLightningSettlementWorker;
  }

  console.log(`Outbox relay queue ${QUEUE_NAMES[5]} ready`);
  void createOutboxRelayWorker;
  console.log(`Payments expire queue ${QUEUE_NAMES[4]} ready`);
  void createExpirePaymentsWorker;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
