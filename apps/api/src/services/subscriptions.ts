import {
  NwcWalletClient,
  type InMemoryNwcSecretVault,
} from '@satoshiflow/blockchain';
import {
  DUNNING_RETRY_DAYS,
  SatoshiFlowError,
  SUBSCRIPTION_DEFAULT_GRACE_PERIOD_DAYS,
  type BillingInterval,
  type SubscriptionStatus,
} from '@satoshiflow/contracts';
import { createPrefixedId } from '@satoshiflow/shared';
import type {
  CreateSubscriptionRequest,
  RenewSubscriptionRequest,
} from '@satoshiflow/validation';
import type {
  ApiKeyAttributionFields,
  AppStore,
  BillingPlanRecord,
  SubscriptionCycleRecord,
  SubscriptionRecord,
} from '../store/types.js';
import { attributionFromRecord, UNATTRIBUTED_API_KEY } from '../lib/api-key-attribution.js';
import type { MandateService } from './mandates.js';
import type { OutboxWriter } from './outbox-writer.js';
import type { PaymentService } from './payments.js';

export interface SubscriptionResponse {
  id: string;
  plan_id: string;
  customer_ref: string;
  mandate_id: string | null;
  status: SubscriptionStatus;
  current_period_start: string;
  current_period_end: string;
  next_billing_at: string;
  dunning_attempt_count: number;
  grace_ends_at: string | null;
  cancelled_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface RenewSubscriptionResult {
  subscription: SubscriptionResponse;
  cycle: {
    id: string;
    payment_intent_id: string | null;
    nwc_attempted: boolean;
    nwc_succeeded: boolean;
    invoice_fallback: boolean;
    amount_minor: string;
    currency: string;
  };
  payment?: unknown;
  preview: boolean;
  fallback_reason?: string;
}

export interface SubscriptionServiceOptions {
  nwcClient?: NwcWalletClient;
  vault?: InMemoryNwcSecretVault;
  allowSimulatedNwc?: boolean;
  deploymentEnvironment?: string;
  now?: () => Date;
}

export class SubscriptionService {
  private readonly now: () => Date;
  private nwcClient: NwcWalletClient | null;

  constructor(
    private readonly store: AppStore,
    private readonly payments: PaymentService,
    private readonly outbox: OutboxWriter,
    private readonly mandates: MandateService,
    options: SubscriptionServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.nwcClient =
      options.nwcClient ??
      new NwcWalletClient({
        resolveSecret: (ref) => this.mandates.getVault().get(ref),
        allowSimulatedSuccess: options.allowSimulatedNwc === true,
        deploymentEnvironment: options.deploymentEnvironment ?? 'lab',
      });
  }

  setNwcClient(client: NwcWalletClient): void {
    this.nwcClient = client;
  }

  async create(
    merchantId: string,
    input: CreateSubscriptionRequest,
    attribution: ApiKeyAttributionFields = UNATTRIBUTED_API_KEY,
  ): Promise<SubscriptionResponse> {
    const plan = await this.requireRecurringPlan(merchantId, input.planId);
    if (input.mandateId) {
      const mandate = await this.store.getMandate(merchantId, input.mandateId);
      if (!mandate) {
        throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Mandate not found' });
      }
    }

    const now = this.now();
    const trialDays = input.trialDays ?? 0;
    const periodStart = now;
    const periodEnd =
      trialDays > 0
        ? addDays(now, trialDays)
        : addBillingInterval(now, plan.interval ?? 'MONTHLY');
    const status: SubscriptionStatus = trialDays > 0 ? 'TRIALING' : 'ACTIVE';

    const sub = await this.store.createSubscription({
      id: createPrefixedId('sub'),
      merchantId,
      planId: plan.id,
      customerRef: input.customerRef,
      mandateId: input.mandateId ?? null,
      status,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      nextBillingAt: periodEnd,
      dunningAttemptCount: 0,
      graceEndsAt: null,
      cancelledAt: null,
      metadata: input.metadata ?? null,
      apiKeyId: attribution.apiKeyId,
      apiKeyLabel: attribution.apiKeyLabel,
      apiKeyBusinessName: attribution.apiKeyBusinessName,
    });

    const response = toSubscriptionResponse(sub);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'subscription',
      aggregateId: sub.id,
      eventType: 'subscription.created',
      evidenceId: `subscription.created:${sub.id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'subscription.created',
        created_at: now.toISOString(),
        data: response,
      },
    });
    return response;
  }

  async get(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<SubscriptionResponse> {
    return toSubscriptionResponse(await this.requireSubscription(merchantId, id, options?.apiKeyId));
  }

  async list(
    merchantId: string,
    status?: SubscriptionStatus,
    apiKeyId?: string,
  ): Promise<SubscriptionResponse[]> {
    const items = await this.store.listSubscriptions(merchantId, {
      ...(status ? { status } : {}),
      ...(apiKeyId ? { apiKeyId } : {}),
    });
    return items.map(toSubscriptionResponse);
  }

  async pause(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<SubscriptionResponse> {
    const sub = await this.requireSubscription(merchantId, id, options?.apiKeyId);
    if (sub.status === 'CANCELLED' || sub.status === 'EXPIRED') {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: `Cannot pause subscription in status ${sub.status}`,
      });
    }
    const updated = await this.store.updateSubscription(merchantId, id, { status: 'PAUSED' });
    return toSubscriptionResponse(updated!);
  }

  async resume(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<SubscriptionResponse> {
    const sub = await this.requireSubscription(merchantId, id, options?.apiKeyId);
    if (sub.status !== 'PAUSED') {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: `Cannot resume subscription in status ${sub.status}`,
      });
    }
    const updated = await this.store.updateSubscription(merchantId, id, { status: 'ACTIVE' });
    return toSubscriptionResponse(updated!);
  }

  async cancel(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<SubscriptionResponse> {
    const sub = await this.requireSubscription(merchantId, id, options?.apiKeyId);
    if (sub.status === 'CANCELLED') {
      return toSubscriptionResponse(sub);
    }
    const now = this.now();
    const updated = await this.store.updateSubscription(merchantId, id, {
      status: 'CANCELLED',
      cancelledAt: now,
    });
    const response = toSubscriptionResponse(updated!);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'subscription',
      aggregateId: sub.id,
      eventType: 'subscription.cancelled',
      evidenceId: `subscription.cancelled:${sub.id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'subscription.cancelled',
        created_at: now.toISOString(),
        data: response,
      },
    });
    return response;
  }

  /**
   * Trigger or preview renewal: attempt NWC when mandate active; else invoice fallback.
   */
  async renew(
    merchantId: string,
    id: string,
    input: RenewSubscriptionRequest,
    idempotencyKey: string,
    attribution?: ApiKeyAttributionFields,
    options?: { apiKeyId?: string },
  ): Promise<RenewSubscriptionResult> {
    const sub = await this.requireSubscription(merchantId, id, options?.apiKeyId);
    const plan = await this.requireRecurringPlan(merchantId, sub.planId);
    const now = this.now();
    const periodStart = sub.currentPeriodEnd;
    const periodEnd = addBillingInterval(periodStart, plan.interval ?? 'MONTHLY');

    if (input.preview) {
      const cyclePreview = {
        id: 'preview',
        payment_intent_id: null,
        nwc_attempted: false,
        nwc_succeeded: false,
        invoice_fallback: true,
        amount_minor: plan.amountMinor.toString(),
        currency: plan.currency,
      };
      return {
        subscription: toSubscriptionResponse(sub),
        cycle: cyclePreview,
        preview: true,
      };
    }

    const cycle = await this.store.createSubscriptionCycle({
      id: createPrefixedId('scy'),
      subscriptionId: sub.id,
      periodStart,
      periodEnd,
      paymentIntentId: null,
      amountMinor: plan.amountMinor,
      currency: plan.currency,
      paidAt: null,
      nwcAttempted: false,
      nwcSucceeded: false,
      invoiceFallback: false,
    });

    let nwcAttempted = false;
    let fallbackReason: string | undefined;

    // Always create a merchant Lightning invoice for the cycle (non-custodial).
    const payment = await this.payments.create(
      merchantId,
      {
        amountSats: fiatMinorToApproxSats(plan.amountMinor, plan.currency).toString(),
        currency: 'BTC',
        railPreference: 'LIGHTNING',
        feeMode: 'MERCHANT_PAYS',
        lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
        walletSupportsMultiOutput: true,
        externalOrderId: `sub-renew:${sub.id}:${cycle.id}`,
        metadata: {
          subscriptionId: sub.id,
          cycleId: cycle.id,
          customerRef: sub.customerRef,
        },
      },
      idempotencyKey,
      attribution ?? attributionFromRecord(sub),
    );

    const paymentId = payment.id;
    const invoice: string | undefined =
      payment.payment_methods.lightning?.merchant_invoice ?? undefined;

    await this.store.updateSubscriptionCycle(cycle.id, {
      paymentIntentId: paymentId,
    });

    if (sub.mandateId && this.nwcClient) {
      const mandate = await this.store.getMandate(merchantId, sub.mandateId);
      if (mandate) {
        nwcAttempted = true;

        const invoiceAmountMsat = BigInt(
          fiatMinorToApproxSats(plan.amountMinor, plan.currency) * 1000n,
        );

        if (invoice) {
          const result = await this.nwcClient.payInvoiceWithMandate(
            mandate.nwcSecretRef,
            {
              status: mandate.status,
              maxAmountMsat: mandate.maxAmountMsat,
              spentMsatInPeriod: mandate.spentMsatInPeriod,
              invoiceAmountMsat,
              expiresAt: mandate.expiresAt,
              now,
            },
            { invoice },
          );

          if (result.success) {
            await this.store.updateMandate(merchantId, mandate.id, {
              spentMsatInPeriod: mandate.spentMsatInPeriod + invoiceAmountMsat,
            });
            await this.store.updateSubscriptionCycle(cycle.id, {
              nwcAttempted: true,
              nwcSucceeded: true,
              paidAt: now,
            });
            const renewed = await this.store.updateSubscription(merchantId, sub.id, {
              status: 'ACTIVE',
              currentPeriodStart: periodStart,
              currentPeriodEnd: periodEnd,
              nextBillingAt: periodEnd,
              dunningAttemptCount: 0,
              graceEndsAt: null,
            });
            await this.outbox.enqueueAggregateWebhookEvent({
              merchantId,
              aggregateType: 'subscription',
              aggregateId: sub.id,
              eventType: 'subscription.renewed',
              evidenceId: `subscription.renewed:${cycle.id}`,
              payload: {
                id: createPrefixedId('evt'),
                type: 'subscription.renewed',
                created_at: now.toISOString(),
                data: {
                  subscription: toSubscriptionResponse(renewed!),
                  cycle_id: cycle.id,
                  payment_intent_id: paymentId,
                },
              },
            });
            return {
              subscription: toSubscriptionResponse(renewed!),
              cycle: cycleView({
                ...cycle,
                nwcAttempted: true,
                nwcSucceeded: true,
                paymentIntentId: paymentId,
              }),
              payment,
              preview: false,
            };
          }

          fallbackReason = result.errorCode ?? 'PAYMENT_FAILED';
          if (result.errorCode === 'BUDGET_EXCEEDED') {
            await this.mandates.emitBudgetExceeded(merchantId, mandate.id);
          }
        } else {
          fallbackReason = 'NO_INVOICE';
        }
      } else {
        fallbackReason = 'MANDATE_MISSING';
      }
    } else {
      fallbackReason = 'NO_MANDATE';
    }

    // Invoice-renewal fallback
    const graceDays = plan.gracePeriodDays ?? SUBSCRIPTION_DEFAULT_GRACE_PERIOD_DAYS;
    const pastDue = await this.store.updateSubscription(merchantId, sub.id, {
      status: 'PAST_DUE',
      dunningAttemptCount: 0,
      graceEndsAt: addDays(now, graceDays),
    });

    await this.store.updateSubscriptionCycle(cycle.id, {
      nwcAttempted,
      nwcSucceeded: false,
      invoiceFallback: true,
      paymentIntentId: paymentId,
    });

    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'subscription',
      aggregateId: sub.id,
      eventType: 'subscription.invoice_due',
      evidenceId: `subscription.invoice_due:${cycle.id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'subscription.invoice_due',
        created_at: now.toISOString(),
        data: {
          subscription: toSubscriptionResponse(pastDue!),
          cycle_id: cycle.id,
          payment_intent_id: paymentId,
          fallback_reason: fallbackReason,
        },
      },
    });

    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'subscription',
      aggregateId: sub.id,
      eventType: 'subscription.past_due',
      evidenceId: `subscription.past_due:${cycle.id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'subscription.past_due',
        created_at: now.toISOString(),
        data: toSubscriptionResponse(pastDue!),
      },
    });

    return {
      subscription: toSubscriptionResponse(pastDue!),
      cycle: cycleView({
        ...cycle,
        nwcAttempted,
        nwcSucceeded: false,
        invoiceFallback: true,
        paymentIntentId: paymentId,
      }),
      payment,
      preview: false,
      fallback_reason: fallbackReason,
    };
  }

  /** Worker: bill all due subscriptions. */
  async processDueBilling(now: Date = this.now()): Promise<{ billed: string[] }> {
    const due = await this.store.listSubscriptionsDueForBilling(now);
    const billed: string[] = [];
    for (const sub of due) {
      try {
        await this.renew(
          sub.merchantId,
          sub.id,
          { preview: false },
          `auto-bill:${sub.id}:${now.toISOString()}`,
        );
        billed.push(sub.id);
      } catch {
        // Continue other subscriptions; individual failures are logged by worker.
      }
    }
    return { billed };
  }

  /**
   * Worker: dunning retries on days 1, 3, 5; expire when grace ends.
   */
  async processDunning(now: Date = this.now()): Promise<{
    retried: string[];
    expired: string[];
  }> {
    const candidates = await this.listAllPastDue();
    const retried: string[] = [];
    const expired: string[] = [];

    for (const sub of candidates) {
      if (sub.graceEndsAt && sub.graceEndsAt.getTime() < now.getTime()) {
        const updated = await this.store.updateSubscription(sub.merchantId, sub.id, {
          status: 'EXPIRED',
        });
        await this.outbox.enqueueAggregateWebhookEvent({
          merchantId: sub.merchantId,
          aggregateType: 'subscription',
          aggregateId: sub.id,
          eventType: 'subscription.expired',
          evidenceId: `subscription.expired:${sub.id}:${sub.graceEndsAt.toISOString()}`,
          payload: {
            id: createPrefixedId('evt'),
            type: 'subscription.expired',
            created_at: now.toISOString(),
            data: toSubscriptionResponse(updated!),
          },
        });
        expired.push(sub.id);
        continue;
      }

      const daysPastDue = daysBetween(sub.nextBillingAt, now);
      const attemptCount = sub.dunningAttemptCount;
      const matchingDayIndex = DUNNING_RETRY_DAYS.findIndex((day) => day === daysPastDue);
      if (matchingDayIndex >= 0 && attemptCount === matchingDayIndex) {
        await this.store.updateSubscription(sub.merchantId, sub.id, {
          dunningAttemptCount: attemptCount + 1,
        });
        await this.renew(
          sub.merchantId,
          sub.id,
          { preview: false },
          `dunning:${sub.id}:day${daysPastDue}:${attemptCount}`,
        );
        retried.push(sub.id);
      }
    }

    return { retried, expired };
  }

  private async listAllPastDue(): Promise<SubscriptionRecord[]> {
    // AppStore has no global list — use MemoryStore-compatible approach via due+dunning lists
    const now = this.now();
    const inDunning = await this.store.listSubscriptionsInDunning(now);
    // Also pick PAST_DUE whose grace already ended (for expiry)
    if ('subscriptions' in this.store) {
      const map = (this.store as { subscriptions: Map<string, SubscriptionRecord> })
        .subscriptions;
      return [...map.values()].filter((s) => s.status === 'PAST_DUE');
    }
    return inDunning;
  }

  private async requireSubscription(
    merchantId: string,
    id: string,
    apiKeyId?: string,
  ): Promise<SubscriptionRecord> {
    const sub = await this.store.getSubscription(merchantId, id);
    if (!sub || (apiKeyId && sub.apiKeyId !== apiKeyId)) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Subscription not found' });
    }
    return sub;
  }

  private async requireRecurringPlan(
    merchantId: string,
    planId: string,
  ): Promise<BillingPlanRecord> {
    const plan = await this.store.getBillingPlan(merchantId, planId);
    if (!plan || !plan.active) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Billing plan not found' });
    }
    if (plan.kind !== 'RECURRING') {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: 'Subscription requires a RECURRING billing plan',
      });
    }
    return plan;
  }
}

function toSubscriptionResponse(sub: SubscriptionRecord): SubscriptionResponse {
  return {
    id: sub.id,
    plan_id: sub.planId,
    customer_ref: sub.customerRef,
    mandate_id: sub.mandateId,
    status: sub.status,
    current_period_start: sub.currentPeriodStart.toISOString(),
    current_period_end: sub.currentPeriodEnd.toISOString(),
    next_billing_at: sub.nextBillingAt.toISOString(),
    dunning_attempt_count: sub.dunningAttemptCount,
    grace_ends_at: sub.graceEndsAt?.toISOString() ?? null,
    cancelled_at: sub.cancelledAt?.toISOString() ?? null,
    metadata: sub.metadata,
    created_at: sub.createdAt.toISOString(),
    updated_at: sub.updatedAt.toISOString(),
  };
}

function cycleView(cycle: SubscriptionCycleRecord): RenewSubscriptionResult['cycle'] {
  return {
    id: cycle.id,
    payment_intent_id: cycle.paymentIntentId,
    nwc_attempted: cycle.nwcAttempted,
    nwc_succeeded: cycle.nwcSucceeded,
    invoice_fallback: cycle.invoiceFallback,
    amount_minor: cycle.amountMinor.toString(),
    currency: cycle.currency,
  };
}

export function addBillingInterval(from: Date, interval: BillingInterval): Date {
  const d = new Date(from);
  switch (interval) {
    case 'DAILY':
      d.setUTCDate(d.getUTCDate() + 1);
      break;
    case 'WEEKLY':
      d.setUTCDate(d.getUTCDate() + 7);
      break;
    case 'MONTHLY':
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
    case 'YEARLY':
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      break;
  }
  return d;
}

export function addDays(from: Date, days: number): Date {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime();
  return Math.floor(ms / (24 * 60 * 60 * 1000));
}

/** Lab approximation: 1 USD cent ≈ 10 sats at $100k/BTC — tests inject real quotes via payments. */
function fiatMinorToApproxSats(amountMinor: bigint, currency: string): bigint {
  if (currency.toUpperCase() === 'BTC') {
    return amountMinor;
  }
  // 1 cent → 10 sats (demo/regtest friendly); production payments use ExchangeRateService.
  return amountMinor * 10n < 1n ? 1n : amountMinor * 10n;
}
