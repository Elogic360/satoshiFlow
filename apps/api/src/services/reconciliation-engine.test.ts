import { describe, expect, it, vi } from 'vitest';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  seedDevLedgerFixtures,
} from '@satoshiflow/database';
import { MemoryStore } from '../store/memory-store.js';
import { ReconciliationEngine } from './reconciliation-engine.js';
import type { PaymentIntentRecord } from '../store/types.js';

async function seedPaidPayment(store: MemoryStore, merchantId: string, id: string) {
  const payment = await store.createPayment({
    id,
    merchantId,
    status: 'PAID',
    rail: 'AUTO',
    feeMode: 'CUSTOMER_PAYS',
    lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
    merchantAmountSats: 100_000n,
    feeAmountSats: 500n,
    totalAmountSats: 100_500n,
    feeBps: 50,
    merchantPaymentStatus: 'SETTLED',
    feePaymentStatus: 'SETTLED',
    settlementStatus: 'PAID',
    fiatAmountMinor: null,
    fiatCurrency: 'USD',
    exchangeRateMinorPerBtc: null,
    quoteId: null,
    quoteExpiresAt: null,
    idempotencyKey: `idem_${id}`,
    externalOrderId: null,
    metadata: {},
    checkoutUrl: null,
    expiresAt: null,
    planKind: 'DUAL_OUTPUT',
    feeBelowDust: false,
    dustThresholdSats: null,
    feeObligationId: null,
    merchantAddress: 'bcrt1qmerchant',
    feeAddress: 'bcrt1qfee',
    onchainUri: null,
    lightningMerchantInvoice: null,
    lightningFeeInvoice: null,
    lightningMerchantPaymentHash: '11'.repeat(32),
    lightningFeePaymentHash: '22'.repeat(32),
    lightningMerchantNodePubkey: '02'.repeat(33),
    lightningFeeNodePubkey: '03'.repeat(33),
    apiKeyId: null,
    apiKeyLabel: null,
    apiKeyBusinessName: null,
  } satisfies Omit<PaymentIntentRecord, 'createdAt' | 'updatedAt'>);

  await store.createBitcoinAttempt({
    id: `bat_${id}`,
    paymentIntentId: id,
    merchantAddress: 'bcrt1qmerchant',
    merchantDerivationIndex: 0,
    merchantScriptType: 'P2WPKH',
    feeAddress: 'bcrt1qfee',
    feeScriptType: 'P2WPKH',
    feeDerivationIndex: 0,
    usesMultiOutput: true,
    feeBelowDust: false,
    dustThresholdSats: null,
    expectedMerchantSats: 100_000n,
    expectedFeeSats: 500n,
    txid: 'ab'.repeat(32),
    merchantVout: 0,
    feeVout: 1,
    merchantReceivedSats: 100_000n,
    feeReceivedSats: 500n,
    confirmations: 1,
    requiredConfirmations: 1,
    rbfFlag: false,
    blockHash: 'cd'.repeat(32),
    status: 'CONFIRMED_N',
    psbtPlanJson: null,
  });

  // Lightning attempt left superseded so dual-rail does not double-count node receipts.
  await store.createLightningAttempt({
    id: `lat_${id}`,
    paymentIntentId: id,
    paymentRequest: 'lnbcrt1',
    paymentHash: '11'.repeat(32),
    merchantAmountSats: 100_000n,
    merchantSettledAt: null,
    feePaymentRequest: 'lnbcrt1fee',
    feePaymentHash: '22'.repeat(32),
    feeAmountSats: 500n,
    feeSettledAt: null,
    merchantNodePubkey: '02'.repeat(33),
    feeNodePubkey: '03'.repeat(33),
    feeMode: 'CUSTOMER_DUAL_INVOICE',
    status: 'SUPERSEDED',
  });

  await store.appendLedgerJournal({
    merchantId,
    idempotencyKey: `j-${id}-merchant`,
    paymentIntentId: id,
    journalCode: 'MERCHANT_DIRECT_RECEIPT',
    description: 'merchant receipt',
    lines: [
      {
        accountCode: merchantDirectReceiptCode(merchantId),
        direction: 'DEBIT',
        amountSats: 100_000n,
        memo: 'merchant',
      },
      {
        accountCode: merchantDirectContraCode(merchantId),
        direction: 'CREDIT',
        amountSats: 100_000n,
        memo: 'contra',
      },
    ],
  });
  await store.appendLedgerJournal({
    merchantId,
    idempotencyKey: `j-${id}-fee`,
    paymentIntentId: id,
    journalCode: 'FEE_PLATFORM_REVENUE',
    description: 'fee',
    lines: [
      {
        accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
        direction: 'DEBIT',
        amountSats: 500n,
        memo: 'fee asset',
      },
      {
        accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
        direction: 'CREDIT',
        amountSats: 500n,
        memo: 'fee revenue',
      },
    ],
  });

  return payment;
}

describe('ReconciliationEngine', () => {
  it('proves clean balance when ledger matches node evidence', async () => {
    const store = new MemoryStore();
    const { merchant } = await store.createMerchant({
      name: 'Recon Clean',
      slug: `rc-${Date.now()}`,
      email: `rc-${Date.now()}@example.com`,
      passwordHash: 'x',
      role: 'OWNER',
    });
    seedDevLedgerFixtures({ merchantId: merchant.id });
    // seedDevLedgerFixtures seeds MemoryLedger, not store — ensure chart codes exist in journals only.
    await seedPaidPayment(store, merchant.id, 'pay_clean');

    const bitcoinRpc = {
      getRawTransactionVerbose: vi.fn(async () => ({
        txid: 'ab'.repeat(32),
        hash: 'ab'.repeat(32),
        version: 2,
        size: 200,
        vsize: 150,
        weight: 600,
        locktime: 0,
        vin: [],
        vout: [
          { value: 0.001, n: 0, scriptPubKey: { address: 'bcrt1qmerchant' } },
          { value: 0.000005, n: 1, scriptPubKey: { address: 'bcrt1qfee' } },
        ],
      })),
    };

    const engine = new ReconciliationEngine({
      store,
      bitcoinRpc: bitcoinRpc as never,
      feeLightningNode: null,
      resolveMerchantLightningNode: async () => null,
    });

    const result = await engine.run({ merchantId: merchant.id, paymentIds: ['pay_clean'] });
    expect(result.run.status).toBe('CLEAN');
    expect(result.summary.proofs.zeroComminglingOfMerchantProceeds).toBe(true);
    expect(result.summary.proofs.merchantDirectReceiptsMatch).toBe(true);
    expect(result.summary.proofs.platformFeeRevenueMatches).toBe(true);
    expect(result.discrepancies).toHaveLength(0);
  });

  it('detects bitcoin output discrepancy', async () => {
    const store = new MemoryStore();
    const { merchant } = await store.createMerchant({
      name: 'Recon Dirty',
      slug: `rd-${Date.now()}`,
      email: `rd-${Date.now()}@example.com`,
      passwordHash: 'x',
      role: 'OWNER',
    });
    await seedPaidPayment(store, merchant.id, 'pay_dirty');

    const bitcoinRpc = {
      getRawTransactionVerbose: vi.fn(async () => ({
        txid: 'ab'.repeat(32),
        hash: 'ab'.repeat(32),
        version: 2,
        size: 200,
        vsize: 150,
        weight: 600,
        locktime: 0,
        vin: [],
        vout: [
          { value: 0.0005, n: 0, scriptPubKey: { address: 'bcrt1qmerchant' } }, // underpaid
          { value: 0.000005, n: 1, scriptPubKey: { address: 'bcrt1qfee' } },
        ],
      })),
    };

    const engine = new ReconciliationEngine({
      store,
      bitcoinRpc: bitcoinRpc as never,
      feeLightningNode: null,
      resolveMerchantLightningNode: async () => null,
    });

    const result = await engine.run({ merchantId: merchant.id, paymentIds: ['pay_dirty'] });
    expect(result.run.status).toBe('DISCREPANCIES_FOUND');
    expect(result.discrepancies.some((d) => d.kind === 'BITCOIN_OUTPUT_MISMATCH')).toBe(true);
    expect(result.summary.proofs.merchantDirectReceiptsMatch).toBe(false);
  });

  it('flags commingling when MERCHANT_ journal posts to PLATFORM_FEE', async () => {
    const store = new MemoryStore();
    const { merchant } = await store.createMerchant({
      name: 'Recon Mix',
      slug: `rm-${Date.now()}`,
      email: `rm-${Date.now()}@example.com`,
      passwordHash: 'x',
      role: 'OWNER',
    });
    await store.createPayment({
      id: 'pay_mix',
      merchantId: merchant.id,
      status: 'PAID',
      rail: 'LIGHTNING',
      feeMode: 'CUSTOMER_PAYS',
      lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
      merchantAmountSats: 10_000n,
      feeAmountSats: 50n,
      totalAmountSats: 10_050n,
      feeBps: 50,
      merchantPaymentStatus: 'SETTLED',
      feePaymentStatus: 'FEE_OBLIGATION_RECORDED',
      settlementStatus: 'PAID',
      fiatAmountMinor: null,
      fiatCurrency: null,
      exchangeRateMinorPerBtc: null,
      quoteId: null,
      quoteExpiresAt: null,
      idempotencyKey: 'idem_mix',
      externalOrderId: null,
      metadata: {},
      checkoutUrl: null,
      expiresAt: null,
      planKind: 'MERCHANT_PAID_PERIODIC',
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
    });
    await store.appendLedgerJournal({
      merchantId: merchant.id,
      idempotencyKey: 'bad-commingle',
      paymentIntentId: 'pay_mix',
      journalCode: 'MERCHANT_BAD',
      description: 'bad',
      lines: [
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
          direction: 'DEBIT',
          amountSats: 10_000n,
          memo: 'merchant into fee',
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
          direction: 'CREDIT',
          amountSats: 10_000n,
          memo: 'bad',
        },
      ],
    });

    const engine = new ReconciliationEngine({
      store,
      bitcoinRpc: null,
      feeLightningNode: null,
    });
    const result = await engine.run({ merchantId: merchant.id, paymentIds: ['pay_mix'] });
    expect(result.summary.proofs.zeroComminglingOfMerchantProceeds).toBe(false);
    expect(result.discrepancies.some((d) => d.kind === 'COMMINGLING_DETECTED')).toBe(true);
  });
});
