import { BitcoinRpcClient, type LightningNodeClient } from '@satoshiflow/blockchain';
import type { Env } from '@satoshiflow/config';
import { Queue, type ConnectionOptions } from 'bullmq';
import type { ConfirmationWatcherDeps, OnchainWatchStore } from './onchain/confirmation-watcher.js';
import type {
  LightningSettlementWatcherDeps,
  LightningWatchStore,
} from './lightning/settlement-watcher.js';
import {
  WEBHOOK_DELIVER_QUEUE,
  type OutboxRelayDeps,
  type OutboxRelayStore,
  type WebhookDeliverJobData,
} from './outbox/relay-worker.js';
import type { ExpirePaymentsDeps, ExpirePaymentsStore } from './payments/expire-worker.js';
import type { SubscriptionBillingDeps } from './subscriptions/billing-worker.js';
import type { DunningRetryDeps } from './subscriptions/dunning-worker.js';
import type { InstallmentExpiryDeps } from './installments/expiry-worker.js';

export interface BuiltWorkerRuntimeStores {
  onchain: ConfirmationWatcherDeps;
  lightning: LightningSettlementWatcherDeps;
  outbox: OutboxRelayDeps;
  expire: ExpirePaymentsDeps;
  subscriptionBilling: SubscriptionBillingDeps;
  dunning: DunningRetryDeps;
  installmentExpiry: InstallmentExpiryDeps;
}

/**
 * In-memory / no-op store adapters so every consumer can register and poll its
 * queue. Production deployments should inject Postgres-backed stores that
 * implement the same interfaces.
 */
export function createStubOnchainWatchStore(): OnchainWatchStore {
  return {
    async getPaymentById() {
      return null;
    },
    async patchPayment() {
      return null;
    },
    async getBitcoinAttempt() {
      return null;
    },
    async updateBitcoinAttempt() {
      return null;
    },
  };
}

export function createStubLightningWatchStore(): LightningWatchStore {
  return {
    async getPaymentById() {
      return null;
    },
    async patchPayment() {
      return null;
    },
    async getLightningAttempt() {
      return null;
    },
    async updateLightningAttempt() {
      return null;
    },
  };
}

export function createStubOutboxRelayStore(): OutboxRelayStore {
  return {
    async claimPendingOutboxEvents() {
      return [];
    },
    async getOutboxEvent() {
      return null;
    },
    async updateOutboxEvent() {
      return null;
    },
    async listWebhookEndpoints() {
      return [];
    },
  };
}

export function createStubExpirePaymentsStore(): ExpirePaymentsStore {
  return {
    async listExpirablePayments() {
      return [];
    },
    async patchPayment() {
      return null;
    },
  };
}

export function createStubSubscriptionBillingDeps(): SubscriptionBillingDeps {
  return {
    async processDueBilling() {
      return { billed: [] };
    },
  };
}

export function createStubDunningRetryDeps(): DunningRetryDeps {
  return {
    async processDunning() {
      return { retried: [], expired: [] };
    },
  };
}

export function createStubInstallmentExpiryDeps(): InstallmentExpiryDeps {
  return {
    async processExpiries() {
      return { expired: [] };
    },
  };
}

/**
 * Build runtime deps for all eight consumers from env + Redis connection.
 * Store adapters default to stubs; callers may override with real stores.
 */
export function buildWorkerRuntimeStores(options: {
  env: Env;
  connection: ConnectionOptions;
  stores?: Partial<{
    onchain: OnchainWatchStore;
    lightning: LightningWatchStore;
    outbox: OutboxRelayStore;
    expire: ExpirePaymentsStore;
    subscriptionBilling: SubscriptionBillingDeps;
    dunning: DunningRetryDeps;
    installmentExpiry: InstallmentExpiryDeps;
  }>;
  feeNode?: LightningNodeClient | null;
  resolveMerchantNode?: LightningSettlementWatcherDeps['resolveMerchantNode'];
}): BuiltWorkerRuntimeStores {
  const rpc = new BitcoinRpcClient({
    url: options.env.BITCOIN_RPC_URL,
    user: options.env.BITCOIN_RPC_USER,
    password: options.env.BITCOIN_RPC_PASSWORD,
    wallet: options.env.BITCOIN_WATCH_WALLET_NAME,
  });

  const webhookQueue = new Queue<WebhookDeliverJobData>(WEBHOOK_DELIVER_QUEUE, {
    connection: options.connection,
  });

  const onchain: ConfirmationWatcherDeps = {
    rpc,
    store: options.stores?.onchain ?? createStubOnchainWatchStore(),
  };

  const lightning: LightningSettlementWatcherDeps = {
    resolveMerchantNode:
      options.resolveMerchantNode ??
      (async () => {
        throw new Error('Merchant Lightning node resolver is not configured');
      }),
    feeNode: options.feeNode ?? null,
    store: options.stores?.lightning ?? createStubLightningWatchStore(),
  };

  const outbox: OutboxRelayDeps = {
    store: options.stores?.outbox ?? createStubOutboxRelayStore(),
    webhookQueue,
  };

  const expire: ExpirePaymentsDeps = {
    store: options.stores?.expire ?? createStubExpirePaymentsStore(),
  };

  return {
    onchain,
    lightning,
    outbox,
    expire,
    subscriptionBilling:
      options.stores?.subscriptionBilling ?? createStubSubscriptionBillingDeps(),
    dunning: options.stores?.dunning ?? createStubDunningRetryDeps(),
    installmentExpiry:
      options.stores?.installmentExpiry ?? createStubInstallmentExpiryDeps(),
  };
}
