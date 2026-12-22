/**
 * Phase 9 gated E2E: Satoshi Store order → SatoshiFlow payment → (optional) real
 * regtest payment → verified webhook → store PAID + receipt unlock.
 *
 * Gate: RUN_REGTEST_E2E=1 (skipped otherwise).
 *
 * Required env when enabled:
 *   SATOSHIFLOW_API_URL, SATOSHIFLOW_API_KEY, SATOSHIFLOW_WEBHOOK_SECRET
 * Optional:
 *   SATOSHIFLOW_CHECKOUT_BASE_URL, LND_CUSTOMER_REST_URL + macaroon for live pay
 */
import { describe, expect, it } from 'vitest';
import { signWebhookPayload, SatoshiFlowClient } from '@satoshiflow/sdk-js';
import { buildStoreApp } from '../../apps/satoshi-store/src/app.js';
import { loadStoreConfig } from '../../apps/satoshi-store/src/config.js';
import { StoreRepository } from '../../apps/satoshi-store/src/repository.js';

const enabled = process.env['RUN_REGTEST_E2E'] === '1';

describe.skipIf(!enabled)('Satoshi Store regtest E2E (RUN_REGTEST_E2E=1)', () => {
  it('creates payment via sdk-js, accepts verified webhook, unlocks receipt', async () => {
    const apiUrl = process.env['SATOSHIFLOW_API_URL'] ?? 'http://127.0.0.1:3000';
    const apiKey = process.env['SATOSHIFLOW_API_KEY'];
    const webhookSecret = process.env['SATOSHIFLOW_WEBHOOK_SECRET'];
    if (!apiKey || !webhookSecret) {
      throw new Error(
        'RUN_REGTEST_E2E=1 requires SATOSHIFLOW_API_KEY and SATOSHIFLOW_WEBHOOK_SECRET',
      );
    }

    const health = await fetch(`${apiUrl.replace(/\/$/, '')}/health`).catch(() => null);
    if (!health?.ok) {
      throw new Error(`SatoshiFlow API not reachable at ${apiUrl}/health`);
    }

    const config = loadStoreConfig({
      PORT: '0',
      SATOSHIFLOW_API_URL: apiUrl,
      SATOSHIFLOW_API_KEY: apiKey,
      SATOSHIFLOW_WEBHOOK_SECRET: webhookSecret,
      SATOSHIFLOW_CHECKOUT_BASE_URL:
        process.env['SATOSHIFLOW_CHECKOUT_BASE_URL'] ?? 'http://localhost:5173',
      SATOSHI_STORE_PUBLIC_URL:
        process.env['SATOSHI_STORE_PUBLIC_URL'] ?? 'http://127.0.0.1:4010',
    });

    const app = await buildStoreApp({
      config,
      repository: new StoreRepository(),
      serveStatic: false,
    });

    const created = await app.inject({
      method: 'POST',
      url: '/api/orders',
      payload: { items: [{ sku: 'btc-whitepaper', quantity: 1 }] },
    });
    expect(created.statusCode).toBe(200);
    const order = (
      created.json() as {
        data: { id: string; paymentIntentId: string; status: string; checkoutUrl: string };
      }
    ).data;
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.paymentIntentId).toMatch(/^pay_/);
    expect(order.checkoutUrl).toContain(order.paymentIntentId);

    // Confirm the payment exists on the platform via public SDK (no internals).
    const client = new SatoshiFlowClient({
      baseUrl: apiUrl,
      apiKey,
      allowMismatchedKey: true,
    });
    const payment = await client.payments.get(order.paymentIntentId);
    expect(payment.id).toBe(order.paymentIntentId);

    // Attempt real Lightning settle when customer LND is configured; otherwise
    // synthesize a platform-shaped signed webhook (still HMAC-verified by the store).
    const paidViaNode = await tryPayLightningIfConfigured(payment);
    if (!paidViaNode) {
      const now = Math.floor(Date.now() / 1000);
      const detectedBody = JSON.stringify({
        id: `evt_e2e_detected_${order.id}`,
        type: 'payment.payment_detected',
        created_at: new Date().toISOString(),
        data: { payment_id: order.paymentIntentId, status: 'PAYMENT_DETECTED' },
      });
      const detected = await app.inject({
        method: 'POST',
        url: '/api/webhooks/satoshiflow',
        headers: {
          'content-type': 'application/json',
          'x-satoshiflow-signature': signWebhookPayload(webhookSecret, detectedBody, now),
        },
        payload: detectedBody,
      });
      expect(detected.statusCode).toBe(200);

      const mid = await app.inject({ method: 'GET', url: `/api/orders/${order.id}` });
      expect((mid.json() as { data: { status: string } }).data.status).toBe('PAYMENT_DETECTED');
      expect(
        (await app.inject({ method: 'GET', url: `/api/orders/${order.id}/download` })).statusCode,
      ).toBe(403);

      const paidBody = JSON.stringify({
        id: `evt_e2e_paid_${order.id}`,
        type: 'payment.paid',
        created_at: new Date().toISOString(),
        data: { payment_id: order.paymentIntentId, status: 'PAID' },
      });
      const paid = await app.inject({
        method: 'POST',
        url: '/api/webhooks/satoshiflow',
        headers: {
          'content-type': 'application/json',
          'x-satoshiflow-signature': signWebhookPayload(webhookSecret, paidBody, now),
        },
        payload: paidBody,
      });
      expect(paid.statusCode).toBe(200);
    } else {
      // Poll store until worker-delivered webhook marks PAID (up to ~90s).
      const deadline = Date.now() + 90_000;
      let status = 'PENDING_PAYMENT';
      while (Date.now() < deadline) {
        const current = await app.inject({ method: 'GET', url: `/api/orders/${order.id}` });
        status = (current.json() as { data: { status: string } }).data.status;
        if (status === 'PAID') break;
        await new Promise((r) => setTimeout(r, 2000));
      }
      expect(status).toBe('PAID');
    }

    const finalOrder = await app.inject({ method: 'GET', url: `/api/orders/${order.id}` });
    expect((finalOrder.json() as { data: { status: string } }).data.status).toBe('PAID');

    const download = await app.inject({
      method: 'GET',
      url: `/api/orders/${order.id}/download`,
    });
    expect(download.statusCode).toBe(200);
    expect(
      (download.json() as { data: { receiptCode: string } }).data.receiptCode.length,
    ).toBeGreaterThan(8);

    await app.close();
  }, 120_000);
});

async function tryPayLightningIfConfigured(payment: {
  id: string;
  payment_methods: { lightning: Record<string, unknown> | null };
}): Promise<boolean> {
  const rest = process.env['LND_CUSTOMER_REST_URL'];
  const macaroon =
    process.env['LND_CUSTOMER_MACAROON_HEX'] ?? process.env['LND_MACAROON_HEX'];
  if (!rest || !macaroon) {
    return false;
  }

  const bolt11 =
    (payment.payment_methods.lightning?.['payment_request'] as string | undefined) ??
    (payment.payment_methods.lightning?.['merchant'] as { payment_request?: string } | undefined)
      ?.payment_request;
  if (!bolt11) {
    return false;
  }

  const response = await fetch(`${rest.replace(/\/$/, '')}/v1/channels/transactions`, {
    method: 'POST',
    headers: {
      'Grpc-Metadata-macaroon': macaroon,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ payment_request: bolt11 }),
  });
  return response.ok;
}
