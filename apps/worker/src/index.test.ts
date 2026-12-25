import { describe, expect, it, vi } from 'vitest';
import type { Worker } from 'bullmq';
import {
  INSTALLMENT_EXPIRY_QUEUE,
  LIGHTNING_WATCH_QUEUE,
  listWorkerQueues,
  ONCHAIN_WATCH_QUEUE,
  OUTBOX_RELAY_QUEUE,
  PAYMENTS_EXPIRE_QUEUE,
  startWorkerRuntime,
  SUBSCRIPTION_BILLING_QUEUE,
  SUBSCRIPTION_DUNNING_QUEUE,
  WEBHOOK_QUEUE,
  WORKER_CONSUMER_QUEUES,
  processDunningRetryJob,
  processInstallmentExpiryJob,
  processSubscriptionBillingJob,
  type WorkerRuntimeStores,
} from './index.js';
import type { ConfirmationWatcherDeps } from './onchain/confirmation-watcher.js';
import type { LightningSettlementWatcherDeps } from './lightning/settlement-watcher.js';
import type { OutboxRelayDeps } from './outbox/relay-worker.js';
import type { ExpirePaymentsDeps } from './payments/expire-worker.js';

function fakeWorker(name: string): Worker {
  return {
    name,
    on: vi.fn(),
    close: vi.fn(async () => undefined),
  } as unknown as Worker;
}

function mockStores(): WorkerRuntimeStores {
  const onchain = {
    rpc: {} as ConfirmationWatcherDeps['rpc'],
    store: {
      getPaymentById: vi.fn(),
      patchPayment: vi.fn(),
      getBitcoinAttempt: vi.fn(),
      updateBitcoinAttempt: vi.fn(),
    },
  } satisfies ConfirmationWatcherDeps;

  const lightning = {
    resolveMerchantNode: vi.fn(),
    feeNode: null,
    store: {
      getPaymentById: vi.fn(),
      patchPayment: vi.fn(),
      getLightningAttempt: vi.fn(),
      updateLightningAttempt: vi.fn(),
    },
  } satisfies LightningSettlementWatcherDeps;

  const outbox = {
    store: {
      claimPendingOutboxEvents: vi.fn(async () => []),
      getOutboxEvent: vi.fn(async () => null),
      updateOutboxEvent: vi.fn(async () => null),
      listWebhookEndpoints: vi.fn(async () => []),
    },
    webhookQueue: { add: vi.fn(), close: vi.fn() } as unknown as OutboxRelayDeps['webhookQueue'],
  } satisfies OutboxRelayDeps;

  const expire = {
    store: {
      listExpirablePayments: vi.fn(async () => []),
      patchPayment: vi.fn(async () => null),
    },
  } satisfies ExpirePaymentsDeps;

  return {
    onchain,
    lightning,
    outbox,
    expire,
    subscriptionBilling: {
      processDueBilling: vi.fn(async () => ({ billed: ['sub_1'] })),
    },
    dunning: {
      processDunning: vi.fn(async () => ({ retried: ['sub_2'], expired: [] })),
    },
    installmentExpiry: {
      processExpiries: vi.fn(async () => ({ expired: ['ilp_1'] })),
    },
  };
}

describe('@satoshiflow/worker', () => {
  it('exports frozen queue names including Phase 11 billing queues', () => {
    const queues = listWorkerQueues();
    expect(queues).toContain('sf.webhooks.deliver');
    expect(queues).toContain('sf.outbox.relay');
    expect(queues).toContain('sf.payments.expire');
    expect(queues).toContain('sf.subscriptions.bill');
    expect(queues).toContain('sf.subscriptions.dunning');
    expect(queues).toContain('sf.installments.expire');
    expect(WEBHOOK_QUEUE).toBe('sf.webhooks.deliver');
  });

  it('registers and starts all eight consumers', () => {
    const created: string[] = [];
    const stores = mockStores();

    const runtime = startWorkerRuntime({
      redisUrl: 'redis://localhost:6379',
      stores,
      factories: {
        webhook: () => {
          created.push(WEBHOOK_QUEUE);
          return fakeWorker(WEBHOOK_QUEUE);
        },
        onchain: () => {
          created.push(ONCHAIN_WATCH_QUEUE);
          return fakeWorker(ONCHAIN_WATCH_QUEUE);
        },
        lightning: () => {
          created.push(LIGHTNING_WATCH_QUEUE);
          return fakeWorker(LIGHTNING_WATCH_QUEUE);
        },
        outbox: () => {
          created.push(OUTBOX_RELAY_QUEUE);
          return fakeWorker(OUTBOX_RELAY_QUEUE);
        },
        expire: () => {
          created.push(PAYMENTS_EXPIRE_QUEUE);
          return fakeWorker(PAYMENTS_EXPIRE_QUEUE);
        },
        subscriptionBilling: () => {
          created.push(SUBSCRIPTION_BILLING_QUEUE);
          return fakeWorker(SUBSCRIPTION_BILLING_QUEUE);
        },
        dunning: () => {
          created.push(SUBSCRIPTION_DUNNING_QUEUE);
          return fakeWorker(SUBSCRIPTION_DUNNING_QUEUE);
        },
        installmentExpiry: () => {
          created.push(INSTALLMENT_EXPIRY_QUEUE);
          return fakeWorker(INSTALLMENT_EXPIRY_QUEUE);
        },
      },
    });

    expect(runtime.workers).toHaveLength(8);
    expect(runtime.queues).toEqual([...WORKER_CONSUMER_QUEUES]);
    expect(created).toEqual([
      WEBHOOK_QUEUE,
      ONCHAIN_WATCH_QUEUE,
      LIGHTNING_WATCH_QUEUE,
      OUTBOX_RELAY_QUEUE,
      PAYMENTS_EXPIRE_QUEUE,
      SUBSCRIPTION_BILLING_QUEUE,
      SUBSCRIPTION_DUNNING_QUEUE,
      INSTALLMENT_EXPIRY_QUEUE,
    ]);
    expect(new Set(created).size).toBe(8);
  });

  it('shuts down all eight consumers cleanly', async () => {
    const workers = [
      fakeWorker(WEBHOOK_QUEUE),
      fakeWorker(ONCHAIN_WATCH_QUEUE),
      fakeWorker(LIGHTNING_WATCH_QUEUE),
      fakeWorker(OUTBOX_RELAY_QUEUE),
      fakeWorker(PAYMENTS_EXPIRE_QUEUE),
      fakeWorker(SUBSCRIPTION_BILLING_QUEUE),
      fakeWorker(SUBSCRIPTION_DUNNING_QUEUE),
      fakeWorker(INSTALLMENT_EXPIRY_QUEUE),
    ];
    let index = 0;
    const onShutdown = vi.fn(async () => undefined);

    const runtime = startWorkerRuntime({
      redisUrl: 'redis://localhost:6379',
      stores: mockStores(),
      onShutdown,
      factories: {
        webhook: () => workers[index++]!,
        onchain: () => workers[index++]!,
        lightning: () => workers[index++]!,
        outbox: () => workers[index++]!,
        expire: () => workers[index++]!,
        subscriptionBilling: () => workers[index++]!,
        dunning: () => workers[index++]!,
        installmentExpiry: () => workers[index++]!,
      },
    });

    await runtime.shutdown('SIGTERM');

    for (const worker of workers) {
      expect(worker.close).toHaveBeenCalledTimes(1);
    }
    expect(onShutdown).toHaveBeenCalledTimes(1);

    await runtime.shutdown('SIGINT');
    for (const worker of workers) {
      expect(worker.close).toHaveBeenCalledTimes(1);
    }
    expect(onShutdown).toHaveBeenCalledTimes(1);
  });

  it('runs Phase 11 job processors via injectable deps', async () => {
    const billing = await processSubscriptionBillingJob(
      { data: { nowIso: '2026-01-01T00:00:00.000Z' } },
      { processDueBilling: async () => ({ billed: ['a'] }) },
    );
    expect(billing.billed).toEqual(['a']);

    const dunning = await processDunningRetryJob(
      { data: {} },
      { processDunning: async () => ({ retried: ['b'], expired: ['c'] }) },
    );
    expect(dunning).toEqual({ retried: ['b'], expired: ['c'] });

    const expiry = await processInstallmentExpiryJob(
      { data: {} },
      { processExpiries: async () => ({ expired: ['d'] }) },
    );
    expect(expiry.expired).toEqual(['d']);
  });
});
