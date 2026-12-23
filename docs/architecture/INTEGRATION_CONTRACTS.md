# SatoshiFlow — Integration Contracts (Frozen for Parallel Agents)

**Status:** Phase 0 freeze — change only via explicit contract revision PR  
**Related:** [Payment State Machines](./PAYMENT_STATE_MACHINES.md) · [System Architecture](./SYSTEM_ARCHITECTURE.md) · [Implementation Roadmap](./IMPLEMENTATION_ROADMAP.md) · [Docs Index](../README.md)

Agents implementing Phases 1–10 MUST treat this file as the shared interface. Do not invent parallel enums, queue names, or webhook headers.

---

## 1. Package boundaries

| Package / App | May depend on | Must NOT |
| --- | --- | --- |
| `packages/types` | nothing domain-heavy | Import apps, Prisma client, blockchain RPC |
| `packages/validation` | `packages/types`, zod | Import apps, blockchain, DB client |
| `packages/database` | Prisma, `packages/types` | Import Fastify apps, blockchain network calls |
| `packages/blockchain` | `packages/types`, RPC clients | Import Prisma / HTTP apps |
| `packages/money` (new) | `packages/types`, `packages/validation` | Node credentials, HTTP |
| `packages/sdk-js` | public HTTP types only | DB, macaroons, RPC |
| `apps/api` | database, validation, types, money, blockchain facades | Satoshi Store internals |
| `apps/worker` | database, blockchain, money, validation | Serve public HTTP (except health) |
| `apps/checkout` / `apps/dashboard` | `sdk-js` or `/v1` | Prisma, macaroons, RPC |
| `apps/satoshi-store` | **public `/v1` + sdk-js only** | `packages/database`, blockchain creds, worker |

---

## 2. Database entity ownership

| Entity | Owner module | Notes |
| --- | --- | --- |
| Organization, User, ApiKey, AuditLog | API Platform / Auth | |
| Store, Product, Order | Commerce / API | Satoshi Store keeps its **own** catalog if needed; SF Order is payment-linked |
| Payment, PaymentAttempt | Payments Platform | Rail-specific columns owned with On-Chain/LN modules |
| Quote | Money Core | |
| Wallet, WalletAddress | Wallet module | Extend with descriptor, derivation index, LN endpoint refs |
| FeePolicy, FeeObligation | Money Core | |
| LedgerAccount, LedgerEntry | Money Core | Post only on settlement accounting |
| WebhookEndpoint, WebhookEvent, WebhookDelivery | Async/Webhooks | |

**Schema change rule:** Owner module opens PR; updates this table if ownership shifts; migrate via Prisma only.

---

## 3. `/v1` API contract (initial freeze)

Base path: `/v1`  
Auth: `Authorization: Bearer sf_test_…` / `sf_live_…` (hashed at rest)  
Idempotency: `Idempotency-Key` on creates where noted.  
**Required behavior (implemented Phases 1+):** reserve the key atomically before provider side effects; concurrent callers with the same key must receive the same creation result; a retry must return or reconstruct the full create payload (`payment_methods`, `fee_details`, `checkout_url`), not only the `Payment` row.

### 3.1 Endpoints (target; prototype partially overlaps)

| Method | Path | Idempotency | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | — | Liveness |
| GET | `/ready` | — | Postgres/Redis readiness |
| POST | `/v1/merchants/register` | optional | Bootstrap org (lab/early; may move behind admin) |
| GET | `/v1/stores` | — | List stores **for auth org** |
| POST | `/v1/stores` | Key | Create store |
| GET | `/v1/products` | — | List products for org |
| POST | `/v1/products` | Key | Create product |
| POST | `/v1/payments` | **Required** | Create payment + quote + instructions |
| GET | `/v1/payments/:id` | — | Fetch payment |
| GET | `/v1/payments/:id/lightning` | — | Lightning invoices / dual-invoice presentation |
| GET | `/v1/payments/:id/events` | — | SSE status stream |
| POST | `/v1/fee-obligations/:id/settle-invoice` | Key | BOLT11 settlement invoice on SF fee node |
| POST | `/v1/wallets/onchain` | Key | Register watch-only descriptor |
| POST | `/v1/wallets/lightning` | Key | Register scoped LN credentials |
| GET | `/v1/dashboard/metrics` | — | Org-scoped metrics |
| POST | `/v1/webhooks/endpoints` | Key | Register merchant webhook URL |
| GET | `/v1/openapi.json` | — | OpenAPI document |

**Explicitly non-production:** `POST /v1/payments/:id/confirm` — simulation only; remove for testnet/mainnet builds.

### 3.2 Payment create (request/response sketch)

Request:

```json
{
  "amount": "100.00",
  "currency": "USD",
  "storeId": "uuid",
  "railPreference": "AUTO",
  "feeMode": "CUSTOMER_PAYS",
  "lightningFeeStrategy": "MERCHANT_PAID_PERIODIC"
}
```

Response MUST include:

- `id`, `status` (`CREATED`|`QUOTED`|`PAYMENT_READY`|…)
- `fee_details` with integer sats + bps + quote id/expiry
- `payment_methods.onchain` **either** dual-output instructions **or** single merchant URI + `fee_obligation`
- `payment_methods.lightning` merchant invoice (+ fee invoice if two-step)
- `checkout_url`
- **No private keys / macaroons / seeds**

Amounts in JSON: decimal strings for fiat; sats as integers (or stringified integers).

---

## 4. Webhook event envelope & HMAC

### 4.1 HTTP headers

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-SatoshiFlow-Signature` | `t=<unix_seconds>,v1=<hex_hmac_sha256>` |
| `X-SatoshiFlow-Event` | event type string |
| `X-SatoshiFlow-Delivery-Id` | delivery uuid |

### 4.2 Signature base string

```text
HMAC_SHA256(webhook_endpoint.secret, `${t}.${raw_body}`)
```

- `raw_body` = exact bytes posted
- Reject if `|now - t| > 300` seconds (configurable)
- Compare using constant-time equality

### 4.3 Envelope body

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

### 4.4 Event type names (frozen)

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

---

## 5. Queue / event names (BullMQ)

Queue names:

| Queue | Producer | Consumer |
| --- | --- | --- |
| `sf.onchain.watch` | API / scheduler | Worker on-chain watcher |
| `sf.lightning.watch` | API | Worker LN watcher |
| `sf.webhooks.deliver` | State machine | Webhook dispatcher |
| `sf.fees.bill` | Scheduler | Fee obligation invoicing |
| `sf.payments.expire` | Scheduler | Expire quotes/payments |

Job `name` field examples: `scan-mempool`, `check-confirmations`, `poll-invoice`, `deliver-webhook`, `expire-payment`.

---

## 6. Payment state enums

See [PAYMENT_STATE_MACHINES.md](./PAYMENT_STATE_MACHINES.md) for full machine.

Frozen `PaymentStatus` string union:

```ts
type PaymentStatus =
  | 'CREATED'
  | 'QUOTED'
  | 'PAYMENT_READY'
  | 'PAYMENT_DETECTED'
  | 'CONFIRMING'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'ACCOUNTED'
  | 'UNDERPAID'
  | 'EXPIRED'
  | 'FAILED'
  | 'REPLACED';
```

Frozen fee types: `CUSTOMER_PAYS` | `MERCHANT_PAYS`  
Frozen LN fee strategies: `MERCHANT_PAID_PERIODIC` | `CUSTOMER_DUAL_INVOICE` (alias: `TWO_STEP_CUSTOMER`)  
Frozen rails: `ONCHAIN` | `LIGHTNING` | `AUTO`

---

## 7. Satoshi Store public-API-only boundary

Satoshi Store (Phase 9):

1. MAY call only documented `/v1` routes and consume webhooks.
2. MUST NOT import `packages/database` Prisma client or open Postgres.
3. MUST NOT hold LND macaroons, Bitcoin RPC credentials, or watch-only descriptors for SatoshiFlow platform wallets.
4. MUST treat payment status from API/webhooks as authoritative.
5. MUST NOT call simulation confirm endpoints in any non-lab configuration.

Contract test (Phase 9 acceptance): dependency graph / eslint boundary forbids `packages/database` and `packages/blockchain` from `apps/satoshi-store`.

---

## 8. Non-custodial config contracts

Env names are defined in `.env.example`. Required semantics:

- `BITCOIN_*` → watch-only capable node/wallet
- `LND_MACAROON_PATH` → baked least-privilege macaroon preferred over hex env
- No env var shall be documented as accepting seed phrases or xprv

---

## 9. Revision process

1. Open PR titled `contract: …` updating this file + dependent OpenAPI.
2. All in-flight Phase agents rebase onto contract change.
3. Do not silently diverge enums in application code.
