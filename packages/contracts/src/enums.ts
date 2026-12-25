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

/**
 * Friendly aliases used by orchestration docs / checkout UX.
 * Always normalize to PAYMENT_RAILS before persistence.
 */
export const PAYMENT_RAIL_ALIASES = {
  BITCOIN: 'ONCHAIN',
  BOTH: 'AUTO',
  ONCHAIN: 'ONCHAIN',
  LIGHTNING: 'LIGHTNING',
  AUTO: 'AUTO',
} as const;

export type PaymentRailAlias = keyof typeof PAYMENT_RAIL_ALIASES;

/** Hosted checkout SSE event names (verified state updates only). */
export const CHECKOUT_SSE_EVENTS = [
  'PAYMENT_DETECTED',
  'CONFIRMING',
  'PAID',
  'FEE_PENDING',
  'EXPIRED',
  'UNDERPAID',
  'OVERPAID',
  'PARTIALLY_PAID',
  'CONNECTED',
] as const;

export type CheckoutSseEvent = (typeof CHECKOUT_SSE_EVENTS)[number];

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
  // Phase 11 — Universal Payment Engine
  'mandate.created',
  'mandate.revoked',
  'mandate.budget_exceeded',
  'subscription.created',
  'subscription.renewed',
  'subscription.invoice_due',
  'subscription.past_due',
  'subscription.cancelled',
  'subscription.expired',
  'installment_plan.created',
  'installment_plan.payment_received',
  'installment_plan.overpaid',
  'installment_plan.completed',
  'installment_plan.expired',
  'installment_plan.cancelled',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/**
 * Settlement networks for rail adapters (Mode 5).
 * Distinct from frozen PaymentRail (ONCHAIN | LIGHTNING | AUTO).
 */
export const SETTLEMENT_NETWORKS = [
  'BITCOIN_ONCHAIN',
  'BITCOIN_LIGHTNING',
  'USDT_EVM',
  'USDC_EVM',
  'USDT_TRON',
  'USDC_SOLANA',
  'USDT_TAPROOT_ASSETS',
] as const;

export type SettlementNetwork = (typeof SETTLEMENT_NETWORKS)[number];

export const BILLING_PLAN_KINDS = [
  'ONE_TIME',
  'RECURRING',
  'METERED',
  'LAYAWAY',
] as const;

export type BillingPlanKind = (typeof BILLING_PLAN_KINDS)[number];

export const BILLING_INTERVALS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export const MANDATE_STATUSES = ['ACTIVE', 'PAUSED', 'REVOKED', 'EXPIRED'] as const;
export type MandateStatus = (typeof MANDATE_STATUSES)[number];

export const MANDATE_PERIODS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type MandatePeriod = (typeof MANDATE_PERIODS)[number];

export const SUBSCRIPTION_STATUSES = [
  'ACTIVE',
  'TRIALING',
  'PAST_DUE',
  'PAUSED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const INSTALLMENT_PLAN_STATUSES = [
  'OPEN',
  'PARTIALLY_PAID',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
] as const;
export type InstallmentPlanStatus = (typeof INSTALLMENT_PLAN_STATUSES)[number];

export const FX_POLICIES = [
  'FIXED_CRYPTO_TARGET',
  'FIAT_PEGGED_DYNAMIC',
  'STABLECOIN_1_TO_1',
] as const;
export type FxPolicy = (typeof FX_POLICIES)[number];

/** Default grace period (days) for subscription dunning. */
export const SUBSCRIPTION_DEFAULT_GRACE_PERIOD_DAYS = 7;

/** Dunning retry offsets (days after invoice due) within the grace window. */
export const DUNNING_RETRY_DAYS = [1, 3, 5] as const;

export const QUEUE_NAMES = [
  'sf.onchain.watch',
  'sf.lightning.watch',
  'sf.webhooks.deliver',
  'sf.fees.bill',
  'sf.payments.expire',
  'sf.outbox.relay',
  'sf.subscriptions.bill',
  'sf.subscriptions.dunning',
  'sf.installments.expire',
] as const;

export const OUTBOX_EVENT_STATUSES = [
  'PENDING',
  'PROCESSING',
  'PUBLISHED',
  'FAILED',
  'DEAD_LETTER',
] as const;

export type OutboxEventStatus = (typeof OUTBOX_EVENT_STATUSES)[number];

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

/** Normalize BITCOIN/BOTH aliases into frozen PAYMENT_RAILS values. */
export function normalizePaymentRail(value: string): PaymentRail | null {
  const upper = value.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(PAYMENT_RAIL_ALIASES, upper)) {
    return PAYMENT_RAIL_ALIASES[upper as PaymentRailAlias];
  }
  return isPaymentRail(upper) ? upper : null;
}

export function isWebhookEventType(value: string): value is WebhookEventType {
  return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);
}

export function isQueueName(value: string): value is QueueName {
  return (QUEUE_NAMES as readonly string[]).includes(value);
}

export function isSettlementNetwork(value: string): value is SettlementNetwork {
  return (SETTLEMENT_NETWORKS as readonly string[]).includes(value);
}

export function isMandateStatus(value: string): value is MandateStatus {
  return (MANDATE_STATUSES as readonly string[]).includes(value);
}

export function isSubscriptionStatus(value: string): value is SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

export function isInstallmentPlanStatus(value: string): value is InstallmentPlanStatus {
  return (INSTALLMENT_PLAN_STATUSES as readonly string[]).includes(value);
}

export function isFxPolicy(value: string): value is FxPolicy {
  return (FX_POLICIES as readonly string[]).includes(value);
}
