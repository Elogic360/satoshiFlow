import { SatoshiFlowError, type WebhookEventType } from '@satoshiflow/contracts';
import { generateRequestId, getCorrelationId, metrics } from '@satoshiflow/observability';
import { createPrefixedId } from '@satoshiflow/shared';
import type { Queue } from 'bullmq';
import type { AppStore, OutboxEventStoreRecord, WebhookDeliveryRecord } from '../store/types.js';
import type { WebhookDeliveryJob } from './webhooks.js';

export interface EnqueueWebhookOutboxInput {
  merchantId: string;
  paymentId: string;
  eventType: WebhookEventType;
  evidenceId: string;
  payload: Record<string, unknown>;
}

export interface EnqueueAggregateWebhookInput {
  merchantId: string;
  aggregateType: string;
  aggregateId: string;
  eventType: WebhookEventType;
  evidenceId: string;
  payload: Record<string, unknown>;
}

/**
 * Writes outbox rows + webhook delivery stubs so verified transitions and
 * webhook intent commit together (MemoryStore: sequential; Prisma: transaction).
 */
export class OutboxWriter {
  constructor(
    private readonly store: AppStore,
    private readonly webhookQueue: Queue<WebhookDeliveryJob> | null = null,
  ) {}

  async enqueueWebhookEvent(
    input: EnqueueWebhookOutboxInput,
  ): Promise<{ outbox: OutboxEventStoreRecord; deliveries: WebhookDeliveryRecord[] }> {
    return this.enqueueAggregateWebhookEvent({
      merchantId: input.merchantId,
      aggregateType: 'payment',
      aggregateId: input.paymentId,
      eventType: input.eventType,
      evidenceId: input.evidenceId,
      payload: input.payload,
    });
  }

  async enqueueAggregateWebhookEvent(
    input: EnqueueAggregateWebhookInput,
  ): Promise<{ outbox: OutboxEventStoreRecord; deliveries: WebhookDeliveryRecord[] }> {
    const idempotencyKey = `${input.aggregateId}:${input.eventType}:${input.evidenceId}`;
    const correlationId = getCorrelationId() ?? generateRequestId();
    const outboxResult = await this.store.enqueueOutboxEvent({
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      payload: {
        ...input.payload,
        merchant_id: input.merchantId,
        correlation_id: correlationId,
      },
      idempotencyKey,
    });

    const deliveries: WebhookDeliveryRecord[] = [];
    if (outboxResult.status === 'duplicate') {
      return { outbox: outboxResult.event, deliveries };
    }

    const endpoints = (await this.store.listWebhookEndpoints(input.merchantId)).filter(
      (e) => e.isActive && e.eventTypes.includes(input.eventType),
    );

    for (const endpoint of endpoints) {
      const eventId =
        typeof input.payload['id'] === 'string'
          ? input.payload['id']
          : createPrefixedId('evt');
      const delivery = await this.store.createWebhookDelivery({
        webhookEndpointId: endpoint.id,
        eventType: input.eventType,
        eventId,
        payload: input.payload,
        status: 'PENDING',
        statusCode: null,
        attempts: 0,
        nextAttemptAt: new Date(),
        lastError: null,
        evidenceId: input.evidenceId,
      });
      deliveries.push(delivery);

      // Outbox relay will enqueue BullMQ jobs; optionally warm the queue immediately
      // when a queue is injected (lab). Relay remains the durable path.
      if (this.webhookQueue) {
        await this.webhookQueue.add(
          'deliver-webhook',
          {
            deliveryId: delivery.id,
            endpointId: endpoint.id,
            url: endpoint.url,
            secret: endpoint.secret,
            eventType: input.eventType,
            rawBody: JSON.stringify(input.payload),
            attempt: 1,
            correlationId,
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

    metrics.setOutboxLag(await this.store.countPendingWebhookDeliveries());
    return { outbox: outboxResult.event, deliveries };
  }

  async replayDelivery(
    merchantId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRecord> {
    const delivery = await this.store.getWebhookDelivery(merchantId, deliveryId);
    if (!delivery) {
      throw new SatoshiFlowError({
        code: 'NOT_FOUND',
        message: 'Webhook delivery not found',
      });
    }

    const endpoint = await this.store.getWebhookEndpoint(
      merchantId,
      delivery.webhookEndpointId,
    );
    if (!endpoint) {
      throw new SatoshiFlowError({
        code: 'NOT_FOUND',
        message: 'Webhook endpoint not found',
      });
    }

    const updated =
      (await this.store.updateWebhookDelivery(delivery.id, {
        status: 'PENDING',
        nextAttemptAt: new Date(),
        lastError: null,
      })) ?? delivery;

    if (this.webhookQueue) {
      await this.webhookQueue.add(
        'deliver-webhook',
        {
          deliveryId: updated.id,
          endpointId: endpoint.id,
          url: endpoint.url,
          secret: endpoint.secret,
          eventType: updated.eventType,
          rawBody: JSON.stringify(updated.payload),
          attempt: updated.attempts + 1,
          correlationId:
            typeof updated.payload['correlation_id'] === 'string'
              ? updated.payload['correlation_id']
              : (getCorrelationId() ?? generateRequestId()),
        },
        {
          jobId: `${updated.id}:replay:${Date.now()}`,
          attempts: 8,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      );
    }

    metrics.setOutboxLag(await this.store.countPendingWebhookDeliveries());
    return updated;
  }
}
