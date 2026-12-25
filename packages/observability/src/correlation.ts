import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

/** Canonical HTTP header for request / correlation IDs. */
export const REQUEST_ID_HEADER = 'x-request-id';

/** Propagated on BullMQ jobs and webhook deliveries. */
export const CORRELATION_ID_HEADER = 'x-correlation-id';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

const correlationStorage = new AsyncLocalStorage<string>();

export function generateRequestId(prefix = 'req'): string {
  return `${prefix}_${randomBytes(12).toString('hex')}`;
}

/**
 * Prefer an inbound client request id when it is well-formed; otherwise mint one.
 * Never accepts values that look like secrets or unbounded blobs.
 */
export function resolveRequestId(
  incoming: string | string[] | undefined,
  fallback?: string | string[] | undefined,
): string {
  const candidates = [incoming, fallback];
  for (const candidate of candidates) {
    const raw = Array.isArray(candidate) ? candidate[0] : candidate;
    if (typeof raw === 'string' && REQUEST_ID_PATTERN.test(raw.trim())) {
      return raw.trim();
    }
  }
  return generateRequestId();
}

export function correlationFields(requestId: string): {
  request_id: string;
  correlation_id: string;
} {
  return { request_id: requestId, correlation_id: requestId };
}

export function runWithCorrelationId<T>(requestId: string, fn: () => T): T {
  return correlationStorage.run(requestId, fn);
}

/** Bind the current async continuation (Fastify hooks) to a correlation id. */
export function bindCorrelationId(requestId: string): void {
  correlationStorage.enterWith(requestId);
}

export function getCorrelationId(): string | undefined {
  return correlationStorage.getStore();
}
