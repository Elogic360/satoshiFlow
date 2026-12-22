import { describe, expect, it, vi } from 'vitest';
import { seedDevLedgerFixtures } from '@satoshiflow/database';
import type { LightningNodeClient } from '@satoshiflow/blockchain';
import {
  processLightningWatchJob,
  type LightningWatchAttempt,
  type LightningWatchPaymentRecord,
  type LightningWatchStore,
} from './settlement-watcher.js';
import type { LightningInvoice } from '@satoshiflow/blockchain';

function inv(
  state: LightningInvoice['state'],
  hash: string,
  sats: bigint,
): LightningInvoice {
  return {
    paymentRequest: `ln_${hash.slice(0, 8)}`,
    paymentHash: hash,
    amountSats: sats,
    memo: 't',
    expirySeconds: 3600,
    state,
    amountPaidSats: state === 'SETTLED' ? sats : null,
    settledAt: state === 'SETTLED' ? new Date() : null,
    destinationPubkey: null,
    creationDate: new Date(),
  };
}

describe('processLightningWatchJob', () => {
  const merchantHash = '11'.repeat(32);
  const feeHash = '22'.repeat(32);

  it('posts ledger + enqueues payment.paid after dual-invoice settlement', async () => {
    const payment: LightningWatchPaymentRecord = {
      id: 'pay_ln_1',
      merchantId: 'mer_ln_1',
      status: 'PAYMENT_READY',
      merchantAmountSats: 100_000n,
      feeAmountSats: 500n,
      lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
      feeObligationId: null,
      feePaymentStatus: 'PENDING',
      lightningMerchantNodePubkey: '02' + 'aa'.repeat(32),
      lightningFeeNodePubkey: '03' + 'bb'.repeat(32),
      lightningMerchantPaymentHash: merchantHash,
      lightningFeePaymentHash: feeHash,
    };

    const attempt: LightningWatchAttempt = {
      paymentIntentId: payment.id,
      paymentHash: merchantHash,
      feePaymentHash: feeHash,
      merchantNodePubkey: payment.lightningMerchantNodePubkey!,
      feeNodePubkey: payment.lightningFeeNodePubkey,
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      merchantAmountSats: 100_000n,
      feeAmountSats: 500n,
      status: 'MERCHANT_INVOICE_OPEN',
      merchantSettledAt: null,
      feeSettledAt: null,
    };

    const patches: unknown[] = [];
    const store: LightningWatchStore = {
      getPaymentById: async () => payment,
      patchPayment: async (_m, _id, patch) => {
        patches.push(patch);
        Object.assign(payment, patch);
        return payment;
      },
      getLightningAttempt: async () => attempt,
      updateLightningAttempt: async (_id, patch) => {
        Object.assign(attempt, patch);
        return attempt;
      },
    };

    const merchantNode: LightningNodeClient = {
      getInfo: vi.fn(),
      addInvoice: vi.fn(),
      lookupInvoice: vi.fn(async () => inv('SETTLED', merchantHash, 100_000n)),
      decodePayReq: vi.fn(),
    };
    const feeNode: LightningNodeClient = {
      getInfo: vi.fn(),
      addInvoice: vi.fn(),
      lookupInvoice: vi.fn(async () => inv('SETTLED', feeHash, 500n)),
      decodePayReq: vi.fn(),
    };

    const { ledger } = seedDevLedgerFixtures({ merchantId: payment.merchantId });
    const paid = vi.fn();

    const result = await processLightningWatchJob(
      {
        data: {
          paymentId: payment.id,
          merchantId: payment.merchantId,
          merchantPaymentHash: merchantHash,
          feePaymentHash: feeHash,
        },
      },
      {
        resolveMerchantNode: async () => merchantNode,
        feeNode,
        store,
        ledger,
        seenEventIds: new Set(),
        enqueuePaymentPaid: paid,
      },
    );

    expect(result.kind).toBe('PAID');
    expect(payment.status).toBe('ACCOUNTED');
    expect(paid).toHaveBeenCalledOnce();
    const journals = ledger.listJournals().filter((j) => j.paymentIntentId === payment.id);
    expect(journals.length).toBeGreaterThanOrEqual(1);
    const proof = journals[0]!.nodeProof as Record<string, unknown>;
    expect(proof['rail']).toBe('LIGHTNING');
    expect(proof['merchantPaymentHash']).toBe(merchantHash);
    expect(proof['feePaymentHash']).toBe(feeHash);
  });

  it('FEE_PENDING when merchant paid and fee unpaid', async () => {
    const payment: LightningWatchPaymentRecord = {
      id: 'pay_ln_2',
      merchantId: 'mer_ln_2',
      status: 'PAYMENT_READY',
      merchantAmountSats: 50_000n,
      feeAmountSats: 250n,
      lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
      feeObligationId: null,
      feePaymentStatus: 'PENDING',
      lightningMerchantNodePubkey: '02' + 'aa'.repeat(32),
      lightningFeeNodePubkey: '03' + 'bb'.repeat(32),
      lightningMerchantPaymentHash: merchantHash,
      lightningFeePaymentHash: feeHash,
    };
    const attempt: LightningWatchAttempt = {
      paymentIntentId: payment.id,
      paymentHash: merchantHash,
      feePaymentHash: feeHash,
      merchantNodePubkey: payment.lightningMerchantNodePubkey!,
      feeNodePubkey: payment.lightningFeeNodePubkey,
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      merchantAmountSats: 50_000n,
      feeAmountSats: 250n,
      status: 'MERCHANT_INVOICE_OPEN',
      merchantSettledAt: null,
      feeSettledAt: null,
    };
    const store: LightningWatchStore = {
      getPaymentById: async () => payment,
      patchPayment: async (_m, _id, patch) => {
        Object.assign(payment, patch);
        return payment;
      },
      getLightningAttempt: async () => attempt,
      updateLightningAttempt: async (_id, patch) => {
        Object.assign(attempt, patch);
        return attempt;
      },
    };

    const result = await processLightningWatchJob(
      {
        data: {
          paymentId: payment.id,
          merchantId: payment.merchantId,
          merchantPaymentHash: merchantHash,
          feePaymentHash: feeHash,
        },
      },
      {
        resolveMerchantNode: async () => ({
          getInfo: vi.fn(),
          addInvoice: vi.fn(),
          lookupInvoice: vi.fn(async () => inv('SETTLED', merchantHash, 50_000n)),
          decodePayReq: vi.fn(),
        }),
        feeNode: {
          getInfo: vi.fn(),
          addInvoice: vi.fn(),
          lookupInvoice: vi.fn(async () => inv('OPEN', feeHash, 250n)),
          decodePayReq: vi.fn(),
        },
        store,
        seenEventIds: new Set(),
        enqueuePaymentPaid: vi.fn(),
      },
    );

    expect(result.kind).toBe('FEE_PENDING');
    expect(payment.status).toBe('PARTIALLY_PAID');
    expect(payment.merchantPaymentStatus).toBe('CONFIRMED');
    expect(payment.feePaymentStatus).toBe('UNPAID');
  });
});
