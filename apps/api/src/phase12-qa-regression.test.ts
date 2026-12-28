import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppServices } from './app.js';
import { MemoryStore } from './store/memory-store.js';
import { MockExchangeRateProvider } from './services/exchange-rate.js';
import { API_KEY_SCOPES } from '@satoshiflow/validation';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '../../..');

describe('QA regression: FeeObligation insert order', () => {
  it('persists PaymentIntent before FeeObligation in PaymentService create path', () => {
    const source = readFileSync(join(here, 'services/payments.ts'), 'utf8');
    const helperCall = source.indexOf('createPaymentWithFeeObligation');
    const legacyObligationFirst = source.indexOf(
      'await this.store.createFeeObligation({\n        id: createPrefixedId(\'fob\')',
    );
    expect(helperCall).toBeGreaterThan(-1);
    // Legacy pre-payment FeeObligation create must be gone from PaymentService.create.
    expect(legacyObligationFirst).toBe(-1);
  });

  it('creates PaymentIntent before FeeObligation at the store layer', async () => {
    const store = new MemoryStore();
    const order: string[] = [];
    const createPayment = store.createPayment.bind(store);
    const createFeeObligation = store.createFeeObligation.bind(store);
    store.createPayment = async (record) => {
      order.push('payment');
      return createPayment(record);
    };
    store.createFeeObligation = async (record) => {
      order.push('fee');
      return createFeeObligation(record);
    };

    await store.createPaymentWithFeeObligation(
      {
        id: 'pay_order_test',
        merchantId: 'mer_order',
        status: 'PAYMENT_READY',
        rail: 'AUTO',
        feeMode: 'MERCHANT_PAYS',
        lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
        merchantAmountSats: 100_000n,
        feeAmountSats: 500n,
        totalAmountSats: 100_000n,
        feeBps: 50,
        feeMsats: 500_000n,
        requiredConfirmations: 1,
        merchantPaymentStatus: 'PENDING',
        feePaymentStatus: 'PENDING',
        settlementStatus: 'PAYMENT_READY',
        fiatAmountMinor: null,
        fiatCurrency: 'USD',
        exchangeRateMinorPerBtc: null,
        quoteId: null,
        quoteExpiresAt: null,
        idempotencyKey: 'order-test',
        externalOrderId: null,
        metadata: {},
        checkoutUrl: 'https://checkout.local/pay/pay_order_test',
        expiresAt: new Date(Date.now() + 60_000),
        planKind: 'MERCHANT_PAID_PERIODIC',
        feeBelowDust: false,
        dustThresholdSats: null,
        feeObligationId: null,
        merchantAddress: null,
        feeAddress: null,
        onchainUri: null,
        lightningMerchantInvoice: null,
        lightningFeeInvoice: null,
        lightningMerchantPaymentHash: null,
        lightningFeePaymentHash: null,
        lightningMerchantNodePubkey: null,
        lightningFeeNodePubkey: null,
        apiKeyId: null,
        apiKeyLabel: null,
        apiKeyBusinessName: null,
      },
      {
        id: 'fob_order_test',
        merchantId: 'mer_order',
        paymentIntentId: 'pay_order_test',
        amountSats: 500n,
        feeMsats: 500_000n,
        status: 'OPEN',
        reason: 'MERCHANT_PAYS_POLICY',
        dueAt: null,
        paidAt: null,
        apiKeyId: null,
        apiKeyLabel: null,
        apiKeyBusinessName: null,
      },
    );

    expect(order).toEqual(['payment', 'fee']);
    const payment = await store.getPayment('mer_order', 'pay_order_test');
    expect(payment?.feeObligationId).toBe('fob_order_test');
    expect(payment?.feePaymentStatus).toBe('FEE_OBLIGATION_RECORDED');
  });
});

describe('QA regression: CUSTOMER_DUAL_INVOICE enum migration', () => {
  it('ships an additive migration adding CUSTOMER_DUAL_INVOICE', () => {
    const migrationDir = join(
      repoRoot,
      'packages/database/prisma/migrations/20261227190000_add_customer_dual_invoice_enum',
    );
    const sqlPath = join(migrationDir, 'migration.sql');
    expect(existsSync(sqlPath)).toBe(true);
    const sql = readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(
      /ALTER TYPE "LightningFeeStrategy" ADD VALUE IF NOT EXISTS 'CUSTOMER_DUAL_INVOICE'/,
    );

    const schema = readFileSync(join(repoRoot, 'packages/database/prisma/schema.prisma'), 'utf8');
    expect(schema).toMatch(/enum LightningFeeStrategy[\s\S]*CUSTOMER_DUAL_INVOICE/);
  });

  it('accepts CUSTOMER_DUAL_INVOICE payments without enum errors', async () => {
    const app = await buildApp({
      store: new MemoryStore(),
      exchangeRateProvider: new MockExchangeRateProvider(9_500_000_00n),
      logger: false,
    });
    try {
      const registered = await app.inject({
        method: 'POST',
        url: '/v1/merchants/register',
        payload: {
          merchantName: 'Dual Invoice Merchant',
          merchantSlug: `dual-${Math.random().toString(36).slice(2, 8)}`,
          email: `dual-${Date.now()}@example.com`,
          password: 'correct-horse-battery',
        },
      });
      expect(registered.statusCode).toBe(201);
      const token = (registered.json() as { tokens: { accessToken: string } }).tokens.accessToken;

      const created = await app.inject({
        method: 'POST',
        url: '/v1/payments',
        headers: {
          authorization: `Bearer ${token}`,
          'idempotency-key': 'dual-invoice-ok',
        },
        payload: {
          amountSats: '100000',
          feeMode: 'CUSTOMER_PAYS',
          railPreference: 'LIGHTNING',
          lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
        },
      });
      expect(created.statusCode).toBe(201);
      const body = created.json() as {
        lightning_fee_strategy: string;
        payment_methods: { lightning: { mode: string } };
      };
      expect(body.lightning_fee_strategy).toBe('CUSTOMER_DUAL_INVOICE');
      expect(body.payment_methods.lightning.mode).toBe('CUSTOMER_DUAL_INVOICE');
    } finally {
      await app.close();
    }
  });
});

describe('QA regression: Business API-key isolation', () => {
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

  async function registerOwner(slug = `iso-${Math.random().toString(36).slice(2, 8)}`) {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Isolation Merchant',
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
        scopes: [...API_KEY_SCOPES],
        isLive: false,
      },
    });
    expect(created.statusCode).toBe(201);
    return created.json() as {
      id: string;
      secret: string;
      label: string | null;
      businessName: string | null;
    };
  }

  it('scopes lists to the calling key and 404s cross-business GETs', async () => {
    const owner = await registerOwner('biz-iso');
    const key1 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Business 1 Key',
      businessName: 'Business 1',
    });
    const key2 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Business 2 Key',
      businessName: 'Business 2',
    });

    const pay1 = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${key1.secret}`,
        'idempotency-key': 'iso-pay-b1',
      },
      payload: { amountSats: '100000', feeMode: 'MERCHANT_PAYS' },
    });
    const pay2 = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${key2.secret}`,
        'idempotency-key': 'iso-pay-b2',
      },
      payload: { amountSats: '200000', feeMode: 'MERCHANT_PAYS' },
    });
    expect(pay1.statusCode).toBe(201);
    expect(pay2.statusCode).toBe(201);
    const payment1Id = (pay1.json() as { id: string }).id;
    const payment2Id = (pay2.json() as { id: string }).id;

    const listAsKey2 = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    expect(listAsKey2.statusCode).toBe(200);
    const key2List = (listAsKey2.json() as { data: Array<{ id: string }> }).data.map((p) => p.id);
    expect(key2List).toEqual([payment2Id]);
    expect(key2List).not.toContain(payment1Id);

    // Foreign ?apiKeyId= is ignored under Business API-key auth.
    const spoofList = await app.inject({
      method: 'GET',
      url: `/v1/payments?apiKeyId=${key1.id}`,
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    expect(spoofList.statusCode).toBe(200);
    expect((spoofList.json() as { data: Array<{ id: string }> }).data.map((p) => p.id)).toEqual([
      payment2Id,
    ]);

    const crossGet = await app.inject({
      method: 'GET',
      url: `/v1/payments/${payment1Id}`,
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    expect(crossGet.statusCode).toBe(404);

    const ownGet = await app.inject({
      method: 'GET',
      url: `/v1/payments/${payment2Id}`,
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    expect(ownGet.statusCode).toBe(200);

    // Dashboard JWT still sees both and can filter by apiKeyId.
    const dashAll = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    const dashIds = (dashAll.json() as { data: Array<{ id: string }> }).data.map((p) => p.id);
    expect(dashIds).toEqual(expect.arrayContaining([payment1Id, payment2Id]));

    const dashFiltered = await app.inject({
      method: 'GET',
      url: `/v1/payments?apiKeyId=${key1.id}`,
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
    });
    expect(
      (dashFiltered.json() as { data: Array<{ id: string }> }).data.map((p) => p.id),
    ).toEqual([payment1Id]);
  });

  it('404s cross-business subscription / layaway / micro-credit access', async () => {
    const owner = await registerOwner('biz-res');
    const key1 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Res Biz 1',
      businessName: 'Business 1',
    });
    const key2 = await createBusinessKey(owner.tokens.accessToken, {
      name: 'Res Biz 2',
      businessName: 'Business 2',
    });

    const plan = await app.inject({
      method: 'POST',
      url: '/v1/plans',
      headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
      payload: {
        name: 'Iso Plan',
        amountMinor: '1000',
        currency: 'USD',
        interval: 'MONTHLY',
        kind: 'RECURRING',
      },
    });
    expect(plan.statusCode).toBe(201);
    const planId = (plan.json() as { id: string }).id;

    const sub1 = await app.inject({
      method: 'POST',
      url: '/v1/subscriptions',
      headers: { authorization: `Bearer ${key1.secret}` },
      payload: { planId, customerRef: 'cust-b1' },
    });
    expect(sub1.statusCode).toBe(201);
    const sub1Id = (sub1.json() as { id: string }).id;

    const lay1 = await app.inject({
      method: 'POST',
      url: '/v1/installment-plans',
      headers: {
        authorization: `Bearer ${key1.secret}`,
        'idempotency-key': 'iso-lay-b1',
      },
      payload: {
        customerRef: 'lay-b1',
        targetAmountMinor: '5000',
        currency: 'USD',
        fxPolicy: 'FIAT_PEGGED_DYNAMIC',
      },
    });
    expect(lay1.statusCode).toBe(201);
    const lay1Id = (lay1.json() as { id: string }).id;

    const mc1 = await app.inject({
      method: 'POST',
      url: '/v1/microcredits/accounts',
      headers: { authorization: `Bearer ${key1.secret}` },
      payload: { customerRef: 'mc-b1' },
    });
    expect(mc1.statusCode).toBe(201);
    const mc1Id = (mc1.json() as { id: string }).id;

    const mc2 = await app.inject({
      method: 'POST',
      url: '/v1/microcredits/accounts',
      headers: { authorization: `Bearer ${key2.secret}` },
      payload: { customerRef: 'mc-b2' },
    });
    expect(mc2.statusCode).toBe(201);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/subscriptions/${sub1Id}`,
          headers: { authorization: `Bearer ${key2.secret}` },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/installment-plans/${lay1Id}`,
          headers: { authorization: `Bearer ${key2.secret}` },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/microcredits/accounts/${mc1Id}`,
          headers: { authorization: `Bearer ${key2.secret}` },
        })
      ).statusCode,
    ).toBe(404);

    const subList = await app.inject({
      method: 'GET',
      url: '/v1/subscriptions',
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    expect((subList.json() as { data: unknown[] }).data).toEqual([]);

    const layList = await app.inject({
      method: 'GET',
      url: '/v1/installment-plans',
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    expect((layList.json() as { data: unknown[] }).data).toEqual([]);

    const mcList = await app.inject({
      method: 'GET',
      url: '/v1/microcredits/accounts',
      headers: { authorization: `Bearer ${key2.secret}` },
    });
    const mcIds = (mcList.json() as { data: Array<{ id: string }> }).data.map((a) => a.id);
    expect(mcIds).not.toContain(mc1Id);

    // Dashboard JWT still sees Business 1 resources.
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/subscriptions/${sub1Id}`,
          headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/installment-plans/${lay1Id}`,
          headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/v1/microcredits/accounts/${mc1Id}`,
          headers: { authorization: `Bearer ${owner.tokens.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);
  });
});

describe('QA regression: Dashboard favicon & brand kit', () => {
  it('ships the full Electric Lightning Conduit favicon / PWA / OG suite', () => {
    const html = readFileSync(join(repoRoot, 'apps/dashboard/index.html'), 'utf8');
    expect(html).toMatch(/rel="icon"[^>]*href="\/favicon\.ico"[^>]*sizes="any"/);
    expect(html).toMatch(/rel="icon"[^>]*type="image\/svg\+xml"[^>]*href="\/favicon\.svg"/);
    expect(html).toMatch(/href="\/favicon-32x32\.png"/);
    expect(html).toMatch(/href="\/favicon-16x16\.png"/);
    expect(html).toMatch(/rel="apple-touch-icon"[^>]*href="\/apple-touch-icon\.png"/);
    expect(html).toMatch(/rel="mask-icon"[^>]*href="\/safari-pinned-tab\.svg"[^>]*color="#090C11"/);
    expect(html).toMatch(/rel="manifest"[^>]*href="\/site\.webmanifest"/);
    expect(html).toMatch(/name="theme-color"[^>]*content="#090C11"/);
    expect(html).toMatch(/name="theme-color"[^>]*content="#FFFFFF"/);
    expect(html).toMatch(/property="og:image"[^>]*content="\/og-image\.png"/);
    expect(html).toMatch(/name="twitter:image"[^>]*content="\/og-image\.png"/);

    const required = [
      'favicon.svg',
      'favicon.ico',
      'favicon-16x16.png',
      'favicon-32x32.png',
      'favicon-48x48.png',
      'apple-touch-icon.png',
      'safari-pinned-tab.svg',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'site.webmanifest',
      'og-image.png',
    ];
    for (const file of required) {
      expect(existsSync(join(repoRoot, 'apps/dashboard/public', file))).toBe(true);
      expect(existsSync(join(repoRoot, 'apps/checkout/public', file))).toBe(true);
    }

    const svg = readFileSync(join(repoRoot, 'apps/dashboard/public/favicon.svg'), 'utf8');
    expect(svg).toMatch(/Satomoto Flow|<svg/);
    expect(svg).toMatch(/prefers-color-scheme:\s*light/);
    expect(svg).toMatch(/rx="22"/);

    const manifest = JSON.parse(
      readFileSync(join(repoRoot, 'apps/dashboard/public/site.webmanifest'), 'utf8'),
    ) as { name: string; short_name: string; theme_color: string; background_color: string; display: string };
    expect(manifest.name).toBe('Satomoto Flow');
    expect(manifest.short_name).toBe('Satomoto');
    expect(manifest.theme_color).toBe('#090C11');
    expect(manifest.background_color).toBe('#090C11');
    expect(manifest.display).toBe('standalone');

    expect(existsSync(join(repoRoot, 'assets/brand/icon-mark-dark.svg'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/icon-mark-light.svg'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/icon-mark-animated-dark.svg'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/icon-mark-animated-light.svg'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/icon-mark-transparent.svg'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/safari-pinned-tab.svg'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/icon-512.png'))).toBe(true);
    expect(existsSync(join(repoRoot, 'assets/brand/README.md'))).toBe(true);
    expect(existsSync(join(repoRoot, 'scripts/generate-brand-icons.mjs'))).toBe(true);

    const checkoutHtml = readFileSync(join(repoRoot, 'apps/checkout/index.html'), 'utf8');
    expect(checkoutHtml).toMatch(/rel="icon"[^>]*href="\/favicon\.ico"/);
    expect(checkoutHtml).toMatch(/rel="manifest"[^>]*href="\/site\.webmanifest"/);
    expect(checkoutHtml).toMatch(/property="og:image"[^>]*content="\/og-image\.png"/);
  });
});
