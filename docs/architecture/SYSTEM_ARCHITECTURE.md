# SatoshiFlow — System Architecture (Phase 0 Target)

**Status:** Target architecture for Phases 1–10 (not fully implemented)  
**Related:** [Technical Research](../research/TECHNICAL_RESEARCH.md) · [Integration Contracts](./INTEGRATION_CONTRACTS.md) · [Project Status](./PROJECT_STATUS.md) · [Docs Index](../README.md)

> The live repo today is a Node `http` + `pg` prototype. This document describes the **intended** production architecture. See [PROJECT_STATUS.md](./PROJECT_STATUS.md) for what is actually built.

---

## 1. Goals & invariants

- Non-custodial Bitcoin + Lightning merchant acceptance
- Independent verification of **merchant receipt** and **SatoshiFlow fee receipt**
- Exact satoshi double-entry accounting after settlement proof
- Parallel engineering via frozen [INTEGRATION_CONTRACTS.md](./INTEGRATION_CONTRACTS.md)

---

## 2. Technology decisions (justified)

| Choice | Decision | Justification from current repo + constraints |
| --- | --- | --- |
| Language | **TypeScript strict** | Partial TS already in `packages/blockchain` & `fee-engine`; prototype JS must be strangler-migrated |
| HTTP | **Fastify** | Master directive; better schema/OpenAPI ergonomics than Express (declared but unused) or raw `http` (current) |
| Validation | **Zod** | Shared request/response types with OpenAPI; replace empty `packages/validation` |
| DB | **PostgreSQL** | Already in use (prototype cites PG 18.x); keep |
| ORM | **Prisma** | `schema.prisma` already defines the domain; avoid dual Drizzle rewrite unless Prisma blocks — **decision: Prisma** |
| Cache/queue | **Redis/Valkey + BullMQ** | Already declared in `apps/api/package.json` but unused — adopt as designed |
| API docs | **OpenAPI 3** | Generated from Fastify/Zod; contract tests for Store + external merchants |
| Telemetry | **OpenTelemetry** | Payment lifecycle spans across API + workers |
| Bitcoin | **bitcoind watch-only descriptors** | Research-proven; reject hot `getnewaddress` for merchant funds |
| Lightning | **LND REST/gRPC scoped macaroon or CLN commando rune** | Least privilege |
| Desktop DX | **Polar** | Optional local GUI (existing scripts) |
| CI | **Headless Docker Compose regtest** | Polar has no official headless CLI — CI must not depend on Polar |

---

## 3. Runtime topology

```mermaid
flowchart TB
  subgraph clients
    Checkout[Hosted Checkout]
    Dashboard[Merchant Dashboard]
    Store[Satoshi Store]
    MerchantAPI[Merchant Backend]
  end

  subgraph satoshiflow
    API[apps/api Fastify]
    Worker[apps/worker BullMQ]
    PG[(PostgreSQL)]
    Redis[(Redis / Valkey)]
  end

  subgraph chains
    Watch[bitcoind watch-only wallet]
    MerchLND[Merchant LND/CLN]
    FeeLND[SatoshiFlow fee node]
  end

  Checkout --> API
  Dashboard --> API
  Store -->|public /v1 only| API
  MerchantAPI --> API

  API --> PG
  API --> Redis
  Worker --> Redis
  Worker --> PG
  Worker --> Watch
  Worker --> MerchLND
  Worker --> FeeLND
  Worker -->|HMAC webhooks| MerchantAPI
```

---

## 4. Package / app layout (target)

```
apps/
  api/                 # Fastify /v1
  worker/              # BullMQ processors
  checkout/            # Hosted checkout UI
  dashboard/           # Merchant portal
  satoshi-store/       # Phase 9 storefront (public API only)
packages/
  database/            # Prisma schema + client
  validation/          # Zod schemas / OpenAPI fragments
  types/               # Shared enums & DTO types
  blockchain/          # BitcoinProvider + LightningProvider
  sdk-js/              # Public API client SDK
  money/               # FeeEngine, Quote math (new)
```

---

## 5. Data plane

- **PostgreSQL:** system of record for orgs, payments, quotes, attempts, ledger, webhooks, fee obligations
- **Redis/Valkey:** BullMQ queues + short-lived locks/idempotency assists
- **SSE (optional):** checkout subscribe to payment id; events must mirror authoritative DB state

---

## 6. Bitcoin on-chain path

1. Merchant registers watch-only descriptor.
2. Payment creation derives merchant address index N; derives/assigns fee address.
3. FeeEngine computes sats; if fee output would be dust → **Merchant-Paid Periodic Fee** path (single BIP 321/21 to merchant + `FeeObligation`).
4. Else checkout presents Pay-to-Many / PSBT two-output instructions (not a multi-pay BIP21 QR myth).
5. Watcher observes tx; verifies both outputs independently; RBF-aware states per [PAYMENT_STATE_MACHINES.md](./PAYMENT_STATE_MACHINES.md).

---

## 7. Lightning path

1. Merchant connects scoped node credentials.
2. Sale invoice created on **merchant** node for merchant amount.
3. Fee via (A) separate SatoshiFlow invoice or (B) `FeeObligation` accrual.
4. Watchers settle each `r_hash` independently; partial success is first-class.

---

## 8. Regtest topologies

### 8.1 Polar (developer desktop)
- Optional; existing `scripts/update_polar_networks.py` is machine-local DX only.
- Must use env-provided ports/macaroon paths — never commit admin macaroons.

### 8.2 Headless CI (required)
Docker Compose pinned images:

| Service | Role |
| --- | --- |
| `bitcoind` | regtest, RPC, watch-only wallet for platform monitoring |
| `lnd-customer` | pays invoices / broadcasts txs |
| `lnd-merchant` | merchant settlement node |
| `lnd-satoshiflow` | platform fee invoices only |
| `postgres` / `redis` | app dependencies |

CI acceptance: exact on-chain `txid:vout` matches + LN settlements match ledger.

---

## 9. Explicit non-goals

- Custodial wallets / seed storage
- BTC↔TZS exchange
- BIP70
- Treating BIP21 QR as multi-output split
- Frontend-driven `PAID`
- Satoshi Store bypassing public API
