import { describe, expect, it, vi } from 'vitest';
import { wrapAppStoreForWorker, type WorkerAppStore } from './app-store-adapters.js';

describe('wrapAppStoreForWorker', () => {
  it('adapts AppStore payment reads into onchain and lightning watch stores', async () => {
    const payment = {
      id: 'pay_1',
      merchantId: 'mer_1',
      status: 'PAYMENT_READY' as const,
      merchantAmountSats: 1000n,
      feeAmountSats: 10n,
      feeMode: 'CUSTOMER_PAYS' as const,
      feeBps: 100,
      planKind: 'DUAL_OUTPUT' as const,
      merchantAddress: 'bcrt1qmerchant',
      feeAddress: 'bcrt1qfee',
      feeObligationId: null,
      feePaymentStatus: 'PENDING',
      lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
      lightningMerchantNodePubkey: '02abc',
      lightningFeeNodePubkey: null,
      lightningMerchantPaymentHash: 'hash',
      lightningFeePaymentHash: null,
      expiresAt: null,
    };
    const store = {
      getPaymentById: vi.fn(async () => payment),
      patchPayment: vi.fn(async () => payment),
      getBitcoinAttempt: vi.fn(async () => ({
        paymentIntentId: 'pay_1',
        txid: 'ab',
        requiredConfirmations: 1,
        expectedMerchantSats: 1000n,
        expectedFeeSats: 10n,
        status: 'MEMPOOL_SEEN',
      })),
      updateBitcoinAttempt: vi.fn(async () => null),
      getLightningAttempt: vi.fn(async () => null),
      updateLightningAttempt: vi.fn(async () => null),
      claimPendingOutboxEvents: vi.fn(async () => []),
      getOutboxEvent: vi.fn(async () => null),
      updateOutboxEvent: vi.fn(async () => null),
      listWebhookEndpoints: vi.fn(async () => []),
      listExpirablePayments: vi.fn(async () => []),
    } as unknown as WorkerAppStore;

    const wrapped = wrapAppStoreForWorker(store);
    expect(await wrapped.onchain.getPaymentById('pay_1')).toMatchObject({
      id: 'pay_1',
      merchantAddress: 'bcrt1qmerchant',
    });
    expect(await wrapped.lightning.getPaymentById('pay_1')).toMatchObject({
      lightningMerchantPaymentHash: 'hash',
    });
    expect(await wrapped.expire.listExpirablePayments(new Date())).toEqual([]);
    expect(await wrapped.outbox.claimPendingOutboxEvents()).toEqual([]);
  });
});
