/**
 * Create a non-custodial SatoshiFlow payment via @satoshiflow/sdk-js.
 *
 * Required env:
 *   SATOSHIFLOW_API_KEY  — sf_test_… (sandbox) or sf_live_…
 * Optional:
 *   SATOSHIFLOW_BASE_URL — defaults from key prefix; use http://localhost:3000 for local API
 *
 * Run (from repo root after pnpm install):
 *   pnpm exec tsx examples/create-payment.ts
 */
import { SatoshiFlowApiError, SatoshiFlowClient } from '@satoshiflow/sdk-js';

async function main(): Promise<void> {
  const apiKey = process.env['SATOSHIFLOW_API_KEY'];
  if (!apiKey) {
    throw new Error('Set SATOSHIFLOW_API_KEY to an sf_test_ or sf_live_ key');
  }

  const baseUrl = process.env['SATOSHIFLOW_BASE_URL'];
  const client = new SatoshiFlowClient({
    apiKey,
    ...(baseUrl !== undefined ? { baseUrl } : {}),
  });

  const payment = await client.payments.create({
    amountSats: '10000',
    currency: 'USD',
    railPreference: 'AUTO',
    feeMode: 'CUSTOMER_PAYS',
    lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
    externalOrderId: `example-${Date.now()}`,
    // Explicit key recommended for order retries; omit to auto-generate UUID
    idempotencyKey: `example-create-${Date.now()}`,
  });

  process.stdout.write(
    JSON.stringify(
      {
        id: payment.id,
        status: payment.status,
        checkout_url: payment.checkout_url,
        fee_details: payment.fee_details,
        onchain: payment.payment_methods.onchain,
        lightning: payment.payment_methods.lightning,
        events_url: client.checkout.buildEventsUrl(payment.id),
      },
      null,
      2,
    ) + '\n',
  );
}

main().catch((error: unknown) => {
  if (error instanceof SatoshiFlowApiError) {
    console.error(error.name, error.status, error.code, error.message, error.body);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
