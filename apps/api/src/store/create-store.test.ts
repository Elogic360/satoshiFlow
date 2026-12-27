import { describe, expect, it } from 'vitest';
import { MemoryStore } from './memory-store.js';
import { createAppStore } from './create-store.js';
import { PrismaStore } from './prisma-store.js';
import { mapPaymentIntent } from './prisma-mappers.js';
import type { PrismaClient } from '@satoshiflow/database';

describe('createAppStore', () => {
  it('falls back to MemoryStore when DATABASE_URL is empty', async () => {
    const created = await createAppStore({ DATABASE_URL: '' });
    expect(created.kind).toBe('memory');
    expect(created.store).toBeInstanceOf(MemoryStore);
    expect(await created.store.ping()).toBe(true);
  });

  it('falls back to MemoryStore when Postgres is unreachable', async () => {
    const created = await createAppStore({
      DATABASE_URL: 'postgresql://satoshi:bad@127.0.0.1:1/satoshiflow_unreachable',
    });
    expect(created.kind).toBe('memory');
    expect(created.store).toBeInstanceOf(MemoryStore);
    expect(await created.store.ping()).toBe(true);
  });
});

describe('PrismaStore mapping', () => {
  it('maps PaymentIntent plus latest attempts into PaymentIntentRecord', () => {
    const now = new Date('2026-12-27T00:00:00.000Z');
    const mapped = mapPaymentIntent({
      id: 'pay_1',
      merchantId: 'mer_1',
      status: 'PAYMENT_READY',
      rail: 'AUTO',
      feeMode: 'CUSTOMER_PAYS',
      lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
      merchantAmountSats: 9900n,
      feeAmountSats: 100n,
      totalAmountSats: 10000n,
      feeBps: 100,
      feeMsats: 100000n,
      requiredConfirmations: 1,
      merchantPaymentStatus: 'PENDING',
      feePaymentStatus: 'PENDING',
      settlementStatus: 'PAYMENT_READY',
      fiatAmountMinor: null,
      fiatCurrency: null,
      exchangeRateMinorPerBtc: null,
      quoteId: null,
      quoteExpiresAt: null,
      idempotencyKey: 'idem_1',
      externalOrderId: null,
      metadata: { order: 'A1' },
      checkoutUrl: null,
      expiresAt: null,
      apiKeyId: 'key_1',
      apiKeyLabel: 'Storefront',
      apiKeyBusinessName: 'North Shop',
      planKind: 'DUAL_OUTPUT',
      feeBelowDust: false,
      dustThresholdSats: null,
      feeObligationId: null,
      merchantAddress: null,
      feeAddress: null,
      onchainUri: null,
      lightningMerchantInvoice: null,
      lightningFeeInvoice: null,
      lightningMerchantPaymentHash: null,
      lightningFeePaymentHash: null,
      lightningMerchantNodePubkey: null,
      lightningFeeNodePubkey: null,
      createdAt: now,
      updatedAt: now,
      bitcoinAttempts: [
        {
          id: 'bpa_1',
          paymentIntentId: 'pay_1',
          merchantAddress: 'bcrt1qmerchant',
          merchantDerivationIndex: 0,
          merchantScriptType: 'P2WPKH',
          feeAddress: 'bcrt1qfee',
          feeScriptType: 'P2WPKH',
          feeDerivationIndex: 1,
          usesMultiOutput: true,
          psbtPlanJson: null,
          feeBelowDust: false,
          dustThresholdSats: 546n,
          expectedMerchantSats: 9900n,
          expectedFeeSats: 100n,
          txid: null,
          merchantVout: null,
          feeVout: null,
          merchantReceivedSats: null,
          feeReceivedSats: null,
          confirmations: 0,
          requiredConfirmations: 1,
          rbfFlag: false,
          blockHash: null,
          blockHeight: null,
          status: 'INSTR_ISSUED',
          createdAt: now,
          updatedAt: now,
        },
      ],
      lightningAttempts: [
        {
          id: 'lpa_1',
          paymentIntentId: 'pay_1',
          paymentRequest: 'lnbc1merchant',
          paymentHash: 'hash_m',
          merchantAmountSats: 9900n,
          merchantSettledAt: null,
          feePaymentRequest: null,
          feePaymentHash: null,
          feeAmountSats: 100n,
          feeSettledAt: null,
          merchantNodePubkey: '02merchant',
          feeNodePubkey: null,
          feeMode: 'MERCHANT_PAID_PERIODIC',
          status: 'MERCHANT_INVOICE_OPEN',
          createdAt: now,
          updatedAt: now,
        },
      ],
    });

    expect(mapped.merchantAddress).toBe('bcrt1qmerchant');
    expect(mapped.feeAddress).toBe('bcrt1qfee');
    expect(mapped.dustThresholdSats).toBe(546n);
    expect(mapped.lightningMerchantInvoice).toBe('lnbc1merchant');
    expect(mapped.lightningMerchantPaymentHash).toBe('hash_m');
    expect(mapped.lightningMerchantNodePubkey).toBe('02merchant');
    expect(mapped.apiKeyId).toBe('key_1');
    expect(mapped.apiKeyBusinessName).toBe('North Shop');
    expect(mapped.metadata).toEqual({ order: 'A1' });
  });

  it('pings through a mocked Prisma client', async () => {
    const prisma = {
      $queryRaw: async () => [{ '?column?': 1 }],
    } as unknown as PrismaClient;
    const store = new PrismaStore(prisma);
    expect(await store.ping()).toBe(true);
  });

  it('returns false when mocked Prisma ping fails', async () => {
    const prisma = {
      $queryRaw: async () => {
        throw new Error('db down');
      },
    } as unknown as PrismaClient;
    const store = new PrismaStore(prisma);
    expect(await store.ping()).toBe(false);
  });
});
