import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calculateFeeMsats, convertFiatToMsats, recommendRailForAmount } from '@satoshiflow/money';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppServices } from './app.js';
import { MemoryStore } from './store/memory-store.js';
import { MockExchangeRateProvider } from './services/exchange-rate.js';

describe('Micro-credit L402 metering + confirmation tiering', () => {
  let app: FastifyInstance & { services: AppServices };
  let store: MemoryStore;
  let token: string;
  let merchantId: string;

  beforeAll(async () => {
    store = new MemoryStore();
    app = await buildApp({
      store,
      exchangeRateProvider: new MockExchangeRateProvider(10_000_000n), // $100k/BTC in cents
      logger: false,
    });

    const registered = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Micro Merchant',
        merchantSlug: `micro-${Math.random().toString(36).slice(2, 8)}`,
        email: `micro-${Date.now()}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    expect(registered.statusCode).toBe(201);
    const body = registered.json() as {
      tokens: { accessToken: string };
      merchant: { id: string };
    };
    token = body.tokens.accessToken;
    merchantId = body.merchant.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('proves $0.01 fee accrual: 20 × 50 msat = 1 sat with zero rounding error', () => {
    const paymentMsats = convertFiatToMsats(1n, 10_000_000n); // $0.01 at $100k
    expect(paymentMsats).toBe(10_000n);
    let accrued = 0n;
    for (let i = 0; i < 20; i += 1) {
      accrued += calculateFeeMsats(paymentMsats, 50);
    }
    expect(accrued).toBe(1_000n);
  });

  it('creates account, rejects unverified top-up credit, debits 1/10 TZS, and returns L402 402', async () => {
    const create = await app.inject({
      method: 'POST',
      url: '/v1/microcredits/accounts',
      headers: { authorization: `Bearer ${token}` },
      payload: { customerRef: 'tz-customer-1' },
    });
    expect(create.statusCode).toBe(201);
    const account = create.json() as { id: string; balance_msats: string };
    expect(account.balance_msats).toBe('0');

    const topup = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${account.id}/topup`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'topup-1',
      },
      payload: { amountSats: '10' },
    });
    expect(topup.statusCode).toBe(201);
    const topupBody = topup.json() as {
      credited: boolean;
      payment: { id: string; status: string };
      amount_msats: string;
    };
    expect(topupBody.credited).toBe(false);
    expect(topupBody.amount_msats).toBe('10000');
    expect(topupBody.payment.status).not.toBe('PAID');

    // Balance still zero — never fake-credit on creation
    const before = await app.inject({
      method: 'GET',
      url: `/v1/microcredits/accounts/${account.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect((before.json() as { balance_msats: string }).balance_msats).toBe('0');

    // Insufficient → 402 + L402 WWW-Authenticate
    const oneTzs = convertFiatToMsats(1n, 260_000_000n);
    expect(oneTzs).toBe(385n);
    const debit402 = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${account.id}/debit`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'debit-tzs-1',
      },
      payload: { amountMsats: oneTzs.toString(), memo: '1 TZS AI call' },
    });
    expect(debit402.statusCode).toBe(402);
    expect(debit402.headers['www-authenticate']).toMatch(/^L402 /);
    expect(debit402.json()).toMatchObject({
      error: { code: 'PAYMENT_REQUIRED' },
    });

    // Settle real payment → credit
    await store.patchPayment(merchantId, topupBody.payment.id, {
      status: 'PAID',
      settlementStatus: 'PAID',
    });
    const afterPaid = await app.inject({
      method: 'GET',
      url: `/v1/microcredits/accounts/${account.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const funded = afterPaid.json() as {
      balance_msats: string;
      balance_sats: string;
      remainder_msats: string;
    };
    expect(funded.balance_msats).toBe('10000');
    expect(funded.balance_sats).toBe('10');
    expect(funded.remainder_msats).toBe('0');

    const debitOk = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${account.id}/debit`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'debit-tzs-1',
      },
      payload: { amountMsats: oneTzs.toString(), memo: '1 TZS AI call' },
    });
    expect(debitOk.statusCode).toBe(201);
    expect((debitOk.json() as { account: { balance_msats: string } }).account.balance_msats).toBe(
      (10_000n - oneTzs).toString(),
    );

    // HTTP Idempotency-Key replay returns the original success body (status preserved).
    const balanceAfterFirst = (debitOk.json() as { account: { balance_msats: string } }).account
      .balance_msats;
    const replay = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${account.id}/debit`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'debit-tzs-1',
      },
      payload: { amountMsats: oneTzs.toString(), memo: '1 TZS AI call' },
    });
    expect(replay.statusCode).toBe(201);
    expect((replay.json() as { account: { balance_msats: string } }).account.balance_msats).toBe(
      balanceAfterFirst,
    );

    // Ledger-level idempotency (same key, bypass HTTP cache) does not double-debit.
    const ledgerReplay = await store.debitMicroCredit({
      merchantId,
      accountId: account.id,
      amountMsats: oneTzs,
      idempotencyKey: 'debit-tzs-1',
    });
    expect(ledgerReplay?.replay).toBe(true);
    expect(ledgerReplay?.account.balanceMsats.toString()).toBe(balanceAfterFirst);

    const tenTzs = convertFiatToMsats(10n, 260_000_000n);
    expect(tenTzs).toBe(3_846n);
    const debit10 = await app.inject({
      method: 'POST',
      url: `/v1/microcredits/accounts/${account.id}/debit`,
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'debit-tzs-10',
      },
      payload: { amountMsats: tenTzs.toString() },
    });
    expect(debit10.statusCode).toBe(201);
  });

  it('tiers $1 Lightning steering and 1 BTC+ to 6 confirmations without BigInt overflow', async () => {
    expect(recommendRailForAmount(1_000n, 5n)).toBe('LIGHTNING');

    const payment = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'btc-high-value-1',
      },
      payload: {
        amountSats: '100000000',
        currency: 'BTC',
        railPreference: 'ONCHAIN',
        feeMode: 'CUSTOMER_PAYS',
      },
    });
    expect(payment.statusCode).toBe(201);
    const payId = (payment.json() as { id: string }).id;
    const record = await store.getPayment(merchantId, payId);
    expect(record?.requiredConfirmations).toBe(6);
    expect(record?.merchantAmountSats).toBe(100_000_000n);
    expect(record?.feeMsats).toBeDefined();
    // fee on 1 BTC at 50 bps in msats is exact and fits in bigint
    expect(record!.feeMsats!).toBeGreaterThan(0n);
  });
});
