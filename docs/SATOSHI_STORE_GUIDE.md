# Satoshi Store Guide (Phase 9)

Satoshi Store (`apps/satoshi-store`) is an **independent merchant bookshop**. It sells curated Bitcoin, Lightning, Distributed Systems, and FinTech titles and settles through SatoshiFlow Hosted Checkout.

## Strict merchant boundary

| Allowed | Forbidden |
| --- | --- |
| `@satoshiflow/sdk-js` HTTP client (`payments.create`, …) | `packages/database` / Prisma / SatoshiFlow Postgres |
| Public `/v1` REST | `packages/blockchain`, LND macaroons, Bitcoin RPC |
| HMAC webhooks via `SatoshiFlowClient.constructEvent` | `apps/api` / `apps/worker` internal modules |
| Store-local orders & catalogue | Marking `PAID` from return URL query params or UI buttons |

An automated unit test (`src/isolation.boundary.test.ts`) fails the build if forbidden imports appear under `apps/satoshi-store`.

**Authoritative fulfillment:** `PENDING_PAYMENT` → `PAYMENT_DETECTED` → `PAID` / `EXPIRED` / `UNDERPAID` / `FAILED` is driven only by verified webhooks. The return page merely polls `GET /api/orders/:id`.

## Local setup

```bash
cp apps/satoshi-store/.env.example apps/satoshi-store/.env
# Fill SATOSHIFLOW_API_KEY + SATOSHIFLOW_WEBHOOK_SECRET (below)

# Terminal A — SatoshiFlow API (see root README)
pnpm --filter @satoshiflow/api start:dev

# Terminal B — Hosted Checkout
pnpm --filter @satoshiflow/checkout dev

# Terminal C — Satoshi Store API (+ serves built UI if present)
pnpm --filter @satoshiflow/satoshi-store build
pnpm --filter @satoshiflow/satoshi-store dev

# Optional: Vite UI with API proxy during UI work
pnpm --filter @satoshiflow/satoshi-store dev:web   # http://localhost:5175
```

Environment (see `apps/satoshi-store/.env.example`):

| Variable | Purpose |
| --- | --- |
| `SATOSHIFLOW_API_URL` | Platform API base (default `http://localhost:3000`) |
| `SATOSHIFLOW_API_KEY` | Merchant `sf_test_…` / `sf_live_…` key |
| `SATOSHIFLOW_WEBHOOK_SECRET` | Endpoint secret from webhook registration |
| `SATOSHIFLOW_CHECKOUT_BASE_URL` | Hosted Checkout origin |
| `SATOSHI_STORE_PUBLIC_URL` | Public URL of this store (return/cancel + webhook target) |
| `PORT` | Store HTTP port (default `4010`) |

### Docker Compose profile

Infra-only `docker compose up` is unchanged. Opt into the store:

```bash
docker compose --profile store up --build satoshi-store
```

Point `SATOSHIFLOW_API_URL` at the API the container can reach (often `http://host.docker.internal:3000`).

## Register the webhook secret

1. Create/register a merchant API key on SatoshiFlow.
2. Register this store’s webhook URL:

```bash
curl -sS -X POST "$SATOSHIFLOW_API_URL/v1/webhooks" \
  -H "Authorization: Bearer $SATOSHIFLOW_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: satoshi-store-webhook-1" \
  -d "{
    \"url\": \"$SATOSHI_STORE_PUBLIC_URL/api/webhooks/satoshiflow\",
    \"eventTypes\": [
      \"payment.payment_detected\",
      \"payment.paid\",
      \"payment.expired\",
      \"payment.underpaid\",
      \"payment.partially_paid\",
      \"payment.accounted\"
    ],
    \"isActive\": true
  }"
```

3. Store the returned `secret` once in `SATOSHIFLOW_WEBHOOK_SECRET`.
4. For local Polar / Docker, expose the store URL to the API worker (tunnel or shared network). The worker must POST the **raw body** with `X-SatoshiFlow-Signature: t=…,v1=…`.

## Purchase flow

1. Browse catalogue → cart → **Pay with SatoshiFlow**.
2. `POST /api/orders` creates a local `PENDING_PAYMENT` order and `client.payments.create` (Idempotency-Key) on SatoshiFlow.
3. Browser redirects to `checkout_url` (Hosted Checkout).
4. Customer pays on regtest Bitcoin/Lightning.
5. SatoshiFlow delivers signed webhooks → store verifies with `constructEvent`, dedupes `eventId`, updates order status.
6. Return page polls until `PAID`, then `GET /api/orders/:id/download` unlocks the digital receipt.

## Real Polar + regtest verification

1. Start Polar (or `pnpm regtest:bootstrap`) and SatoshiFlow API with merchant wallets connected.
2. Start checkout + satoshi-store with webhook registration as above.
3. Place a book order; pay the Lightning invoice (or on-chain) from the Polar customer node.
4. Confirm in **Store orders & webhook log** that `payment.payment_detected` / `payment.paid` appear as accepted, non-duplicate rows.
5. Confirm the return page shows **Paid — verified** and the receipt box unlocks.
6. Optional gated automated proof:

```bash
RUN_REGTEST_E2E=1 pnpm exec vitest run --project regtest \
  tests/regtest/satoshi-store-e2e.regtest.test.ts
```

Requires a reachable API (`SATOSHIFLOW_API_URL` + `SATOSHIFLOW_API_KEY`), webhook secret shared with the store under test, and (for full payment) regtest LND customer credentials. Without `RUN_REGTEST_E2E=1` the test is skipped.

## API surface (store-local)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/books` | Catalogue |
| `POST` | `/api/orders` | Create order + SatoshiFlow payment |
| `GET` | `/api/orders` | List local orders |
| `GET` | `/api/orders/:id` | Poll status |
| `GET` | `/api/orders/:id/download` | Receipt — **403** unless webhook-verified `PAID` |
| `POST` | `/api/webhooks/satoshiflow` | HMAC verify + idempotent apply |
| `GET` | `/api/webhooks/log` | Audit log |

See also: [SDK Quickstart](./api/SDK_QUICKSTART.md) · [Webhooks Guide](./api/WEBHOOKS_GUIDE.md) · [Integration Contracts §7](./architecture/INTEGRATION_CONTRACTS.md).
