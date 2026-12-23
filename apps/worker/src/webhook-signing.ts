import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CORRELATION_ID_HEADER,
  REQUEST_ID_HEADER,
  generateRequestId,
} from '@satoshiflow/observability';

/**
 * HMAC-SHA256 webhook signature helpers (INTEGRATION_CONTRACTS.md §4).
 * Shared with API; worker verifies before audit updates when replaying.
 */
export function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const base = `${timestampSeconds}.${rawBody}`;
  const digest = createHmac('sha256', secret).update(base).digest('hex');
  return `t=${timestampSeconds},v1=${digest}`;
}

export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  header: string,
  options?: { nowSeconds?: number; replayWindowSeconds?: number },
): { ok: true; timestamp: number } | { ok: false; reason: string } {
  const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const window = options?.replayWindowSeconds ?? 300;
  const match = /^t=(\d+),v1=([0-9a-fA-F]+)$/.exec(header.trim());
  if (!match) {
    return { ok: false, reason: 'Malformed signature header' };
  }
  const timestamp = Number(match[1]);
  const provided = match[2]!;
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > window) {
    return { ok: false, reason: 'Signature timestamp outside replay window' };
  }
  const expectedHeader = signWebhookPayload(secret, rawBody, timestamp);
  const expected = /^t=\d+,v1=([0-9a-fA-F]+)$/.exec(expectedHeader)?.[1] ?? '';
  const a = Buffer.from(provided.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: 'Signature mismatch' };
  }
  return { ok: true, timestamp };
}

export function buildDeliveryHeaders(
  secret: string,
  rawBody: string,
  eventType: string,
  deliveryId: string,
  correlationId?: string,
): Record<string, string> {
  const requestId = correlationId ?? generateRequestId('wh');
  return {
    'Content-Type': 'application/json',
    'X-SatoshiFlow-Signature': signWebhookPayload(secret, rawBody),
    'X-SatoshiFlow-Event': eventType,
    'X-SatoshiFlow-Delivery-Id': deliveryId,
    [REQUEST_ID_HEADER]: requestId,
    [CORRELATION_ID_HEADER]: requestId,
  };
}
