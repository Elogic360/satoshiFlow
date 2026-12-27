import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppServices } from './app.js';
import { MemoryStore } from './store/memory-store.js';
import { MockExchangeRateProvider } from './services/exchange-rate.js';
import { idempotencyKeySchema } from '@satoshiflow/validation';
import { readOptionalTlsCertPem } from './lib/lnd-tls.js';

const here = dirname(fileURLToPath(import.meta.url));

function readSrc(relativeFromApiSrc: string): string {
  return readFileSync(join(here, relativeFromApiSrc), 'utf8');
}

describe('Phase 12 runtime bug contracts', () => {
  it('never embeds colon characters in BullMQ custom jobId values', () => {
    const sources = [
      readSrc('services/bitcoin-rail.ts'),
      readSrc('services/lightning-rail.ts'),
      readSrc('services/outbox-writer.ts'),
      readSrc('services/webhooks.ts'),
      readSrc('../../worker/src/outbox/relay-worker.ts'),
    ];
    const jobIdPattern = /jobId:\s*(`[^`]+`|'[^']+'|"[^"]+")/g;
    const found: string[] = [];
    for (const source of sources) {
      for (const match of source.matchAll(jobIdPattern)) {
        found.push(match[1] ?? '');
      }
    }
    expect(found.length).toBeGreaterThan(0);
    for (const jobId of found) {
      expect(jobId.includes(':'), `jobId must not contain ':': ${jobId}`).toBe(false);
    }
  });

  it('accepts URL-safe layaway idempotency keys used by Satoshi Store and SDKs', () => {
    const storeKey = 'layaway-small-book-cust_1'.replace(/[^A-Za-z0-9._~-]+/g, '-');
    expect(idempotencyKeySchema.parse(storeKey)).toBe(storeKey);
    expect(idempotencyKeySchema.parse('550e8400-e29b-41d4-a716-446655440000')).toBeTruthy();
    expect(() => idempotencyKeySchema.parse('layaway:sku:customer@example.com')).toThrow();
  });

  it('fails loudly when LND_TLS_CERT_PATH is set but unreadable', () => {
    expect(readOptionalTlsCertPem(undefined)).toBeUndefined();
    expect(() => readOptionalTlsCertPem('/tmp/satoshiflow-missing-lnd-tls.cert')).toThrow(
      /LND_TLS_CERT_PATH is set but unreadable/,
    );
  });
});

describe('Layaway idempotency HTTP acceptance', () => {
  let app: FastifyInstance & { services: AppServices };

  beforeAll(async () => {
    app = await buildApp({
      store: new MemoryStore(),
      exchangeRateProvider: new MockExchangeRateProvider(9_500_000_00n),
      logger: false,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates a layaway plan when Idempotency-Key is URL-safe', async () => {
    const registered = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Layaway Merchant',
        merchantSlug: `lay-${Math.random().toString(36).slice(2, 8)}`,
        email: `lay-${Date.now()}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    expect(registered.statusCode).toBe(201);
    const token = (registered.json() as { tokens: { accessToken: string } }).tokens.accessToken;
    const created = await app.inject({
      method: 'POST',
      url: '/v1/installment-plans',
      headers: {
        authorization: `Bearer ${token}`,
        'idempotency-key': 'layaway-small-book-cust_1',
      },
      payload: {
        customerRef: 'cust_1',
        targetAmountMinor: '1000',
        currency: 'USD',
        fxPolicy: 'FIAT_PEGGED_DYNAMIC',
      },
    });
    expect(created.statusCode).toBe(201);
    expect((created.json() as { id: string }).id).toBeTruthy();
  });
});
