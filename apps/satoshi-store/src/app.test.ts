import { describe, expect, it } from 'vitest';
import type { PaymentResponse } from '@satoshiflow/sdk-js';
import { signWebhookPayload } from '@satoshiflow/sdk-js';
import { buildStoreApp } from './app.js';
import { loadStoreConfig } from './config.js';
import { StoreRepository } from './repository.js';
import { SATOSHI_STORE_APP } from './index.js';

function mockPayment(id: string): PaymentResponse {
  return {
    id,
    status: 'PAYMENT_READY',
    rail: 'AUTO',
    fee_mode: 'CUSTOMER_PAYS',
    lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
    fee_details: {
      fee_sats: '50',
      merchant_sats: '1000',
      total_sats: '1050',
      fee_bps: 50,
      fee_mode: 'CUSTOMER_PAYS',
      quote_id: null,
      quote_expires_at: null,
      plan_kind: 'MERCHANT_PAID_PERIODIC',
      fee_below_dust: false,
      dust_threshold_sats: null,
    },
    payment_methods: { onchain: null, lightning: null },
    checkout_url: `http://localhost:5173/pay/${id}`,
    expires_at: new Date(Date.now() + 600_000).toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

describe('Satoshi Store API', () => {
  const secret = 'whsec_api_tests';

  async function boot(fetchImpl?: typeof fetch) {
    let createCalls = 0;
    const defaultFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/v1/payments') && init?.method === 'POST') {
        createCalls += 1;
        const body = JSON.parse(String(init.body ?? '{}')) as {
          amountSats?: string;
          externalOrderId?: string;
          metadata?: Record<string, unknown>;
        };
        expect(body.amountSats).toBeTruthy();
        expect(body.externalOrderId).toMatch(/^ord_/);
        expect(body.metadata?.['returnUrl']).toBeTruthy();
        const headers = new Headers(init.headers);
        expect(headers.get('Idempotency-Key')).toMatch(/^satoshi-store-ord_/);
        expect(headers.get('Authorization')).toMatch(/^Bearer /);
        return new Response(JSON.stringify(mockPayment(`pay_${createCalls}`)), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    };

    const config = loadStoreConfig({
      PORT: '4010',
      SATOSHIFLOW_API_URL: 'http://satoshiflow.test',
      SATOSHIFLOW_API_KEY: 'sf_test_x',
      SATOSHIFLOW_WEBHOOK_SECRET: secret,
      SATOSHIFLOW_CHECKOUT_BASE_URL: 'http://localhost:5173',
      SATOSHI_STORE_PUBLIC_URL: 'http://localhost:4010',
    });

    const app = await buildStoreApp({
      config,
      repository: new StoreRepository(),
      fetchImpl: fetchImpl ?? defaultFetch,
      serveStatic: false,
    });
    return { app, createCalls: () => createCalls };
  }

  it('exports app marker', () => {
    expect(SATOSHI_STORE_APP).toBe('@satoshiflow/satoshi-store');
  });

  it('GET /api/books returns catalogue', async () => {
    const { app } = await boot();
    const res = await app.inject({ method: 'GET', url: '/api/books' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: unknown[] };
    expect(body.data.length).toBeGreaterThan(5);
    await app.close();
  });

  it('POST /api/orders creates PENDING_PAYMENT order via mocked sdk-js HTTP', async () => {
    const { app } = await boot();
    const res = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: {
        items: [
          { sku: 'btc-whitepaper', quantity: 1 },
          { sku: 'ln-bolt-guide', quantity: 2 },
        ],
        customerEmail: 'reader@example.com',
      },
    });
    expect(res.statusCode).toBe(200);
    const order = (res.json() as { data: {
      status: string;
      paymentIntentId: string;
      checkoutUrl: string;
      totalSats: number;
    } }).data;
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.paymentIntentId).toMatch(/^pay_/);
    expect(order.checkoutUrl).toContain('/pay/');
    expect(order.totalSats).toBe(1_000 + 8_000 * 2);

    const get = await app.inject({ method: 'GET', url: `/api/orders/${(res.json() as { data: { id: string } }).data.id}` });
    expect(get.statusCode).toBe(200);
    await app.close();
  });

  it('locks download until webhook-verified PAID', async () => {
    const { app } = await boot();
    const created = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [{ sku: 'btc-whitepaper', quantity: 1 }] },
    });
    const order = (created.json() as { data: { id: string; paymentIntentId: string } }).data;

    const locked = await app.inject({ method: 'GET', url: `/api/orders/${order.id}/download` });
    expect(locked.statusCode).toBe(403);

    const raw = JSON.stringify({
      id: 'evt_api_paid',
      type: 'payment.paid',
      created_at: new Date().toISOString(),
      data: { payment_id: order.paymentIntentId, status: 'PAID' },
    });
    const now = Math.floor(Date.now() / 1000);
    const hook = await app.inject({
      method: 'POST',
      url: '/api/webhooks/satoshiflow',
      headers: {
        'content-type': 'application/json',
        'x-satoshiflow-signature': signWebhookPayload(secret, raw, now),
      },
      payload: raw,
    });
    expect(hook.statusCode).toBe(200);

    const unlocked = await app.inject({ method: 'GET', url: `/api/orders/${order.id}/download` });
    expect(unlocked.statusCode).toBe(200);
    await app.close();
  });

  it('never treats query-string paid as fulfillment (no confirm route)', async () => {
    const { app } = await boot();
    const created = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [{ sku: 'btc-whitepaper', quantity: 1 }] },
    });
    const id = (created.json() as { data: { id: string } }).data.id;

    const fake = await app.inject({
      method: 'POST',
      url: `/api/orders/${id}/confirm?status=PAID`,
    });
    expect(fake.statusCode).toBe(404);

    const order = await app.inject({ method: 'GET', url: `/api/orders/${id}` });
    expect((order.json() as { data: { status: string } }).data.status).toBe('PENDING_PAYMENT');
    await app.close();
  });
});
