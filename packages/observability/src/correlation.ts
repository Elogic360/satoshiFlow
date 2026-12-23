import { randomBytes } from 'node:crypto';

/** Canonical HTTP header for request / correlation IDs. */
export const REQUEST_ID_HEADER = 'x-request-id';

/** Propagated on BullMQ jobs and webhook deliveries. */
export const CORRELATION_ID_HEADER = 'x-correlation-id';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export function generateRequestId(prefix = 'req'): string {
  return `${prefix}_${randomBytes(12).toString('hex')}`;
}

/**
 * Prefer an inbound client request id when it is well-formed; otherwise mint one.
 * Never accepts values that look like secrets or unbounded blobs.
 */
export function resolveRequestId(incoming: string | string[] | undefined): string {
  const raw = Array.isArray(incoming) ? incoming[0] : incoming;
  if (typeof raw === 'string' && REQUEST_ID_PATTERN.test(raw.trim())) {
    return raw.trim();
  }
  return generateRequestId();
}

export function correlationFields(requestId: string): {
  request_id: string;
  correlation_id: string;
} {
  return { request_id: requestId, correlation_id: requestId };
}
