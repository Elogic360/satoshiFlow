import { QUEUE_NAMES, type WebhookEventType } from '@satoshiflow/contracts';
import { outboxBackoffMs } from '@satoshiflow/database';
import { Worker, type ConnectionOptions, type Job, type Queue } from 'bullmq';

export const OUTBOX_RELAY_QUEUE = QUEUE_NAMES[5]; // sf.outbox.relay
export const WEBHOOK_DELIVER_QUEUE = QUEUE_NAMES[2]; // sf.webhooks.deliver

export interface OutboxRelayJobData {
  /** Optional: process a single outbox id; otherwise claim a batch. */
  outboxEventId?: string;
  limit?: number;
}

export interface OutboxRelayEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  status: string;
  attempts: number;
  availableAt: Date;
  idempotencyKey: string;
}

export interface OutboxRelayDelivery {
  id: string;
  webhookEndpointId: string;
  eventType: string;
  payload: Record<string, unknown>;
  evidenceId: string | null;
}

export interface OutboxRelayEndpoint {
  id: string;
  merchantId: string;
  url: string;
  secret: string;
  eventTypes: string[];
  isActive: boolean;
}

export interface OutboxRelayStore {
  claimPendingOutboxEvents(limit?: number, now?: Date): Promise<OutboxRelayEvent[]>;
  getOutboxEvent(id: string): Promise<OutboxRelayEvent | null>;
  updateOutboxEvent(
    id: string,
    patch: Partial<{
      status: 'PENDING' | 'PROCESSING' | 'PUBLISHED' | 'FAILED' | 'DEAD_LETTER';
      attempts: number;
      availableAt: Date;
      publishedAt: Date | null;
      lastError: string | null;
    }>,
  ): Promise<OutboxRelayEvent | null>;
  listWebhookEndpoints(merchantId: string): Promise<OutboxRelayEndpoint[]>;
  listDeliveriesForEvidence?(
    endpointId: string,
    eventType: string,
    evidenceId: string,
  ): Promise<OutboxRelayDelivery[]>;
  createWebhookDelivery?(input: {
    webhookEndpointId: string;
    eventType: WebhookEventType;
    eventId: string;
    payload: Record<string, unknown>;
    status: 'PENDING';
    statusCode: null;
    attempts: number;
    nextAttemptAt: Date;
    lastError: null;
    evidenceId: string;
  }): Promise<OutboxRelayDelivery>;
  getWebhookEndpoint?(
    merchantId: string,
    id: string,
  ): Promise<OutboxRelayEndpoint | null>;
}

export interface WebhookDeliverJobData {
  deliveryId: string;
  endpointId: string;
  url: string;
  secret: string;
  eventType: string;
  rawBody: string;
  attempt: number;
  correlationId?: string;
}

export interface OutboxRelayDeps {
  store: OutboxRelayStore;
  webhookQueue: Queue<WebhookDeliverJobData>;
  maxAttempts?: number;
}

const DEFAULT_MAX_ATTEMPTS = 8;

/**
 * Outbox relay: claim pending OutboxEvent rows and enqueue idempotent
 * sf.webhooks.deliver jobs with exponential backoff / dead-letter tracking.
 */
export async function processOutboxRelayJob(
  job: Job<OutboxRelayJobData> | { data: OutboxRelayJobData },
  deps: OutboxRelayDeps,
): Promise<{ published: number; failed: number; deadLetter: number }> {
  const maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  let events: OutboxRelayEvent[];

  if (job.data.outboxEventId) {
    const one = await deps.store.getOutboxEvent(job.data.outboxEventId);
    events = one ? [one] : [];
  } else {
    events = await deps.store.claimPendingOutboxEvents(job.data.limit ?? 50);
  }

  let published = 0;
  let failed = 0;
  let deadLetter = 0;

  for (const event of events) {
    await deps.store.updateOutboxEvent(event.id, { status: 'PROCESSING' });
    try {
      const merchantId =
        typeof event.payload['merchant_id'] === 'string'
          ? event.payload['merchant_id']
          : null;
      if (!merchantId) {
        throw new Error('Outbox payload missing merchant_id');
      }

      const endpoints = (await deps.store.listWebhookEndpoints(merchantId)).filter(
        (e) => e.isActive && e.eventTypes.includes(event.eventType),
      );

      for (const endpoint of endpoints) {
        const evidenceId =
          typeof event.payload['data'] === 'object' &&
          event.payload['data'] !== null &&
          'payment_id' in (event.payload['data'] as object)
            ? event.idempotencyKey
            : event.idempotencyKey;

        let deliveryId: string | undefined;
        if (deps.store.listDeliveriesForEvidence) {
          const existing = await deps.store.listDeliveriesForEvidence(
            endpoint.id,
            event.eventType,
            evidenceId,
          );
          deliveryId = existing[0]?.id;
        }

        if (!deliveryId && deps.store.createWebhookDelivery) {
          const created = await deps.store.createWebhookDelivery({
            webhookEndpointId: endpoint.id,
            eventType: event.eventType as WebhookEventType,
            eventId:
              typeof event.payload['id'] === 'string'
                ? event.payload['id']
                : `evt_${event.id}`,
            payload: event.payload,
            status: 'PENDING',
            statusCode: null,
            attempts: 0,
            nextAttemptAt: new Date(),
            lastError: null,
            evidenceId,
          });
          deliveryId = created.id;
        }

        if (!deliveryId) {
          // Store may have already created deliveries at write time; synthesize job id from outbox.
          deliveryId = `${event.id}:${endpoint.id}`;
        }

        await deps.webhookQueue.add(
          'deliver-webhook',
          {
            deliveryId,
            endpointId: endpoint.id,
            url: endpoint.url,
            secret: endpoint.secret,
            eventType: event.eventType,
            rawBody: JSON.stringify(event.payload),
            attempt: 1,
            ...(typeof event.payload['correlation_id'] === 'string'
              ? { correlationId: event.payload['correlation_id'] }
              : {}),
          },
          {
            jobId: deliveryId,
            attempts: maxAttempts,
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: 1000,
            removeOnFail: 5000,
          },
        );
      }

      await deps.store.updateOutboxEvent(event.id, {
        status: 'PUBLISHED',
        publishedAt: new Date(),
        lastError: null,
        attempts: event.attempts,
      });
      published += 1;
    } catch (error) {
      const attempts = event.attempts + 1;
      const message = error instanceof Error ? error.message : String(error);
      const dead = attempts >= maxAttempts;
      await deps.store.updateOutboxEvent(event.id, {
        status: dead ? 'DEAD_LETTER' : 'FAILED',
        attempts,
        lastError: message,
        availableAt: new Date(Date.now() + outboxBackoffMs(attempts)),
      });
      if (dead) deadLetter += 1;
      else failed += 1;
    }
  }

  return { published, failed, deadLetter };
}

export function createOutboxRelayWorker(options: {
  connection: ConnectionOptions;
  deps: OutboxRelayDeps;
}): Worker<OutboxRelayJobData> {
  return new Worker<OutboxRelayJobData>(
    OUTBOX_RELAY_QUEUE,
    async (job) => processOutboxRelayJob(job, options.deps),
    {
      connection: options.connection,
      concurrency: 2,
    },
  );
}
