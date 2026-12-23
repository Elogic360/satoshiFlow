import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../store/memory-store.js';
import { OutboxWriter } from './outbox-writer.js';

describe('OutboxWriter + webhook replay', () => {
  it('enqueues outbox + deliveries idempotently', async () => {
    const store = new MemoryStore();
    const { merchant } = await store.createMerchant({
      name: 'Outbox Merch',
      slug: `obx-${Date.now()}`,
      email: `obx-${Date.now()}@example.com`,
      passwordHash: 'x',
      role: 'OWNER',
    });
    await store.createWebhookEndpoint({
      merchantId: merchant.id,
      url: 'https://hooks.example/sf',
      secret: 'whsec_test',
      eventTypes: ['payment.paid'],
      isActive: true,
    });

    const writer = new OutboxWriter(store, null);
    const first = await writer.enqueueWebhookEvent({
      merchantId: merchant.id,
      paymentId: 'pay_1',
      eventType: 'payment.paid',
      evidenceId: 'ev1',
      payload: {
        id: 'evt_1',
        type: 'payment.paid',
        created_at: new Date().toISOString(),
        data: { payment_id: 'pay_1', status: 'PAID' },
      },
    });
    expect(first.outbox.status).toBe('PENDING');
    expect(first.deliveries).toHaveLength(1);

    const dup = await writer.enqueueWebhookEvent({
      merchantId: merchant.id,
      paymentId: 'pay_1',
      eventType: 'payment.paid',
      evidenceId: 'ev1',
      payload: {
        id: 'evt_1',
        type: 'payment.paid',
        created_at: new Date().toISOString(),
        data: { payment_id: 'pay_1', status: 'PAID' },
      },
    });
    expect(dup.deliveries).toHaveLength(0);
    expect(dup.outbox.id).toBe(first.outbox.id);
  });

  it('replays a delivery back to PENDING', async () => {
    const store = new MemoryStore();
    const { merchant } = await store.createMerchant({
      name: 'Replay Merch',
      slug: `rpl-${Date.now()}`,
      email: `rpl-${Date.now()}@example.com`,
      passwordHash: 'x',
      role: 'OWNER',
    });
    const endpoint = await store.createWebhookEndpoint({
      merchantId: merchant.id,
      url: 'https://hooks.example/sf',
      secret: 'whsec_test',
      eventTypes: ['payment.paid'],
      isActive: true,
    });
    const delivery = await store.createWebhookDelivery({
      webhookEndpointId: endpoint.id,
      eventType: 'payment.paid',
      eventId: 'evt_x',
      payload: { id: 'evt_x', type: 'payment.paid' },
      status: 'DEAD_LETTER',
      statusCode: 500,
      attempts: 8,
      nextAttemptAt: null,
      lastError: 'boom',
      evidenceId: 'ev_x',
    });

    const writer = new OutboxWriter(store, null);
    const replayed = await writer.replayDelivery(merchant.id, delivery.id);
    expect(replayed.status).toBe('PENDING');
    expect(replayed.lastError).toBeNull();
  });
});
