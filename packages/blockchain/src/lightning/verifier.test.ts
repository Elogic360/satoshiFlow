import { describe, expect, it, vi } from 'vitest';
import {
  buildLightningSettlementLedgerLines,
  evaluateLightningWatcherState,
  serializeLightningNodeProof,
  verifyLightningSettlement,
} from './verifier.js';
import type { LightningNodeClient } from './orchestrator.js';
import type { LightningInvoice } from './types.js';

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

describe('verifyLightningSettlement', () => {
  const merchantHash = '11'.repeat(32);
  const feeHash = '22'.repeat(32);
  const merchantPk = '02' + 'aa'.repeat(32);
  const feePk = '03' + 'bb'.repeat(32);

  it('MERCHANT_PAID_PERIODIC → PAID with BILLED_PERIODIC fee leg', async () => {
    const merchantNode: LightningNodeClient = {
      getInfo: vi.fn(),
      addInvoice: vi.fn(),
      lookupInvoice: vi.fn(async () => inv('SETTLED', merchantHash, 100_000n)),
      decodePayReq: vi.fn(),
    };

    const result = await verifyLightningSettlement({
      merchantNode,
      target: {
        paymentId: 'pay_a',
        feeMode: 'MERCHANT_PAID_PERIODIC',
        merchantPaymentHash: merchantHash,
        merchantNodePubkey: merchantPk,
        expectedMerchantSats: 100_000n,
        feePaymentHash: null,
        feeNodePubkey: null,
        expectedFeeSats: 500n,
        feeObligationId: 'fob_a',
        currentStatus: 'PAYMENT_READY',
      },
    });

    expect(result.kind).toBe('PAID');
    expect(result.nextStatus).toBe('PAID');
    expect(result.merchantLeg).toBe('CONFIRMED');
    expect(result.feeLeg).toBe('BILLED_PERIODIC');
    expect(result.nodeProof?.rail).toBe('LIGHTNING');
    expect(result.nodeProof?.merchantSettledSats).toBe(100_000n);
    expect(result.nodeProof?.feeObligationId).toBe('fob_a');
  });

  it('CUSTOMER_DUAL_INVOICE both settled → PAID', async () => {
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

    const result = await verifyLightningSettlement({
      merchantNode,
      feeNode,
      target: {
        paymentId: 'pay_b',
        feeMode: 'CUSTOMER_DUAL_INVOICE',
        merchantPaymentHash: merchantHash,
        merchantNodePubkey: merchantPk,
        expectedMerchantSats: 100_000n,
        feePaymentHash: feeHash,
        feeNodePubkey: feePk,
        expectedFeeSats: 500n,
        feeObligationId: null,
        currentStatus: 'PAYMENT_READY',
      },
    });

    expect(result.kind).toBe('PAID');
    expect(result.merchantLeg).toBe('CONFIRMED');
    expect(result.feeLeg).toBe('CONFIRMED');
    expect(result.nodeProof?.feeSettledSats).toBe(500n);
  });

  it('merchant settled + fee unpaid → FEE_PENDING (never hides merchant paid)', async () => {
    const merchantNode: LightningNodeClient = {
      getInfo: vi.fn(),
      addInvoice: vi.fn(),
      lookupInvoice: vi.fn(async () => inv('SETTLED', merchantHash, 100_000n)),
      decodePayReq: vi.fn(),
    };
    const feeNode: LightningNodeClient = {
      getInfo: vi.fn(),
      addInvoice: vi.fn(),
      lookupInvoice: vi.fn(async () => inv('OPEN', feeHash, 500n)),
      decodePayReq: vi.fn(),
    };

    const result = await verifyLightningSettlement({
      merchantNode,
      feeNode,
      target: {
        paymentId: 'pay_c',
        feeMode: 'CUSTOMER_DUAL_INVOICE',
        merchantPaymentHash: merchantHash,
        merchantNodePubkey: merchantPk,
        expectedMerchantSats: 100_000n,
        feePaymentHash: feeHash,
        feeNodePubkey: feePk,
        expectedFeeSats: 500n,
        feeObligationId: null,
        currentStatus: 'PAYMENT_READY',
      },
    });

    expect(result.kind).toBe('FEE_PENDING');
    expect(result.nextStatus).toBe('PARTIALLY_PAID');
    expect(result.merchantLeg).toBe('CONFIRMED');
    expect(result.feeLeg).toBe('UNPAID');
    expect(result.message).toMatch(/FEE_PENDING/);
  });

  it('expired merchant invoice → EXPIRED', () => {
    const result = evaluateLightningWatcherState({
      target: {
        paymentId: 'pay_d',
        feeMode: 'CUSTOMER_DUAL_INVOICE',
        merchantPaymentHash: merchantHash,
        merchantNodePubkey: merchantPk,
        expectedMerchantSats: 100_000n,
        feePaymentHash: feeHash,
        feeNodePubkey: feePk,
        expectedFeeSats: 500n,
        feeObligationId: null,
        currentStatus: 'PAYMENT_READY',
      },
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      merchantLeg: 'EXPIRED',
      feeLeg: 'UNPAID',
      merchantInvoice: inv('EXPIRED', merchantHash, 100_000n),
      feeInvoice: inv('OPEN', feeHash, 500n),
    });
    expect(result.kind).toBe('EXPIRED');
    expect(result.nextStatus).toBe('EXPIRED');
  });

  it('canceled merchant invoice → FAILED', () => {
    const result = evaluateLightningWatcherState({
      target: {
        paymentId: 'pay_e',
        feeMode: 'MERCHANT_PAID_PERIODIC',
        merchantPaymentHash: merchantHash,
        merchantNodePubkey: merchantPk,
        expectedMerchantSats: 100_000n,
        feePaymentHash: null,
        feeNodePubkey: null,
        expectedFeeSats: 500n,
        feeObligationId: 'fob_e',
        currentStatus: 'PAYMENT_READY',
      },
      feeMode: 'MERCHANT_PAID_PERIODIC',
      merchantLeg: 'CANCELED',
      feeLeg: 'BILLED_PERIODIC',
      merchantInvoice: inv('CANCELED', merchantHash, 100_000n),
      feeInvoice: null,
    });
    expect(result.kind).toBe('CANCELED');
    expect(result.nextStatus).toBe('FAILED');
  });

  it('builds balanced double-entry lines with merchant vs fee separation', () => {
    const lines = buildLightningSettlementLedgerLines({
      merchantId: 'mer_1',
      merchantSettledSats: 100_000n,
      feeSettledSats: 500n,
    });
    const debit = lines
      .filter((l) => l.direction === 'DEBIT')
      .reduce((s, l) => s + l.amountSats, 0n);
    const credit = lines
      .filter((l) => l.direction === 'CREDIT')
      .reduce((s, l) => s + l.amountSats, 0n);
    expect(debit).toBe(credit);
    expect(lines.some((l) => l.accountCode.includes('DIRECT_RECEIPT'))).toBe(true);
    expect(lines.some((l) => l.accountCode === 'PLATFORM_FEE_REVENUE')).toBe(true);

    const obligationOnly = buildLightningSettlementLedgerLines({
      merchantId: 'mer_1',
      merchantSettledSats: 100_000n,
      feeSettledSats: 500n,
      feeObligationOnly: true,
    });
    expect(obligationOnly.every((l) => !l.accountCode.startsWith('PLATFORM_FEE'))).toBe(
      true,
    );
  });

  it('serializes nodeProof with stringified sats', () => {
    const json = serializeLightningNodeProof({
      rail: 'LIGHTNING',
      merchantPaymentHash: merchantHash,
      merchantNodePubkey: merchantPk,
      merchantSettledSats: 100_000n,
      feePaymentHash: feeHash,
      feeNodePubkey: feePk,
      feeSettledSats: 500n,
    });
    expect(json['merchantSettledSats']).toBe('100000');
    expect(json['feeSettledSats']).toBe('500');
    expect(json['rail']).toBe('LIGHTNING');
  });
});
