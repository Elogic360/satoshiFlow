# SatoshiFlow — Initial Repository Audit (Phase 0)

**Date:** December 22, 2026  
**Branch context:** Phase 0 discovery on `Elogic360/satoshiFlow`  
**Method:** Direct inspection of tracked source (not aspirational docs alone)  
**Related:** [Security Audit](../security/SECURITY_AUDIT.md) · [Project Status](../architecture/PROJECT_STATUS.md) · [Technical Research](../research/TECHNICAL_RESEARCH.md) · [Docs Index](../README.md)

> **Verdict:** This repository is an early **prototype / sandbox**, not a production non-custodial payment platform. Useful schema and UX sketches exist. Settlement, watch-only custody model, dual-output on-chain fees, independent Lightning fee verification, workers, auth, and Satoshi Store are **not implemented**.

---

## 1. Existing Functionality (verified)

| Area | What exists | Evidence |
| --- | --- | --- |
| Monorepo skeleton | `pnpm-workspace.yaml` with `apps/*` and `packages/*` | Root workspace files |
| HTTP API prototype | Raw Node `http` server on port 3000 (`apps/api/server.js`) | Routes: `/health`, `/`, `/v1/merchants/register`, `/v1/stores`, `/v1/products`, `/v1/payments`, `/v1/payments/:id`, `/v1/payments/:id/events` (SSE), `/v1/payments/:id/confirm`, `/v1/dashboard/metrics`, `/v1/webhooks/sign` |
| Fee math sketch | 50 bps customer-pays formula in API + `packages/types/fee-engine.ts` | `customer_total = merchant_price / (1 - feeRate)` |
| PostgreSQL schema | Prisma schema + `migrate.sql` with 19 models | Org/User/Store/ApiKey/Product/Order/Payment/Quote/PaymentAttempt/Wallet/WalletAddress/FeePolicy/FeeObligation/Ledger*/Webhook*/AuditLog |
| Blockchain adapters (stubs) | `BitcoinProvider` (RPC) + `LightningProvider` (LND REST) | `packages/blockchain/src/*` |
| Static UIs | Landing (`apps/api/public/index.html`), checkout + dashboard single-file HTML | `apps/checkout/dist`, `apps/dashboard/dist` |
| Scripts | Polar chart sync, verify BTC/LN, e2e harness | `scripts/*` |
| Docs (pre–Phase 0) | Build report + short architecture note | `docs/SATOSHIFLOW_BUILD_REPORT.md`, `docs/architecture/ARCHITECTURE.md` |

**What works in a local Polar/Postgres lab (when env is configured):** create merchant/org/store/api key row; create payment row with fee fields; optionally call `getnewaddress` / LND invoice; SSE connect; force `PAID` via `/confirm`; HMAC helper sign.

---

## 2. Broken Functionality (verified)

1. **`apps/api/package.json` does not match runtime** — declares `main: src/main.ts`, Express, BullMQ, Redis; actual entry is `server.js` (raw `http`) with no worker.
2. **Landing path was absolute machine path** — previously hardcoded to `/home/elogic360/...`; Phase 0 fixed to `__dirname/public/index.html`.
3. **Checkout URL / port mismatch** — API defaulted checkout to `:5173`; e2e historically hit checkout on `:5157`.
4. **Auth is non-functional for API protection** — ApiKey rows are created, but payment/store/product/dashboard routes do **not** verify `Authorization` or key hashes.
5. **GET `/v1/stores` / `/v1/products` / dashboard metrics are unscoped** — return all rows globally (no org isolation).
6. **Payment rail construction is wrong for non-custodial design** — single `getnewaddress` on Polar RPC wallet + single LND invoice to the configured node (historically Alice admin), not merchant watch-only + independent fee rail.
7. **No settlement watcher** — status never advances from chain/LN evidence except via `/confirm` simulation.
8. **Compiled JS duplicates diverge / rot** — hand-maintained `.js` alongside `.ts` for providers and verify scripts.
9. **Empty packages** — `packages/sdk-js` and `packages/validation` have only `package.json`.
10. **Frontend “pay” buttons call `/confirm`** — checkout `simulateScanPayment()` and dashboard `confirmPayment()` invent settlement.

---

## 3. Incomplete Functionality (verified)

| Intended capability | Schema / comment hint | Implementation status |
| --- | --- | --- |
| Watch-only descriptors / xpubs | Architecture.md claim | **Missing** — `Wallet` has no descriptor fields; API uses `getnewaddress` |
| Dual-output PSBT / Pay-to-Many | Technical research requirement | **Missing** |
| Dust guards / fee obligation fallback | `FeeObligation` model exists | **Model only** — never written by API |
| Quote locking | `Quote` model | **Unused** |
| PaymentAttempt tracking | `PaymentAttempt` model | **Unused** |
| WalletAddress assignment | `WalletAddress` model | **Unused** for payments |
| Webhook delivery / retries | `WebhookEndpoint/Event/Delivery` | **Sign helper only** — no enqueue/delivery worker |
| Redis / BullMQ | Declared in `apps/api/package.json` | **Not wired** |
| OpenAPI / OTel | Roadmap | **Missing** |
| Satoshi Store | Product goal | **Missing** (only generic Product/Order tables) |
| Least-privilege LN credentials | Research | Historically used **admin macaroon**; Phase 0 moved to env vars |
| Two-step Lightning fee | Research | **Missing** |
| CI headless regtest topology | Research | **Missing** (Polar desktop + local scripts only) |

---

## 4. Security Problems (summary)

Full detail: [SECURITY_AUDIT.md](../security/SECURITY_AUDIT.md).

Critical findings verified in source history / prior tree:

- Hex-encoded **LND admin macaroon** committed in `scripts/verify-lightning.ts` / `.js` (removed from working tree in Phase 0; **still in Git history**).
- Hardcoded Postgres URL, Bitcoin RPC basic auth, webhook HMAC secret in API/scripts/docs.
- Absolute path to Polar `admin.macaroon` in API and e2e.
- `rejectUnauthorized: false` TLS for LND.
- Password storage via raw SHA-256 (not a KDF).
- CORS `*`, no API authentication, simulation confirm endpoint.
- Build report previously contained live DB connection string.

Phase 0 remediation: env-based config + `.env.example` + secret removal from active scripts; history scrub still required (see security doc).

---

## 5. Database Inconsistencies

1. **Dual migration sources** — `packages/database/prisma/schema.prisma` and `packages/database/migrate.sql` are broadly aligned but Prisma is unused at runtime (`pg` Client + raw SQL in `server.js`).
2. **Payment status default vs insert** — schema default `CREATED`; API inserts `PAYMENT_READY` immediately, skipping `CREATED`/`QUOTED`.
3. **`LedgerAccount.balance` never updated** — entries insert amounts but balances stay `0`.
4. **`FeeObligation.paymentId` has no FK** to `Payment`.
5. **No rail-specific persistence** — no tables/columns for merchant/fee `txid:vout`, PSBT blob, LN `r_hash` pairs, partial success, RBF conflicts.
6. **No descriptor / derivation index** on `Wallet` / `WalletAddress`.
7. **No enum constraints** — statuses are free-form `TEXT`.
8. **ApiKey scopes created but unused**.

---

## 6. Financial / Accounting Risks

| Risk | Detail |
| --- | --- |
| **Simulated PAID** | `POST /v1/payments/:id/confirm` and UI buttons set `PAID` with zero chain proof |
| **Premature ledger** | `recordPaymentLedger()` runs at payment **creation**, not after verified settlement → books lie |
| **Hardcoded FX** | Default `btcRate = 60000` (now `BTC_USD_RATE_FALLBACK`) — not a live quote; Quote table unused |
| **Floating fiat math** | `Number(...toFixed(2))` then sat conversion — not integer-minor-unit safe |
| **Single-output “fee included” address** | Customer told one address for full `customerTotalSat` — **does not** create independent Merchant + SatoshiFlow outputs |
| **Lightning invoice to platform node** | Prototype invoices the configured LND node for the **full** amount → economically custodial / wrong destination vs merchant node |
| **Fake fallbacks (removed)** | Prior code substituted fake `bcrt1qdefault...` / `lnbcrt10u1test...` on RPC failure — silent false readiness |
| **No RBF / 0-conf policy** | No `PAYMENT_DETECTED` path; confirm jumps to `PAID` |
| **FeeObligation unused** | Merchant-paid periodic billing path not implemented |
| **Metrics misuse** | Dashboard “platform fees” sums ledger rows that were booked at create-time |

**Documented simulation shortcuts for removal in later phases:**

1. `POST /v1/payments/:id/confirm`
2. Hardcoded / fallback BTC-USD rate
3. Fake address/invoice fallbacks (removed in Phase 0; must stay gone)
4. Premature creation-time ledger entries
5. Checkout/dashboard simulate/confirm UI actions
6. E2E test that treats `/confirm` as settlement proof

---

## 7. Duplicate / Unnecessary Code

- Parallel `.ts` + compiled-style `.js` for Bitcoin/Lightning providers and verify scripts.
- Fee calculation duplicated in `server.js` and `packages/types/fee-engine.ts` (slightly different APIs).
- Declared unused deps: Express, BullMQ, ioredis in API package.json.
- Empty `sdk-js` / `validation` packages.
- `scripts/update_polar_networks.py` hardcodes developer Polar paths (`/home/elogic360/.polar/...`) — machine-specific, not portable CI.
- Pre–Phase 0 `ARCHITECTURE.md` overclaims watch-only / Redis workers as if present.

---

## 8. Missing Modules (required for Master Directive)

| Module | Purpose |
| --- | --- |
| `apps/worker` | BullMQ consumers: on-chain watcher, LN invoice watcher, webhook dispatcher |
| FeeEngine (production) | Dust checks, split vs periodic obligation, integer sats |
| PaymentRouter | Rail selection + wallet compatibility mode |
| DescriptorWalletService | `disable_private_keys` import/derive; reject xprv/seeds |
| Psbt / Pay-to-Many builder | Two-output on-chain instructions |
| LightningFeeStrategy | Two-step invoices **or** merchant-paid billing |
| AuthN/Z | API keys, sessions, argon2id, org scoping |
| QuoteService | Real FX + expiry |
| WebhookDispatcher | HMAC envelope + retries |
| OpenAPI + OTel | Contracts + observability |
| Regtest Compose | Headless bitcoind + 3 LND nodes for CI |
| Satoshi Store app | Consumes **public** SatoshiFlow API only |
| Compliance gates | Env separation sandbox/regtest/mainnet; Tanzania hold |

---

## 9. Code Worth Preserving

Preserve and refactor — **do not delete wholesale**:

1. **Prisma / SQL domain model** — strong starting point for org multi-tenancy, ledger, webhooks, fee policy.
2. **Fee formula intent** — 50 bps customer-pays math as a pure function (rewrite with integer minor units).
3. **Provider interface shape** — thin Bitcoin/Lightning adapters (replace methods with watch-only / invoice-scoped APIs; drop `sendToAddress`/`payInvoice` from platform hot paths).
4. **Idempotency-Key idea** on `POST /v1/payments`.
5. **SSE pattern** for checkout status (drive only from real state transitions).
6. **Static UX prototypes** — visual flows for dashboard/checkout/landing (rebuild against real states).
7. **E2E harness structure** — keep as lab smoke tests after removing simulation success criteria.

---

## 10. Recommended Refactoring Plan

Aligned with [IMPLEMENTATION_ROADMAP.md](../architecture/IMPLEMENTATION_ROADMAP.md):

1. **Phase 0 (this PR):** research + honest audit + secret scrub + frozen integration contracts.
2. **Phase 1:** Fastify+Zod TypeScript API skeleton, Prisma as sole schema owner, env config, remove `/confirm` from default builds, org-scoped auth.
3. **Phase 2:** Descriptor watch-only + address derivation; kill `getnewaddress` for merchant funds.
4. **Phase 3:** On-chain dual-output / PSBT + dust + FeeObligation fallback; watcher with full-RBF-aware states.
5. **Phase 4:** Lightning least-privilege + two-step or merchant-paid fee; independent verification.
6. **Phase 5:** Ledger only on verified settlement; Quote service; no floating FX shortcuts.
7. **Phase 6–8:** Workers, webhooks, OpenAPI, OTel, CI regtest.
8. **Phase 9:** Satoshi Store as public-API client only.
9. **Phase 10:** Compliance gate / Tanzania counsel — no mainnet commercial until cleared.

**Refactor rule:** Prefer strangler migration — new TypeScript modules beside `server.js`, then delete the prototype entrypoint once parity exists. Do not pretend current JS is production.

---

## Inventory Snapshot (tracked tree)

```
apps/api/server.js          # prototype monolith
apps/api/public/index.html  # landing
apps/checkout/dist/         # static checkout
apps/dashboard/dist/        # static dashboard
packages/blockchain/        # RPC/REST stubs
packages/database/          # prisma + migrate.sql
packages/types/fee-engine.ts
packages/sdk-js/            # empty
packages/validation/        # empty
scripts/                    # verify + e2e + polar helper
docs/                       # Phase 0 expands this tree
```
