import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '@satoshiflow/validation';
import { buildApp, type AppServices } from './app.js';
import { MemoryStore } from './store/memory-store.js';
import { MockExchangeRateProvider } from './services/exchange-rate.js';
import type { FastifyInstance } from 'fastify';

describe('Fastify API integration (inject)', () => {
  let app: FastifyInstance & { services: AppServices };
  let store: MemoryStore;

  beforeAll(async () => {
    store = new MemoryStore();
    app = await buildApp({
      store,
      exchangeRateProvider: new MockExchangeRateProvider(9_500_000_00n),
      logger: false,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerOwner(slug = `m-${Math.random().toString(36).slice(2, 8)}`) {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Test Merchant',
        merchantSlug: slug,
        email: `${slug}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      tokens: { accessToken: string };
      merchant: { id: string };
      user: { id: string; role: string };
    };
    return body;
  }

  it('serves health, ready, and openapi', async () => {
    expect((await app.inject({ method: 'GET', url: '/health/live' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/health/ready' })).json()).toMatchObject({
      status: 'ready',
      checks: { store: true },
    });
    expect((await app.inject({ method: 'GET', url: '/ready' })).json()).toEqual({ status: 'ready' });
    const readyz = await app.inject({ method: 'GET', url: '/readyz' });
    expect(readyz.statusCode).toBe(200);
    expect(Array.isArray((readyz.json() as { checks: unknown }).checks)).toBe(true);
    const openapi = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json()).toMatchObject({ openapi: '3.1.0' });
  });

  it('registers merchant with argon2id password and JWT login', async () => {
    const registered = await registerOwner('argon-merchant');
    expect(registered.user.role).toBe('OWNER');
    expect(registered.tokens.accessToken).toBeTruthy();

    const users = [...store.users.values()];
    const owner = users.find((u) => u.email === 'argon-merchant@example.com');
    expect(owner?.passwordHash.startsWith('$argon2id$')).toBe(true);

    const login = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'argon-merchant@example.com', password: 'correct-horse-battery' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json()).toHaveProperty('tokens.accessToken');

    const bad = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'argon-merchant@example.com', password: 'wrong' },
    });
    expect(bad.statusCode).toBe(401);
  });

  it('enforces RBAC scopes for VIEWER vs DEVELOPER', async () => {
    const owner = await registerOwner('rbac-merchant');
    const invite = await app.inject({
      method: 'POST',
      url: '/v1/users',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: {
        email: 'viewer@rbac.example',
        password: 'viewer-password-1',
        role: 'VIEWER',
      },
    });
    expect(invite.statusCode).toBe(201);

    const viewerLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'viewer@rbac.example', password: 'viewer-password-1' },
    });
    const viewerToken = (viewerLogin.json() as { tokens: { accessToken: string } }).tokens
      .accessToken;

    const forbiddenWrite = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${viewerToken}`,
        'idempotency-key': 'viewer-pay-1',
      },
      payload: { amountSats: '100000' },
    });
    expect(forbiddenWrite.statusCode).toBe(403);

    expect(ROLE_PERMISSIONS.VIEWER).not.toContain('payments:write');
    expect(ROLE_PERMISSIONS.DEVELOPER).toContain('payments:write');
  });

  it('creates scoped API keys and enforces scopes', async () => {
    const owner = await registerOwner('apikey-merchant');
    const created = await app.inject({
      method: 'POST',
      url: '/v1/api-keys',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: { scopes: ['payments:read'], isLive: false },
    });
    expect(created.statusCode).toBe(201);
    const keyBody = created.json() as { secret: string; prefix: string; scopes: string[] };
    expect(keyBody.secret.startsWith('sf_test_')).toBe(true);
    expect(keyBody.scopes).toEqual(['payments:read']);

    const writeDenied = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${keyBody.secret}`,
        'idempotency-key': 'key-pay-1',
      },
      payload: { amountSats: '50000' },
    });
    expect(writeDenied.statusCode).toBe(403);

    const writeKey = await app.inject({
      method: 'POST',
      url: '/v1/api-keys',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: { scopes: ['payments:write', 'payments:read'], isLive: false },
    });
    const writeSecret = (writeKey.json() as { secret: string }).secret;

    const payment = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${writeSecret}`,
        'idempotency-key': 'key-pay-2',
      },
      payload: { amountSats: '50000' },
    });
    expect(payment.statusCode).toBe(201);
  });

  it('rejects private keys / xprv on wallet config', async () => {
    const owner = await registerOwner('wallet-merchant');
    const rejected = await app.inject({
      method: 'PUT',
      url: '/v1/wallets/onchain',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: {
        descriptor:
          'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi',
      },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({
      error: { code: 'INVALID_ARGUMENT' },
    });

    const accepted = await app.inject({
      method: 'PUT',
      url: '/v1/wallets/onchain',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: {
        descriptor:
          'xpub6CUGRUonZSQ4TWtTMmzXdrXDtypWKiKrhko4egpiMZbpiaQL2jkwSB1icqYh2cfDfVxdx4df189oLKnC5fSwqPfgyP3hooxujYzAu3fDVmH',
        network: 'regtest',
      },
    });
    expect(accepted.statusCode).toBe(200);

    const adminLn = await app.inject({
      method: 'PUT',
      url: '/v1/wallets/lightning',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: {
        nodePubkey: '02'.padEnd(66, 'b'),
        endpoint: 'https://127.0.0.1:8080',
        credentialHex: '00admin.macaroonff',
        allowedScopes: ['invoices:read'],
      },
    });
    expect(adminLn.statusCode).toBe(400);
  });

  it('idempotency replays exact response and 409s on payload mismatch', async () => {
    const owner = await registerOwner('idem-merchant');
    const headers = {
      authorization: `Bearer ${owner.tokens.accessToken}`,
      'idempotency-key': 'idem-key-shared',
    };
    const first = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers,
      payload: { amountSats: '100000', feeMode: 'CUSTOMER_PAYS' },
    });
    expect(first.statusCode).toBe(201);
    const firstId = (first.json() as { id: string }).id;

    const replay = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers,
      payload: { amountSats: '100000', feeMode: 'CUSTOMER_PAYS' },
    });
    expect(replay.statusCode).toBe(201);
    expect((replay.json() as { id: string }).id).toBe(firstId);

    const conflict = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers,
      payload: { amountSats: '200000', feeMode: 'CUSTOMER_PAYS' },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      error: { code: 'IDEMPOTENCY_CONFLICT' },
    });
  });

  it('creates payments with dust-guard FeeObligation fallback', async () => {
    const owner = await registerOwner('dust-merchant');
    // Tiny merchant sats → fee below dust → MERCHANT_PAID_PERIODIC
    const res = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${owner.tokens.accessToken}`,
        'idempotency-key': 'dust-pay-1',
      },
      payload: {
        amountSats: '1000',
        feeMode: 'CUSTOMER_PAYS',
        walletSupportsMultiOutput: true,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      fee_details: { plan_kind: string; fee_below_dust: boolean };
      payment_methods: { onchain: { mode: string; fee_obligation_id: string | null } };
    };
    expect(body.fee_details.plan_kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(body.fee_details.fee_below_dust).toBe(true);
    expect(body.payment_methods.onchain.mode).toBe('SINGLE_MERCHANT_URI');
    expect(body.payment_methods.onchain.fee_obligation_id).toBeTruthy();
  });

  it('keeps Lightning dual-invoice fees on the customer even when on-chain fee would be sub-dust', async () => {
    const owner = await registerOwner('ln-dual-merchant');
    const created = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${owner.tokens.accessToken}`,
        'idempotency-key': 'ln-dual-1',
      },
      payload: {
        amountSats: '25000',
        railPreference: 'LIGHTNING',
        feeMode: 'CUSTOMER_PAYS',
        lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as {
      id: string;
      fee_payment_status: string;
      fee_details: { merchant_sats: string; fee_sats: string; total_sats: string };
    };
    expect(body.fee_payment_status).toBe('PENDING');
    expect(BigInt(body.fee_details.total_sats)).toBe(
      BigInt(body.fee_details.merchant_sats) + BigInt(body.fee_details.fee_sats),
    );

    const checkout = await app.inject({
      method: 'GET',
      url: `/v1/checkout/${body.id}`,
    });
    expect(checkout.statusCode).toBe(200);
    expect(checkout.json()).toMatchObject({
      lightning_fee_strategy: 'CUSTOMER_DUAL_INVOICE',
      fee_payment_status: 'PENDING',
      lightning: { mode: 'CUSTOMER_DUAL_INVOICE', independent_invoices: 2 },
    });
  });

  it('rejects illegal cancel transitions and disables /confirm', async () => {
    const owner = await registerOwner('cancel-merchant');
    const created = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${owner.tokens.accessToken}`,
        'idempotency-key': 'cancel-pay-1',
      },
      payload: { amountSats: '100000' },
    });
    const paymentId = (created.json() as { id: string }).id;

    // Force PAID in store (simulating settlement) then cancel must 409
    const payment = await store.getPayment(owner.merchant.id, paymentId);
    expect(payment).toBeTruthy();
    await store.updatePaymentStatus(owner.merchant.id, paymentId, 'PAID');

    const cancel = await app.inject({
      method: 'POST',
      url: `/v1/payments/${paymentId}/cancel`,
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(cancel.statusCode).toBe(409);
    expect(cancel.json()).toMatchObject({
      error: { code: 'INVALID_STATE_TRANSITION' },
    });

    const confirm = await app.inject({
      method: 'POST',
      url: `/v1/payments/${paymentId}/confirm`,
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(confirm.statusCode).toBe(403);
    expect(confirm.json()).toMatchObject({
      error: { code: 'SIMULATION_DISABLED' },
    });
  });

  it('manages webhooks and isolates merchant payments', async () => {
    const a = await registerOwner('iso-a');
    const b = await registerOwner('iso-b');

    const payA = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${a.tokens.accessToken}`,
        'idempotency-key': 'iso-a-1',
      },
      payload: { amountSats: '25000' },
    });
    const idA = (payA.json() as { id: string }).id;

    const leak = await app.inject({
      method: 'GET',
      url: `/v1/payments/${idA}`,
      headers: { authorization: `Bearer ${b.tokens.accessToken}` },
    });
    expect(leak.statusCode).toBe(404);

    const wh = await app.inject({
      method: 'POST',
      url: '/v1/webhooks',
      headers: { authorization: `Bearer ${a.tokens.accessToken}` },
      payload: {
        url: 'https://merchant.example/hooks',
        eventTypes: ['payment.paid'],
      },
    });
    expect(wh.statusCode).toBe(201);
    expect(wh.json()).toHaveProperty('secret');
  });

  it('lists NWC mandates without secret material', async () => {
    const owner = await registerOwner('mandate-list');
    const created = await app.inject({
      method: 'POST',
      url: '/v1/mandates',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: {
        customerRef: 'cust_list',
        nwcUri:
          'nostr+walletconnect://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb?relay=wss%3A%2F%2Frelay.test&secret=testsecretvalue99999',
        maxAmountMsat: '1000000',
        period: 'MONTHLY',
      },
    });
    expect(created.statusCode).toBe(201);
    const listed = await app.inject({
      method: 'GET',
      url: '/v1/mandates',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(listed.statusCode).toBe(200);
    const body = listed.json() as { data: Array<{ id: string }> };
    expect(body.data).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain('testsecretvalue99999');
    expect(JSON.stringify(body)).not.toContain('nostr+walletconnect');
  });

  it('lists ledger entries as read-only merchant view', async () => {
    const owner = await registerOwner('ledger-merchant');
    await store.appendLedgerJournal({
      merchantId: owner.merchant.id,
      idempotencyKey: 'j1',
      paymentIntentId: null,
      journalCode: 'FEE_SETTLE',
      description: 'test',
      lines: [
        { accountCode: 'PLATFORM_FEE_ASSET', direction: 'DEBIT', amountSats: 100n, memo: null },
        { accountCode: 'PLATFORM_FEE_REVENUE', direction: 'CREDIT', amountSats: 100n, memo: null },
      ],
    });
    const res = await app.inject({
      method: 'GET',
      url: '/v1/ledger/entries',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: unknown[] };
    expect(body.data).toHaveLength(1);
  });
});
