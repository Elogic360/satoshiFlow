import type { PaymentStatus } from '@satoshiflow/contracts';
import type { OnchainWatchStore, WatchBitcoinAttempt, WatchPaymentRecord } from './onchain/confirmation-watcher.js';
import type {
  LightningWatchAttempt,
  LightningWatchPaymentRecord,
  LightningWatchStore,
} from './lightning/settlement-watcher.js';
import type { OutboxRelayStore } from './outbox/relay-worker.js';
import type { ExpirePaymentsStore } from './payments/expire-worker.js';

/** Minimal AppStore surface the worker adapters need. */
export interface WorkerAppStore {
  getPaymentById(paymentId: string): Promise<{
    id: string;
    merchantId: string;
    status: PaymentStatus;
    merchantAmountSats: bigint;
    feeAmountSats: bigint;
    feeMode: 'CUSTOMER_PAYS' | 'MERCHANT_PAYS';
    feeBps: number;
    planKind: 'DUAL_OUTPUT' | 'MERCHANT_PAID_PERIODIC';
    merchantAddress: string | null;
    feeAddress: string | null;
    feeObligationId: string | null;
    feePaymentStatus: string;
    lightningFeeStrategy: string;
    lightningMerchantNodePubkey: string | null;
    lightningFeeNodePubkey: string | null;
    lightningMerchantPaymentHash: string | null;
    lightningFeePaymentHash: string | null;
    expiresAt: Date | null;
    rail?: 'ONCHAIN' | 'LIGHTNING' | 'AUTO';
  } | null>;
  patchPayment(
    merchantId: string,
    paymentId: string,
    patch: Record<string, unknown>,
  ): Promise<unknown>;
  getBitcoinAttempt(paymentIntentId: string): Promise<WatchBitcoinAttempt | null>;
  updateBitcoinAttempt(
    paymentIntentId: string,
    patch: Record<string, unknown>,
  ): Promise<WatchBitcoinAttempt | null>;
  getLightningAttempt(paymentIntentId: string): Promise<LightningWatchAttempt | null>;
  updateLightningAttempt(
    paymentIntentId: string,
    patch: Record<string, unknown>,
  ): Promise<LightningWatchAttempt | null>;
  claimPendingOutboxEvents(limit?: number, now?: Date): Promise<
    Array<{
      id: string;
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      payload: Record<string, unknown>;
      status: string;
      attempts: number;
      availableAt: Date;
      idempotencyKey: string;
    }>
  >;
  getOutboxEvent(id: string): Promise<{
    id: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    status: string;
    attempts: number;
    availableAt: Date;
    idempotencyKey: string;
  } | null>;
  updateOutboxEvent(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<unknown>;
  listWebhookEndpoints(merchantId: string): Promise<
    Array<{
      id: string;
      merchantId: string;
      url: string;
      secret: string;
      eventTypes: string[];
      isActive: boolean;
    }>
  >;
  getWebhookEndpoint?(
    merchantId: string,
    id: string,
  ): Promise<{
    id: string;
    merchantId: string;
    url: string;
    secret: string;
    eventTypes: string[];
    isActive: boolean;
  } | null>;
  listWebhookDeliveries?(merchantId: string): Promise<
    Array<{
      id: string;
      webhookEndpointId: string;
      eventType: string;
      payload: Record<string, unknown>;
      evidenceId: string | null;
    }>
  >;
  createWebhookDelivery?(input: {
    webhookEndpointId: string;
    eventType: string;
    eventId: string;
    payload: Record<string, unknown>;
    status: 'PENDING';
    statusCode: null;
    attempts: number;
    nextAttemptAt: Date;
    lastError: null;
    evidenceId: string;
  }): Promise<{
    id: string;
    webhookEndpointId: string;
    eventType: string;
    payload: Record<string, unknown>;
    evidenceId: string | null;
  }>;
  listExpirablePayments(now: Date): Promise<
    Array<{
      id: string;
      merchantId: string;
      status: PaymentStatus;
      expiresAt: Date | null;
      rail?: 'ONCHAIN' | 'LIGHTNING' | 'AUTO';
    }>
  >;
}

function toWatchPayment(payment: NonNullable<Awaited<ReturnType<WorkerAppStore['getPaymentById']>>>): WatchPaymentRecord {
  return {
    id: payment.id,
    merchantId: payment.merchantId,
    status: payment.status,
    merchantAmountSats: payment.merchantAmountSats,
    feeAmountSats: payment.feeAmountSats,
    feeMode: payment.feeMode,
    feeBps: payment.feeBps,
    planKind: payment.planKind,
    merchantAddress: payment.merchantAddress,
    feeAddress: payment.feeAddress,
    feeObligationId: payment.feeObligationId,
    feePaymentStatus: payment.feePaymentStatus,
  };
}

function toLightningPayment(
  payment: NonNullable<Awaited<ReturnType<WorkerAppStore['getPaymentById']>>>,
): LightningWatchPaymentRecord {
  return {
    id: payment.id,
    merchantId: payment.merchantId,
    status: payment.status,
    merchantAmountSats: payment.merchantAmountSats,
    feeAmountSats: payment.feeAmountSats,
    lightningFeeStrategy: payment.lightningFeeStrategy,
    feeObligationId: payment.feeObligationId,
    feePaymentStatus: payment.feePaymentStatus,
    lightningMerchantNodePubkey: payment.lightningMerchantNodePubkey,
    lightningFeeNodePubkey: payment.lightningFeeNodePubkey,
    lightningMerchantPaymentHash: payment.lightningMerchantPaymentHash,
    lightningFeePaymentHash: payment.lightningFeePaymentHash,
  };
}

export function createPrismaOnchainWatchStore(store: WorkerAppStore): OnchainWatchStore {
  return {
    async getPaymentById(paymentId) {
      const payment = await store.getPaymentById(paymentId);
      return payment ? toWatchPayment(payment) : null;
    },
    async patchPayment(merchantId, paymentId, patch) {
      const updated = (await store.patchPayment(merchantId, paymentId, patch)) as
        | WatchPaymentRecord
        | null;
      if (!updated) return null;
      const payment = await store.getPaymentById(paymentId);
      return payment ? toWatchPayment(payment) : null;
    },
    async getBitcoinAttempt(paymentIntentId) {
      return store.getBitcoinAttempt(paymentIntentId);
    },
    async updateBitcoinAttempt(paymentIntentId, patch) {
      return store.updateBitcoinAttempt(paymentIntentId, patch);
    },
  };
}

export function createPrismaLightningWatchStore(store: WorkerAppStore): LightningWatchStore {
  return {
    async getPaymentById(paymentId) {
      const payment = await store.getPaymentById(paymentId);
      return payment ? toLightningPayment(payment) : null;
    },
    async patchPayment(merchantId, paymentId, patch) {
      await store.patchPayment(merchantId, paymentId, patch);
      const payment = await store.getPaymentById(paymentId);
      return payment ? toLightningPayment(payment) : null;
    },
    async getLightningAttempt(paymentIntentId) {
      return store.getLightningAttempt(paymentIntentId);
    },
    async updateLightningAttempt(paymentIntentId, patch) {
      return store.updateLightningAttempt(paymentIntentId, patch);
    },
  };
}

export function createPrismaOutboxRelayStore(store: WorkerAppStore): OutboxRelayStore {
  return {
    async claimPendingOutboxEvents(limit, now) {
      return store.claimPendingOutboxEvents(limit, now);
    },
    async getOutboxEvent(id) {
      return store.getOutboxEvent(id);
    },
    async updateOutboxEvent(id, patch) {
      return (await store.updateOutboxEvent(id, patch)) as Awaited<
        ReturnType<OutboxRelayStore['updateOutboxEvent']>
      >;
    },
    async listWebhookEndpoints(merchantId) {
      return store.listWebhookEndpoints(merchantId);
    },
    async listDeliveriesForEvidence() {
      // AppStore lists deliveries by merchant; uniqueness is enforced on create.
      return [];
    },
    async createWebhookDelivery(input) {
      if (!store.createWebhookDelivery) {
        throw new Error('createWebhookDelivery is not available');
      }
      return store.createWebhookDelivery(input);
    },
    async getWebhookEndpoint(merchantId, id) {
      if (!store.getWebhookEndpoint) {
        return null;
      }
      return store.getWebhookEndpoint(merchantId, id);
    },
  };
}

export function createPrismaExpirePaymentsStore(store: WorkerAppStore): ExpirePaymentsStore {
  return {
    async listExpirablePayments(now) {
      return store.listExpirablePayments(now);
    },
    async patchPayment(merchantId, paymentId, patch) {
      const updated = (await store.patchPayment(merchantId, paymentId, patch)) as {
        id: string;
        merchantId: string;
        status: PaymentStatus;
        expiresAt: Date | null;
      } | null;
      return updated;
    },
    async updateBitcoinAttempt(paymentIntentId, patch) {
      return store.updateBitcoinAttempt(paymentIntentId, patch);
    },
    async updateLightningAttempt(paymentIntentId, patch) {
      return store.updateLightningAttempt(paymentIntentId, patch);
    },
    async getBitcoinAttempt(paymentIntentId) {
      return store.getBitcoinAttempt(paymentIntentId);
    },
    async getLightningAttempt(paymentIntentId) {
      return store.getLightningAttempt(paymentIntentId);
    },
  };
}

export function wrapAppStoreForWorker(store: WorkerAppStore): {
  onchain: OnchainWatchStore;
  lightning: LightningWatchStore;
  outbox: OutboxRelayStore;
  expire: ExpirePaymentsStore;
} {
  return {
    onchain: createPrismaOnchainWatchStore(store),
    lightning: createPrismaLightningWatchStore(store),
    outbox: createPrismaOutboxRelayStore(store),
    expire: createPrismaExpirePaymentsStore(store),
  };
}
