import { describe, expect, it } from 'vitest';
import {
  DUNNING_RETRY_DAYS,
  isCustomerDualInvoiceStrategy,
  isFeeMode,
  isInstallmentPlanStatus,
  isMandateStatus,
  isPaymentRail,
  isPaymentStatus,
  isQueueName,
  isSettlementNetwork,
  isSubscriptionStatus,
  isWebhookEventType,
  LIGHTNING_FEE_STRATEGIES,
  normalizePaymentRail,
  PAYMENT_STATUSES,
  QUEUE_NAMES,
  SETTLEMENT_NETWORKS,
  WEBHOOK_EVENT_TYPES,
} from './enums.js';
import { canTransitionPayment } from './transitions.js';

describe('@satoshiflow/contracts enums', () => {
  it('freezes the payment status union from integration contracts', () => {
    expect(PAYMENT_STATUSES).toContain('PAYMENT_READY');
    expect(PAYMENT_STATUSES).toContain('ACCOUNTED');
    expect(isPaymentStatus('PAID')).toBe(true);
    expect(isPaymentStatus('SETTLED')).toBe(false);
  });

  it('validates fee modes, rails, queues, and webhook event names', () => {
    expect(isFeeMode('CUSTOMER_PAYS')).toBe(true);
    expect(isPaymentRail('AUTO')).toBe(true);
    expect(QUEUE_NAMES).toEqual(
      expect.arrayContaining([
        'sf.onchain.watch',
        'sf.lightning.watch',
        'sf.webhooks.deliver',
        'sf.payments.expire',
        'sf.outbox.relay',
        'sf.subscriptions.bill',
        'sf.subscriptions.dunning',
        'sf.installments.expire',
      ]),
    );
    expect(isQueueName('sf.fees.bill')).toBe(true);
    expect(isQueueName('sf.outbox.relay')).toBe(true);
    expect(isQueueName('sf.subscriptions.bill')).toBe(true);
    expect(WEBHOOK_EVENT_TYPES).toContain('payment.paid');
    expect(WEBHOOK_EVENT_TYPES).toContain('subscription.invoice_due');
    expect(WEBHOOK_EVENT_TYPES).toContain('installment_plan.completed');
    expect(isWebhookEventType('payment.paid')).toBe(true);
    expect(isWebhookEventType('payment.settled')).toBe(false);
    expect(SETTLEMENT_NETWORKS).toContain('BITCOIN_LIGHTNING');
    expect(SETTLEMENT_NETWORKS).toContain('USDT_EVM');
    expect(isSettlementNetwork('USDC_SOLANA')).toBe(true);
    expect(isMandateStatus('ACTIVE')).toBe(true);
    expect(isSubscriptionStatus('PAST_DUE')).toBe(true);
    expect(isInstallmentPlanStatus('PARTIALLY_PAID')).toBe(true);
    expect(DUNNING_RETRY_DAYS).toEqual([1, 3, 5]);
    // PaymentRail remains frozen
    expect(isPaymentRail('ONCHAIN')).toBe(true);
    expect(isPaymentRail('USDT_EVM')).toBe(false);
    expect(LIGHTNING_FEE_STRATEGIES).toEqual(
      expect.arrayContaining([
        'MERCHANT_PAID_PERIODIC',
        'CUSTOMER_DUAL_INVOICE',
        'TWO_STEP_CUSTOMER',
      ]),
    );
    expect(isCustomerDualInvoiceStrategy('CUSTOMER_DUAL_INVOICE')).toBe(true);
    expect(isCustomerDualInvoiceStrategy('TWO_STEP_CUSTOMER')).toBe(true);
    expect(isCustomerDualInvoiceStrategy('MERCHANT_PAID_PERIODIC')).toBe(false);
    expect(normalizePaymentRail('BITCOIN')).toBe('ONCHAIN');
    expect(normalizePaymentRail('BOTH')).toBe('AUTO');
    expect(normalizePaymentRail('NOPE')).toBeNull();
  });

  it('allows CREATED → QUOTED and rejects frontend-style CREATED → PAID', () => {
    expect(canTransitionPayment('CREATED', 'QUOTED')).toBe(true);
    expect(canTransitionPayment('CREATED', 'PAID')).toBe(false);
    expect(canTransitionPayment('PAID', 'ACCOUNTED')).toBe(true);
  });
});
