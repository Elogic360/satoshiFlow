import { SatoshiFlowError, type FxPolicy } from '@satoshiflow/contracts';
import { createPrefixedId } from '@satoshiflow/shared';
import type {
  CreateBillingPlanRequest,
  UpdateBillingPlanRequest,
} from '@satoshiflow/validation';
import type { AppStore, BillingPlanRecord } from '../store/types.js';

export interface BillingPlanResponse {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  interval: string | null;
  amount_minor: string;
  currency: string;
  default_fx_policy: FxPolicy;
  grace_period_days: number;
  active: boolean;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export class BillingPlanService {
  constructor(private readonly store: AppStore) {}

  async create(
    merchantId: string,
    input: CreateBillingPlanRequest,
  ): Promise<BillingPlanResponse> {
    const plan = await this.store.createBillingPlan({
      id: createPrefixedId('plan'),
      merchantId,
      name: input.name,
      description: input.description ?? null,
      kind: input.kind,
      interval: input.interval ?? null,
      amountMinor: BigInt(input.amountMinor),
      currency: input.currency.toUpperCase(),
      defaultFxPolicy: input.defaultFxPolicy ?? defaultFxForCurrency(input.currency),
      gracePeriodDays: input.gracePeriodDays ?? 7,
      active: true,
      metadata: input.metadata ?? null,
    });
    return toPlanResponse(plan);
  }

  async get(merchantId: string, id: string): Promise<BillingPlanResponse> {
    const plan = await this.requirePlan(merchantId, id);
    return toPlanResponse(plan);
  }

  async list(merchantId: string, activeOnly = false): Promise<BillingPlanResponse[]> {
    const plans = await this.store.listBillingPlans(merchantId, { activeOnly });
    return plans.map(toPlanResponse);
  }

  async update(
    merchantId: string,
    id: string,
    input: UpdateBillingPlanRequest,
  ): Promise<BillingPlanResponse> {
    await this.requirePlan(merchantId, id);
    const updated = await this.store.updateBillingPlan(merchantId, id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(input.gracePeriodDays !== undefined
        ? { gracePeriodDays: input.gracePeriodDays }
        : {}),
      ...(input.defaultFxPolicy !== undefined
        ? { defaultFxPolicy: input.defaultFxPolicy }
        : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    });
    if (!updated) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Billing plan not found' });
    }
    return toPlanResponse(updated);
  }

  async delete(merchantId: string, id: string): Promise<void> {
    await this.requirePlan(merchantId, id);
    await this.store.deleteBillingPlan(merchantId, id);
  }

  private async requirePlan(merchantId: string, id: string): Promise<BillingPlanRecord> {
    const plan = await this.store.getBillingPlan(merchantId, id);
    if (!plan) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Billing plan not found' });
    }
    return plan;
  }
}

function defaultFxForCurrency(currency: string): FxPolicy {
  const upper = currency.toUpperCase();
  if (upper === 'USD' || upper === 'EUR' || upper === 'GBP') {
    return 'FIAT_PEGGED_DYNAMIC';
  }
  if (upper === 'USDT' || upper === 'USDC') {
    return 'STABLECOIN_1_TO_1';
  }
  return 'FIXED_CRYPTO_TARGET';
}

export function toPlanResponse(plan: BillingPlanRecord): BillingPlanResponse {
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description,
    kind: plan.kind,
    interval: plan.interval,
    amount_minor: plan.amountMinor.toString(),
    currency: plan.currency,
    default_fx_policy: plan.defaultFxPolicy,
    grace_period_days: plan.gracePeriodDays,
    active: plan.active,
    metadata: plan.metadata,
    created_at: plan.createdAt.toISOString(),
    updated_at: plan.updatedAt.toISOString(),
  };
}
