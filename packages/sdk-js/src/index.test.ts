import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  constructEvent,
  LIVE_BASE_URL,
  SANDBOX_BASE_URL,
  SatoshiFlowApiError,
  SatoshiFlowClient,
  SatoshiFlowConflictError,
  SatoshiFlowNotFoundError,
  SatoshiFlowPaymentRequiredError,
  SatoshiFlowRateLimitError,
  SatoshiFlowValidationError,
  SatoshiFlowWebhookSignatureError,
  signWebhookPayload,
} from './index.js';

const paymentFixture = {
  id: 'pay_1',
  status: 'PAYMENT_READY',
  rail: 'AUTO',
  fee_mode: 'CUSTOMER_PAYS',
  lightning_fee_strategy: 'MERCHANT_PAID_PERIODIC',
  fee_details: {
    fee_sats: '100',
    merchant_sats: '9900',
    total_sats: '10000',
    fee_bps: 100,
    fee_mode: 'CUSTOMER_PAYS',
    quote_id: null,
    quote_expires_at: null,
    plan_kind: 'DUAL_OUTPUT',
    fee_below_dust: false,
    dust_threshold_sats: null,
  },
  payment_methods: { onchain: null, lightning: null },
  checkout_url: null,
  expires_at: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

function mockFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init),
  ) as unknown as typeof fetch;
}

describe('@satoshiflow/sdk-js', () => {
  it('constructs sandbox client from sf_test_ key', () => {
    const client = new SatoshiFlowClient({ apiKey: 'sf_test_example' });
    expect(client.getBaseUrl()).toBe(SANDBOX_BASE_URL);
  });

  it('constructs live client from sf_live_ key', () => {
    const client = new SatoshiFlowClient({ apiKey: 'sf_live_example' });
    expect(client.getBaseUrl()).toBe(LIVE_BASE_URL);
  });

  it('rejects mismatched live key on sandbox environment', () => {
    expect(
      () =>
        new SatoshiFlowClient({
          apiKey: 'sf_live_example',
          environment: 'sandbox',
        }),
    ).toBeInstanceOf(Function);
    expect(
      () =>
        new SatoshiFlowClient({
          apiKey: 'sf_live_example',
          environment: 'sandbox',
        }),
    ).toThrow(SatoshiFlowValidationError);
  });

  it('rejects keys without sf_test_/sf_live_ prefix', () => {
    expect(
      () =>
        new SatoshiFlowClient({
          baseUrl: 'http://localhost:3000',
          apiKey: 'sk_bad',
          allowMismatchedKey: true,
        }),
    ).toThrow(/sf_test_/);
  });

  it('payments namespace methods call public REST only', async () => {
    const calls: Array<{ url: string; method: string; headers: HeadersInit | undefined }> = [];
    const fetchImpl = mockFetch(async (url, init) => {
      calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers });
      if (url.endsWith('/v1/payments') && init?.method === 'POST') {
        return new Response(JSON.stringify(paymentFixture), { status: 201 });
      }
      if (url.includes('/bitcoin/pay-to-many')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_1',
            plan_kind: 'DUAL_OUTPUT',
            merchant_address: 'bcrt1qmerchant',
            merchant_sats: '9900',
            fee_address: 'bcrt1qfee',
            fee_sats: '100',
            bip21_splits_outputs: false,
            uses_bip70: false,
            electrum_pay_to_many: {},
            sparrow_csv: 'a,b\n',
            bitcoin_core_outputs: {},
            instructions: ['use electrum'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/bitcoin/verify-psbt')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_1',
            ok: true,
            status: 'PAYMENT_DETECTED',
            message: 'broadcast',
            txid: 'abc',
            merchant_vout: 0,
            fee_vout: 1,
            merchant_sats: '9900',
            fee_sats: '100',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/lightning')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_1',
            status: 'PAYMENT_READY',
            mode: 'MERCHANT_PAID_PERIODIC',
            checkout_url: null,
            independent_invoices: 1,
            customer_wallet_payments: 1,
            fake_single_payment_split: false,
            merchant: {
              payment_request: 'lnbc1',
              payment_hash: 'hh',
              node_pubkey: 'pk',
              amount_sats: '9900',
              status: 'OPEN',
            },
            fee: {
              payment_request: null,
              payment_hash: null,
              node_pubkey: null,
              amount_sats: '100',
              status: 'OBLIGATION',
              obligation_id: 'fo_1',
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/payments/pay_1') && !url.includes('cancel')) {
        return new Response(JSON.stringify(paymentFixture), { status: 200 });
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
    });

    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
    });

    const created = await client.payments.create({
      amountSats: '10000',
      idempotencyKey: 'sdk-1',
    });
    expect(created.id).toBe('pay_1');
    expect(await client.payments.get('pay_1')).toMatchObject({ id: 'pay_1' });
    expect(await client.payments.list({ limit: 10 })).toEqual({ data: [], next_cursor: null });
    expect(await client.payments.cancel('pay_1')).toMatchObject({ status: 'FAILED' });
    expect(await client.payments.getBitcoinPayToMany('pay_1')).toMatchObject({
      bip21_splits_outputs: false,
    });
    expect(await client.payments.verifyBitcoinPsbt('pay_1', { psbt: 'cHNidP' })).toMatchObject({
      ok: true,
    });
    expect(await client.payments.getLightning('pay_1')).toMatchObject({
      fake_single_payment_split: false,
    });

    // Backward-compatible helpers
    expect(await client.getPayment('pay_1')).toMatchObject({ id: 'pay_1' });

    expect(calls.every((c) => c.url.startsWith('http://api.test/v1/'))).toBe(true);
    const createCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/payments'));
    expect(createCall?.headers).toMatchObject({
      Authorization: 'Bearer sf_test_abc',
      'Idempotency-Key': 'sdk-1',
    });
  });

  it('auto-generates Idempotency-Key when omitted', async () => {
    let seenKey: string | undefined;
    const fetchImpl = mockFetch(async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      seenKey = headers['Idempotency-Key'];
      return new Response(JSON.stringify(paymentFixture), { status: 201 });
    });
    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
    });
    await client.createPayment({ amountSats: '1' });
    expect(seenKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('checkout / webhooks / fee / ledger / reconciliation resources hit correct paths', async () => {
    const paths: string[] = [];
    const fetchImpl = mockFetch(async (url, init) => {
      const u = new URL(url);
      paths.push(`${init?.method ?? 'GET'} ${u.pathname}`);
      if (u.pathname === '/v1/checkout/tok') {
        return new Response(
          JSON.stringify({
            id: 'tok',
            status: 'PAYMENT_READY',
            rail: 'AUTO',
            orchestration: 'BOTH',
            expires_at: null,
            amounts: {
              merchant_sats: '1',
              fee_sats: '1',
              total_sats: '2',
              fiat_amount_minor: null,
              fiat_currency: 'USD',
              exchange_rate_minor_per_btc: null,
            },
            merchant_payment_status: 'PENDING',
            fee_payment_status: 'PENDING',
            selected_rail: null,
            bitcoin: null,
            lightning: null,
            fee_obligation_id: null,
          }),
          { status: 200 },
        );
      }
      if (u.pathname === '/v1/webhooks' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'wh_1',
            url: 'https://merchant.example/hooks',
            eventTypes: ['payment.paid'],
            isActive: true,
            secret: 'whsec_x',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }),
          { status: 201 },
        );
      }
      if (u.pathname === '/v1/webhooks' && init?.method === 'GET') {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      if (u.pathname.startsWith('/v1/webhooks/') && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (u.pathname.includes('/replay')) {
        return new Response(
          JSON.stringify({
            id: 'del_1',
            status: 'PENDING',
            event_type: 'payment.paid',
            attempts: 1,
            next_attempt_at: null,
          }),
          { status: 200 },
        );
      }
      if (u.pathname.includes('/settle-invoice')) {
        return new Response(
          JSON.stringify({
            fee_obligation_id: 'fo_1',
            amount_sats: '100',
            payment_request: 'lnbc1',
            payment_hash: 'hh',
            fee_node_pubkey: 'pk',
            status: 'INVOICED',
          }),
          { status: 201 },
        );
      }
      if (u.pathname === '/v1/ledger/entries') {
        return new Response(JSON.stringify({ data: [], next_cursor: null }), { status: 200 });
      }
      if (u.pathname === '/v1/reconciliation/runs' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'rr_1',
            merchant_id: 'm1',
            status: 'COMPLETED',
            started_at: new Date().toISOString(),
            finished_at: new Date().toISOString(),
            summary: {},
            discrepancies: [],
          }),
          { status: 201 },
        );
      }
      if (u.pathname === '/v1/reconciliation/by-api-key') {
        return new Response(
          JSON.stringify({
            businesses: [
              {
                apiKeyId: 'key_1',
                keyPrefix: 'sf_test_ab12',
                label: 'Storefront',
                businessName: 'North Shop',
                paymentCount: 1,
                settledMerchantMsat: '1000',
                feeObligationMsat: '0',
                settledFeeMsat: '10',
                discrepancyMsat: '0',
                status: 'CLEAN',
              },
            ],
            allBusinesses: {
              apiKeyId: null,
              keyPrefix: null,
              label: 'All Businesses',
              businessName: 'All Businesses',
              paymentCount: 1,
              settledMerchantMsat: '1000',
              feeObligationMsat: '0',
              settledFeeMsat: '10',
              discrepancyMsat: '0',
              status: 'CLEAN',
            },
          }),
          { status: 200 },
        );
      }
      if (u.pathname === '/v1/reconciliation/runs/rr_1') {
        return new Response(
          JSON.stringify({
            id: 'rr_1',
            merchant_id: 'm1',
            status: 'COMPLETED',
            started_at: new Date().toISOString(),
            finished_at: new Date().toISOString(),
            summary: {},
            discrepancies: [],
          }),
          { status: 200 },
        );
      }
      return new Response('nope', { status: 404 });
    });

    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
    });

    expect(await client.checkout.get('tok')).toMatchObject({ id: 'tok' });
    expect(client.checkout.buildEventsUrl('tok')).toBe(
      'http://api.test/v1/checkout/tok/events',
    );
    await client.webhooks.create({
      url: 'https://merchant.example/hooks',
      eventTypes: ['payment.paid'],
    });
    await client.webhooks.list();
    await client.webhooks.delete('wh_1');
    await client.webhooks.replayDelivery('del_1');
    await client.feeObligations.createSettleInvoice('fo_1');
    await client.ledger.listEntries({ limit: 5 });
    await client.reconciliation.createRun({});
    await client.reconciliation.getRun('rr_1');
    expect(await client.reconciliation.byApiKey()).toMatchObject({
      businesses: [{ apiKeyId: 'key_1', businessName: 'North Shop' }],
    });

    expect(paths).toEqual(
      expect.arrayContaining([
        'GET /v1/checkout/tok',
        'POST /v1/webhooks',
        'GET /v1/webhooks',
        'DELETE /v1/webhooks/wh_1',
        'POST /v1/webhooks/deliveries/del_1/replay',
        'POST /v1/fee-obligations/fo_1/settle-invoice',
        'GET /v1/ledger/entries',
        'POST /v1/reconciliation/runs',
        'GET /v1/reconciliation/runs/rr_1',
        'GET /v1/reconciliation/by-api-key',
      ]),
    );
  });

  it('passes apiKeyId filters on list endpoints', async () => {
    const urls: string[] = [];
    const fetchImpl = mockFetch(async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ data: [], next_cursor: null }), { status: 200 });
    });
    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
    });
    await client.payments.list({ apiKeyId: 'key_1' });
    await client.ledger.listEntries({ apiKeyId: 'key_1' });
    await client.subscriptions.list({ apiKeyId: 'key_1' });
    await client.installmentPlans.list({ apiKeyId: 'key_1' });
    await client.microcredits.listAccounts({ apiKeyId: 'key_1' });
    await client.reconciliation.byApiKey({ apiKeyId: 'key_1' });
    expect(urls.some((u) => u.includes('/v1/payments?') && u.includes('apiKeyId=key_1'))).toBe(true);
    expect(urls.some((u) => u.includes('/v1/ledger/entries?') && u.includes('apiKeyId=key_1'))).toBe(
      true,
    );
    expect(urls.some((u) => u.includes('/v1/subscriptions?') && u.includes('apiKeyId=key_1'))).toBe(
      true,
    );
    expect(
      urls.some((u) => u.includes('/v1/installment-plans?') && u.includes('apiKeyId=key_1')),
    ).toBe(true);
    expect(
      urls.some((u) => u.includes('/v1/microcredits/accounts?') && u.includes('apiKeyId=key_1')),
    ).toBe(true);
    expect(
      urls.some((u) => u.includes('/v1/reconciliation/by-api-key?') && u.includes('apiKeyId=key_1')),
    ).toBe(true);
  });

  it('microcredits resource covers create/get/topup/debit and maps HTTP 402 to L402 error', async () => {
    const paths: string[] = [];
    const fetchImpl = mockFetch(async (url, init) => {
      const u = new URL(url);
      paths.push(`${init?.method ?? 'GET'} ${u.pathname}`);
      if (u.pathname === '/v1/microcredits/accounts' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'mca_1',
            customer_ref: 'c1',
            balance_msats: '0',
            balance_sats: '0',
            remainder_msats: '0',
            total_credited_msats: '0',
            total_debited_msats: '0',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201 },
        );
      }
      if (u.pathname === '/v1/microcredits/accounts/mca_1' && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'mca_1',
            customer_ref: 'c1',
            balance_msats: '10000',
            balance_sats: '10',
            remainder_msats: '0',
            total_credited_msats: '10000',
            total_debited_msats: '0',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            recent_entries: [],
          }),
          { status: 200 },
        );
      }
      if (u.pathname.endsWith('/topup')) {
        return new Response(
          JSON.stringify({
            account_id: 'mca_1',
            payment: paymentFixture,
            amount_sats: '10',
            amount_msats: '10000',
            credited: false,
            message: 'Top-up Payment Intent created.',
          }),
          { status: 201 },
        );
      }
      if (u.pathname.endsWith('/debit')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { amountMsats?: string };
        if (body.amountMsats === '999999') {
          return new Response(
            JSON.stringify({
              error: { code: 'PAYMENT_REQUIRED', message: 'Insufficient micro-credit balance' },
            }),
            {
              status: 402,
              headers: {
                'WWW-Authenticate':
                  'L402 realm="satoshiflow" error="insufficient_balance" account_id="mca_1"',
              },
            },
          );
        }
        return new Response(
          JSON.stringify({
            account: {
              id: 'mca_1',
              customer_ref: 'c1',
              balance_msats: '9615',
              balance_sats: '9',
              remainder_msats: '615',
              total_credited_msats: '10000',
              total_debited_msats: '385',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            entry: {
              id: 'mce_1',
              direction: 'DEBIT',
              amount_msats: '385',
              idempotency_key: 'd1',
              payment_intent_id: null,
              memo: null,
              created_at: new Date().toISOString(),
            },
            replay: false,
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'nope' } }), {
        status: 404,
      });
    });

    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
    });

    await expect(client.microcredits.createAccount({ customerRef: 'c1' })).resolves.toMatchObject({
      id: 'mca_1',
    });
    await expect(client.microcredits.getAccount('mca_1')).resolves.toMatchObject({
      balance_msats: '10000',
    });
    await expect(
      client.microcredits.createTopup('mca_1', { amountSats: '10', idempotencyKey: 't1' }),
    ).resolves.toMatchObject({ credited: false });
    await expect(
      client.microcredits.debit('mca_1', { amountMsats: '385', idempotencyKey: 'd1' }),
    ).resolves.toMatchObject({ entry: { amount_msats: '385' } });

    await expect(
      client.microcredits.debit('mca_1', { amountMsats: '999999', idempotencyKey: 'fail' }),
    ).rejects.toBeInstanceOf(SatoshiFlowPaymentRequiredError);

    try {
      await client.microcredits.debit('mca_1', { amountMsats: '999999', idempotencyKey: 'fail2' });
    } catch (error) {
      expect(error).toBeInstanceOf(SatoshiFlowPaymentRequiredError);
      expect((error as SatoshiFlowPaymentRequiredError).status).toBe(402);
      expect((error as SatoshiFlowPaymentRequiredError).wwwAuthenticate).toMatch(/^L402/);
    }

    expect(paths).toEqual(
      expect.arrayContaining([
        'POST /v1/microcredits/accounts',
        'GET /v1/microcredits/accounts/mca_1',
        'POST /v1/microcredits/accounts/mca_1/topup',
        'POST /v1/microcredits/accounts/mca_1/debit',
      ]),
    );
  });

  it('retries idempotent 429/5xx with exponential backoff', async () => {
    const sleeps: number[] = [];
    let hits = 0;
    const fetchImpl = mockFetch(async () => {
      hits += 1;
      if (hits < 3) {
        return new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'busy' } }), {
          status: hits === 1 ? 503 : 429,
          headers: hits === 2 ? { 'Retry-After': '1' } : undefined,
        });
      }
      return new Response(JSON.stringify(paymentFixture), { status: 200 });
    });

    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
      maxRetries: 3,
      initialBackoffMs: 10,
      maxBackoffMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    expect(await client.getPayment('pay_1')).toMatchObject({ id: 'pay_1' });
    expect(hits).toBe(3);
    expect(sleeps.length).toBe(2);
    expect(sleeps[0]).toBeGreaterThanOrEqual(10);
  });

  it('does not retry non-idempotent POST without Idempotency-Key', async () => {
    let hits = 0;
    const fetchImpl = mockFetch(async () => {
      hits += 1;
      return new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'x' } }), {
        status: 500,
      });
    });
    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_abc',
      fetchImpl,
      maxRetries: 3,
      sleep: async () => undefined,
    });
    await expect(client.cancelPayment('pay_1')).rejects.toBeInstanceOf(SatoshiFlowApiError);
    expect(hits).toBe(1);
  });

  it('maps HTTP errors into typed hierarchy', async () => {
    const client404 = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_x',
      fetchImpl: mockFetch(
        async () =>
          new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'missing' } }), {
            status: 404,
          }),
      ),
    });
    await expect(client404.getPayment('x')).rejects.toBeInstanceOf(SatoshiFlowNotFoundError);

    const client409 = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_x',
      fetchImpl: mockFetch(
        async () =>
          new Response(
            JSON.stringify({ error: { code: 'IDEMPOTENCY_CONFLICT', message: 'conflict' } }),
            { status: 409 },
          ),
      ),
    });
    await expect(client409.getPayment('x')).rejects.toBeInstanceOf(SatoshiFlowConflictError);

    const client429 = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_x',
      maxRetries: 0,
      fetchImpl: mockFetch(
        async () =>
          new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'slow' } }), {
            status: 429,
            headers: { 'Retry-After': '2' },
          }),
      ),
    });
    await expect(client429.getPayment('x')).rejects.toBeInstanceOf(SatoshiFlowRateLimitError);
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

  it('constructEvent verifies signature, rejects replay, and parses typed envelope', () => {
    const secret = 'whsec_construct';
    const envelope = {
      id: 'evt_1',
      type: 'payment.paid',
      created_at: '2026-12-22T00:00:00.000Z',
      data: { payment_id: 'pay_1', status: 'PAID' },
    };
    const rawBody = JSON.stringify(envelope);
    const t = 1_700_000_000;
    const header = signWebhookPayload(secret, rawBody, t);

    const event = constructEvent(rawBody, header, secret, { nowSeconds: t });
    expect(event).toEqual(envelope);

    expect(() =>
      constructEvent(rawBody, header, secret, {
        nowSeconds: t + 301,
        replayWindowSeconds: 300,
      }),
    ).toThrow(SatoshiFlowWebhookSignatureError);

    expect(() => constructEvent(rawBody, 't=1,v1=deadbeef', secret, { nowSeconds: 1 })).toThrow(
      SatoshiFlowWebhookSignatureError,
    );

    const badType = JSON.stringify({ ...envelope, type: 'payment.settled' });
    const badHeader = signWebhookPayload(secret, badType, t);
    expect(() => constructEvent(badType, badHeader, secret, { nowSeconds: t })).toThrow(
      /unknown or missing type/,
    );
  });

  it('billing namespace methods call public REST only', async () => {
    const calls: string[] = [];
    const billingPlan = {
      id: 'plan_1',
      name: 'Club',
      description: null,
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amount_minor: '999',
      currency: 'USD',
      default_fx_policy: 'FIAT_PEGGED_DYNAMIC',
      grace_period_days: 7,
      active: true,
      metadata: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const mandate = {
      id: 'mdt_1',
      customer_ref: 'cust',
      nwc_pubkey_hint: 'ab',
      max_amount_msat: '1000000',
      period: 'MONTHLY',
      spent_msat_in_period: '0',
      status: 'ACTIVE',
      expires_at: null,
      metadata: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const fetchImpl = mockFetch(async (url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.includes('/v1/plans') && init?.method === 'POST') {
        return new Response(JSON.stringify(billingPlan), { status: 201 });
      }
      if (url.endsWith('/v1/mandates') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body.nwcUri).toBeTruthy();
        return new Response(JSON.stringify(mandate), { status: 201 });
      }
      if (url.endsWith('/v1/mandates') && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ data: [mandate] }), { status: 200 });
      }
      if (url.includes('/v1/subscriptions') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'sub_1',
            plan_id: 'plan_1',
            customer_ref: 'cust',
            mandate_id: 'mdt_1',
            status: 'ACTIVE',
            current_period_start: new Date().toISOString(),
            current_period_end: new Date().toISOString(),
            next_billing_at: new Date().toISOString(),
            dunning_attempt_count: 0,
            grace_ends_at: null,
            cancelled_at: null,
            metadata: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201 },
        );
      }
      if (url.includes('/installment-plans') && init?.method === 'POST') {
        const headers = new Headers(init.headers);
        expect(headers.get('Idempotency-Key')).toBeTruthy();
        return new Response(
          JSON.stringify({
            id: 'ilp_1',
            plan_id: null,
            customer_ref: 'cust',
            status: 'OPEN',
            target_amount_minor: '1000',
            currency: 'USD',
            fx_policy: 'FIAT_PEGGED_DYNAMIC',
            target_msat: '100000',
            paid_msat: '0',
            paid_minor: '0',
            overpaid_msat: '0',
            fee_msat_accrued: '0',
            fee_bps: 50,
            progress_bps: 0,
            expires_at: null,
            version: 0,
            metadata: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }),
          { status: 201 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const client = new SatoshiFlowClient({
      baseUrl: 'http://api.test',
      apiKey: 'sf_test_x',
      fetchImpl,
      allowMismatchedKey: true,
    });

    await client.plans.create({
      name: 'Club',
      kind: 'RECURRING',
      interval: 'MONTHLY',
      amountMinor: '999',
      currency: 'USD',
    });
    const createdMandate = await client.mandates.create({
      customerRef: 'cust',
      nwcUri: 'nostr+walletconnect://demo?secret=redacted',
      maxAmountMsat: '1000000',
    });
    expect(createdMandate.nwc_pubkey_hint).toBeTruthy();
    expect(JSON.stringify(createdMandate)).not.toMatch(/nwcUri|secret/i);

    const listedMandates = await client.mandates.list();
    expect(listedMandates.data[0]?.id).toBe('mdt_1');

    await client.subscriptions.create({
      planId: 'plan_1',
      customerRef: 'cust',
      mandateId: 'mdt_1',
    });
    await client.installmentPlans.create({
      customerRef: 'cust',
      targetAmountMinor: '1000',
      currency: 'USD',
    });

    expect(calls.some((c) => c.startsWith('POST') && c.includes('/v1/plans'))).toBe(true);
    expect(calls.some((c) => c.includes('/v1/mandates'))).toBe(true);
    expect(calls.some((c) => c.includes('/v1/subscriptions'))).toBe(true);
    expect(calls.some((c) => c.includes('/v1/installment-plans'))).toBe(true);
  });

  it('does not import database or api internals', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const srcFiles = [
      'index.ts',
      'client.ts',
      'errors.ts',
      'http.ts',
      'types.ts',
      'webhooks.ts',
      'resources/payments.ts',
      'resources/checkout.ts',
      'resources/webhooks.ts',
      'resources/fee-obligations.ts',
      'resources/microcredits.ts',
      'resources/ledger.ts',
      'resources/reconciliation.ts',
      'resources/plans.ts',
      'resources/mandates.ts',
      'resources/subscriptions.ts',
      'resources/installment-plans.ts',
    ];
    const importFromDatabase = /from\s+['"]@satoshiflow\/database(?:\/[^'"]*)?['"]/;
    const importFromApps = /from\s+['"](?:\.\.\/)*apps\//;
    const requireDatabase = /require\(\s*['"]@satoshiflow\/database/;
    for (const file of srcFiles) {
      const source = readFileSync(resolve(here, file), 'utf8');
      expect(source, file).not.toMatch(importFromDatabase);
      expect(source, file).not.toMatch(importFromApps);
      expect(source, file).not.toMatch(requireDatabase);
    }
  });
});
