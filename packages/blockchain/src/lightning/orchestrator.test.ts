import { describe, expect, it, vi } from 'vitest';
import { SatoshiFlowError } from '@satoshiflow/contracts';
import {
  createFeeObligationSettlementInvoice,
  normalizeLightningFeeMode,
  orchestrateLightningInvoices,
  type LightningNodeClient,
} from './orchestrator.js';
import type { LightningInvoice, LightningNodeInfo } from './types.js';

function invoice(overrides: Partial<LightningInvoice> & Pick<LightningInvoice, 'paymentHash' | 'paymentRequest' | 'amountSats'>): LightningInvoice {
  return {
    memo: 'x',
    expirySeconds: 3600,
    state: 'OPEN',
    amountPaidSats: null,
    settledAt: null,
    destinationPubkey: null,
    creationDate: new Date(),
    ...overrides,
  };
}

function mockNode(pubkey: string, payReq: string, hash: string): LightningNodeClient {
  const info: LightningNodeInfo = {
    pubkey,
    alias: pubkey.slice(0, 8),
    network: 'regtest',
    syncedToChain: true,
    blockHeight: 100,
    version: 'test',
  };
  return {
    getInfo: vi.fn(async () => info),
    addInvoice: vi.fn(async (input) =>
      invoice({
        paymentHash: hash,
        paymentRequest: payReq,
        amountSats: input.amountSats,
        memo: input.memo,
        destinationPubkey: pubkey,
      }),
    ),
    lookupInvoice: vi.fn(),
    decodePayReq: vi.fn(async () => ({
      paymentHash: hash,
      destinationPubkey: pubkey,
      amountSats: 100_000n,
      description: '',
      expirySeconds: 3600,
      timestamp: 1,
    })),
  };
}

describe('orchestrateLightningInvoices', () => {
  it('normalizes TWO_STEP_CUSTOMER → CUSTOMER_DUAL_INVOICE', () => {
    expect(normalizeLightningFeeMode('TWO_STEP_CUSTOMER')).toBe('CUSTOMER_DUAL_INVOICE');
    expect(normalizeLightningFeeMode('CUSTOMER_DUAL_INVOICE')).toBe('CUSTOMER_DUAL_INVOICE');
    expect(normalizeLightningFeeMode('MERCHANT_PAID_PERIODIC')).toBe('MERCHANT_PAID_PERIODIC');
  });

  it('MERCHANT_PAID_PERIODIC creates one merchant invoice + obligation link', async () => {
    const merchant = mockNode('02' + 'aa'.repeat(32), 'lnbcrt1m', '11'.repeat(32));
    const result = await orchestrateLightningInvoices({
      paymentId: 'pay_1',
      checkoutUrl: 'https://checkout.example/pay/pay_1',
      merchantAmountSats: 100_000n,
      feeAmountSats: 500n,
      feeMode: 'MERCHANT_PAID_PERIODIC',
      merchantNode: merchant,
      feeObligationId: 'fob_1',
    });

    expect(result.feeMode).toBe('MERCHANT_PAID_PERIODIC');
    expect(result.customerWalletPayments).toBe(1);
    expect(result.independentInvoices).toBe(1);
    expect(result.feeInvoice).toBeNull();
    expect(result.feeObligationId).toBe('fob_1');
    expect(result.presentation.fakeSinglePaymentSplit).toBe(false);
    expect(result.presentation.singleCustomerInvoice).toBe(true);
    expect(merchant.addInvoice).toHaveBeenCalledOnce();
  });

  it('CUSTOMER_DUAL_INVOICE creates two independent invoices on distinct nodes', async () => {
    const merchant = mockNode('02' + 'aa'.repeat(32), 'lnbcrt1m', '11'.repeat(32));
    const fee = mockNode('03' + 'bb'.repeat(32), 'lnbcrt1f', '22'.repeat(32));

    const result = await orchestrateLightningInvoices({
      paymentId: 'pay_2',
      checkoutUrl: 'https://checkout.example/pay/pay_2',
      merchantAmountSats: 100_000n,
      feeAmountSats: 500n,
      feeMode: 'CUSTOMER_DUAL_INVOICE',
      merchantNode: merchant,
      feeNode: fee,
    });

    expect(result.feeMode).toBe('CUSTOMER_DUAL_INVOICE');
    expect(result.customerWalletPayments).toBe(2);
    expect(result.independentInvoices).toBe(2);
    if (result.feeMode !== 'CUSTOMER_DUAL_INVOICE') throw new Error('expected dual');
    expect(result.feeInvoice.paymentHash).not.toBe(result.merchantInvoice.paymentHash);
    expect(result.merchantNodePubkey).not.toBe(result.feeNodePubkey);
    expect(result.presentation.fakeSinglePaymentSplit).toBe(false);
  });

  it('rejects dual-invoice when fee node pubkey equals merchant pubkey', async () => {
    const shared = '02' + 'aa'.repeat(32);
    const merchant = mockNode(shared, 'lnbcrt1m', '11'.repeat(32));
    const fee = mockNode(shared, 'lnbcrt1f', '22'.repeat(32));

    await expect(
      orchestrateLightningInvoices({
        paymentId: 'pay_3',
        checkoutUrl: 'https://checkout.example/pay/pay_3',
        merchantAmountSats: 100_000n,
        feeAmountSats: 500n,
        feeMode: 'TWO_STEP_CUSTOMER',
        merchantNode: merchant,
        feeNode: fee,
      }),
    ).rejects.toBeInstanceOf(SatoshiFlowError);
  });

  it('creates fee-obligation settlement invoice on fee node', async () => {
    const fee = mockNode('03' + 'cc'.repeat(32), 'lnbcrt1fob', '33'.repeat(32));
    const { invoice, feeNodePubkey } = await createFeeObligationSettlementInvoice({
      feeNode: fee,
      feeObligationId: 'fob_9',
      amountSats: 1_250n,
    });
    expect(invoice.paymentRequest).toBe('lnbcrt1fob');
    expect(feeNodePubkey).toMatch(/^03/);
  });
});
