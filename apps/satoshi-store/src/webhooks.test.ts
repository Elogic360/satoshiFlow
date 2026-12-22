import { describe, expect, it } from 'vitest';
import {
  SatoshiFlowClient,
  signWebhookPayload,
  type PaymentResponse,
} from '@satoshiflow/sdk-js';
import { buildStoreApp } from './app.js';
import { loadStoreConfig } from './config.js';
import { StoreRepository } from './repository.js';
import { StoreHttpError } from './orders.js';

function mockPaymentResponse(id: string): PaymentResponse {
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

function createFetchMock(): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (url.includes('/v1/payments') && init?.method === 'POST') {
      const payment = mockPaymentResponse('pay_test_webhook_1');
      return new Response(JSON.stringify(payment), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 });
  };
}

function envelope(overrides?: Partial<{ id: string; type: string; payment_id: string }>): string {
  return JSON.stringify({
    id: overrides?.id ?? 'evt_paid_1',
    type: overrides?.type ?? 'payment.paid',
    created_at: new Date().toISOString(),
    data: {
      payment_id: overrides?.payment_id ?? 'pay_test_webhook_1',
      status: 'PAID',
      merchant_settlement: {},
      fee_settlement: {},
    },
  });
}

describe('webhook HMAC verification & order updates', () => {
  const secret = 'whsec_test_store_secret';
  const now = Math.floor(Date.now() / 1000);

  async function boot() {
    const config = loadStoreConfig({
      PORT: '4010',
      SATOSHIFLOW_API_URL: 'http://satoshiflow.test',
      SATOSHIFLOW_API_KEY: 'sf_test_store',
      SATOSHIFLOW_WEBHOOK_SECRET: secret,
      SATOSHIFLOW_CHECKOUT_BASE_URL: 'http://localhost:5173',
      SATOSHI_STORE_PUBLIC_URL: 'http://localhost:4010',
    });
    const repository = new StoreRepository();
    const app = await buildStoreApp({
      config,
      repository,
      fetchImpl: createFetchMock(),
      serveStatic: false,
    });
    return { app, repository, services: app.storeServices };
  }

  it('rejects missing signature with 401', async () => {
    const { services } = await boot();
    expect(() => services.webhooks.processRawBody(envelope(), undefined)).toThrow(StoreHttpError);
    try {
      services.webhooks.processRawBody(envelope(), undefined);
    } catch (error) {
      expect(error).toBeInstanceOf(StoreHttpError);
      expect((error as StoreHttpError).statusCode).toBe(401);
    }
  });

  it('rejects tampered body and wrong secret with 400', async () => {
    const { services } = await boot();
    const raw = envelope();
    const header = signWebhookPayload(secret, raw, now);

    expect(() =>
      services.webhooks.processRawBody(raw.replace('PAID', 'HACKED'), header, { nowSeconds: now }),
    ).toThrow(/Signature|mismatch|JSON|envelope/i);

    expect(() =>
      services.webhooks.processRawBody(raw, signWebhookPayload('wrong_secret', raw, now), {
        nowSeconds: now,
      }),
    ).toThrow(StoreHttpError);
  });

  it('rejects stale timestamps outside replay window', async () => {
    const { services } = await boot();
    const raw = envelope();
    const stale = now - 10_000;
    const header = signWebhookPayload(secret, raw, stale);
    expect(() =>
      services.webhooks.processRawBody(raw, header, { nowSeconds: now }),
    ).toThrow(/replay|timestamp/i);
  });

  it('accepts valid signature and marks order PAID; unlocks download', async () => {
    const { app, services } = await boot();
    const create = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [{ sku: 'btc-whitepaper', quantity: 1 }] },
    });
    expect(create.statusCode).toBe(200);
    const orderId = (create.json() as { data: { id: string } }).data.id;

    const raw = envelope();
    const header = signWebhookPayload(secret, raw, now);
    const result = services.webhooks.processRawBody(raw, header, { nowSeconds: now });
    expect(result.duplicate).toBe(false);
    expect(result.status).toBe('PAID');
    expect(result.orderId).toBe(orderId);

    const order = services.orders.get(orderId);
    expect(order?.status).toBe('PAID');
    expect(order?.receiptCode).toBeTruthy();

    const download = await app.inject({ method: 'GET', url: `/api/orders/${orderId}/download` });
    expect(download.statusCode).toBe(200);
    expect((download.json() as { data: { receiptCode: string } }).data.receiptCode).toBeTruthy();

    await app.close();
  });

  it('deduplicates by eventId (idempotent)', async () => {
    const { app, services } = await boot();
    await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [{ sku: 'btc-whitepaper', quantity: 1 }] },
    });

    const raw = envelope({ id: 'evt_dup' });
    const header = signWebhookPayload(secret, raw, now);
    const first = services.webhooks.processRawBody(raw, header, { nowSeconds: now });
    const second = services.webhooks.processRawBody(raw, header, { nowSeconds: now });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.ok).toBe(true);

    const audit = services.repository.listWebhookAudit();
    expect(audit.some((e) => e.duplicate)).toBe(true);
    await app.close();
  });

  it('transitions PAYMENT_DETECTED before PAID via verified events', async () => {
    const { app, services } = await boot();
    await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [{ sku: 'ln-bolt-guide', quantity: 1 }] },
    });

    const detected = envelope({
      id: 'evt_detected',
      type: 'payment.payment_detected',
    });
    services.webhooks.processRawBody(detected, signWebhookPayload(secret, detected, now), {
      nowSeconds: now,
    });
    const afterDetected = services.repository.findOrderByPaymentIntentId('pay_test_webhook_1');
    expect(afterDetected?.status).toBe('PAYMENT_DETECTED');

    const locked = await app.inject({
      method: 'GET',
      url: `/api/orders/${afterDetected!.id}/download`,
    });
    expect(locked.statusCode).toBe(403);

    const paid = envelope({ id: 'evt_paid_2', type: 'payment.paid' });
    services.webhooks.processRawBody(paid, signWebhookPayload(secret, paid, now), {
      nowSeconds: now,
    });
    expect(services.orders.get(afterDetected!.id)?.status).toBe('PAID');
    await app.close();
  });

  it('constructEvent is the verification path used by the store', () => {
    const raw = envelope();
    const header = signWebhookPayload(secret, raw, now);
    const event = SatoshiFlowClient.constructEvent(raw, header, secret, { nowSeconds: now });
    expect(event.type).toBe('payment.paid');
  });
});
