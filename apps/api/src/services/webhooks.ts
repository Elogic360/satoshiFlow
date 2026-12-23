import { QUEUE_NAMES, SatoshiFlowError, type WebhookEventType } from '@satoshiflow/contracts';
import { createPrefixedId } from '@satoshiflow/shared';
import type { CreateWebhookEndpointRequest } from '@satoshiflow/validation';
import type { Queue } from 'bullmq';
import { generateWebhookSecret, signWebhookPayload } from '../lib/crypto.js';
import type { AppStore, WebhookDeliveryRecord, WebhookEndpointRecord } from '../store/types.js';

export interface WebhookDeliveryJob {
  deliveryId: string;
  endpointId: string;
  url: string;
  secret: string;
  eventType: WebhookEventType;
  rawBody: string;
  attempt: number;
  correlationId?: string;
}

export class WebhookService {
  constructor(
    private readonly store: AppStore,
    private readonly queue: Queue<WebhookDeliveryJob> | null = null,
  ) {}

  async createEndpoint(
    merchantId: string,
    input: CreateWebhookEndpointRequest,
  ): Promise<WebhookEndpointRecord & { secret: string }> {
    const secret = generateWebhookSecret();
    const endpoint = await this.store.createWebhookEndpoint({
      merchantId,
      url: input.url,
      secret,
      eventTypes: input.eventTypes,
      isActive: input.isActive,
    });
    return endpoint;
  }

  async listEndpoints(merchantId: string): Promise<WebhookEndpointRecord[]> {
    return this.store.listWebhookEndpoints(merchantId);
  }

  async getEndpoint(merchantId: string, id: string): Promise<WebhookEndpointRecord> {
    const endpoint = await this.store.getWebhookEndpoint(merchantId, id);
    if (!endpoint) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Webhook endpoint not found' });
    }
    return endpoint;
  }

  async updateEndpoint(
    merchantId: string,
    id: string,
    patch: Partial<Pick<WebhookEndpointRecord, 'url' | 'eventTypes' | 'isActive'>>,
  ): Promise<WebhookEndpointRecord> {
    const updated = await this.store.updateWebhookEndpoint(merchantId, id, patch);
    if (!updated) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Webhook endpoint not found' });
    }
    return updated;
  }

  async deleteEndpoint(merchantId: string, id: string): Promise<void> {
    const ok = await this.store.deleteWebhookEndpoint(merchantId, id);
    if (!ok) {
      throw new SatoshiFlowError({ code: 'NOT_FOUND', message: 'Webhook endpoint not found' });
    }
  }

  /**
   * Enqueue payment.paid only after verified settlement transitions.
   * Callers must only invoke this when payment reached PAID with node proof.
   */
  async enqueuePaymentPaid(input: {
    merchantId: string;
    paymentId: string;
    status: 'PAID';
    evidenceId: string;
    merchantSettlement?: Record<string, unknown>;
    feeSettlement?: Record<string, unknown>;
  }): Promise<WebhookDeliveryRecord[]> {
    const endpoints = (await this.store.listWebhookEndpoints(input.merchantId)).filter(
      (e) => e.isActive && e.eventTypes.includes('payment.paid'),
    );
    const deliveries: WebhookDeliveryRecord[] = [];
    for (const endpoint of endpoints) {
      const eventId = createPrefixedId('evt');
      const payload = {
        id: eventId,
        type: 'payment.paid' as const,
        created_at: new Date().toISOString(),
        data: {
          payment_id: input.paymentId,
          status: input.status,
          merchant_settlement: input.merchantSettlement ?? {},
          fee_settlement: input.feeSettlement ?? {},
        },
      };
      const rawBody = JSON.stringify(payload);
      const delivery = await this.store.createWebhookDelivery({
        webhookEndpointId: endpoint.id,
        eventType: 'payment.paid',
        eventId,
        payload,
        status: 'PENDING',
        statusCode: null,
        attempts: 0,
        nextAttemptAt: new Date(),
        lastError: null,
        evidenceId: input.evidenceId,
      });
      deliveries.push(delivery);
      if (this.queue) {
        await this.queue.add(
          'deliver-webhook',
          {
            deliveryId: delivery.id,
            endpointId: endpoint.id,
            url: endpoint.url,
            secret: endpoint.secret,
            eventType: 'payment.paid',
            rawBody,
            attempt: 1,
          },
          {
            jobId: delivery.id,
            attempts: 8,
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: 1000,
            removeOnFail: 5000,
          },
        );
      }
    }
    return deliveries;
  }
}

export function buildSignedWebhookHeaders(
  secret: string,
  rawBody: string,
  eventType: WebhookEventType,
  deliveryId: string,
  correlationId?: string,
): Record<string, string> {
  const requestId = correlationId ?? `wh_${deliveryId}`;
  return {
    'Content-Type': 'application/json',
    'X-SatoshiFlow-Signature': signWebhookPayload(secret, rawBody),
    'X-SatoshiFlow-Event': eventType,
    'X-SatoshiFlow-Delivery-Id': deliveryId,
    'x-request-id': requestId,
    'x-correlation-id': requestId,
  };
}

export const WEBHOOK_QUEUE_NAME = QUEUE_NAMES[2]; // sf.webhooks.deliver
