# SatoshiFlow API Reference

**Status:** Phase 7 — matches live Fastify routes on Phases 3–6  
**OpenAPI:** [`openapi.json`](./openapi.json) (`GET /v1/openapi.json`)  
**Contracts:** [`../architecture/INTEGRATION_CONTRACTS.md`](../architecture/INTEGRATION_CONTRACTS.md)

Base path: `/v1`  
Auth: `Authorization: Bearer <jwt|sf_test_…|sf_live_…>`  
Idempotency: `Idempotency-Key` on `POST /v1/payments` (required)

Amounts: fiat as decimal strings; satoshis as integer strings. The API never accepts or returns private keys, seeds, xprv, or admin macaroons.

---

## Auth schemes

| Scheme | Header | Notes |
| --- | --- | --- |
| `BearerAuth` | `Authorization: Bearer <jwt>` | From `/v1/auth/login` or `/v1/merchants/register` |
| `ApiKeyAuth` | `Authorization: Bearer sf_test_…` / `sf_live_…` | Scoped merchant keys; hashed at rest |

Sandbox keys use prefix `sf_test_`. Live keys use `sf_live_`.

Error envelope (all failures):

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "…",
    "details": {},
    "request_id": "req_…"
  }
}
```

---

## Health

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/health`, `/health/live` | none |
| GET | `/health/ready`, `/ready` | none |

---

## Auth & merchants

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/merchants/register` | Bootstrap merchant + owner |
| POST | `/v1/auth/login` | Email/password → tokens |
| POST | `/v1/auth/refresh` | Rotate access token |
| POST | `/v1/users` | Invite user (OWNER/ADMIN + `wallets:manage`) |

---

## API keys

| Method | Path | Scope |
| --- | --- | --- |
| POST | `/v1/api-keys` | `wallets:manage` — secret returned **once** |
| GET | `/v1/api-keys` | `wallets:manage` |
| DELETE | `/v1/api-keys/:id` | revoke |

---

## Watch-only wallets

| Method | Path | Notes |
| --- | --- | --- |
| PUT/POST | `/v1/wallets/onchain` | Descriptor/xpub only; rejects xprv/seeds/WIF |
| PUT/POST | `/v1/wallets/lightning` | Scoped LND/CLN credential; AES-GCM at rest; rejects admin macaroon |
| GET | `/v1/wallets` | Public config (credential never echoed) |

---

## Payments (non-custodial)

| Method | Path | Idempotency | Scope |
| --- | --- | --- | --- |
| POST | `/v1/payments` | **Required** | `payments:write` |
| GET | `/v1/payments` | — | `payments:read` |
| GET | `/v1/payments/:id` | — | `payments:read` |
| POST | `/v1/payments/:id/cancel` | — | `payments:write` |
| GET | `/v1/payments/:id/bitcoin/pay-to-many` | — | Electrum/Sparrow/Core export; `bip21_splits_outputs: false`, `uses_bip70: false` |
| POST | `/v1/payments/:id/bitcoin/verify-psbt` | — | Verify customer-signed BIP174 outputs then broadcast |
| GET | `/v1/payments/:id/lightning` | — | Dual-invoice presentation (`fake_single_payment_split: false`) |
| POST | `/v1/payments/:id/confirm` | — | **Always 403** outside lab (simulation disabled) |

### Create payment body (sketch)

```json
{
  "amount": "100.00",
  "currency": "USD",
  "amountSats": "10000",
  "railPreference": "AUTO",
  "feeMode": "CUSTOMER_PAYS",
  "lightningFeeStrategy": "MERCHANT_PAID_PERIODIC",
  "walletSupportsMultiOutput": true
}
```

Provide `amount` and/or `amountSats`. Response includes `fee_details`, `payment_methods.onchain|lightning`, and `checkout_url` — never private material.

Payment statuses follow the frozen machine: `CREATED` → `QUOTED` → `PAYMENT_READY` → … → `PAID` → `ACCOUNTED` (see contracts).

---

## Public checkout & SSE

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/v1/checkout/:token` | none (token = payment id) |
| GET | `/v1/checkout/:token/events` | none — `text/event-stream` with keepalive comments |

SSE emits verified state only (`CONNECTED`, `PAYMENT_DETECTED`, `CONFIRMING`, `PAID`, `EXPIRED`, …). No secrets.

---

## Fee obligations

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/fee-obligations/:id/settle-invoice` | BOLT11 on SatoshiFlow fee node (`payments:write`) |

Used for merchant-paid periodic fees and below-dust / single-URI fallback paths.

---

## Ledger

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/v1/ledger/entries` | `ledger:read` — read-only; entries exist only after verified settlement |

---

## Webhooks

| Method | Path | Scope |
| --- | --- | --- |
| POST | `/v1/webhooks` or `/v1/webhooks/endpoints` | create (secret once) |
| GET | `/v1/webhooks` | list |
| PATCH | `/v1/webhooks/:id` | update |
| DELETE | `/v1/webhooks/:id` | delete |
| POST | `/v1/webhooks/deliveries/:id/replay` | re-queue delivery |

See [WEBHOOKS_GUIDE.md](./WEBHOOKS_GUIDE.md) for HMAC verification.

Frozen event types: `payment.payment_ready`, `payment.payment_detected`, `payment.partially_paid`, `payment.paid`, `payment.accounted`, `payment.expired`, `payment.underpaid`, `fee_obligation.created`, `fee_obligation.paid`.

---

## Reconciliation

| Method | Path | Auth |
| --- | --- | --- |
| POST | `/v1/reconciliation/runs` | `ledger:read`; JWT role OWNER\|ADMIN\|FINANCE |
| GET | `/v1/reconciliation/runs/:id` | same |

Compares merchant vs fee settlement evidence independently. Does not mutate ledger.

---

## OpenAPI artifact

```bash
pnpm openapi:generate   # write docs/api/openapi.json from live Fastify
pnpm openapi:check      # fail CI if committed spec drifts
```

Machine-readable schemas, error envelopes, and security schemes live in [`openapi.json`](./openapi.json).
