# SatoshiFlow Webhooks Guide

Delivery is at-least-once. Handlers must be idempotent on `id` (event id) and/or `X-SatoshiFlow-Delivery-Id`.

## Headers

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-SatoshiFlow-Signature` | `t=<unix_seconds>,v1=<hex_hmac_sha256>` |
| `X-SatoshiFlow-Event` | event type string |
| `X-SatoshiFlow-Delivery-Id` | delivery uuid |

## Signature base string

```text
HMAC_SHA256(webhook_endpoint.secret, `${t}.${raw_body}`)
```

- `raw_body` = exact bytes posted (do not re-serialize JSON before verify)
- Reject if `|now - t| > 300` seconds (configurable; SDK default 300)
- Compare digests with constant-time equality

## Envelope

```json
{
  "id": "evt_...",
  "type": "payment.paid",
  "created_at": "2026-12-22T00:00:00.000Z",
  "data": {
    "payment_id": "pay_...",
    "status": "PAID",
    "merchant_settlement": {},
    "fee_settlement": {}
  }
}
```

`payment.paid` is emitted only after verified settlement (node proof). Do not treat checkout UI or client claims as paid.

## Verify with `@satoshiflow/sdk-js`

```ts
import {
  SatoshiFlowClient,
  SatoshiFlowWebhookSignatureError,
} from '@satoshiflow/sdk-js';

// Express/Fastify: use raw body buffer/string, not parsed JSON
const secret = process.env.SATOSHIFLOW_WEBHOOK_SECRET; // from POST /v1/webhooks create response
if (!secret) {
  throw new Error('SATOSHIFLOW_WEBHOOK_SECRET is not set');
}

try {
  const event = SatoshiFlowClient.constructEvent(
    rawBody,
    request.headers['x-satoshiflow-signature'],
    secret,
  );
  // switch (event.type) { case 'payment.paid': ... }
} catch (error) {
  if (error instanceof SatoshiFlowWebhookSignatureError) {
    // respond 400 — do not process
  }
  throw error;
}
```

`constructEvent` verifies the HMAC + replay window, then parses a typed envelope. Prefer it over manual `JSON.parse` after `verifyWebhookSignature`.

## Registering an endpoint

```http
POST /v1/webhooks
Authorization: Bearer sf_test_…
Content-Type: application/json

{
  "url": "https://merchant.example/webhooks/satoshiflow",
  "eventTypes": ["payment.paid", "payment.expired", "fee_obligation.paid"],
  "isActive": true
}
```

Store the returned `secret` in your secret manager. It is shown only once.

## Replay

```http
POST /v1/webhooks/deliveries/{deliveryId}/replay
Authorization: Bearer sf_test_…
```

Re-queues the delivery with the same event payload and a new attempt. Your handler should still key off event `id` for idempotency.

## Event catalog (frozen)

| Event | When |
| --- | --- |
| `payment.payment_ready` | Instructions issued |
| `payment.payment_detected` | 0-conf / first evidence |
| `payment.partially_paid` | Partial rail success |
| `payment.paid` | Policy-complete settlement |
| `payment.accounted` | Ledger posted |
| `payment.expired` | Expired |
| `payment.underpaid` | Underpaid |
| `fee_obligation.created` | Merchant-paid fee accrued |
| `fee_obligation.paid` | Obligation settled |

See also: [SDK_QUICKSTART.md](./SDK_QUICKSTART.md) · [API_REFERENCE.md](./API_REFERENCE.md) · [`examples/webhook-handler.ts`](../../examples/webhook-handler.ts)
