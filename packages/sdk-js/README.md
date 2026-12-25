# `@satoshiflow/sdk-js`

Public **JavaScript** (ESM + CJS) and **TypeScript** (strict `.d.ts`) client for the SatoshiFlow `/v1` API.

Zero imports from `packages/database`, `apps/api`, blockchain RPC, or macaroons — pure HTTP against the public REST API.

## Install (workspace)

```bash
pnpm add @satoshiflow/sdk-js
```

## JavaScript (ESM)

```js
import { SatoshiFlowClient } from '@satoshiflow/sdk-js';

const client = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY, // sf_test_… or sf_live_…
});

const payment = await client.payments.create({
  amountSats: '10000',
  railPreference: 'AUTO',
  feeMode: 'CUSTOMER_PAYS',
  idempotencyKey: 'order-42-attempt-1',
});

console.log(payment.id, payment.status, payment.checkout_url);
```

## JavaScript (CJS)

```js
const { SatoshiFlowClient } = require('@satoshiflow/sdk-js');

const client = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY,
  baseUrl: 'http://localhost:3000',
});
```

## TypeScript

```ts
import {
  SatoshiFlowClient,
  type PaymentResponse,
  type CreatePaymentInput,
} from '@satoshiflow/sdk-js';

const client = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY!,
});

const input: CreatePaymentInput = {
  amountSats: '10000',
  railPreference: 'AUTO',
  feeMode: 'CUSTOMER_PAYS',
};

const payment: PaymentResponse = await client.payments.create(input);
```

## Resource namespaces

| Namespace | Methods |
| --- | --- |
| `payments` | `create`, `get`, `list`, `cancel`, `getBitcoinPayToMany`, `verifyBitcoinPsbt`, `getLightning` |
| `checkout` | `get`, `buildEventsUrl`, `streamEvents` |
| `webhooks` | `create`, `list`, `delete`, `listDeliveries`, `replayDelivery`, `verifySignature`, `constructEvent` |
| `feeObligations` | `list`, `createSettleInvoice` |
| `ledger` | `listEntries` |
| `reconciliation` | `createRun`, `getRun` |

Notes:

- OpenAPI calls create-payment a “payment intent”; the SDK resource is `payments` (same `/v1/payments`).
- Lightning details live under `payments.getLightning` (not a top-level `lightning` namespace).
- Watch-only wallets / LN node credentials are merchant-dashboard `/v1/wallets` routes — not part of this public payment SDK.

## Sandbox vs live

| Environment | Key prefix | Default base URL |
| --- | --- | --- |
| Sandbox | `sf_test_` | `https://sandbox.api.satoshiflow.dev` |
| Live | `sf_live_` | `https://api.satoshiflow.dev` |

Mismatched key↔URL pairs are rejected unless `allowMismatchedKey: true` (tests / local only).

## Package exports

After `pnpm --filter @satoshiflow/sdk-js build`:

- ESM: `dist/index.js` (`"type": "module"` / `exports.import`)
- CJS: `dist/index.cjs` (`exports.require`)
- Types: `dist/index.d.ts` (strict TypeScript resource namespaces)

## Examples

- [`examples/create-payment.ts`](../../examples/create-payment.ts) — TypeScript
- [`examples/create-payment.mjs`](../../examples/create-payment.mjs) — JavaScript ESM
- [`examples/webhook-handler.ts`](../../examples/webhook-handler.ts)

## Python parity

See [`packages/sdk-python`](../sdk-python/) (`pip install -e packages/sdk-python`) and [SDK_QUICKSTART.md](../../docs/api/SDK_QUICKSTART.md).
