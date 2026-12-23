import { createPrefixedId } from '@satoshiflow/shared';
import type { OutboxEventStatus } from '@satoshiflow/contracts';
import type {
  EnqueueOutboxInput,
  EnqueueOutboxResult,
  OutboxEventRecord,
} from './types.js';

/**
 * In-memory transactional outbox for unit/integration tests.
 * Production uses Prisma OutboxEvent inside the same DB transaction as
 * payment status + ledger writes.
 */
export class MemoryOutbox {
  private readonly events = new Map<string, OutboxEventRecord>();
  private readonly byIdempotency = new Map<string, string>();

  enqueue(input: EnqueueOutboxInput): EnqueueOutboxResult {
    const existingId = this.byIdempotency.get(input.idempotencyKey);
    if (existingId !== undefined) {
      const existing = this.events.get(existingId);
      if (existing === undefined) {
        throw new Error('Outbox idempotency map points at missing event');
      }
      return { status: 'duplicate', event: existing };
    }

    const now = new Date();
    const event: OutboxEventRecord = {
      id: createPrefixedId('obx'),
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      payload: input.payload,
      status: 'PENDING',
      attempts: 0,
      availableAt: input.availableAt ?? now,
      publishedAt: null,
      lastError: null,
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };
    this.events.set(event.id, event);
    this.byIdempotency.set(event.idempotencyKey, event.id);
    return { status: 'enqueued', event };
  }

  claimPending(limit = 50, now: Date = new Date()): OutboxEventRecord[] {
    return [...this.events.values()]
      .filter(
        (e) =>
          (e.status === 'PENDING' || e.status === 'FAILED') &&
          e.availableAt.getTime() <= now.getTime(),
      )
      .sort((a, b) => a.availableAt.getTime() - b.availableAt.getTime())
      .slice(0, limit);
  }

  markProcessing(id: string): OutboxEventRecord | null {
    return this.patch(id, { status: 'PROCESSING' });
  }

  markPublished(id: string): OutboxEventRecord | null {
    return this.patch(id, {
      status: 'PUBLISHED',
      publishedAt: new Date(),
      lastError: null,
    });
  }

  markFailed(
    id: string,
    error: string,
    options: { deadLetter?: boolean; nextAvailableAt?: Date; attempts?: number } = {},
  ): OutboxEventRecord | null {
    const existing = this.events.get(id);
    if (!existing) return null;
    const attempts = options.attempts ?? existing.attempts + 1;
    const status: OutboxEventStatus = options.deadLetter ? 'DEAD_LETTER' : 'FAILED';
    return this.patch(id, {
      status,
      attempts,
      lastError: error,
      availableAt: options.nextAvailableAt ?? new Date(Date.now() + outboxBackoffMs(attempts)),
    });
  }

  get(id: string): OutboxEventRecord | null {
    return this.events.get(id) ?? null;
  }

  list(): OutboxEventRecord[] {
    return [...this.events.values()];
  }

  private patch(
    id: string,
    patch: Partial<Omit<OutboxEventRecord, 'id' | 'createdAt' | 'idempotencyKey'>>,
  ): OutboxEventRecord | null {
    const existing = this.events.get(id);
    if (!existing) return null;
    const updated: OutboxEventRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.events.set(id, updated);
    return updated;
  }
}

/** Exponential backoff: 2s * 2^(attempt-1), capped at 1h. */
export function outboxBackoffMs(attempt: number): number {
  const base = 2000 * 2 ** Math.max(0, attempt - 1);
  return Math.min(base, 60 * 60 * 1000);
}
