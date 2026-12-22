import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { SatoshiFlowApiError, SatoshiFlowClient } from './index.js';

describe('@satoshiflow/sdk-js', () => {
  it('constructs a public API client', () => {
    const client = new SatoshiFlowClient({
      baseUrl: 'http://localhost:3000',
      apiKey: 'sf_test_example',
    });
    expect(client).toBeInstanceOf(SatoshiFlowClient);
  });

  it('createPayment / getPayment / listPayments / cancelPayment call public REST only', async () => {
    const calls: Array<{ url: string; method: string; headers: HeadersInit | undefined }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers });
      if (url.endsWith('/v1/payments') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'pay_1',
            status: 'PAYMENT_READY',
            rail: 'AUTO',
            fee_mode: 'CUSTOMER_PAYS',
            lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
            fee_details: {},
            payment_methods: {},
            checkout_url: null,
            expires_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201 },
        );
      }
      if (url.includes('/v1/payments/pay_1') && !url.includes('cancel')) {
        return new Response(
          JSON.stringify({
            id: 'pay_1',
            status: 'PAYMENT_READY',
            rail: 'AUTO',
            fee_mode: 'CUSTOMER_PAYS',
            lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
            fee_details: {},
            payment_methods: {},
            checkout_url: null,
            expires_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/payments?') || (url.endsWith('/v1/payments') && init?.method !== 'POST')) {
        return new Response(JSON.stringify({ data: [], next_cursor: null }), { status: 200 });
      }
      if (url.endsWith('/cancel')) {
        return new Response(
          JSON.stringify({ id: 'pay_1', status: 'FAILED', previous_status: 'PAYMENT_READY' }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
    });

    const created = await client.createPayment({
      amountSats: '10000',
      idempotencyKey: 'sdk-1',
    });
    expect(created.id).toBe('pay_1');

    expect(await client.getPayment('pay_1')).toMatchObject({ id: 'pay_1' });
    expect(await client.listPayments({ limit: 10 })).toEqual({ data: [], next_cursor: null });
    expect(await client.cancelPayment('pay_1')).toMatchObject({ status: 'FAILED' });

    expect(calls.every((c) => c.url.startsWith('http://api.test/v1/'))).toBe(true);
    const createCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/payments'));
    expect(createCall?.headers).toMatchObject({
      Authorization: 'Bearer sf_test_abc',
      'Idempotency-Key': 'sdk-1',
    });
  });

  it('verifyWebhookSignature validates HMAC and replay window', () => {
    const secret = 'whsec_sdk';
    const rawBody = '{"type":"payment.paid"}';
    const t = 1_700_000_000;
    const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    const header = `t=${t},v1=${v1}`;
    expect(
      SatoshiFlowClient.verifyWebhookSignature(secret, rawBody, header, {
        nowSeconds: t,
        replayWindowSeconds: 300,
      }),
    ).toBe(true);
    expect(
      SatoshiFlowClient.verifyWebhookSignature(secret, rawBody, header, {
        nowSeconds: t + 999,
        replayWindowSeconds: 300,
      }),
    ).toBe(false);
  });

  it('throws SatoshiFlowApiError on non-2xx', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'nope' }), { status: 401 })) as unknown as typeof fetch;
    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_x',
      fetchImpl,
    });
    await expect(client.getPayment('pay_x')).rejects.toBeInstanceOf(SatoshiFlowApiError);
  });
});
