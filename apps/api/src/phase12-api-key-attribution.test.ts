import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppServices } from './app.js';
import { MemoryStore } from './store/memory-store.js';
import { MockExchangeRateProvider } from './services/exchange-rate.js';

describe('Phase 12 per-business API key attribution', () => {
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

  async function registerOwner(slug = `p12-${Math.random().toString(36).slice(2, 8)}`) {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Phase 12 Merchant',
        merchantSlug: slug,
        email: `${slug}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      tokens: { accessToken: string };
      merchant: { id: string };
    };
  }

  async function createBusinessKey(
    accessToken: string,
    input: { name: string; businessName: string },
  ) {
    const created = await app.inject({
      method: 'POST',
      url: '/v1/api-keys',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        name: input.name,
        businessName: input.businessName,
        scopes: ['payments:write', 'payments:read', 'ledger:read'],
        isLive: false,
      },
    });
    expect(created.statusCode).toBe(201);
    return created.json() as {
      id: string;
      secret: string;
      prefix: string;
      label: string | null;
      businessName: string | null;
    };
  }

  it('creates two API keys with distinct business names and labels', async () => {
    const owner = await registerOwner('keys-biz');
    const key1 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Storefront',
      businessName: 'Business 1',
    });
    const key2 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Wholesale',
      businessName: 'Business 2',
    });

    expect(key1.label).toBe('Storefront');
    expect(key1.businessName).toBe('Business 1');
    expect(key2.label).toBe('Wholesale');
    expect(key2.businessName).toBe('Business 2');

    const listed = await app.inject({
      method: 'GET',
      url: '/v1/api-keys',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(listed.statusCode).toBe(200);
    const data = (listed.json() as { data: Array<{ id: string; businessName: string | null }> }).data;
    expect(data.find((k) => k.id === key1.id)?.businessName).toBe('Business 1');
    expect(data.find((k) => k.id === key2.id)?.businessName).toBe('Business 2');
  });

  it('stamps payments with the creating apiKeyId and isolates list filters', async () => {
    const owner = await registerOwner('pay-stamp');
    const key1 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Biz One Key',
      businessName: 'Business 1',
    });
    const key2 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Biz Two Key',
      businessName: 'Business 2',
    });

    const pay1 = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${key1.secret}`,
        'idempotency-key': 'p12-pay-b1',
      },
      payload: { amountSats: '100000', feeMode: 'MERCHANT_PAYS' },
    });
    expect(pay1.statusCode).toBe(201);
    const payment1Id = (pay1.json() as { id: string }).id;

    const pay2 = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${key2.secret}`,
        'idempotency-key': 'p12-pay-b2',
      },
      payload: { amountSats: '200000', feeMode: 'MERCHANT_PAYS' },
    });
    expect(pay2.statusCode).toBe(201);
    const payment2Id = (pay2.json() as { id: string }).id;

    const stored1 = await store.getPayment(owner.merchant.id, payment1Id);
    const stored2 = await store.getPayment(owner.merchant.id, payment2Id);
    expect(stored1?.apiKeyId).toBe(key1.id);
    expect(stored1?.apiKeyBusinessName).toBe('Business 1');
    expect(stored1?.apiKeyLabel).toBe('Biz One Key');
    expect(stored2?.apiKeyId).toBe(key2.id);
    expect(stored2?.apiKeyBusinessName).toBe('Business 2');

    const dashPay = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${owner.tokens.accessToken}`,
        'idempotency-key': 'p12-pay-dash',
      },
      payload: { amountSats: '50000' },
    });
    expect(dashPay.statusCode).toBe(201);
    const dashStored = await store.getPayment(
      owner.merchant.id,
      (dashPay.json() as { id: string }).id,
    );
    expect(dashStored?.apiKeyId).toBeNull();

    const filtered1 = await app.inject({
      method: 'GET',
      url: `/v1/payments?apiKeyId=${key1.id}`,
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(filtered1.statusCode).toBe(200);
    const list1 = (filtered1.json() as { data: Array<{ id: string }> }).data;
    expect(list1.map((p) => p.id)).toEqual([payment1Id]);

    const filtered2 = await app.inject({
      method: 'GET',
      url: `/v1/payments?apiKeyId=${key2.id}`,
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    const list2 = (filtered2.json() as { data: Array<{ id: string }> }).data;
    expect(list2.map((p) => p.id)).toEqual([payment2Id]);
  });

  it('returns per-key reconciliation totals for settled payments', async () => {
    const owner = await registerOwner('recon-biz');
    const key1 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Recon One',
      businessName: 'Business 1',
    });
    const key2 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Recon Two',
      businessName: 'Business 2',
    });

    const pay1 = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${key1.secret}`,
        'idempotency-key': 'p12-recon-b1',
      },
      payload: { amountSats: '100000', feeMode: 'MERCHANT_PAYS' },
    });
    const pay2 = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${key2.secret}`,
        'idempotency-key': 'p12-recon-b2',
      },
      payload: { amountSats: '250000', feeMode: 'MERCHANT_PAYS' },
    });
    expect(pay1.statusCode).toBe(201);
    expect(pay2.statusCode).toBe(201);
    const id1 = (pay1.json() as { id: string }).id;
    const id2 = (pay2.json() as { id: string }).id;

    await store.patchPayment(owner.merchant.id, id1, {
      status: 'PAID',
      settlementStatus: 'PAID',
      merchantPaymentStatus: 'SETTLED',
      feePaymentStatus: 'SETTLED',
    });
    await store.patchPayment(owner.merchant.id, id2, {
      status: 'PAID',
      settlementStatus: 'PAID',
      merchantPaymentStatus: 'SETTLED',
      feePaymentStatus: 'SETTLED',
    });

    const obligations = await store.listFeeObligations(owner.merchant.id);
    for (const obligation of obligations) {
      await store.updateFeeObligation(obligation.id, {
        status: 'PAID',
        paidAt: new Date(),
      });
    }

    const recon = await app.inject({
      method: 'GET',
      url: '/v1/reconciliation/by-api-key',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(recon.statusCode).toBe(200);
    const body = recon.json() as {
      businesses: Array<{
        apiKeyId: string | null;
        businessName: string | null;
        paymentCount: number;
        settledMerchantMsat: string;
        feeObligationMsat: string;
        settledFeeMsat: string;
      }>;
      allBusinesses: {
        paymentCount: number;
        settledMerchantMsat: string;
        businessName: string | null;
      };
    };

    const biz1 = body.businesses.find((b) => b.apiKeyId === key1.id);
    const biz2 = body.businesses.find((b) => b.apiKeyId === key2.id);
    expect(biz1?.businessName).toBe('Business 1');
    expect(biz1?.paymentCount).toBe(1);
    expect(biz1?.settledMerchantMsat).toBe('100000000');
    expect(biz2?.businessName).toBe('Business 2');
    expect(biz2?.paymentCount).toBe(1);
    expect(biz2?.settledMerchantMsat).toBe('250000000');
    expect(body.allBusinesses.businessName).toBe('All Businesses');
    expect(body.allBusinesses.paymentCount).toBe(2);
    expect(body.allBusinesses.settledMerchantMsat).toBe('350000000');
    expect(BigInt(biz1?.feeObligationMsat ?? '0')).toBeGreaterThan(0n);
    expect(biz1?.settledFeeMsat).toBe(biz1?.feeObligationMsat);
  });

  it('lets dashboard JWT attribute a payment to an owned apiKeyId', async () => {
    const owner = await registerOwner('dash-attr');
    const key1 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Attributed',
      businessName: 'Business 1',
    });
    const created = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${owner.tokens.accessToken}`,
        'idempotency-key': 'p12-dash-attr',
      },
      payload: { amountSats: '75000', apiKeyId: key1.id },
    });
    expect(created.statusCode).toBe(201);
    const stored = await store.getPayment(
      owner.merchant.id,
      (created.json() as { id: string }).id,
    );
    expect(stored?.apiKeyId).toBe(key1.id);
    expect(stored?.apiKeyBusinessName).toBe('Business 1');
  });
});
