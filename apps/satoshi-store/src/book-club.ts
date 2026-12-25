import { randomUUID } from 'node:crypto';
import type { SatoshiFlowClient } from '@satoshiflow/sdk-js';
import type { StoreRepository } from './repository.js';
import type { StoreBookClubMembership } from './types.js';
import { StoreHttpError } from './orders.js';

const BOOK_CLUB_PLAN_NAME = 'Satoshi Book Club (Monthly)';

export class BookClubService {
  constructor(
    private readonly repo: StoreRepository,
    private readonly client: SatoshiFlowClient,
    private readonly options: {
      cachedPlanId: string | null;
    },
  ) {}

  list(): StoreBookClubMembership[] {
    return this.repo.listBookClubMemberships();
  }

  get(id: string): StoreBookClubMembership | undefined {
    return this.repo.getBookClubMembership(id);
  }

  async subscribe(input: {
    customerEmail?: string;
    customerRef?: string;
    nwcUri?: string;
    mandateId?: string;
  }): Promise<StoreBookClubMembership> {
    const customerRef =
      input.customerRef ??
      (input.customerEmail
        ? `email:${input.customerEmail.toLowerCase()}`
        : `guest:${randomUUID().slice(0, 12)}`);

    let mandateId = input.mandateId ?? null;
    if (input.nwcUri?.trim()) {
      const mandate = await this.client.mandates.create({
        customerRef,
        nwcUri: input.nwcUri.trim(),
        maxAmountMsat: '5000000',
        period: 'MONTHLY',
        metadata: { showcase: 'satoshi-book-club' },
      });
      mandateId = mandate.id;
    }

    const planId = await this.ensureBookClubPlanId();
    const subscription = await this.client.subscriptions.create({
      planId,
      customerRef,
      ...(mandateId ? { mandateId } : {}),
      metadata: {
        showcase: 'satoshi-book-club',
        ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
      },
    });

    const now = new Date().toISOString();
    const membership: StoreBookClubMembership = {
      id: this.repo.createBookClubMembershipId(),
      customerRef,
      customerEmail: input.customerEmail ?? null,
      subscriptionId: subscription.id,
      mandateId,
      status: subscription.status,
      lastCheckoutUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    return this.repo.saveBookClubMembership(membership);
  }

  async refresh(id: string): Promise<StoreBookClubMembership> {
    const local = this.repo.getBookClubMembership(id);
    if (!local) {
      throw new StoreHttpError(404, 'Book club membership not found');
    }
    const remote = await this.client.subscriptions.get(local.subscriptionId);
    const updated: StoreBookClubMembership = {
      ...local,
      status: remote.status,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.saveBookClubMembership(updated);
  }

  async renewInvoice(id: string): Promise<StoreBookClubMembership> {
    const local = this.repo.getBookClubMembership(id);
    if (!local) {
      throw new StoreHttpError(404, 'Book club membership not found');
    }
    const result = await this.client.subscriptions.renew(local.subscriptionId, {
      preview: false,
    });
    const payment = result.payment;
    const checkoutUrl =
      payment && typeof payment === 'object' && payment !== null
        ? (('checkout_url' in payment
            ? (payment as { checkout_url?: string | null }).checkout_url
            : null) ??
          ('checkoutUrl' in payment
            ? (payment as { checkoutUrl?: string | null }).checkoutUrl
            : null))
        : null;

    const updated: StoreBookClubMembership = {
      ...local,
      status: result.subscription.status,
      lastCheckoutUrl: checkoutUrl ?? local.lastCheckoutUrl,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.saveBookClubMembership(updated);
  }

  applySubscriptionStatus(subscriptionId: string, status: string): StoreBookClubMembership | null {
    const local = this.repo.findBookClubBySubscriptionId(subscriptionId);
    if (!local) {
      return null;
    }
    const updated: StoreBookClubMembership = {
      ...local,
      status,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.saveBookClubMembership(updated);
  }

  private async ensureBookClubPlanId(): Promise<string> {
    const cached = this.repo.getBookClubPlanId() ?? this.options.cachedPlanId;
    if (cached) {
      return cached;
    }
    const created = await this.client.plans.create({
      name: BOOK_CLUB_PLAN_NAME,
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '999',
      currency: 'USD',
      defaultFxPolicy: 'FIAT_PEGGED_DYNAMIC',
      gracePeriodDays: 7,
      metadata: { showcase: 'satoshi-book-club' },
    });
    this.repo.setBookClubPlanId(created.id);
    return created.id;
  }
}