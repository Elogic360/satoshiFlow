/**
 * Concurrency & idempotency stress:
 * - concurrent duplicate Idempotency-Key payment creates
 * - concurrent duplicate webhook deliveries
 * - concurrent ledger double-entry postings
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  seedDevLedgerFixtures,
} from '@satoshiflow/database';
import { buildApp } from '../../apps/api/src/app.js';
import { MemoryStore } from '../../apps/api/src/store/memory-store.js';
import { deliverWebhookJob } from '../../apps/worker/src/webhook-worker.js';
import type { FastifyInstance } from 'fastify';
import type { Job } from 'bullmq';

describe('security: concurrency & idempotency', () => {
  let app: FastifyInstance;
  let store: MemoryStore;
  let accessToken: string;

  beforeAll(async () => {
    store = new MemoryStore();
    app = await buildApp({ store, logger: false });
    const slug = `conc-${Date.now()}`;
    const reg = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Concurrency Co',
        merchantSlug: slug,
        email: `${slug}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    expect(reg.statusCode).toBe(201);
    accessToken = (reg.json() as { tokens: { accessToken: string } }).tokens.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('concurrent duplicate Idempotency-Key creates return the same payment id', async () => {
    const key = `idem-stress-${Date.now()}`;
    const payload = { amountSats: '25000', railPreference: 'ONCHAIN' as const };

    // Seed the idempotency record with a single create, then hammer replays.
    const first = await app.inject({
      method: 'POST',
      url: '/v1/payments',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'idempotency-key': key,
      },
      payload,
    });
    expect(first.statusCode).toBe(201);
    const paymentId = (first.json() as { id: string }).id;

    const results = await Promise.all(
      Array.from({ length: 16 }, () =>
        app.inject({
          method: 'POST',
          url: '/v1/payments',
          headers: {
            authorization: `Bearer ${accessToken}`,
            'idempotency-key': key,
          },
          payload,
        }),
      ),
    );

    expect(results.every((r) => r.statusCode === 201 || r.statusCode === 200)).toBe(true);
    const ids = new Set(results.map((r) => (r.json() as { id: string }).id));
    expect(ids).toEqual(new Set([paymentId]));

    const list = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const data = (list.json() as { data: { id: string; idempotency_key?: string }[] }).data;
    expect(data.filter((p) => p.id === paymentId)).toHaveLength(1);
  });

  it('concurrent duplicate webhook deliveries are safe (at-least-once)', async () => {
    let hits = 0;
    const fetchImpl: typeof fetch = async () => {
      hits += 1;
      return new Response('ok', { status: 200 });
    };

    const job = {
      data: {
        deliveryId: 'dlv_conc_1',
        endpointId: 'ep_1',
        url: 'https://merchant.example/hooks',
        secret: 'whsec_conc',
        eventType: 'payment.paid',
        rawBody: '{"id":"evt_conc","type":"payment.paid"}',
        attempt: 1,
        correlationId: 'req_conc_webhook',
      },
      attemptsMade: 0,
    } as Job<(typeof job)['data']>;

    const runs = await Promise.all(
      Array.from({ length: 8 }, () => deliverWebhookJob(job, fetchImpl)),
    );
    expect(runs.every((r) => r.statusCode === 200)).toBe(true);
    expect(hits).toBe(8);
  });

  it('concurrent identical ledger posts are idempotent (single journal)', async () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    const input = {
      idempotencyKey: `conc-ledger-${Date.now()}`,
      journalCode: 'SETTLEMENT_DUAL' as const,
      paymentIntentId: 'pay_conc',
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'DEBIT' as const,
          amountSats: 10_000n,
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'CREDIT' as const,
          amountSats: 10_000n,
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
          direction: 'DEBIT' as const,
          amountSats: 50n,
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
          direction: 'CREDIT' as const,
          amountSats: 50n,
        },
      ],
    };

    const results = await Promise.all(
      Array.from({ length: 20 }, async () => ledger.postJournalEntry(input)),
    );

    const posted = results.filter((r) => r.status === 'posted');
    const duplicates = results.filter((r) => r.status === 'duplicate');
    expect(posted.length).toBe(1);
    expect(duplicates.length).toBe(19);
    expect(new Set(results.map((r) => r.entry.id)).size).toBe(1);
    expect(ledger.accountBalanceSats(merchantDirectReceiptCode(merchantId))).toBe(10_000n);
    expect(ledger.accountBalanceSats(PLATFORM_ACCOUNT_CODES.FEE_ASSET)).toBe(50n);
  });
});
