# SatoshiFlow — Implementation Roadmap (Phases 0–11)

**Status:** Planning backbone for parallel agents  
**Related:** [Project Status](./PROJECT_STATUS.md) · [System Architecture](./SYSTEM_ARCHITECTURE.md) · [Integration Contracts](./INTEGRATION_CONTRACTS.md) · [Universal Payment Engine Spec](./UNIVERSAL_PAYMENT_ENGINE_SPEC.md) · [Docs Index](../README.md)

> Acceptance criteria below are **gates**. A phase is not “done” if criteria are unmet, even if UI demos look complete.  
> **No simulated financial success** on any path labeled production/testnet/mainnet.

---

## Phase 0 — Discovery, Audit, Security Cleanup, Contracts

**Owner:** Platform / Architecture  
**Status:** This PR

### Deliverables
- Research reports; repository & security audits; secret removal from working tree; `.env.example`
- `SYSTEM_ARCHITECTURE`, `PAYMENT_STATE_MACHINES`, `INTEGRATION_CONTRACTS`, `PROJECT_STATUS`, docs index

### Acceptance criteria
- [x] Every claim in audit docs verified against source
- [x] No secret values in docs, `.env.example`, or active scripts
- [x] Frozen shared contracts published for Phase 1–10 agents
- [ ] Git history scrub or written rotation attestation (ops — may trail tip cleanup)

---

## Phase 1 — Platform Skeleton (TypeScript Strict API)

**Owner:** API Platform  
**Modules:** `apps/api`, `packages/validation`, `packages/types`, `packages/database`

### Work
- Replace prototype `server.js` with **Fastify + Zod + TypeScript strict**
- Prisma as sole schema owner; migrate from raw SQL ad hoc
- Config via env; structured logging; health/ready probes
- API key auth middleware; org scoping on all reads/writes
- Remove or hard-disable `/v1/payments/:id/confirm` outside `NODE_ENV=lab` with loud banners
- OpenAPI generation from Zod/Fastify schemas (initial)

### Acceptance criteria
- [ ] `tsc --strict` clean for API package
- [ ] Unauthenticated payment mutation rejected
- [ ] Idempotent `POST /v1/payments` covered by tests
- [ ] No hardcoded credentials in package
- [ ] OpenAPI artifact published at `/v1/openapi.json`

---

## Phase 2 — Merchant Wallets (Watch-Only On-Chain + Scoped LN Creds)

**Owner:** Blockchain Wallet Module  
**Modules:** `packages/blockchain`, DB `Wallet*` extensions

### Work
- Store ranged descriptors/xpubs; reject xprv/seeds
- Bitcoin Core watch-only wallet (`disable_private_keys=true`); `deriveaddresses` + index in Postgres
- Ingest LND baked macaroon / CLN rune with scope validation
- Never call `sendtoaddress` / `payInvoice` for merchant sale routing in platform services

### Acceptance criteria
- [ ] Descriptor import rejects private material (unit tests)
- [ ] Fresh address per payment attempt; no reuse
- [ ] LN credential probe fails closed if scopes exceed allowlist / admin macaroon detected

---

## Phase 3 — On-Chain Payment Rail (Dual Output + Fallback)

**Owner:** On-Chain Payments  
**Modules:** FeeEngine, PaymentRouter, PSBT helper, on-chain watcher

### Work
- Construct Merchant Output + Fee Output instructions (Pay-to-Many + PSBT helper)
- Dust guards: 294 / 330 / 546 sats by script type; min fee sats config
- Sub-dust / incompatible wallet → single merchant BIP321/21 + `FeeObligation`
- Watcher: mempool → `PAYMENT_DETECTED`; confirmations → `CONFIRMING` → `PAID`; RBF/conflicts handled
- Independent reconciliation of merchant `txid:vout` vs fee `txid:vout`

### Acceptance criteria
- [ ] Regtest proof: two-output tx credits merchant & fee independently
- [ ] 0-conf never yields `PAID`
- [ ] Below-dust path creates `FeeObligation`, not dust output
- [ ] Frontend cannot force paid

---

## Phase 4 — Lightning Payment Rail

**Owner:** Lightning Payments  
**Modules:** LN invoice service, fee strategy, LN watcher

### Work
- Merchant invoice for sale amount on **merchant node**
- Fee strategy A: separate SatoshiFlow fee invoice (two-step) with partial-success states  
  **or** B: merchant-paid periodic `FeeObligation` (recommended default)
- Watch invoices by `r_hash`; never treat MPP as multi-merchant split
- Accurate states: merchant paid / fee unpaid, etc.

### Acceptance criteria
- [ ] BOLT11 destination pubkey == merchant node for sale invoice
- [ ] Fee verified on independent invoice **or** obligation ledger — not assumed from merchant settle alone
- [ ] Partial success cannot mark fully `PAID`/`ACCOUNTED` without policy rules documented

---

## Phase 5 — Quotes, Fees, Ledger Integrity

**Owner:** Money Core  
**Modules:** QuoteService, FeeEngine, LedgerService

### Work
- Real rate provider + quote expiry; persist `Quote`
- Integer satoshi math; no float in financial paths
- Ledger entries **only** after verified settlement; balance projections derived from entries
- Customer-pays vs merchant-pays policies

### Acceptance criteria
- [ ] Expired quote cannot be paid
- [ ] Ledger invariant tests: Σ debits = Σ credits per payment
- [ ] Creation-time ledger path deleted

---

## Phase 6 — Workers, Queues, Webhooks

**Owner:** Async Platform  
**Modules:** `apps/worker`, Redis/Valkey, BullMQ

### Work
- Queue names per [INTEGRATION_CONTRACTS.md](./INTEGRATION_CONTRACTS.md)
- On-chain watcher, LN watcher, webhook dispatcher, fee billing jobs
- Webhook HMAC envelope + retries + delivery log

### Acceptance criteria
- [ ] At-least-once delivery with idempotent handlers
- [ ] HMAC verified in contract tests
- [ ] Failed deliveries retry with backoff; dead-letter visible

---

## Phase 7 — Merchant Dashboard & Hosted Checkout (Production UI)

**Owner:** Frontend  
**Modules:** `apps/dashboard`, `apps/checkout`

### Work
- Replace static HTML prototypes with real apps bound to `/v1` + SSE/webhooks
- Show dual-output / two-step / obligation UX honestly
- Remove simulate-pay buttons

### Acceptance criteria
- [ ] No UI control sets `PAID`
- [ ] Checkout displays exact sats and fee mode
- [ ] Dashboard scoped to authenticated org

---

## Phase 8 — Observability, CI Regtest, Hardening

**Owner:** Platform / QA  
**Modules:** OTel, `docker-compose.regtest.yml`, CI

### Work
- OpenTelemetry traces/metrics/logs
- Headless topology: bitcoind + customer/merchant/satoshiflow LND
- Polar remains optional desktop DX; CI must not require Polar GUI
- Secret scanning + dependency audit

### Acceptance criteria
- [ ] CI job proves on-chain dual-output + LN independent settle against ledger
- [ ] OTel spans on payment lifecycle
- [ ] gitleaks (or equivalent) clean on tip

---

## Phase 9 — Satoshi Store

**Owner:** Storefront  
**Modules:** `apps/satoshi-store` (new)

### Work
- Ecommerce demo consuming **only** public SatoshiFlow `/v1` API
- No direct DB or node RPC access from the store
- Honor fee modes and payment states from contracts

### Acceptance criteria
- [x] Store has zero imports from `packages/database` internals / node credentials
- [x] End-to-end purchase on regtest via public API (gated `RUN_REGTEST_E2E=1`)
- [x] Webhook-driven order fulfillment

---

## Phase 10 — Compliance Gate & Production Readiness

**Owner:** Founder + Counsel + Platform  
**Modules:** policy, env separation, runbooks

### Work
- Enforce `sandbox` / `regtest` / `testnet` / `mainnet` feature flags
- Execute Tanzania counsel checklist ([regulatory assessment](../research/TANZANIA_REGULATORY_ASSESSMENT.md))
- Incident response, key ceremony, backup/restore runbooks
- Penetration test on auth, webhooks, checkout

### Acceptance criteria
- [ ] Written counsel opinion on open legal questions
- [ ] Mainnet commercial flag defaults **off** until gate signed
- [ ] No simulation endpoints in mainnet builds
- [ ] Security audit issues Critical/High closed or accepted in writing

---

## Phase 11 — Universal Non-Custodial Payment Engine

**Owner:** Payments Platform + Blockchain + Satoshi Store  
**Modules:** `packages/database`, `packages/blockchain`, `apps/api`, `apps/worker`, SDKs, `apps/satoshi-store`  
**Spec:** [UNIVERSAL_PAYMENT_ENGINE_SPEC.md](./UNIVERSAL_PAYMENT_ENGINE_SPEC.md)

### Work
- Five modes under one API: one-time (unchanged), subscriptions+NWC mandates, metered microcredits, layaway/instalments, future `SettlementRail` adapters
- Additive Prisma: `BillingPlan`, `PaymentMandate`, `Subscription`/`SubscriptionCycle`, `InstallmentPlan`/`InstallmentPayment`, `SettlementNetwork`
- Preserve frozen `PaymentRail` (`ONCHAIN | LIGHTNING | AUTO`) and `/v1/payments`
- Workers: `sf.subscriptions.bill`, `sf.subscriptions.dunning`, `sf.installments.expire`
- OpenAPI + JS/Python SDK parity; Satoshi Store 4-flow showcase

### Acceptance criteria
- [ ] Spec published; zero simulated financial success in production paths
- [ ] NWC revoke/budget/offline → invoice-renewal fallback
- [ ] Dunning days 1/3/5 + 7-day grace expiry
- [ ] Layaway partials, overpay, FX policies, optimistic locking, cross-tenant isolation
- [ ] `pnpm typecheck|lint|build|openapi:check|test` + Python SDK pytest + compose config clean

---

## Module ownership map (parallel agents)

| Module | Primary phases | Owns DB entities (see contracts) |
| --- | --- | --- |
| API Platform | 1, 6, 8 | ApiKey, User, AuditLog (auth paths) |
| Money Core | 1, 5 | FeePolicy, FeeObligation, Quote, Ledger* |
| On-Chain | 2, 3, 8 | Wallet (ONCHAIN), PaymentAttempt on-chain fields |
| Lightning | 2, 4, 8 | Wallet (LIGHTNING), LN attempt fields |
| Async/Webhooks | 6 | Webhook* |
| Frontend | 7 | — (API client only) |
| Satoshi Store | 9 | Store-local orders only; payments via API |
| Compliance | 0, 10 | — |
