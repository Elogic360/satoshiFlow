import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { WEBHOOK_EVENT_TYPES, type WebhookEventType } from '@satoshiflow/contracts';
import { SatoshiFlowWebhookSignatureError } from './errors.js';
import type { WebhookEnvelope } from './types.js';

export const DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS = 300;

export interface VerifyWebhookSignatureOptions {
  nowSeconds?: number;
  replayWindowSeconds?: number;
}

export interface ConstructEventOptions extends VerifyWebhookSignatureOptions {
  /** Optional expected delivery id check against X-SatoshiFlow-Delivery-Id. */
  deliveryId?: string;
}

/**
 * Verify X-SatoshiFlow-Signature: t=<unix>,v1=<hex>
 * HMAC_SHA256(secret, `${t}.${rawBody}`) within replay window (default 300s).
 * Uses timing-safe comparison.
 */
export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  signatureHeader: string,
  options?: VerifyWebhookSignatureOptions,
): boolean {
  const result = verifyWebhookSignatureDetailed(secret, rawBody, signatureHeader, options);
  return result.ok;
}

export function verifyWebhookSignatureDetailed(
  secret: string,
  rawBody: string,
  signatureHeader: string,
  options?: VerifyWebhookSignatureOptions,
): { ok: true; timestamp: number } | { ok: false; reason: string } {
  const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const window = options?.replayWindowSeconds ?? DEFAULT_WEBHOOK_REPLAY_WINDOW_SECONDS;
  const match = /^t=(\d+),v1=([0-9a-fA-F]+)$/.exec(signatureHeader.trim());
  if (!match) {
    return { ok: false, reason: 'Malformed signature header' };
  }
  const timestamp = Number(match[1]);
  const provided = match[2]!;
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > window) {
    return { ok: false, reason: 'Signature timestamp outside replay window' };
  }
  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  const a = Buffer.from(provided.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: 'Signature mismatch' };
  }
  return { ok: true, timestamp };
}

/**
 * Verify signature + parse typed webhook event envelope.
 * Throws SatoshiFlowWebhookSignatureError on failure.
 */
export function constructEvent(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  options?: ConstructEventOptions,
): WebhookEnvelope {
  const verified = verifyWebhookSignatureDetailed(secret, rawBody, signatureHeader, options);
  if (!verified.ok) {
    throw new SatoshiFlowWebhookSignatureError(verified.reason, {
      reason: verified.reason,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch (cause) {
    throw new SatoshiFlowWebhookSignatureError('Webhook body is not valid JSON', {
      cause: String(cause),
    });
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new SatoshiFlowWebhookSignatureError('Webhook body must be a JSON object');
  }

  const record = parsed as Record<string, unknown>;
  const id = record['id'];
  const type = record['type'];
  const createdAt = record['created_at'];
  const data = record['data'];

  if (typeof id !== 'string' || !id) {
    throw new SatoshiFlowWebhookSignatureError('Webhook envelope missing id');
  }
  if (typeof type !== 'string' || !isWebhookEventType(type)) {
    throw new SatoshiFlowWebhookSignatureError('Webhook envelope has unknown or missing type', {
      type: type ?? null,
    });
  }
  if (typeof createdAt !== 'string' || !createdAt) {
    throw new SatoshiFlowWebhookSignatureError('Webhook envelope missing created_at');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new SatoshiFlowWebhookSignatureError('Webhook envelope missing data object');
  }

  return {
    id,
    type,
    created_at: createdAt,
    data: data as Record<string, unknown>,
  };
}

function isWebhookEventType(value: string): value is WebhookEventType {
  return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);
}

/** Generate a URL-safe Idempotency-Key (UUID). */
export function generateIdempotencyKey(): string {
  return randomUUID();
}

/** Test helper: sign a payload the same way SatoshiFlow workers do. */
export function signWebhookPayload(
  secret: string,
  rawBody: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const digest = createHmac('sha256', secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest('hex');
  return `t=${timestampSeconds},v1=${digest}`;
}
