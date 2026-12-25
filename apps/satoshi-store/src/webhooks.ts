import {
  SatoshiFlowClient,
  SatoshiFlowWebhookSignatureError,
  type WebhookEnvelope,
} from '@satoshiflow/sdk-js';
import { statusFromWebhookEvent } from './order-state.js';
import type { StoreRepository } from './repository.js';
import type { BookClubService } from './book-club.js';
import type { LayawayService } from './layaway.js';
import { StoreHttpError, type OrderService } from './orders.js';

export interface WebhookProcessResult {
  ok: boolean;
  duplicate: boolean;
  eventId: string;
  orderId: string | null;
  status: string | null;
  detail: string;
}

export class WebhookService {
  constructor(
    private readonly repo: StoreRepository,
    private readonly orders: OrderService,
    private readonly webhookSecret: string,
    private readonly replayWindowSeconds: number,
    private readonly showcase?: {
      bookClub: BookClubService;
      layaway: LayawayService;
    },
  ) {}

  processRawBody(
    rawBody: string,
    signatureHeader: string | undefined,
    options?: { nowSeconds?: number },
  ): WebhookProcessResult {
    if (!signatureHeader) {
      this.repo.appendWebhookAudit({
        eventId: 'missing',
        eventType: 'unknown',
        paymentIntentId: null,
        orderId: null,
        accepted: false,
        duplicate: false,
        detail: 'Missing X-SatoshiFlow-Signature header',
      });
      throw new StoreHttpError(401, 'Missing X-SatoshiFlow-Signature header');
    }

    let event: WebhookEnvelope;
    try {
      event = SatoshiFlowClient.constructEvent(rawBody, signatureHeader, this.webhookSecret, {
        replayWindowSeconds: this.replayWindowSeconds,
        ...(options?.nowSeconds !== undefined ? { nowSeconds: options.nowSeconds } : {}),
      });
    } catch (error) {
      const reason =
        error instanceof SatoshiFlowWebhookSignatureError
          ? error.message
          : 'Webhook signature verification failed';
      this.repo.appendWebhookAudit({
        eventId: 'invalid',
        eventType: 'unknown',
        paymentIntentId: null,
        orderId: null,
        accepted: false,
        duplicate: false,
        detail: reason,
      });
      throw new StoreHttpError(400, reason);
    }

    return this.applyVerifiedEvent(event);
  }

  applyVerifiedEvent(event: WebhookEnvelope): WebhookProcessResult {
    const paymentIntentId =
      typeof event.data['payment_id'] === 'string' ? event.data['payment_id'] : null;

    if (this.repo.hasProcessedEvent(event.id)) {
      const existing = paymentIntentId
        ? this.repo.findOrderByPaymentIntentId(paymentIntentId)
        : undefined;
      this.repo.appendWebhookAudit({
        eventId: event.id,
        eventType: event.type,
        paymentIntentId,
        orderId: existing?.id ?? null,
        accepted: true,
        duplicate: true,
        detail: 'Duplicate eventId — idempotent no-op',
      });
      return {
        ok: true,
        duplicate: true,
        eventId: event.id,
        orderId: existing?.id ?? null,
        status: existing?.status ?? null,
        detail: 'Duplicate eventId',
      };
    }

    const showcaseResult = this.applyShowcaseEvent(event);
    if (showcaseResult) {
      this.repo.markEventProcessed(event.id);
      return showcaseResult;
    }

    const nextStatus = statusFromWebhookEvent(event.type);
    if (!nextStatus) {
      this.repo.markEventProcessed(event.id);
      this.repo.appendWebhookAudit({
        eventId: event.id,
        eventType: event.type,
        paymentIntentId,
        orderId: null,
        accepted: true,
        duplicate: false,
        detail: 'Event acknowledged (no order status change)',
      });
      return {
        ok: true,
        duplicate: false,
        eventId: event.id,
        orderId: null,
        status: null,
        detail: 'Ignored event type',
      };
    }

    if (!paymentIntentId) {
      this.repo.markEventProcessed(event.id);
      this.repo.appendWebhookAudit({
        eventId: event.id,
        eventType: event.type,
        paymentIntentId: null,
        orderId: null,
        accepted: false,
        duplicate: false,
        detail: 'Missing payment_id in event data',
      });
      return {
        ok: true,
        duplicate: false,
        eventId: event.id,
        orderId: null,
        status: null,
        detail: 'Missing payment_id',
      };
    }

    const order = this.repo.findOrderByPaymentIntentId(paymentIntentId);
    if (!order) {
      this.repo.markEventProcessed(event.id);
      this.repo.appendWebhookAudit({
        eventId: event.id,
        eventType: event.type,
        paymentIntentId,
        orderId: null,
        accepted: false,
        duplicate: false,
        detail: 'No local order for payment_id',
      });
      return {
        ok: true,
        duplicate: false,
        eventId: event.id,
        orderId: null,
        status: null,
        detail: 'Unknown payment_id',
      };
    }

    const updated = this.orders.applyStatus(order.id, nextStatus);
    this.repo.markEventProcessed(event.id);
    this.repo.appendWebhookAudit({
      eventId: event.id,
      eventType: event.type,
      paymentIntentId,
      orderId: updated.id,
      accepted: true,
      duplicate: false,
      detail: `Order ${updated.id} → ${updated.status}`,
    });

    return {
      ok: true,
      duplicate: false,
      eventId: event.id,
      orderId: updated.id,
      status: updated.status,
      detail: `Updated to ${updated.status}`,
    };
  }

  private applyShowcaseEvent(event: WebhookEnvelope): WebhookProcessResult | null {
    if (!this.showcase) {
      return null;
    }

    const data = event.data;
    if (event.type.startsWith('subscription.')) {
      const subscriptionId =
        typeof data['id'] === 'string'
          ? data['id']
          : typeof data['subscription_id'] === 'string'
            ? data['subscription_id']
            : null;
      const status =
        typeof data['status'] === 'string' ? data['status'] : event.type.split('.')[1]?.toUpperCase();
      if (!subscriptionId) {
        return null;
      }
      const updated = this.showcase.bookClub.applySubscriptionStatus(subscriptionId, status ?? 'ACTIVE');
      this.repo.appendWebhookAudit({
        eventId: event.id,
        eventType: event.type,
        paymentIntentId: null,
        orderId: updated?.id ?? null,
        accepted: true,
        duplicate: false,
        detail: updated
          ? `Book club ${updated.id} → ${updated.status}`
          : 'Subscription event acknowledged',
      });
      return {
        ok: true,
        duplicate: false,
        eventId: event.id,
        orderId: updated?.id ?? null,
        status: updated?.status ?? null,
        detail: updated ? `Book club status ${updated.status}` : 'Ignored subscription event',
      };
    }

    if (event.type.startsWith('installment_plan.')) {
      const planId = typeof data['id'] === 'string' ? data['id'] : null;
      if (!planId) {
        return null;
      }
      const progressBps =
        typeof data['progress_bps'] === 'number'
          ? data['progress_bps']
          : typeof data['progress_bps'] === 'string'
            ? Number(data['progress_bps'])
            : undefined;
      const paidMinor =
        typeof data['paid_minor'] === 'string' ? data['paid_minor'] : undefined;
      const status = typeof data['status'] === 'string' ? data['status'] : undefined;
      const updated = this.showcase.layaway.applyInstallmentPlanUpdate(planId, {
        ...(status ? { status } : {}),
        ...(progressBps !== undefined && !Number.isNaN(progressBps) ? { progressBps } : {}),
        ...(paidMinor ? { paidMinor } : {}),
        unlocked: event.type === 'installment_plan.completed' || status === 'COMPLETED',
      });
      this.repo.appendWebhookAudit({
        eventId: event.id,
        eventType: event.type,
        paymentIntentId: null,
        orderId: updated?.id ?? null,
        accepted: true,
        duplicate: false,
        detail: updated
          ? `Layaway ${updated.id} → ${updated.status} (${updated.progressBps} bps)`
          : 'Installment event acknowledged',
      });
      return {
        ok: true,
        duplicate: false,
        eventId: event.id,
        orderId: updated?.id ?? null,
        status: updated?.status ?? null,
        detail: updated ? `Layaway ${updated.status}` : 'Ignored installment event',
      };
    }

    return null;
  }
}
