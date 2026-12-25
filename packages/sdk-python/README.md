# satoshiflow (Python SDK)

Public Python 3.10+ HTTP client for the SatoshiFlow `/v1` API. Mirrors [`@satoshiflow/sdk-js`](../sdk-js) 1:1. Uses the standard library (`urllib`) only — no runtime dependencies.

This package is a **pure HTTP client**. It must not import `packages/database`, `apps/api`, blockchain RPC, or other SatoshiFlow internals.

## Install

```bash
cd packages/sdk-python
pip install -e ".[dev]"
```

From another project (once published):

```bash
pip install satoshiflow
```

## JS / TS parity

| JS (`@satoshiflow/sdk-js`) | Python (`satoshiflow`) | Notes |
| --- | --- | --- |
| `client.payments` | `client.payments` | Payments are the public equivalent of payment intents |
| `payments.create` / `get` / `list` / `cancel` | `payments.create` / `get` / `list` / `cancel` | `create` auto-sends `Idempotency-Key` |
| `payments.getBitcoinPayToMany` | `payments.get_bitcoin_pay_to_many` | |
| `payments.verifyBitcoinPsbt` | `payments.verify_bitcoin_psbt` | Not retried |
| `payments.getLightning` | `payments.get_lightning` | Lightning invoices live on the payment; there is no separate lightning namespace |
| `client.checkout` | `client.checkout` | Public checkout view |
| `checkout.buildEventsUrl` / `streamEvents` | `checkout.build_events_url` / `stream_events` | SSE via urllib |
| `client.webhooks` | `client.webhooks` | Endpoint CRUD, deliveries, HMAC helpers |
| `client.feeObligations` | `client.fee_obligations` | |
| `client.ledger` | `client.ledger` | |
| `client.reconciliation` | `client.reconciliation` | |
| Dashboard wallets API | — | Wallets are a dashboard API and are **not** in this SDK |

Request JSON bodies use **camelCase** keys matching the API (`amountSats`, `eventTypes`, `railPreference`, …), same as the JS SDK. Python callers may also pass snake_case kwargs (`amount_sats=...`); the client camelizes them before sending.

## Configure sandbox vs live

| Environment | Key prefix | Default base URL |
| --- | --- | --- |
| Sandbox | `sf_test_` | `https://sandbox.api.satoshiflow.dev` |
| Live | `sf_live_` | `https://api.satoshiflow.dev` |

```python
from satoshiflow import SatoshiFlowClient

# Infers sandbox from sf_test_ prefix
client = SatoshiFlowClient(api_key="sf_test_…")

# Local API
local = SatoshiFlowClient(
    api_key="sf_test_…",
    base_url="http://localhost:3000",
)
```

The client rejects `sf_live_` keys pointed at sandbox URLs (and the reverse) unless `allow_mismatched_key=True` or `environment="custom"`. Local URLs (`localhost`, `127.0.0.1`, `http://api.test`) skip pairing.

Auth is `Authorization: Bearer {api_key}`.

## Create a payment (idempotent)

```python
payment = client.payments.create({
    "amountSats": "10000",
    "railPreference": "AUTO",
    "feeMode": "CUSTOMER_PAYS",
    # idempotencyKey optional — SDK generates a UUID when omitted
    "idempotencyKey": "order-42-attempt-1",
})

print(payment["id"], payment["status"], payment["checkout_url"])
print(payment["payment_methods"]["onchain"])
print(payment["payment_methods"]["lightning"])
```

Top-level helpers remain for compatibility: `client.create_payment`, `get_payment`, `list_payments`, `cancel_payment`, and the rest of the JS helper set in snake_case.

## Bitcoin Pay-to-Many & PSBT

```python
export_plan = client.payments.get_bitcoin_pay_to_many(payment["id"])
# export_plan["bip21_splits_outputs"] is False; uses_bip70 is False

verified = client.payments.verify_bitcoin_psbt(payment["id"], {
    "psbt": customer_signed_psbt_base64,
})
```

## Lightning details

```python
ln = client.payments.get_lightning(payment["id"])
# ln["fake_single_payment_split"] is False
# CUSTOMER_DUAL_INVOICE ⇒ independent_invoices == 2
```

## Public checkout + SSE

```python
view = client.checkout.get(payment["id"])
url = client.checkout.build_events_url(payment["id"])

sub = client.checkout.stream_events(
    payment["id"],
    on_event=lambda event: print(event.get("event"), event.get("status")),
    on_comment=lambda comment: print("keepalive", comment),
)
# later: sub.close()
```

## Webhooks

Signature header format: `t=<unix>,v1=<hex>` where the digest is `HMAC-SHA256(secret, f"{t}.{raw_body}")`. Comparison is timing-safe (`hmac.compare_digest`). Default replay window is 300 seconds.

```python
from satoshiflow import SatoshiFlowClient, WebhookSignatureError

client.webhooks.create({
    "url": "https://merchant.example/hooks",
    "eventTypes": ["payment.paid", "fee_obligation.paid"],
})

try:
    event = SatoshiFlowClient.construct_event(
        raw_body,  # exact bytes/string from the HTTP request — do not re-serialize
        signature_header,
        endpoint_secret,
    )
except WebhookSignatureError:
    # respond 400 — do not process
    raise
```

`construct_event` verifies the HMAC + replay window, then parses an envelope requiring `id`, a known `type`, `created_at`, and a `data` object.

Known event types:

- `payment.payment_ready`
- `payment.payment_detected`
- `payment.partially_paid`
- `payment.paid`
- `payment.accounted`
- `payment.expired`
- `payment.underpaid`
- `fee_obligation.created`
- `fee_obligation.paid`

## Fees, ledger, reconciliation

```python
client.fee_obligations.create_settle_invoice(obligation_id)
client.ledger.list_entries(limit=50)
run = client.reconciliation.create_run({})
client.reconciliation.get_run(run["id"])
```

## Retries & errors

- Automatic exponential backoff with jitter on **429** and **5xx** for idempotency-safe calls (GET/HEAD/OPTIONS, and requests that send `Idempotency-Key`)
- Defaults: `max_retries=3`, `initial_backoff_ms=200`, `max_backoff_ms=5000`
- Honors `Retry-After` (seconds)
- `cancel`, `verify_bitcoin_psbt`, webhook create/delete/replay, fee settle, and reconciliation create are **not** retried
- Typed errors: `SatoshiFlowApiError`, `AuthError`, `NotFoundError`, `ConflictError`, `RateLimitError`, `ValidationError`, `NetworkError`, `WebhookSignatureError`
- Each API error exposes `status`, `code`, `body`, `request_id`, `details`, and `retryable`

## Examples

- [`examples/create_payment.py`](examples/create_payment.py)
- [`examples/webhook_handler.py`](examples/webhook_handler.py)

```bash
SATOSHIFLOW_API_KEY=sf_test_… python examples/create_payment.py
SATOSHIFLOW_WEBHOOK_SECRET=whsec_… python examples/webhook_handler.py
```

## Tests

```bash
pip install -e ".[dev]"
pytest -q
```
