/**
 * Frozen enums from docs/architecture/INTEGRATION_CONTRACTS.md
 * Change only via an explicit contract revision PR.
 */

export const PAYMENT_STATUSES = [
  'CREATED',
  'QUOTED',
  'PAYMENT_READY',
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'PAID',
  'ACCOUNTED',
  'UNDERPAID',
  'EXPIRED',
  'FAILED',
  'REPLACED',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FEE_MODES = ['CUSTOMER_PAYS', 'MERCHANT_PAYS'] as const;
export type FeeMode = (typeof FEE_MODES)[number];

/**
 * Frozen LN fee strategies.
 * CUSTOMER_DUAL_INVOICE is the preferred name for two independent BOLT11 invoices;
 * TWO_STEP_CUSTOMER remains as the Phase-0 contract alias (same semantics).
 */
export const LIGHTNING_FEE_STRATEGIES = [
  'TWO_STEP_CUSTOMER',
  'CUSTOMER_DUAL_INVOICE',
  'MERCHANT_PAID_PERIODIC',
] as const;
export type LightningFeeStrategy = (typeof LIGHTNING_FEE_STRATEGIES)[number];

/** True for two-independent-invoice customer checkout modes. */
export function isCustomerDualInvoiceStrategy(
  strategy: LightningFeeStrategy,
): boolean {
  return strategy === 'CUSTOMER_DUAL_INVOICE' || strategy === 'TWO_STEP_CUSTOMER';
}

export const PAYMENT_RAILS = ['ONCHAIN', 'LIGHTNING', 'AUTO'] as const;
export type PaymentRail = (typeof PAYMENT_RAILS)[number];

export const WEBHOOK_EVENT_TYPES = [
  'payment.payment_ready',
  'payment.payment_detected',
  'payment.partially_paid',
  'payment.paid',
  'payment.accounted',
  'payment.expired',
  'payment.underpaid',
  'fee_obligation.created',
  'fee_obligation.paid',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const QUEUE_NAMES = [
  'sf.onchain.watch',
  'sf.lightning.watch',
  'sf.webhooks.deliver',
  'sf.fees.bill',
  'sf.payments.expire',
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

export const DEPLOYMENT_ENVIRONMENTS = [
  'lab',
  'sandbox',
  'regtest',
  'testnet',
  'mainnet',
  'production',
] as const;

export type DeploymentEnvironment = (typeof DEPLOYMENT_ENVIRONMENTS)[number];

export function isPaymentStatus(value: string): value is PaymentStatus {
  return (PAYMENT_STATUSES as readonly string[]).includes(value);
}

export function isFeeMode(value: string): value is FeeMode {
  return (FEE_MODES as readonly string[]).includes(value);
}

export function isPaymentRail(value: string): value is PaymentRail {
  return (PAYMENT_RAILS as readonly string[]).includes(value);
}

export function isWebhookEventType(value: string): value is WebhookEventType {
  return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);
}

export function isQueueName(value: string): value is QueueName {
  return (QUEUE_NAMES as readonly string[]).includes(value);
}
