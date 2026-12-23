/**
 * Minimal webhook verifier using @satoshiflow/sdk-js constructEvent.
 *
 * Required env:
 *   SATOSHIFLOW_WEBHOOK_SECRET — secret returned once from POST /v1/webhooks
 *
 * This example verifies a raw body + signature header (as your HTTP framework
 * should expose them). It does not hardcode secrets or invent endpoints.
 *
 * Run:
 *   SATOSHIFLOW_WEBHOOK_SECRET=whsec_… pnpm exec tsx examples/webhook-handler.ts
 *
 * For a real server, wire `handleWebhook` into Fastify/Express with raw body parsing.
 */
import {
  SatoshiFlowClient,
  SatoshiFlowWebhookSignatureError,
  signWebhookPayload,
  type WebhookEnvelope,
} from '@satoshiflow/sdk-js';

export function handleWebhook(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
): WebhookEnvelope {
  if (!signatureHeader) {
    throw new SatoshiFlowWebhookSignatureError('Missing X-SatoshiFlow-Signature header');
  }
  return SatoshiFlowClient.constructEvent(rawBody, signatureHeader, secret);
}

export function dispatch(event: WebhookEnvelope): void {
  switch (event.type) {
    case 'payment.paid':
      process.stdout.write(`fulfill order for ${String(event.data['payment_id'])}\n`);
      break;
    case 'payment.expired':
      process.stdout.write(`mark expired ${String(event.data['payment_id'])}\n`);
      break;
    case 'fee_obligation.paid':
      process.stdout.write(`fee obligation settled\n`);
      break;
    default:
      process.stdout.write(`ignored event ${event.type}\n`);
  }
}

async function demo(): Promise<void> {
  const secret = process.env['SATOSHIFLOW_WEBHOOK_SECRET'];
  if (!secret) {
    throw new Error('Set SATOSHIFLOW_WEBHOOK_SECRET from your webhook endpoint create response');
  }

  // Local self-check: sign a sample envelope the same way SatoshiFlow workers do.
  // In production, rawBody and signature come from the HTTP request.
  const envelope = {
    id: 'evt_example',
    type: 'payment.paid' as const,
    created_at: new Date().toISOString(),
    data: {
      payment_id: 'pay_example',
      status: 'PAID',
      merchant_settlement: {},
      fee_settlement: {},
    },
  };
  const rawBody = JSON.stringify(envelope);
  const now = Math.floor(Date.now() / 1000);
  const signature = signWebhookPayload(secret, rawBody, now);

  const event = handleWebhook(rawBody, signature, secret);
  dispatch(event);
}

demo().catch((error: unknown) => {
  if (error instanceof SatoshiFlowWebhookSignatureError) {
    console.error('signature rejected:', error.message);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
