import { describe, expect, it, vi } from 'vitest';
import {
  deliverWebhookJob,
  webhookBackoffDelay,
  type WebhookDeliveryJobData,
} from './webhook-worker.js';
import { signWebhookPayload, verifyWebhookSignature } from './webhook-signing.js';
import type { Job } from 'bullmq';

describe('webhook worker', () => {
  it('signs with X-SatoshiFlow-Signature and verifies replay window', () => {
    const secret = 'whsec_abc';
    const rawBody = JSON.stringify({ id: 'evt_1', type: 'payment.paid' });
    const now = 1_700_000_100;
    const header = signWebhookPayload(secret, rawBody, now);
    expect(header).toMatch(/^t=\d+,v1=[0-9a-f]+$/);
    expect(
      verifyWebhookSignature(secret, rawBody, header, {
        nowSeconds: now + 10,
        replayWindowSeconds: 300,
      }),
    ).toEqual({ ok: true, timestamp: now });
    expect(
      verifyWebhookSignature(secret, rawBody, header, {
        nowSeconds: now + 400,
        replayWindowSeconds: 300,
      }).ok,
    ).toBe(false);
  });

  it('delivers webhook with contract headers', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['X-SatoshiFlow-Event']).toBe('payment.paid');
      expect(headers['X-SatoshiFlow-Delivery-Id']).toBe('dlv_1');
      expect(headers['X-SatoshiFlow-Signature']).toMatch(/^t=\d+,v1=/);
      expect(headers['Content-Type']).toBe('application/json');
      expect(headers['x-request-id']).toBe('req_webhook_test');
      expect(headers['x-correlation-id']).toBe('req_webhook_test');
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch;

    const job = {
      data: {
        deliveryId: 'dlv_1',
        endpointId: 'wh_1',
        url: 'https://merchant.example/hook',
        secret: 'whsec_test',
        eventType: 'payment.paid',
        rawBody: '{"id":"evt_1"}',
        attempt: 1,
        correlationId: 'req_webhook_test',
      } satisfies WebhookDeliveryJobData,
      attemptsMade: 0,
    } as Job<WebhookDeliveryJobData>;

    const result = await deliverWebhookJob(job, fetchImpl);
    expect(result.statusCode).toBe(200);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('uses exponential backoff schedule', () => {
    expect(webhookBackoffDelay(1)).toBe(2000);
    expect(webhookBackoffDelay(2)).toBe(4000);
    expect(webhookBackoffDelay(3)).toBe(8000);
  });
});
