import { describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../store/memory-store.js';
import { MockExchangeRateProvider, ExchangeRateService, MemoryRateCache } from './exchange-rate.js';
import { PaymentService } from './payments.js';
import { PaymentRouter } from './payment-router.js';
import { CheckoutEventBus } from './event-bus.js';
import { OutboxWriter } from './outbox-writer.js';
import type { PaymentIntentRecord } from '../store/types.js';

function makeRouter(store: MemoryStore) {
  const rates = new ExchangeRateService(
    new MockExchangeRateProvider(9_500_000_00n),
    new MemoryRateCache(),
    60,
  );
  const payments = new PaymentService(store, rates, {
    feeBps: 50,
    minOnchainFeeSats: 546n,
    checkoutBaseUrl: 'https://checkout.test',
  });
  const eventBus = new CheckoutEventBus();
  const outbox = new OutboxWriter(store, null);
  const router = new PaymentRouter(store, payments, eventBus, outbox);
  return { router, eventBus, outbox, payments };
}

async function seedMerchant(store: MemoryStore) {
  const { merchant } = await store.createMerchant({
    name: 'Router Merchant',
    slug: `r-${Math.random().toString(36).slice(2, 8)}`,
    email: `r-${Date.now()}@example.com`,
    passwordHash: 'x',
    role: 'OWNER',
  });
  return merchant;
}

function basePayment(
  merchantId: string,
  overrides: Partial<PaymentIntentRecord> = {},
): Omit<PaymentIntentRecord, 'createdAt' | 'updatedAt'> {
  return {
    id: overrides.id ?? `pay_${Math.random().toString(36).slice(2, 10)}`,
    merchantId,
    status: 'PAYMENT_READY',
    rail: 'AUTO',
    feeMode: 'CUSTOMER_PAYS',
    lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
    merchantAmountSats: 100_000n,
    feeAmountSats: 500n,
    totalAmountSats: 100_500n,
    feeBps: 50,
    merchantPaymentStatus: 'PENDING',
    feePaymentStatus: 'FEE_OBLIGATION_RECORDED',
    settlementStatus: 'PAYMENT_READY',
    fiatAmountMinor: 1000n,
    fiatCurrency: 'USD',
    exchangeRateMinorPerBtc: 9_500_000_00n,
    quoteId: null,
    quoteExpiresAt: null,
    idempotencyKey: `idem_${Math.random().toString(36).slice(2)}`,
    externalOrderId: null,
    metadata: {},
    checkoutUrl: 'https://checkout.test/pay/x',
    expiresAt: new Date(Date.now() + 60_000),
    planKind: 'MERCHANT_PAID_PERIODIC',
    feeBelowDust: false,
    dustThresholdSats: null,
    feeObligationId: null,
    merchantAddress: 'bcrt1qmerchant',
    feeAddress: null,
    onchainUri: 'bitcoin:bcrt1qmerchant',
    lightningMerchantInvoice: 'lnbcrt1merchant',
    lightningFeeInvoice: null,
    lightningMerchantPaymentHash: 'aa'.repeat(32),
    lightningFeePaymentHash: null,
    lightningMerchantNodePubkey: '02'.repeat(33),
    lightningFeeNodePubkey: null,
    ...overrides,
  };
}

describe('PaymentRouter', () => {
  it('normalizes BITCOIN/BOTH aliases to ONCHAIN/AUTO', () => {
    const store = new MemoryStore();
    const { router } = makeRouter(store);
    expect(router.resolveRailPreference('BITCOIN')).toBe('ONCHAIN');
    expect(router.resolveRailPreference('BOTH')).toBe('AUTO');
    expect(router.orchestrationRails('AUTO')).toBe('BOTH');
    expect(router.orchestrationRails('ONCHAIN')).toBe('ONCHAIN');
  });

  it('supersedes unused Lightning rail when on-chain wins dual-rail race', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store);
    const { router, eventBus } = makeRouter(store);
    const payment = await store.createPayment(
      basePayment(merchant.id, { id: 'pay_race_btc', rail: 'AUTO' }),
    );
    await store.createBitcoinAttempt({
      id: 'bat_1',
      paymentIntentId: payment.id,
      merchantAddress: 'bcrt1qmerchant',
      merchantDerivationIndex: 0,
      merchantScriptType: 'P2WPKH',
      feeAddress: null,
      feeScriptType: null,
      feeDerivationIndex: null,
      usesMultiOutput: false,
      feeBelowDust: false,
      dustThresholdSats: null,
      expectedMerchantSats: 100_000n,
      expectedFeeSats: 0n,
      txid: 'txid1',
      merchantVout: 0,
      feeVout: null,
      merchantReceivedSats: 100_000n,
      feeReceivedSats: null,
      confirmations: 1,
      requiredConfirmations: 1,
      rbfFlag: false,
      blockHash: null,
      status: 'CONFIRMED_N',
      psbtPlanJson: null,
    });
    await store.createLightningAttempt({
      id: 'lat_1',
      paymentIntentId: payment.id,
      paymentRequest: 'lnbcrt1',
      paymentHash: 'bb'.repeat(32),
      merchantAmountSats: 100_000n,
      merchantSettledAt: null,
      feePaymentRequest: null,
      feePaymentHash: null,
      feeAmountSats: 0n,
      feeSettledAt: null,
      merchantNodePubkey: '02'.repeat(33),
      feeNodePubkey: null,
      feeMode: 'MERCHANT_PAID_PERIODIC',
      status: 'MERCHANT_INVOICE_OPEN',
    });

    const events: unknown[] = [];
    await eventBus.subscribe(payment.id, (e) => events.push(e));

    const result = await router.onRailSettled({
      paymentId: payment.id,
      merchantId: merchant.id,
      winningRail: 'ONCHAIN',
      toStatus: 'PAID',
      evidenceId: 'onchain:txid1',
      merchantPaymentStatus: 'SETTLED',
    });

    expect(result.supersededRail).toBe('LIGHTNING');
    expect((await store.getLightningAttempt(payment.id))?.status).toBe('SUPERSEDED');
    expect((await store.getBitcoinAttempt(payment.id))?.status).toBe('CONFIRMED_N');
    expect(result.payment.status).toBe('PAID');
    expect(result.payment.metadata?.['selectedRail']).toBe('ONCHAIN');
    expect(store.ledger.size).toBe(0); // no ledger mutation on race
    expect(events.some((e) => (e as { event: string }).event === 'PAID')).toBe(true);
  });

  it('supersedes unused on-chain rail when Lightning wins', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store);
    const { router } = makeRouter(store);
    const payment = await store.createPayment(
      basePayment(merchant.id, { id: 'pay_race_ln', rail: 'AUTO' }),
    );
    await store.createBitcoinAttempt({
      id: 'bat_2',
      paymentIntentId: payment.id,
      merchantAddress: 'bcrt1qmerchant',
      merchantDerivationIndex: 0,
      merchantScriptType: 'P2WPKH',
      feeAddress: null,
      feeScriptType: null,
      feeDerivationIndex: null,
      usesMultiOutput: false,
      feeBelowDust: false,
      dustThresholdSats: null,
      expectedMerchantSats: 100_000n,
      expectedFeeSats: 0n,
      txid: null,
      merchantVout: null,
      feeVout: null,
      merchantReceivedSats: null,
      feeReceivedSats: null,
      confirmations: 0,
      requiredConfirmations: 1,
      rbfFlag: false,
      blockHash: null,
      status: 'INSTR_ISSUED',
      psbtPlanJson: null,
    });
    await store.createLightningAttempt({
      id: 'lat_2',
      paymentIntentId: payment.id,
      paymentRequest: 'lnbcrt1',
      paymentHash: 'cc'.repeat(32),
      merchantAmountSats: 100_000n,
      merchantSettledAt: new Date(),
      feePaymentRequest: null,
      feePaymentHash: null,
      feeAmountSats: 0n,
      feeSettledAt: null,
      merchantNodePubkey: '02'.repeat(33),
      feeNodePubkey: null,
      feeMode: 'MERCHANT_PAID_PERIODIC',
      status: 'MERCHANT_SETTLED_OBLIGATION',
    });

    const result = await router.onRailSettled({
      paymentId: payment.id,
      merchantId: merchant.id,
      winningRail: 'LIGHTNING',
      toStatus: 'PAID',
      evidenceId: 'ln:hash',
    });
    expect(result.supersededRail).toBe('ONCHAIN');
    expect((await store.getBitcoinAttempt(payment.id))?.status).toBe('SUPERSEDED');
  });

  it('expires unpaid intents cleanly to EXPIRED', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store);
    const { router } = makeRouter(store);
    const past = new Date(Date.now() - 60_000);
    const payment = await store.createPayment(
      basePayment(merchant.id, {
        id: 'pay_expire',
        expiresAt: past,
        status: 'PAYMENT_READY',
      }),
    );
    await store.createLightningAttempt({
      id: 'lat_exp',
      paymentIntentId: payment.id,
      paymentRequest: 'lnbcrt1',
      paymentHash: 'dd'.repeat(32),
      merchantAmountSats: 100_000n,
      merchantSettledAt: null,
      feePaymentRequest: null,
      feePaymentHash: null,
      feeAmountSats: 0n,
      feeSettledAt: null,
      merchantNodePubkey: '02'.repeat(33),
      feeNodePubkey: null,
      feeMode: 'MERCHANT_PAID_PERIODIC',
      status: 'MERCHANT_INVOICE_OPEN',
    });

    const result = await router.expireUnpaidPayments(new Date());
    expect(result.expired).toContain('pay_expire');
    expect((await store.getPaymentById('pay_expire'))?.status).toBe('EXPIRED');
    expect((await store.getLightningAttempt('pay_expire'))?.status).toBe('EXPIRED');
    expect([...store.outbox.values()].some((e) => e.eventType === 'payment.expired')).toBe(true);
  });

  it('returns public checkout view without secrets', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store);
    const { router } = makeRouter(store);
    await store.createPayment(
      basePayment(merchant.id, {
        id: 'pay_checkout',
        lightningMerchantInvoice: 'lnbcrt_public',
      }),
    );
    const view = await router.getPublicCheckout('pay_checkout');
    expect(view.id).toBe('pay_checkout');
    expect(view.amounts.merchant_sats).toBe('100000');
    expect(view.lightning?.merchant_invoice).toBe('lnbcrt_public');
    expect(JSON.stringify(view)).not.toMatch(/macaroon|secret|password|private/i);
  });
});

describe('CheckoutEventBus', () => {
  it('delivers events to subscribers and cleans up', async () => {
    const bus = new CheckoutEventBus();
    const received: string[] = [];
    const unsub = await bus.subscribe('pay_sse', (e) => received.push(e.event));
    await bus.publish('pay_sse', {
      event: 'PAYMENT_DETECTED',
      paymentId: 'pay_sse',
      status: 'PAYMENT_DETECTED',
      at: new Date().toISOString(),
    });
    expect(received).toEqual(['PAYMENT_DETECTED']);
    unsub();
    await bus.publish('pay_sse', {
      event: 'PAID',
      paymentId: 'pay_sse',
      status: 'PAID',
      at: new Date().toISOString(),
    });
    expect(received).toEqual(['PAYMENT_DETECTED']);
  });
});

// silence unused vi if needed
void vi;
