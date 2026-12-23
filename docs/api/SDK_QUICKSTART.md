# `@satoshiflow/sdk-js` Quickstart

Public TypeScript/Node client for the SatoshiFlow `/v1` API. **Zero** imports from `packages/database` or `apps/api` internals.

## Install (workspace)

```bash
pnpm add @satoshiflow/sdk-js
```

## Configure sandbox vs live

| Environment | Key prefix | Default base URL |
| --- | --- | --- |
| Sandbox | `sf_test_` | `https://sandbox.api.satoshiflow.dev` |
| Live | `sf_live_` | `https://api.satoshiflow.dev` |

```ts
import { SatoshiFlowClient } from '@satoshiflow/sdk-js';

// Infers sandbox from sf_test_ prefix
const client = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY!, // sf_test_…
});

// Local Fastify
const local = new SatoshiFlowClient({
  baseUrl: 'http://localhost:3000',
  apiKey: process.env.SATOSHIFLOW_API_KEY!,
});
```

The client rejects `sf_live_` keys pointed at sandbox URLs (and the reverse) unless `allowMismatchedKey: true` (tests only).

## Create a payment (idempotent)

```ts
const payment = await client.payments.create({
  amountSats: '10000',
  railPreference: 'AUTO',
  feeMode: 'CUSTOMER_PAYS',
  // idempotencyKey optional — SDK generates a UUID when omitted
  idempotencyKey: 'order-42-attempt-1',
});

console.log(payment.id, payment.status, payment.checkout_url);
console.log(payment.payment_methods.onchain);
console.log(payment.payment_methods.lightning);
```

Top-level helpers remain for compatibility: `client.createPayment`, `getPayment`, `listPayments`, `cancelPayment`.

## Bitcoin Pay-to-Many & PSBT

```ts
const exportPlan = await client.payments.getBitcoinPayToMany(payment.id);
// exportPlan.bip21_splits_outputs === false; uses_bip70 === false

const verified = await client.payments.verifyBitcoinPsbt(payment.id, {
  psbt: customerSignedPsbtBase64,
});
```

## Lightning details

```ts
const ln = await client.payments.getLightning(payment.id);
// ln.fake_single_payment_split === false
// CUSTOMER_DUAL_INVOICE ⇒ independent_invoices === 2
```

## Public checkout + SSE

```ts
const view = await client.checkout.get(payment.id);
const url = client.checkout.buildEventsUrl(payment.id);

const sub = client.checkout.streamEvents(payment.id, {
  onEvent: (event) => console.log(event.event, event.status),
  onComment: (c) => console.log('keepalive', c),
});
// later: sub.close();
```

## Webhooks

```ts
await client.webhooks.create({
  url: 'https://merchant.example/hooks',
  eventTypes: ['payment.paid', 'fee_obligation.paid'],
});

const event = client.webhooks.constructEvent(rawBody, signatureHeader, endpointSecret);
```

## Fees, ledger, reconciliation

```ts
await client.feeObligations.createSettleInvoice(obligationId);
await client.ledger.listEntries({ limit: 50 });
const run = await client.reconciliation.createRun({});
await client.reconciliation.getRun(run.id);
```

## Retries & errors

- Automatic exponential backoff on **429** and **5xx** for idempotency-safe calls (GET, and POST with `Idempotency-Key`)
- Typed errors: `SatoshiFlowApiError`, `SatoshiFlowAuthError`, `SatoshiFlowNotFoundError`, `SatoshiFlowConflictError`, `SatoshiFlowRateLimitError`, `SatoshiFlowValidationError`, `SatoshiFlowWebhookSignatureError`, `SatoshiFlowNetworkError`

## Examples

- [`examples/create-payment.ts`](../../examples/create-payment.ts)
- [`examples/webhook-handler.ts`](../../examples/webhook-handler.ts)

## Further reading

- [API_REFERENCE.md](./API_REFERENCE.md)
- [WEBHOOKS_GUIDE.md](./WEBHOOKS_GUIDE.md)
- [INTEGRATION_CONTRACTS.md](../architecture/INTEGRATION_CONTRACTS.md)
