import { describe, expect, it } from 'vitest';
import { MemoryOutbox, outboxBackoffMs } from './memory-outbox.js';

describe('MemoryOutbox', () => {
  it('enqueues idempotently and claims pending events', () => {
    const outbox = new MemoryOutbox();
    const first = outbox.enqueue({
      aggregateType: 'payment',
      aggregateId: 'pay_1',
      eventType: 'payment.paid',
      payload: { payment_id: 'pay_1' },
      idempotencyKey: 'pay_1:payment.paid:ev1',
    });
    expect(first.status).toBe('enqueued');

    const dup = outbox.enqueue({
      aggregateType: 'payment',
      aggregateId: 'pay_1',
      eventType: 'payment.paid',
      payload: { payment_id: 'pay_1' },
      idempotencyKey: 'pay_1:payment.paid:ev1',
    });
    expect(dup.status).toBe('duplicate');
    if (first.status !== 'enqueued' || dup.status !== 'duplicate') {
      throw new Error('unexpected enqueue status');
    }
    expect(dup.event.id).toBe(first.event.id);

    const pending = outbox.claimPending();
    expect(pending).toHaveLength(1);
    outbox.markProcessing(first.event.id);
    outbox.markPublished(first.event.id);
    expect(outbox.get(first.event.id)?.status).toBe('PUBLISHED');
  });

  it('applies exponential backoff on failure and dead-letters', () => {
    expect(outboxBackoffMs(1)).toBe(2000);
    expect(outboxBackoffMs(3)).toBe(8000);

    const outbox = new MemoryOutbox();
    const { event } = outbox.enqueue({
      aggregateType: 'payment',
      aggregateId: 'pay_2',
      eventType: 'payment.expired',
      payload: {},
      idempotencyKey: 'pay_2:expired',
    });
    if (!('id' in event)) throw new Error('missing event');
    outbox.markFailed(event.id, 'boom', { attempts: 8, deadLetter: true });
    expect(outbox.get(event.id)?.status).toBe('DEAD_LETTER');
  });
});
