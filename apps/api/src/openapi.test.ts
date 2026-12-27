import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { buildOpenApiDocument } from './openapi.js';

const REQUIRED_PATHS = [
  '/health',
  '/health/live',
  '/health/ready',
  '/v1/openapi.json',
  '/v1/merchants/register',
  '/v1/auth/login',
  '/v1/auth/refresh',
  '/v1/api-keys',
  '/v1/wallets/onchain',
  '/v1/wallets/lightning',
  '/v1/payments',
  '/v1/payments/{id}',
  '/v1/payments/{id}/cancel',
  '/v1/payments/{id}/bitcoin/pay-to-many',
  '/v1/payments/{id}/bitcoin/verify-psbt',
  '/v1/payments/{id}/lightning',
  '/v1/checkout/{token}',
  '/v1/checkout/{token}/events',
  '/v1/fee-obligations',
  '/v1/fee-obligations/{id}/settle-invoice',
  '/v1/microcredits/accounts',
  '/v1/microcredits/accounts/{id}',
  '/v1/microcredits/accounts/{id}/topup',
  '/v1/microcredits/accounts/{id}/debit',
  '/v1/ledger/entries',
  '/v1/webhooks',
  '/v1/webhooks/endpoints',
  '/v1/webhooks/{id}',
  '/v1/webhooks/deliveries',
  '/v1/webhooks/deliveries/{id}/replay',
  '/v1/reconciliation/by-api-key',
  '/v1/reconciliation/runs',
  '/v1/reconciliation/runs/{id}',
  '/v1/plans',
  '/v1/plans/{id}',
  '/v1/mandates',
  '/v1/mandates/{id}',
  '/v1/mandates/{id}/revoke',
  '/v1/mandates/{id}/pause',
  '/v1/mandates/{id}/resume',
  '/v1/subscriptions',
  '/v1/subscriptions/{id}',
  '/v1/subscriptions/{id}/pause',
  '/v1/subscriptions/{id}/resume',
  '/v1/subscriptions/{id}/cancel',
  '/v1/subscriptions/{id}/renew',
  '/v1/installment-plans',
  '/v1/installment-plans/{id}',
  '/v1/installment-plans/{id}/payments',
  '/v1/installment-plans/{id}/settle',
  '/v1/installment-plans/{id}/cancel',
  '/v1/installment-plans/{id}/expire',
] as const;

describe('OpenAPI 3.1 document', () => {
  it('exposes openapi 3.1 with BearerAuth and ApiKeyAuth', () => {
    const doc = buildOpenApiDocument();
    expect(doc['openapi']).toBe('3.1.0');
    const components = doc['components'] as {
      securitySchemes: Record<string, unknown>;
      schemas: Record<string, unknown>;
    };
    expect(components.securitySchemes).toHaveProperty('BearerAuth');
    expect(components.securitySchemes).toHaveProperty('ApiKeyAuth');
    expect(Object.keys(components.schemas).length).toBeGreaterThan(10);
  });

  it('documents all live Phase 3–6 /v1 routes', () => {
    const doc = buildOpenApiDocument();
    const paths = doc['paths'] as Record<string, unknown>;
    for (const path of REQUIRED_PATHS) {
      expect(paths, `missing path ${path}`).toHaveProperty(path);
    }
  });

  it('matches GET /v1/openapi.json from the Fastify app', async () => {
    const app = await buildApp({ logger: false });
    try {
      const response = await app.inject({ method: 'GET', url: '/v1/openapi.json' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(buildOpenApiDocument());
    } finally {
      await app.close();
    }
  });

  it('is a structurally valid OpenAPI 3.1 object', () => {
    const doc = buildOpenApiDocument() as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
      components: {
        securitySchemes: Record<string, unknown>;
        schemas: Record<string, unknown>;
      };
    };
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.title.length).toBeGreaterThan(0);
    expect(doc.info.version.length).toBeGreaterThan(0);
    expect(Object.keys(doc.paths).length).toBeGreaterThan(0);
    expect(doc.components.securitySchemes['BearerAuth']).toBeTruthy();
    expect(doc.components.securitySchemes['ApiKeyAuth']).toBeTruthy();
    expect(doc.components.schemas['ErrorEnvelope']).toBeTruthy();
    expect(doc.components.schemas['PaymentResponse']).toBeTruthy();
    expect(doc.components.schemas['WebhookEnvelope']).toBeTruthy();

    for (const [path, methods] of Object.entries(doc.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        if (method.startsWith('x-')) continue;
        expect(operation.responses, `${method.toUpperCase()} ${path} missing responses`).toBeTruthy();
      }
    }
  });
});
