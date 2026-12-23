import { QUEUE_NAMES } from '@satoshiflow/contracts';
import { metrics } from '@satoshiflow/observability';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';
import { buildDeliveryHeaders } from './webhook-signing.js';

export const WEBHOOK_QUEUE = QUEUE_NAMES[2]; // sf.webhooks.deliver

export interface WebhookDeliveryJobData {
  deliveryId: string;
  endpointId: string;
  url: string;
  secret: string;
  eventType: string;
  rawBody: string;
  attempt: number;
  /** Propagated from API / outbox for log correlation. */
  correlationId?: string;
}

export interface WebhookDeliveryAudit {
  deliveryId: string;
  status: 'SUCCESS' | 'FAILED' | 'DEAD_LETTER';
  statusCode: number | null;
  attempts: number;
  lastError: string | null;
}

export type AuditWriter = (audit: WebhookDeliveryAudit) => Promise<void>;

export async function deliverWebhookJob(
  job: Job<WebhookDeliveryJobData>,
  fetchImpl: typeof fetch = fetch,
): Promise<{ statusCode: number }> {
  const { url, secret, eventType, rawBody, deliveryId, correlationId } = job.data;
  const headers = buildDeliveryHeaders(secret, rawBody, eventType, deliveryId, correlationId);
  const response = await fetchImpl(url, {
    method: 'POST',
    headers,
    body: rawBody,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Webhook delivery failed with HTTP ${response.status}`);
  }
  return { statusCode: response.status };
}

export function createWebhookWorker(options: {
  connection: ConnectionOptions;
  auditWriter?: AuditWriter;
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
}): Worker<WebhookDeliveryJobData> {
  const maxAttempts = options.maxAttempts ?? 8;
  const fetchImpl = options.fetchImpl ?? fetch;

  return new Worker<WebhookDeliveryJobData>(
    WEBHOOK_QUEUE,
    async (job) => {
      try {
        const result = await deliverWebhookJob(job, fetchImpl);
        metrics.recordWebhookDelivery('succeeded');
        if (options.auditWriter) {
          await options.auditWriter({
            deliveryId: job.data.deliveryId,
            status: 'SUCCESS',
            statusCode: result.statusCode,
            attempts: job.attemptsMade + 1,
            lastError: null,
          });
        }
        return result;
      } catch (error) {
        const attempts = job.attemptsMade + 1;
        const lastError = error instanceof Error ? error.message : String(error);
        const dead = attempts >= maxAttempts;
        metrics.recordWebhookDelivery(dead ? 'dlq' : 'failed');
        if (options.auditWriter) {
          await options.auditWriter({
            deliveryId: job.data.deliveryId,
            status: dead ? 'DEAD_LETTER' : 'FAILED',
            statusCode: null,
            attempts,
            lastError,
          });
        }
        throw error;
      }
    },
    {
      connection: options.connection,
      concurrency: 5,
    },
  );
}

/** Exponential backoff delay in ms: 2s * 2^(attempt-1) */
export function webhookBackoffDelay(attempt: number): number {
  return 2000 * 2 ** Math.max(0, attempt - 1);
}
