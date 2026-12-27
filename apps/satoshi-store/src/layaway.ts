import { randomUUID } from 'node:crypto';
import type { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { getBookBySku } from './catalogue.js';
import { StoreHttpError } from './orders.js';
import type { StoreRepository } from './repository.js';
import type { StoreLayaway } from './types.js';

export class LayawayService {
  constructor(
    private readonly repo: StoreRepository,
    private readonly client: SatoshiFlowClient,
    private readonly options: { checkoutBaseUrl: string },
  ) {}

  list(): StoreLayaway[] {
    return this.repo.listLayaways();
  }

  get(id: string): StoreLayaway | undefined {
    return this.repo.getLayaway(id);
  }

  async start(input: {
    sku: string;
    customerRef?: string;
    customerEmail?: string;
  }): Promise<StoreLayaway> {
    const book = getBookBySku(input.sku);
    if (!book || book.showcase !== 'layaway') {
      throw new StoreHttpError(400, 'This SKU is not available for Pay Small, Small layaway');
    }

    const customerRef =
      input.customerRef ??
      (input.customerEmail
        ? `email:${input.customerEmail.toLowerCase()}`
        : `layaway:${randomUUID().slice(0, 12)}`);

    const targetAmountMinor = String(Math.round(Number(book.priceUsd) * 100));
    const plan = await this.client.installmentPlans.create({
      customerRef,
      targetAmountMinor,
      currency: 'USD',
      fxPolicy: 'FIAT_PEGGED_DYNAMIC',
      metadata: {
        showcase: 'pay-small-small',
        sku: book.sku,
        title: book.title,
        ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
      },
      idempotencyKey: sanitizeIdempotencyKey(`layaway-${book.sku}-${customerRef}`),
    });

    const now = new Date().toISOString();
    const layaway: StoreLayaway = {
      id: this.repo.createLayawayId(),
      sku: book.sku,
      title: book.title,
      customerRef,
      installmentPlanId: plan.id,
      status: plan.status,
      progressBps: plan.progress_bps,
      fxPolicy: plan.fx_policy,
      targetAmountMinor: plan.target_amount_minor,
      paidMinor: plan.paid_minor,
      currency: plan.currency,
      unlocked: plan.status === 'COMPLETED',
      lastCheckoutUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    return this.repo.saveLayaway(layaway);
  }

  async payPartial(
    layawayId: string,
    amountUsd: number,
  ): Promise<{ layaway: StoreLayaway; checkoutUrl: string }> {
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      throw new StoreHttpError(400, 'Partial amount must be positive');
    }
    const layaway = this.repo.getLayaway(layawayId);
    if (!layaway) {
      throw new StoreHttpError(404, 'Layaway not found');
    }
    if (layaway.unlocked) {
      throw new StoreHttpError(409, 'Layaway already completed');
    }

    const amountMinor = String(Math.round(amountUsd * 100));
    const result = await this.client.installmentPlans.createPayment(layaway.installmentPlanId, {
      amountMinor,
      idempotencyKey: sanitizeIdempotencyKey(
        `layaway-pay-${layawayId}-${amountMinor}-${Date.now()}`,
      ),
    });

    const payment = result.payment;
    const paymentId =
      payment && typeof payment === 'object' && payment !== null && 'id' in payment
        ? String((payment as { id: string }).id)
        : null;
    const checkoutUrl =
      payment && typeof payment === 'object' && payment !== null
        ? ((payment as { checkout_url?: string | null }).checkout_url ??
          (payment as { checkoutUrl?: string | null }).checkoutUrl ??
          (paymentId
            ? `${trimSlash(this.options.checkoutBaseUrl)}/pay/${paymentId}`
            : null))
        : null;

    if (!checkoutUrl) {
      throw new StoreHttpError(502, 'SatoshiFlow did not return a checkout URL for partial pay');
    }

    const synced = await this.syncFromPlan(layaway, result.plan);
    const updated: StoreLayaway = {
      ...synced,
      lastCheckoutUrl: checkoutUrl,
      updatedAt: new Date().toISOString(),
    };
    this.repo.saveLayaway(updated);
    return { layaway: updated, checkoutUrl };
  }

  async syncRemote(layawayId: string): Promise<StoreLayaway> {
    const layaway = this.repo.getLayaway(layawayId);
    if (!layaway) {
      throw new StoreHttpError(404, 'Layaway not found');
    }
    const plan = await this.client.installmentPlans.get(layaway.installmentPlanId);
    return this.repo.saveLayaway(this.syncFromPlan(layaway, plan));
  }

  applyInstallmentPlanUpdate(
    installmentPlanId: string,
    patch: {
      status?: string;
      progressBps?: number;
      paidMinor?: string;
      unlocked?: boolean;
    },
  ): StoreLayaway | null {
    const layaway = this.repo.findLayawayByInstallmentPlanId(installmentPlanId);
    if (!layaway) {
      return null;
    }
    const updated: StoreLayaway = {
      ...layaway,
      status: patch.status ?? layaway.status,
      progressBps: patch.progressBps ?? layaway.progressBps,
      paidMinor: patch.paidMinor ?? layaway.paidMinor,
      unlocked:
        patch.unlocked ??
        (patch.status === 'COMPLETED' ||
          layaway.status === 'COMPLETED' ||
          layaway.unlocked),
      updatedAt: new Date().toISOString(),
    };
    if (patch.status === 'COMPLETED' || updated.status === 'COMPLETED') {
      updated.unlocked = true;
    }
    return this.repo.saveLayaway(updated);
  }

  private syncFromPlan(
    layaway: StoreLayaway,
    plan: {
      status: string;
      progress_bps: number;
      paid_minor: string;
      fx_policy: string;
    },
  ): StoreLayaway {
    return {
      ...layaway,
      status: plan.status,
      progressBps: plan.progress_bps,
      paidMinor: plan.paid_minor,
      fxPolicy: plan.fx_policy,
      unlocked: plan.status === 'COMPLETED' || layaway.unlocked,
      updatedAt: new Date().toISOString(),
    };
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/$/, '');
}

/** SatoshiFlow Idempotency-Key allows only URL-safe chars: A-Za-z0-9._~- */
function sanitizeIdempotencyKey(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._~-]+/g, '-').slice(0, 255);
}