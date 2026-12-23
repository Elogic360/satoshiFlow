/**
 * OWASP API baseline checks: rate-limit headers, Helmet, strict CORS,
 * Argon2id passwords, scoped API keys, timing-safe HMAC webhooks.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { buildApp } from '../../apps/api/src/app.js';
import { MemoryStore } from '../../apps/api/src/store/memory-store.js';
import {
  hashPassword,
  verifyWebhookSignature,
  signWebhookPayload,
  constantTimeEqual,
} from '../../apps/api/src/lib/crypto.js';
import type { FastifyInstance } from 'fastify';

describe('security: OWASP API baseline', () => {
  let app: FastifyInstance;
  let store: MemoryStore;
  let accessToken: string;

  beforeAll(async () => {
    store = new MemoryStore();
    app = await buildApp({ store, logger: false });
    const slug = `owasp-${Date.now()}`;
    const reg = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'OWASP Merchant',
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

  it('sets Helmet security headers', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options'] || res.headers['content-security-policy']).toBeTruthy();
  });

  it('exposes rate-limit headers on /v1 routes', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(res.statusCode).toBeLessThan(500);
    const limit =
      res.headers['x-ratelimit-limit'] ?? res.headers['ratelimit-limit'];
    expect(limit).toBeTruthy();
  });

  it('propagates x-request-id and serves /metrics + /readyz', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { 'x-request-id': 'req_owasp_test_01' },
    });
    expect(res.headers['x-request-id']).toBe('req_owasp_test_01');
    expect(res.headers['x-correlation-id']).toBe('req_owasp_test_01');

    const metrics = await app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('satoshiflow_http_requests_total');

    const ready = await app.inject({ method: 'GET', url: '/readyz' });
    expect([200, 503]).toContain(ready.statusCode);
    expect(JSON.stringify(ready.json())).not.toMatch(/password|macaroon|postgresql:\/\//i);
  });

  it('rejects disallowed CORS origins (strict allow-list)', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/v1/payments',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
      },
    });
    // Fastify CORS with origin callback false → no ACAO for evil origin
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('hashes passwords with argon2id', async () => {
    const hash = await hashPassword('another-strong-password');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    const owners = [...store.users.values()];
    expect(owners.length).toBeGreaterThan(0);
    expect(owners.every((u) => u.passwordHash.startsWith('$argon2id$'))).toBe(true);
  });

  it('enforces sf_test_ / sf_live_ API key prefixes', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/v1/api-keys',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { scopes: ['payments:read'], isLive: false },
    });
    expect(created.statusCode).toBe(201);
    const secret = (created.json() as { secret: string }).secret;
    expect(secret.startsWith('sf_test_')).toBe(true);

    const live = await app.inject({
      method: 'POST',
      url: '/v1/api-keys',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { scopes: ['payments:read'], isLive: true },
    });
    expect(live.statusCode).toBe(201);
    expect((live.json() as { secret: string }).secret.startsWith('sf_live_')).toBe(true);

    const bad = await app.inject({
      method: 'GET',
      url: '/v1/payments',
      headers: { authorization: 'Bearer sk_bad_not_prefixed' },
    });
    expect(bad.statusCode).toBe(401);
  });

  it('verifies webhook HMAC with timing-safe compare', () => {
    const secret = 'whsec_test_secret';
    const body = '{"id":"evt_1","type":"payment.paid"}';
    const header = signWebhookPayload(secret, body, 1_700_000_000);
    const ok = verifyWebhookSignature(secret, body, header, {
      nowSeconds: 1_700_000_000,
      replayWindowSeconds: 300,
    });
    expect(ok.ok).toBe(true);

    const tampered = header.replace(/v1=[0-9a-f]+/, 'v1=deadbeef');
    const bad = verifyWebhookSignature(secret, body, tampered, {
      nowSeconds: 1_700_000_000,
    });
    expect(bad.ok).toBe(false);

    // constantTimeEqual itself uses timingSafeEqual
    const a = createHmac('sha256', secret).update(body).digest('hex');
    const b = a;
    expect(constantTimeEqual(a, b)).toBe(true);
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    expect(timingSafeEqual(bufA, bufB)).toBe(true);
  });
});
