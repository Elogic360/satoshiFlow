# SatoshiFlow SDK Quickstart (JavaScript, TypeScript & Python)

Public clients for the SatoshiFlow `/v1` API. **Zero** imports from `packages/database` or `apps/api` internals — pure HTTP against the public REST API.

| SDK | Package | Runtime |
| --- | --- | --- |
| JavaScript (ESM + CJS) | [`@satoshiflow/sdk-js`](../../packages/sdk-js/) | Node ≥ 20 |
| TypeScript (strict `.d.ts`) | same `@satoshiflow/sdk-js` | Node ≥ 20 |
| Python 3.10+ | [`satoshiflow`](../../packages/sdk-python/) | CPython 3.10+ (stdlib `urllib`) |

Shared resource surface (JS camelCase / Python snake_case):

| JS / TS | Python | Notes |
| --- | --- | --- |
| `client.payments` | `client.payments` | OpenAPI “payment intents” → `/v1/payments` |
| `client.checkout` | `client.checkout` | Public view + SSE URL |
| `client.webhooks` | `client.webhooks` | CRUD + HMAC `constructEvent` / `construct_event` |
| `client.feeObligations` | `client.fee_obligations` | List + settle invoice |
| `client.ledger` | `client.ledger` | Journal entries |
| `client.reconciliation` | `client.reconciliation` | Create / get runs |
| `payments.getLightning` | `payments.get_lightning` | Not a top-level `lightning` namespace |
| — | — | Watch-only `wallets` are dashboard `/v1/wallets` (not in payment SDKs) |

---

## JavaScript / TypeScript (`@satoshiflow/sdk-js`)

### Install (workspace)

```bash
pnpm add @satoshiflow/sdk-js
pnpm --filter @satoshiflow/sdk-js build   # emits ESM + CJS + .d.ts
```

### Configure sandbox vs live

| Environment | Key prefix | Default base URL |
| --- | --- | --- |
| Sandbox | `sf_test_` | `https://sandbox.api.satoshiflow.dev` |
| Live | `sf_live_` | `https://api.satoshiflow.dev` |

#### TypeScript

```ts
import { SatoshiFlowClient, type PaymentResponse } from '@satoshiflow/sdk-js';

const client = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY!, // sf_test_…
});

const payment: PaymentResponse = await client.payments.create({
  amountSats: '10000',
  railPreference: 'AUTO',
  feeMode: 'CUSTOMER_PAYS',
  idempotencyKey: 'order-42-attempt-1',
});
```

#### JavaScript (ESM)

```js
import { SatoshiFlowClient } from '@satoshiflow/sdk-js';

const client = new SatoshiFlowClient({
  apiKey: process.env.SATOSHIFLOW_API_KEY,
  baseUrl: 'http://localhost:3000', // local Fastify
});

const payment = await client.payments.create({
  amountSats: '10000',
  railPreference: 'AUTO',
  feeMode: 'CUSTOMER_PAYS',
});
```

#### JavaScript (CJS)

```js
const { SatoshiFlowClient } = require('@satoshiflow/sdk-js');

const client = new SatoshiFlowClient({ apiKey: process.env.SATOSHIFLOW_API_KEY });
```

The client rejects `sf_live_` keys pointed at sandbox URLs (and the reverse) unless `allowMismatchedKey: true` (tests only).

### Create a payment (idempotent)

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

### Bitcoin Pay-to-Many & PSBT

```ts
const exportPlan = await client.payments.getBitcoinPayToMany(payment.id);
// exportPlan.bip21_splits_outputs === false; uses_bip70 === false

const verified = await client.payments.verifyBitcoinPsbt(payment.id, {
  psbt: customerSignedPsbtBase64,
});
```

### Lightning details

```ts
const ln = await client.payments.getLightning(payment.id);
// ln.fake_single_payment_split === false
// CUSTOMER_DUAL_INVOICE ⇒ independent_invoices === 2
```

### Public checkout + SSE

```ts
const view = await client.checkout.get(payment.id);
const url = client.checkout.buildEventsUrl(payment.id);

const sub = client.checkout.streamEvents(payment.id, {
  onEvent: (event) => console.log(event.event, event.status),
  onComment: (c) => console.log('keepalive', c),
});
// later: sub.close();
```

### Webhooks

```ts
await client.webhooks.create({
  url: 'https://merchant.example/hooks',
  eventTypes: ['payment.paid', 'fee_obligation.paid'],
});

const event = client.webhooks.constructEvent(rawBody, signatureHeader, endpointSecret);
```

### Fees, ledger, reconciliation

```ts
await client.feeObligations.createSettleInvoice(obligationId);
await client.ledger.listEntries({ limit: 50 });
const run = await client.reconciliation.createRun({});
await client.reconciliation.getRun(run.id);
```

### Retries & errors

- Automatic exponential backoff on **429** and **5xx** for idempotency-safe calls (GET, and POST with `Idempotency-Key`)
- Typed errors: `SatoshiFlowApiError`, `SatoshiFlowAuthError`, `SatoshiFlowNotFoundError`, `SatoshiFlowConflictError`, `SatoshiFlowRateLimitError`, `SatoshiFlowValidationError`, `SatoshiFlowWebhookSignatureError`, `SatoshiFlowNetworkError`

### JS / TS examples

- [`examples/create-payment.ts`](../../examples/create-payment.ts) — TypeScript
- [`examples/create-payment.mjs`](../../examples/create-payment.mjs) — JavaScript ESM
- [`examples/webhook-handler.ts`](../../examples/webhook-handler.ts)

---

## Python (`satoshiflow`)

### Install

```bash
cd packages/sdk-python
pip install -e ".[dev]"
```

### Configure & create a payment

```python
import os
from satoshiflow import SatoshiFlowClient

client = SatoshiFlowClient(
    api_key=os.environ["SATOSHIFLOW_API_KEY"],  # sf_test_… or sf_live_…
    # base_url="http://localhost:3000",  # local Fastify
)

payment = client.payments.create(
    amount_sats="10000",
    rail_preference="AUTO",
    fee_mode="CUSTOMER_PAYS",
    idempotency_key="order-42-attempt-1",
)
print(payment["id"], payment["status"], payment.get("checkout_url"))
```

Request bodies use the same camelCase JSON keys as the REST API (`amountSats`, `eventTypes`, …). Python helpers accept snake_case keyword arguments and map them.

### Bitcoin, Lightning, checkout, webhooks

```python
export_plan = client.payments.get_bitcoin_pay_to_many(payment["id"])
verified = client.payments.verify_bitcoin_psbt(payment["id"], psbt=signed_psbt_b64)
ln = client.payments.get_lightning(payment["id"])
assert ln["fake_single_payment_split"] is False

view = client.checkout.get(payment["id"])
events_url = client.checkout.build_events_url(payment["id"])

client.webhooks.create(
    url="https://merchant.example/hooks",
    event_types=["payment.paid", "fee_obligation.paid"],
)
event = client.webhooks.construct_event(raw_body, signature_header, endpoint_secret)
# timing-safe hmac.compare_digest; default 300s replay window
```

### Fees, ledger, reconciliation

```python
client.fee_obligations.create_settle_invoice(obligation_id)
client.ledger.list_entries(limit=50)
run = client.reconciliation.create_run()
client.reconciliation.get_run(run["id"])
```

### Retries & errors

Same policy as the JS SDK: exponential backoff on idempotent 429/5xx; typed exceptions (`SatoshiFlowApiError`, `SatoshiFlowAuthError`, `SatoshiFlowNotFoundError`, `SatoshiFlowConflictError`, `SatoshiFlowRateLimitError`, `SatoshiFlowValidationError`, `SatoshiFlowWebhookSignatureError`, `SatoshiFlowNetworkError`).

### Python examples & tests

- [`packages/sdk-python/examples/create_payment.py`](../../packages/sdk-python/examples/create_payment.py)
- [`packages/sdk-python/examples/webhook_handler.py`](../../packages/sdk-python/examples/webhook_handler.py)
- `cd packages/sdk-python && pytest`

---

## Further reading

- [API_REFERENCE.md](./API_REFERENCE.md)
- [WEBHOOKS_GUIDE.md](./WEBHOOKS_GUIDE.md)
- [INTEGRATION_CONTRACTS.md](../architecture/INTEGRATION_CONTRACTS.md)
- [UIUX_FLOW_AND_DIAGRAMS.md](../architecture/UIUX_FLOW_AND_DIAGRAMS.md)
