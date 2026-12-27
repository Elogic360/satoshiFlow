import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryNwcSecretVault,
  NwcWalletClient,
} from '@satoshiflow/blockchain';
import { DUNNING_RETRY_DAYS } from '@satoshiflow/contracts';
import { MemoryStore } from '../store/memory-store.js';
import {
  ExchangeRateService,
  MemoryRateCache,
  MockExchangeRateProvider,
} from './exchange-rate.js';
import { InstallmentService } from './installments.js';
import { MandateService } from './mandates.js';
import { OutboxWriter } from './outbox-writer.js';
import { BillingPlanService } from './plans.js';
import { SubscriptionService, addDays, daysBetween } from './subscriptions.js';
import type { PaymentService } from './payments.js';
import type { PaymentResponse } from '@satoshiflow/validation';

const NWC_URI =
  'nostr+walletconnect://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb?relay=wss%3A%2F%2Frelay.test&secret=testsecretvalue99999';

function mockPayments(invoice = 'lnbcrt1testinvoice'): PaymentService {
  let n = 0;
  return {
    create: vi.fn(async () => {
      n += 1;
      return {
        id: `pay_mock_${n}`,
        status: 'PAYMENT_READY',
        checkout_url: `https://checkout.test/pay_mock_${n}`,
        payment_methods: {
          lightning: { merchant_invoice: invoice },
        },
      } as unknown as PaymentResponse;
    }),
  } as unknown as PaymentService;
}

async function seedMerchant(store: MemoryStore, slug = `m-${Date.now()}`) {
  const { merchant } = await store.createMerchant({
    name: 'Billing Merch',
    slug,
    email: `${slug}@example.com`,
    passwordHash: 'x',
    role: 'OWNER',
  });
  return merchant;
}

describe('Phase 11 billing engine', () => {
  it('never leaks raw NWC URI/secret in mandate responses', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `nwc-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const vault = new InMemoryNwcSecretVault();
    const mandates = new MandateService(store, outbox, { vault });

    const created = await mandates.create(merchant.id, {
      customerRef: 'cust_1',
      nwcUri: NWC_URI,
      maxAmountMsat: '1000000',
      period: 'MONTHLY',
    });

    const json = JSON.stringify(created);
    expect(json).not.toContain('secret=');
    expect(json).not.toContain('nostr+walletconnect');
    expect(json).not.toContain('testsecretvalue99999');
    expect(created.nwc_pubkey_hint).toHaveLength(64);

    const fetched = await mandates.get(merchant.id, created.id);
    expect(JSON.stringify(fetched)).not.toContain('testsecretvalue99999');

    const listed = await mandates.list(merchant.id);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(created.id);
    expect(JSON.stringify(listed)).not.toContain('testsecretvalue99999');
    expect(JSON.stringify(listed)).not.toContain('nostr+walletconnect');
  });

  it('falls back to invoice renewal when NWC mandate is revoked', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `rev-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const vault = new InMemoryNwcSecretVault();
    const mandates = new MandateService(store, outbox, { vault });
    const plans = new BillingPlanService(store);
    const payments = mockPayments();

    const plan = await plans.create(merchant.id, {
      name: 'Book Club',
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '999',
      currency: 'USD',
      gracePeriodDays: 7,
    });
    const mandate = await mandates.create(merchant.id, {
      customerRef: 'cust_rev',
      nwcUri: NWC_URI,
      maxAmountMsat: '5000000',
    });
    await mandates.revoke(merchant.id, mandate.id);

    const subs = new SubscriptionService(store, payments, outbox, mandates, {
      allowSimulatedNwc: true,
      deploymentEnvironment: 'lab',
      vault,
    });
    const sub = await subs.create(merchant.id, {
      planId: plan.id,
      customerRef: 'cust_rev',
      mandateId: mandate.id,
    });

    // Force due now
    await store.updateSubscription(merchant.id, sub.id, {
      nextBillingAt: new Date(Date.now() - 1000),
      currentPeriodEnd: new Date(Date.now() - 1000),
    });

    const result = await subs.renew(
      merchant.id,
      sub.id,
      { preview: false },
      `idem-rev-${Date.now()}`,
    );
    expect(result.cycle.invoice_fallback).toBe(true);
    expect(result.cycle.nwc_succeeded).toBe(false);
    expect(result.fallback_reason).toBe('MANDATE_REVOKED');
    expect(result.subscription.status).toBe('PAST_DUE');
  });

  it('falls back when NWC budget is exceeded and emits mandate.budget_exceeded', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `bud-${Date.now()}`);
    await store.createWebhookEndpoint({
      merchantId: merchant.id,
      url: 'https://hooks.test/sf',
      secret: 'whsec',
      eventTypes: ['mandate.budget_exceeded', 'subscription.invoice_due'],
      isActive: true,
    });
    const outbox = new OutboxWriter(store, null);
    const vault = new InMemoryNwcSecretVault();
    const mandates = new MandateService(store, outbox, { vault });
    const plans = new BillingPlanService(store);
    const payments = mockPayments();

    const plan = await plans.create(merchant.id, {
      name: 'Club',
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '500',
      currency: 'USD',
    });
    const mandate = await mandates.create(merchant.id, {
      customerRef: 'cust_bud',
      nwcUri: NWC_URI,
      maxAmountMsat: '100', // tiny budget
    });

    const subs = new SubscriptionService(store, payments, outbox, mandates, {
      allowSimulatedNwc: true,
      deploymentEnvironment: 'lab',
      nwcClient: new NwcWalletClient({
        resolveSecret: (r) => vault.get(r),
        injectResult: { success: true, preimage: 'x' },
        allowSimulatedSuccess: true,
        deploymentEnvironment: 'lab',
      }),
    });
    const sub = await subs.create(merchant.id, {
      planId: plan.id,
      customerRef: 'cust_bud',
      mandateId: mandate.id,
    });
    await store.updateSubscription(merchant.id, sub.id, {
      nextBillingAt: new Date(Date.now() - 1000),
      currentPeriodEnd: new Date(Date.now() - 1000),
    });

    const result = await subs.renew(
      merchant.id,
      sub.id,
      { preview: false },
      `idem-bud-${Date.now()}`,
    );
    expect(result.fallback_reason).toBe('BUDGET_EXCEEDED');
    expect(result.cycle.invoice_fallback).toBe(true);

    const events = [...store.outbox.values()].map((e) => e.eventType);
    expect(events).toContain('mandate.budget_exceeded');
  });

  it('falls back when NWC wallet is offline', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `off-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const vault = new InMemoryNwcSecretVault();
    const mandates = new MandateService(store, outbox, { vault });
    const plans = new BillingPlanService(store);
    const payments = mockPayments();

    const plan = await plans.create(merchant.id, {
      name: 'Club',
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '500',
      currency: 'USD',
    });
    const mandate = await mandates.create(merchant.id, {
      customerRef: 'cust_off',
      nwcUri: NWC_URI,
      maxAmountMsat: '100000000',
    });

    const subs = new SubscriptionService(store, payments, outbox, mandates, {
      nwcClient: new NwcWalletClient({
        resolveSecret: (r) => vault.get(r),
        transport: async () => ({
          success: false,
          errorCode: 'WALLET_OFFLINE',
          errorMessage: 'offline',
        }),
        allowSimulatedSuccess: false,
        deploymentEnvironment: 'lab',
      }),
    });
    const sub = await subs.create(merchant.id, {
      planId: plan.id,
      customerRef: 'cust_off',
      mandateId: mandate.id,
    });
    await store.updateSubscription(merchant.id, sub.id, {
      nextBillingAt: new Date(Date.now() - 1000),
      currentPeriodEnd: new Date(Date.now() - 1000),
    });

    const result = await subs.renew(
      merchant.id,
      sub.id,
      { preview: false },
      `idem-off-${Date.now()}`,
    );
    expect(result.fallback_reason).toBe('WALLET_OFFLINE');
    expect(result.cycle.invoice_fallback).toBe(true);
  });

  it('uses dunning retry cadence days 1, 3, 5 and expires after grace', async () => {
    expect(DUNNING_RETRY_DAYS).toEqual([1, 3, 5]);
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `dun-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const vault = new InMemoryNwcSecretVault();
    const mandates = new MandateService(store, outbox, { vault });
    const plans = new BillingPlanService(store);
    const payments = mockPayments();
    const plan = await plans.create(merchant.id, {
      name: 'Club',
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '100',
      currency: 'USD',
      gracePeriodDays: 7,
    });
    const subs = new SubscriptionService(store, payments, outbox, mandates, {
      deploymentEnvironment: 'lab',
    });
    const sub = await subs.create(merchant.id, {
      planId: plan.id,
      customerRef: 'cust_dun',
    });

    const billingAt = new Date('2026-01-01T00:00:00.000Z');
    await store.updateSubscription(merchant.id, sub.id, {
      status: 'PAST_DUE',
      nextBillingAt: billingAt,
      graceEndsAt: addDays(billingAt, 7),
      dunningAttemptCount: 0,
    });

    // Day 1
    let now = addDays(billingAt, 1);
    expect(daysBetween(billingAt, now)).toBe(1);
    let result = await subs.processDunning(now);
    expect(result.retried).toContain(sub.id);

    // Day 3
    await store.updateSubscription(merchant.id, sub.id, {
      status: 'PAST_DUE',
      dunningAttemptCount: 1,
      nextBillingAt: billingAt,
      graceEndsAt: addDays(billingAt, 7),
    });
    now = addDays(billingAt, 3);
    result = await subs.processDunning(now);
    expect(result.retried).toContain(sub.id);

    // Day 5
    await store.updateSubscription(merchant.id, sub.id, {
      status: 'PAST_DUE',
      dunningAttemptCount: 2,
      nextBillingAt: billingAt,
      graceEndsAt: addDays(billingAt, 7),
    });
    now = addDays(billingAt, 5);
    result = await subs.processDunning(now);
    expect(result.retried).toContain(sub.id);

    // After grace → EXPIRED
    await store.updateSubscription(merchant.id, sub.id, {
      status: 'PAST_DUE',
      dunningAttemptCount: 3,
      nextBillingAt: billingAt,
      graceEndsAt: addDays(billingAt, 7),
    });
    now = addDays(billingAt, 8);
    result = await subs.processDunning(now);
    expect(result.expired).toContain(sub.id);
    const expired = await store.getSubscription(merchant.id, sub.id);
    expect(expired?.status).toBe('EXPIRED');
  });

  it('accumulates arbitrary layaway partials $1+$1+$3+$5=$10 and completes', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `lay-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n), // $100,000 / BTC in cents
      new MemoryRateCache(),
      60,
    );
    const payments = mockPayments();
    const installments = new InstallmentService(store, payments, outbox, rates);

    const plan = await installments.create(
      merchant.id,
      {
        customerRef: 'lay_cust',
        targetAmountMinor: '1000', // $10.00
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '10000000', // 10_000 sats
      },
      `ilp-${Date.now()}`,
    );
    expect(plan.fx_policy).toBe('FIXED_CRYPTO_TARGET');
    expect(plan.status).toBe('OPEN');

    const partials = ['100', '100', '300', '500']; // $1+$1+$3+$5
    let version = plan.version;
    for (let i = 0; i < partials.length; i++) {
      const created = await installments.createPartialPayment(
        merchant.id,
        plan.id,
        { amountMinor: partials[i]! },
        `partial-${i}-${Date.now()}`,
      );
      const settled = await installments.recordSettlement(merchant.id, plan.id, {
        installmentPaymentId: created.installment_payment.id,
        amountMsat: created.installment_payment.amount_msat,
        amountMinor: partials[i]!,
        evidenceId: `ev-${i}`,
        expectedVersion: version,
      });
      version = settled.version;
      if (i < partials.length - 1) {
        expect(settled.status).toBe('PARTIALLY_PAID');
      } else {
        expect(settled.status).toBe('COMPLETED');
        expect(settled.paid_minor).toBe('1000');
        expect(BigInt(settled.paid_msat)).toBeGreaterThanOrEqual(BigInt(settled.target_msat));
      }
    }

    const events = [...store.outbox.values()].map((e) => e.eventType);
    expect(events).toContain('installment_plan.completed');
  });

  it('records overpayment and emits installment_plan.overpaid', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `ovr-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n),
      new MemoryRateCache(),
      60,
    );
    const installments = new InstallmentService(store, mockPayments(), outbox, rates);

    const plan = await installments.create(
      merchant.id,
      {
        customerRef: 'ovr',
        targetAmountMinor: '100',
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '1000000',
      },
      `ovr-${Date.now()}`,
    );
    const partial = await installments.createPartialPayment(
      merchant.id,
      plan.id,
      { amountMsat: '1500000' },
      `ovr-pay-${Date.now()}`,
    );
    const settled = await installments.recordSettlement(merchant.id, plan.id, {
      installmentPaymentId: partial.installment_payment.id,
      amountMsat: '1500000',
      evidenceId: 'ovr-ev',
      expectedVersion: plan.version,
    });
    expect(settled.status).toBe('COMPLETED');
    expect(BigInt(settled.overpaid_msat)).toBe(500000n);
    expect([...store.outbox.values()].map((e) => e.eventType)).toContain(
      'installment_plan.overpaid',
    );
  });

  it('FIAT_PEGGED_DYNAMIC re-quotes vs FIXED_CRYPTO_TARGET lock', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `fx-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n),
      new MemoryRateCache(),
      60,
    );
    const installments = new InstallmentService(store, mockPayments(), outbox, rates);

    const fixed = await installments.create(
      merchant.id,
      {
        customerRef: 'fx',
        targetAmountMinor: '1000',
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '5000000',
      },
      `fx-fixed-${Date.now()}`,
    );
    const dynamic = await installments.create(
      merchant.id,
      {
        customerRef: 'fx',
        targetAmountMinor: '1000',
        currency: 'USD',
        fxPolicy: 'FIAT_PEGGED_DYNAMIC',
      },
      `fx-dyn-${Date.now()}`,
    );
    expect(fixed.target_msat).toBe('5000000');
    expect(BigInt(dynamic.target_msat)).toBeGreaterThan(0n);
    expect(dynamic.target_msat).not.toBe(fixed.target_msat);
  });

  it('rejects concurrent settlement via optimistic locking', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `opt-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n),
      new MemoryRateCache(),
      60,
    );
    const installments = new InstallmentService(store, mockPayments(), outbox, rates);
    const plan = await installments.create(
      merchant.id,
      {
        customerRef: 'opt',
        targetAmountMinor: '1000',
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '10000000',
      },
      `opt-${Date.now()}`,
    );
    const p1 = await installments.createPartialPayment(
      merchant.id,
      plan.id,
      { amountMinor: '100' },
      `opt-p1-${Date.now()}`,
    );
    const p2 = await installments.createPartialPayment(
      merchant.id,
      plan.id,
      { amountMinor: '100' },
      `opt-p2-${Date.now()}`,
    );

    await installments.recordSettlement(merchant.id, plan.id, {
      installmentPaymentId: p1.installment_payment.id,
      amountMsat: p1.installment_payment.amount_msat,
      evidenceId: 'opt-1',
      expectedVersion: 0,
    });

    await expect(
      installments.recordSettlement(merchant.id, plan.id, {
        installmentPaymentId: p2.installment_payment.id,
        amountMsat: p2.installment_payment.amount_msat,
        evidenceId: 'opt-2',
        expectedVersion: 0, // stale
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects payments on expired layaway plans', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `exp-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n),
      new MemoryRateCache(),
      60,
    );
    const installments = new InstallmentService(store, mockPayments(), outbox, rates);
    const plan = await installments.create(
      merchant.id,
      {
        customerRef: 'exp',
        targetAmountMinor: '1000',
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '10000000',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
      `exp-${Date.now()}`,
    );
    await installments.expirePlan(merchant.id, plan.id);
    await expect(
      installments.createPartialPayment(
        merchant.id,
        plan.id,
        { amountMinor: '100' },
        `exp-pay-${Date.now()}`,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('enforces cross-tenant isolation on plans, mandates, subscriptions, layaway', async () => {
    const store = new MemoryStore();
    const a = await seedMerchant(store, `ten-a-${Date.now()}`);
    const b = await seedMerchant(store, `ten-b-${Date.now()}`);
    const outbox = new OutboxWriter(store, null);
    const vault = new InMemoryNwcSecretVault();
    const mandates = new MandateService(store, outbox, { vault });
    const plans = new BillingPlanService(store);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n),
      new MemoryRateCache(),
      60,
    );
    const installments = new InstallmentService(store, mockPayments(), outbox, rates);
    const subs = new SubscriptionService(store, mockPayments(), outbox, mandates);

    const plan = await plans.create(a.id, {
      name: 'A Plan',
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '100',
      currency: 'USD',
    });
    const mandate = await mandates.create(a.id, {
      customerRef: 'a',
      nwcUri: NWC_URI,
      maxAmountMsat: '1000',
    });
    const sub = await subs.create(a.id, {
      planId: plan.id,
      customerRef: 'a',
    });
    const layaway = await installments.create(
      a.id,
      {
        customerRef: 'a',
        targetAmountMinor: '100',
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '1000',
      },
      `ten-${Date.now()}`,
    );

    await expect(plans.get(b.id, plan.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(mandates.get(b.id, mandate.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(subs.get(b.id, sub.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(installments.get(b.id, layaway.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('dedupes webhook outbox for duplicate installment settlement evidence', async () => {
    const store = new MemoryStore();
    const merchant = await seedMerchant(store, `idem-${Date.now()}`);
    await store.createWebhookEndpoint({
      merchantId: merchant.id,
      url: 'https://hooks.test/sf',
      secret: 'whsec',
      eventTypes: ['installment_plan.payment_received', 'installment_plan.completed'],
      isActive: true,
    });
    const outbox = new OutboxWriter(store, null);
    const rates = new ExchangeRateService(
      new MockExchangeRateProvider(10_000_000_00n),
      new MemoryRateCache(),
      60,
    );
    const installments = new InstallmentService(store, mockPayments(), outbox, rates);
    const plan = await installments.create(
      merchant.id,
      {
        customerRef: 'idem',
        targetAmountMinor: '100',
        currency: 'USD',
        fxPolicy: 'FIXED_CRYPTO_TARGET',
        targetMsat: '1000',
      },
      `idem-plan-${Date.now()}`,
    );
    const partial = await installments.createPartialPayment(
      merchant.id,
      plan.id,
      { amountMsat: '1000' },
      `idem-pay-${Date.now()}`,
    );
    await installments.recordSettlement(merchant.id, plan.id, {
      installmentPaymentId: partial.installment_payment.id,
      amountMsat: '1000',
      evidenceId: 'same-ev',
      expectedVersion: 0,
    });
    // Second call is idempotent on already-settled payment
    const again = await installments.recordSettlement(merchant.id, plan.id, {
      installmentPaymentId: partial.installment_payment.id,
      amountMsat: '1000',
      evidenceId: 'same-ev',
    });
    expect(again.status).toBe('COMPLETED');
    const paymentReceived = [...store.outbox.values()].filter(
      (e) => e.eventType === 'installment_plan.payment_received',
    );
    expect(paymentReceived).toHaveLength(1);
  });
});
