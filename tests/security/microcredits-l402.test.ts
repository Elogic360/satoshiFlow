import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppServices } from '../../apps/api/src/app.js';
import { MemoryStore } from '../../apps/api/src/store/memory-store.js';
import { MockExchangeRateProvider } from '../../apps/api/src/services/exchange-rate.js';

describe('security: micro-credit L402 and non-custodial top-up', () => {
  let app: FastifyInstance & { services: AppServices };
  let store: MemoryStore;
  let token: string;

  beforeAll(async () => {
    store = new MemoryStore();
    app = await buildApp({
      store,
      exchangeRateProvider: new MockExchangeRateProvider(10_000_000n),
      logger: false,
    });
    const registered = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Sec Merchant',
        merchantSlug: `sec-${Math.random().toString(36).slice(2, 8)}`,
        email: `sec-${Date.now()}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    token = (registered.json() as { tokens: { accessToken: string } }).tokens.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires auth on microcredit routes', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/microcredits/accounts',
      payload: { customerRef: 'x' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('never credits balance without a PAID payment intent', async () => {
    const create = await app.inject({
      method: 'POST',
      url: '/v1/microcredits/accounts',
      headers: { authorization: `Bearer ${token}` },
      payload: { customerRef: 'no-fake-credit' },
    });
    const accountId = (create.json() as { id: string }).id;

    const topup = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${accountId}/topup`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'sec-topup-1',
      },
      payload: { amountSats: '5' },
    });
    expect(topup.statusCode).toBe(201);
    expect((topup.json() as { credited: boolean }).credited).toBe(false);

    const get = await app.inject({
      method: 'GET',
      url: `/v1/microcredits/accounts/${accountId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect((get.json() as { balance_msats: string }).balance_msats).toBe('0');
    expect(store.microCreditAccounts.get(accountId)?.balanceMsats).toBe(0n);
  });

  it('emits L402 WWW-Authenticate on insufficient debit', async () => {
    const create = await app.inject({
      method: 'POST',
      url: '/v1/microcredits/accounts',
      headers: { authorization: `Bearer ${token}` },
      payload: { customerRef: 'l402-user' },
    });
    const accountId = (create.json() as { id: string }).id;

    const debit = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${accountId}/debit`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'sec-debit-1',
      },
      payload: { amountMsats: '385' },
    });
    expect(debit.statusCode).toBe(402);
    const challenge = debit.headers['www-authenticate'];
    expect(typeof challenge).toBe('string');
    expect(challenge).toContain('L402');
    expect(challenge).toContain('insufficient_balance');
    expect(challenge).toContain(`/v1/microcredits/accounts/${accountId}/topup`);
  });
});
