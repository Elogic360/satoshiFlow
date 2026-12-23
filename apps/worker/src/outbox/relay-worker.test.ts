import { describe, expect, it, vi } from 'vitest';
import { processOutboxRelayJob, type OutboxRelayStore } from './relay-worker.js';

describe('processOutboxRelayJob', () => {
  it('publishes pending outbox events onto webhook queue', async () => {
    const events = [
      {
        id: 'obx_1',
        aggregateType: 'payment',
        aggregateId: 'pay_1',
        eventType: 'payment.paid',
        payload: {
          merchant_id: 'mer_1',
          id: 'evt_1',
          type: 'payment.paid',
          data: { payment_id: 'pay_1', status: 'PAID' },
        },
        status: 'PENDING',
        attempts: 0,
        availableAt: new Date(0),
        idempotencyKey: 'pay_1:payment.paid:ev1',
      },
    ];

    const store: OutboxRelayStore = {
      claimPendingOutboxEvents: vi.fn(async () => events),
      getOutboxEvent: vi.fn(async () => null),
      updateOutboxEvent: vi.fn(async (id, patch) => ({ ...events[0]!, ...patch, id })),
      listWebhookEndpoints: vi.fn(async () => [
        {
          id: 'wh_1',
          merchantId: 'mer_1',
          url: 'https://hooks.example/sf',
          secret: 'sec',
          eventTypes: ['payment.paid'],
          isActive: true,
        },
      ]),
      createWebhookDelivery: vi.fn(async () => ({
        id: 'dlv_1',
        webhookEndpointId: 'wh_1',
        eventType: 'payment.paid',
        payload: events[0]!.payload,
        evidenceId: 'ev1',
      })),
    };

    const added: unknown[] = [];
    const webhookQueue = {
      add: vi.fn(async (...args: unknown[]) => {
        added.push(args);
        return {};
      }),
    };

    const result = await processOutboxRelayJob(
      { data: {} },
      { store, webhookQueue: webhookQueue as never, maxAttempts: 8 },
    );
    expect(result.published).toBe(1);
    expect(webhookQueue.add).toHaveBeenCalled();
    expect(store.updateOutboxEvent).toHaveBeenCalledWith(
      'obx_1',
      expect.objectContaining({ status: 'PUBLISHED' }),
    );
  });

  it('dead-letters after max attempts', async () => {
    const event = {
      id: 'obx_fail',
      aggregateType: 'payment',
      aggregateId: 'pay_x',
      eventType: 'payment.paid',
      payload: { merchant_id: 'mer_1' },
      status: 'PENDING',
      attempts: 7,
      availableAt: new Date(0),
      idempotencyKey: 'x',
    };
    const store: OutboxRelayStore = {
      claimPendingOutboxEvents: vi.fn(async () => [event]),
      getOutboxEvent: vi.fn(async () => null),
      updateOutboxEvent: vi.fn(async (id, patch) => ({ ...event, ...patch, id })),
      listWebhookEndpoints: vi.fn(async () => {
        throw new Error('redis down');
      }),
    };
    const webhookQueue = { add: vi.fn() };
    const result = await processOutboxRelayJob(
      { data: {} },
      { store, webhookQueue: webhookQueue as never, maxAttempts: 8 },
    );
    expect(result.deadLetter).toBe(1);
    expect(store.updateOutboxEvent).toHaveBeenCalledWith(
      'obx_fail',
      expect.objectContaining({ status: 'DEAD_LETTER' }),
    );
  });
});
