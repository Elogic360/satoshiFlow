import {
  SatoshiFlowError,
  type FxPolicy,
  type InstallmentPlanStatus,
} from '@satoshiflow/contracts';
import { calculateFeeMsats, DEFAULT_FEE_BPS, msatsToSatsFloor } from '@satoshiflow/money';
import { createPrefixedId } from '@satoshiflow/shared';
import type {
  CreateInstallmentPaymentRequest,
  CreateInstallmentPlanRequest,
  RecordInstallmentSettlementRequest,
} from '@satoshiflow/validation';
import type {
  ApiKeyAttributionFields,
  AppStore,
  InstallmentPaymentRecord,
  InstallmentPlanRecord,
} from '../store/types.js';
import { attributionFromRecord, UNATTRIBUTED_API_KEY } from '../lib/api-key-attribution.js';
import type { ExchangeRateService } from './exchange-rate.js';
import type { OutboxWriter } from './outbox-writer.js';
import type { PaymentService } from './payments.js';

export interface InstallmentPlanResponse {
  id: string;
  plan_id: string | null;
  customer_ref: string;
  status: InstallmentPlanStatus;
  target_amount_minor: string;
  currency: string;
  fx_policy: FxPolicy;
  target_msat: string;
  paid_msat: string;
  paid_minor: string;
  overpaid_msat: string;
  fee_msat_accrued: string;
  fee_bps: number;
  progress_bps: number;
  expires_at: string | null;
  version: number;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  payments?: InstallmentPaymentResponse[];
}

export interface InstallmentPaymentResponse {
  id: string;
  installment_plan_id: string;
  payment_intent_id: string | null;
  amount_minor: string | null;
  amount_msat: string;
  fee_msat: string;
  settled: boolean;
  settled_at: string | null;
  idempotency_key: string;
  created_at: string;
}

export class InstallmentService {
  constructor(
    private readonly store: AppStore,
    private readonly payments: PaymentService,
    private readonly outbox: OutboxWriter,
    private readonly rates: ExchangeRateService,
  ) {}

  async create(
    merchantId: string,
    input: CreateInstallmentPlanRequest,
    idempotencyKey: string,
    attribution: ApiKeyAttributionFields = UNATTRIBUTED_API_KEY,
  ): Promise<InstallmentPlanResponse> {
    const existing = await this.store.getInstallmentPlanByIdempotency(
      merchantId,
      idempotencyKey,
    );
    if (existing) {
      return toPlanResponse(existing);
    }

    const currency = input.currency.toUpperCase();
    const fxPolicy =
      input.fxPolicy ??
      (currency === 'USD' ? 'FIAT_PEGGED_DYNAMIC' : 'FIXED_CRYPTO_TARGET');
    const targetAmountMinor = BigInt(input.targetAmountMinor);
    const targetMsat = await this.resolveTargetMsat({
      currency,
      fxPolicy,
      targetAmountMinor,
      explicitTargetMsat: input.targetMsat ? BigInt(input.targetMsat) : null,
    });

    if (input.planId) {
      const plan = await this.store.getBillingPlan(merchantId, input.planId);
      if (!plan) {
        throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Billing plan not found' });
      }
    }

    const record = await this.store.createInstallmentPlan({
      id: createPrefixedId('ilp'),
      merchantId,
      planId: input.planId ?? null,
      customerRef: input.customerRef,
      status: 'OPEN',
      targetAmountMinor,
      currency,
      fxPolicy,
      targetMsat,
      paidMsat: 0n,
      paidMinor: 0n,
      overpaidMsat: 0n,
      feeMsatAccrued: 0n,
      feeBps: DEFAULT_FEE_BPS,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      version: 0,
      idempotencyKey,
      metadata: input.metadata ?? null,
      apiKeyId: attribution.apiKeyId,
      apiKeyLabel: attribution.apiKeyLabel,
      apiKeyBusinessName: attribution.apiKeyBusinessName,
    });

    const response = toPlanResponse(record);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'installment_plan',
      aggregateId: record.id,
      eventType: 'installment_plan.created',
      evidenceId: `installment_plan.created:${record.id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'installment_plan.created',
        created_at: new Date().toISOString(),
        data: response,
      },
    });
    return response;
  }

  async get(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<InstallmentPlanResponse> {
    const plan = await this.requirePlan(merchantId, id, options?.apiKeyId);
    const payments = await this.store.listInstallmentPayments(plan.id);
    return toPlanResponse(plan, payments);
  }

  async list(
    merchantId: string,
    status?: InstallmentPlanStatus,
    apiKeyId?: string,
  ): Promise<InstallmentPlanResponse[]> {
    const plans = await this.store.listInstallmentPlans(merchantId, {
      ...(status ? { status } : {}),
      ...(apiKeyId ? { apiKeyId } : {}),
    });
    return plans.map((p) => toPlanResponse(p));
  }

  /**
   * Create next partial payment intent (arbitrary amount or scheduled instalment).
   */
  async createPartialPayment(
    merchantId: string,
    planId: string,
    input: CreateInstallmentPaymentRequest,
    idempotencyKey: string,
    attribution?: ApiKeyAttributionFields,
    options?: { apiKeyId?: string },
  ): Promise<{
    plan: InstallmentPlanResponse;
    installment_payment: InstallmentPaymentResponse;
    payment: unknown;
  }> {
    const plan = await this.requirePlan(merchantId, planId, options?.apiKeyId);
    if (plan.status === 'COMPLETED' || plan.status === 'CANCELLED' || plan.status === 'EXPIRED') {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: `Cannot accept payments for installment plan in status ${plan.status}`,
      });
    }
    if (plan.expiresAt && plan.expiresAt.getTime() <= Date.now()) {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: 'Installment plan has expired',
      });
    }

    const replay = await this.store.getInstallmentPaymentByIdempotency(idempotencyKey);
    if (replay) {
      const payment = replay.paymentIntentId
        ? await this.store.getPayment(merchantId, replay.paymentIntentId)
        : null;
      return {
        plan: toPlanResponse(plan),
        installment_payment: toPaymentResponse(replay),
        payment: payment
          ? {
              id: payment.id,
              status: payment.status,
              checkout_url: payment.checkoutUrl,
            }
          : null,
      };
    }

    const { amountMinor, amountMsat } = await this.resolvePartialAmount(plan, input);
    const feeMsat = calculateFeeMsats(amountMsat, plan.feeBps);
    const amountSats = msatsToSatsFloor(amountMsat).sats;
    if (amountSats <= 0n) {
      throw new SatoshiFlowError({
        code: 'INVALID_ARGUMENT',
        message: 'Partial payment resolves to sub-satoshi; increase amount',
      });
    }

    const payment = await this.payments.create(
      merchantId,
      {
        amountSats: amountSats.toString(),
        currency: 'BTC',
        railPreference: 'AUTO',
        feeMode: 'CUSTOMER_PAYS',
        lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
        walletSupportsMultiOutput: true,
        externalOrderId: `installment:${plan.id}:${idempotencyKey}`,
        metadata: {
          installmentPlanId: plan.id,
          installmentAmountMsat: amountMsat.toString(),
          installmentFeeMsat: feeMsat.toString(),
          customerRef: plan.customerRef,
        },
      },
      idempotencyKey,
      attribution ?? attributionFromRecord(plan),
    );

    const installmentPayment = await this.store.createInstallmentPayment({
      id: createPrefixedId('ilpay'),
      installmentPlanId: plan.id,
      paymentIntentId: payment.id,
      amountMinor,
      amountMsat,
      feeMsat,
      settled: false,
      settledAt: null,
      idempotencyKey,
      metadata: input.metadata ?? null,
    });

    // Sub-dust fee → merchant-paid periodic obligation path is handled by payment router;
    // we still accrue feeMsat on settlement.

    return {
      plan: toPlanResponse(plan),
      installment_payment: toPaymentResponse(installmentPayment),
      payment,
    };
  }

  /**
   * Record verified settlement (webhook / internal hook after PAID).
   * Idempotent on installmentPaymentId + evidenceId via outbox key.
   */
  async recordSettlement(
    merchantId: string,
    planId: string,
    input: RecordInstallmentSettlementRequest,
    options?: { apiKeyId?: string },
  ): Promise<InstallmentPlanResponse> {
    const plan = await this.requirePlan(merchantId, planId, options?.apiKeyId);
    if (plan.status === 'EXPIRED' || plan.status === 'CANCELLED') {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: `Cannot settle payments for installment plan in status ${plan.status}`,
      });
    }

    const payment = await this.store.getInstallmentPayment(
      merchantId,
      input.installmentPaymentId,
    );
    if (!payment || payment.installmentPlanId !== plan.id) {
      throw new SatoshiFlowError({
        code: 'NOT_FOUND',
        message: 'Installment payment not found',
      });
    }

    if (payment.settled) {
      return toPlanResponse(plan, await this.store.listInstallmentPayments(plan.id));
    }

    const amountMsat = BigInt(input.amountMsat);
    const amountMinor = input.amountMinor
      ? BigInt(input.amountMinor)
      : (payment.amountMinor ?? 0n);
    const feeMsat = payment.feeMsat;

    const newPaidMsat = plan.paidMsat + amountMsat;
    const newPaidMinor = plan.paidMinor + amountMinor;
    const overpay =
      newPaidMsat > plan.targetMsat ? newPaidMsat - plan.targetMsat : 0n;
    const completed = newPaidMsat >= plan.targetMsat;
    const nextStatus: InstallmentPlanStatus = completed
      ? 'COMPLETED'
      : newPaidMsat > 0n
        ? 'PARTIALLY_PAID'
        : plan.status;

    const updated = await this.store.updateInstallmentPlan(
      merchantId,
      plan.id,
      {
        paidMsat: newPaidMsat,
        paidMinor: newPaidMinor,
        overpaidMsat: plan.overpaidMsat + overpay,
        feeMsatAccrued: plan.feeMsatAccrued + feeMsat,
        status: nextStatus,
      },
      input.expectedVersion ?? plan.version,
    );

    if (!updated) {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: 'Optimistic lock failed — concurrent installment settlement',
      });
    }

    await this.store.updateInstallmentPayment(payment.id, {
      settled: true,
      settledAt: new Date(),
      ...(input.paymentIntentId ? { paymentIntentId: input.paymentIntentId } : {}),
    });

    const response = toPlanResponse(
      updated,
      await this.store.listInstallmentPayments(plan.id),
    );

    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'installment_plan',
      aggregateId: plan.id,
      eventType: 'installment_plan.payment_received',
      evidenceId: `installment_plan.payment_received:${payment.id}:${input.evidenceId}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'installment_plan.payment_received',
        created_at: new Date().toISOString(),
        data: {
          plan: response,
          installment_payment_id: payment.id,
          amount_msat: amountMsat.toString(),
        },
      },
    });

    if (overpay > 0n) {
      await this.outbox.enqueueAggregateWebhookEvent({
        merchantId,
        aggregateType: 'installment_plan',
        aggregateId: plan.id,
        eventType: 'installment_plan.overpaid',
        evidenceId: `installment_plan.overpaid:${payment.id}:${input.evidenceId}`,
        payload: {
          id: createPrefixedId('evt'),
          type: 'installment_plan.overpaid',
          created_at: new Date().toISOString(),
          data: {
            plan: response,
            overpaid_msat: updated.overpaidMsat.toString(),
          },
        },
      });
    }

    if (completed) {
      await this.outbox.enqueueAggregateWebhookEvent({
        merchantId,
        aggregateType: 'installment_plan',
        aggregateId: plan.id,
        eventType: 'installment_plan.completed',
        evidenceId: `installment_plan.completed:${plan.id}:${input.evidenceId}`,
        payload: {
          id: createPrefixedId('evt'),
          type: 'installment_plan.completed',
          created_at: new Date().toISOString(),
          data: response,
        },
      });
    }

    return response;
  }

  async cancel(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<InstallmentPlanResponse> {
    const plan = await this.requirePlan(merchantId, id, options?.apiKeyId);
    if (plan.status === 'COMPLETED') {
      throw new SatoshiFlowError({
        code: 'CONFLICT',
        message: 'Cannot cancel a completed installment plan',
      });
    }
    const updated = await this.store.updateInstallmentPlan(merchantId, id, {
      status: 'CANCELLED',
    });
    const response = toPlanResponse(updated!);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'installment_plan',
      aggregateId: id,
      eventType: 'installment_plan.cancelled',
      evidenceId: `installment_plan.cancelled:${id}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'installment_plan.cancelled',
        created_at: new Date().toISOString(),
        data: response,
      },
    });
    return response;
  }

  async expirePlan(
    merchantId: string,
    id: string,
    options?: { apiKeyId?: string },
  ): Promise<InstallmentPlanResponse> {
    const plan = await this.requirePlan(merchantId, id, options?.apiKeyId);
    if (plan.status !== 'OPEN' && plan.status !== 'PARTIALLY_PAID') {
      return toPlanResponse(plan);
    }
    const updated = await this.store.updateInstallmentPlan(merchantId, id, {
      status: 'EXPIRED',
    });
    const response = toPlanResponse(updated!);
    await this.outbox.enqueueAggregateWebhookEvent({
      merchantId,
      aggregateType: 'installment_plan',
      aggregateId: id,
      eventType: 'installment_plan.expired',
      evidenceId: `installment_plan.expired:${id}:${plan.expiresAt?.toISOString() ?? 'manual'}`,
      payload: {
        id: createPrefixedId('evt'),
        type: 'installment_plan.expired',
        created_at: new Date().toISOString(),
        data: response,
      },
    });
    return response;
  }

  async processExpiries(now: Date = new Date()): Promise<{ expired: string[] }> {
    const candidates = await this.store.listExpirableInstallmentPlans(now);
    const expired: string[] = [];
    for (const plan of candidates) {
      await this.expirePlan(plan.merchantId, plan.id);
      expired.push(plan.id);
    }
    return { expired };
  }

  private async resolveTargetMsat(input: {
    currency: string;
    fxPolicy: FxPolicy;
    targetAmountMinor: bigint;
    explicitTargetMsat: bigint | null;
  }): Promise<bigint> {
    if (input.fxPolicy === 'FIXED_CRYPTO_TARGET') {
      if (input.explicitTargetMsat === null) {
        throw new SatoshiFlowError({
          code: 'INVALID_ARGUMENT',
          message: 'targetMsat is required for FIXED_CRYPTO_TARGET',
        });
      }
      return input.explicitTargetMsat;
    }
    if (input.fxPolicy === 'STABLECOIN_1_TO_1') {
      // 1 minor unit stablecoin ≈ 1e3 msat at pegged sats scale for metering demos
      return input.explicitTargetMsat ?? input.targetAmountMinor * 1000n;
    }
    // FIAT_PEGGED_DYNAMIC — convert via live quote; amount drifts with FX
    if (input.explicitTargetMsat !== null) {
      return input.explicitTargetMsat;
    }
    const quote = await this.rates.getQuote(input.currency);
    // sats = floor(amountMinor * 1e8 / minorUnitsPerBtc); msat = sats * 1000
    const sats =
      (input.targetAmountMinor * 100_000_000n) / quote.minorUnitsPerBtc;
    return (sats < 1n ? 1n : sats) * 1000n;
  }

  private async resolvePartialAmount(
    plan: InstallmentPlanRecord,
    input: CreateInstallmentPaymentRequest,
  ): Promise<{ amountMinor: bigint | null; amountMsat: bigint }> {
    if (input.scheduledNext) {
      const meta = plan.metadata ?? {};
      const scheduled = meta['scheduledInstallmentMinor'];
      const amountMinor =
        typeof scheduled === 'string' || typeof scheduled === 'number'
          ? BigInt(scheduled)
          : plan.targetAmountMinor / 4n;
      const amountMsat = await this.minorToMsat(plan, amountMinor);
      return { amountMinor, amountMsat };
    }
    if (input.amountMsat) {
      return {
        amountMinor: input.amountMinor ? BigInt(input.amountMinor) : null,
        amountMsat: BigInt(input.amountMsat),
      };
    }
    if (input.amountMinor) {
      const amountMinor = BigInt(input.amountMinor);
      const amountMsat = await this.minorToMsat(plan, amountMinor);
      return { amountMinor, amountMsat };
    }
    throw new SatoshiFlowError({
      code: 'INVALID_ARGUMENT',
      message: 'amountMinor, amountMsat, or scheduledNext is required',
    });
  }

  private async minorToMsat(
    plan: InstallmentPlanRecord,
    amountMinor: bigint,
  ): Promise<bigint> {
    if (plan.fxPolicy === 'FIXED_CRYPTO_TARGET') {
      // Pro-rate against locked target
      if (plan.targetAmountMinor <= 0n) {
        return plan.targetMsat;
      }
      return (amountMinor * plan.targetMsat) / plan.targetAmountMinor;
    }
    if (plan.fxPolicy === 'STABLECOIN_1_TO_1') {
      return amountMinor * 1000n;
    }
    // FIAT_PEGGED_DYNAMIC — re-quote so each partial tracks live FX
    const quote = await this.rates.getQuote(plan.currency);
    const sats = (amountMinor * 100_000_000n) / quote.minorUnitsPerBtc;
    return (sats < 1n ? 1n : sats) * 1000n;
  }

  private async requirePlan(
    merchantId: string,
    id: string,
    apiKeyId?: string,
  ): Promise<InstallmentPlanRecord> {
    const plan = await this.store.getInstallmentPlan(merchantId, id);
    if (!plan || (apiKeyId && plan.apiKeyId !== apiKeyId)) {
      throw new SatoshiFlowError({
        code: 'NOT_FOUND',
        message: 'Installment plan not found',
      });
    }
    return plan;
  }
}

function toPlanResponse(
  plan: InstallmentPlanRecord,
  payments?: InstallmentPaymentRecord[],
): InstallmentPlanResponse {
  const progressBps =
    plan.targetMsat <= 0n
      ? 0
      : Number((plan.paidMsat * 10_000n) / plan.targetMsat > 10_000n
          ? 10_000n
          : (plan.paidMsat * 10_000n) / plan.targetMsat);
  return {
    id: plan.id,
    plan_id: plan.planId,
    customer_ref: plan.customerRef,
    status: plan.status,
    target_amount_minor: plan.targetAmountMinor.toString(),
    currency: plan.currency,
    fx_policy: plan.fxPolicy,
    target_msat: plan.targetMsat.toString(),
    paid_msat: plan.paidMsat.toString(),
    paid_minor: plan.paidMinor.toString(),
    overpaid_msat: plan.overpaidMsat.toString(),
    fee_msat_accrued: plan.feeMsatAccrued.toString(),
    fee_bps: plan.feeBps,
    progress_bps: progressBps,
    expires_at: plan.expiresAt?.toISOString() ?? null,
    version: plan.version,
    metadata: plan.metadata,
    created_at: plan.createdAt.toISOString(),
    updated_at: plan.updatedAt.toISOString(),
    ...(payments ? { payments: payments.map(toPaymentResponse) } : {}),
  };
}

function toPaymentResponse(p: InstallmentPaymentRecord): InstallmentPaymentResponse {
  return {
    id: p.id,
    installment_plan_id: p.installmentPlanId,
    payment_intent_id: p.paymentIntentId,
    amount_minor: p.amountMinor?.toString() ?? null,
    amount_msat: p.amountMsat.toString(),
    fee_msat: p.feeMsat.toString(),
    settled: p.settled,
    settled_at: p.settledAt?.toISOString() ?? null,
    idempotency_key: p.idempotencyKey,
    created_at: p.createdAt.toISOString(),
  };
}
