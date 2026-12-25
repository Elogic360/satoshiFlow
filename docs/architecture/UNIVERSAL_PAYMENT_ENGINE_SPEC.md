# SatoshiFlow — Universal Non-Custodial Payment Engine (Phase 11)

**Status:** Approved architecture — implement additively  
**Related:** [Integration Contracts](./INTEGRATION_CONTRACTS.md) · [Payment State Machines](./PAYMENT_STATE_MACHINES.md) · [System Architecture](./SYSTEM_ARCHITECTURE.md) · [Implementation Roadmap](./IMPLEMENTATION_ROADMAP.md)

> **Non-negotiable:** Strictly non-custodial. Merchant funds always settle to the merchant’s own wallet/node. Zero simulated financial success in production, testnet, or mainnet. Preserve `/v1/payments` and the frozen `PaymentRail` enum `ONCHAIN | LIGHTNING | AUTO`.

---

## 1. Purpose

One universal non-custodial API covering five payment modes. Modes 1–4 are product surfaces; Mode 5 is a settlement-adapter seam for future multi-rail plugins. Checkout orchestration still uses frozen `PaymentRail`. Future stablecoin/Taproot Assets rails register as `SettlementNetwork` plugins and **must not** mutate `PaymentRail`.

---

## 2. Five payment modes

### Mode 1 — One-Time Checkout (unchanged)

- **API:** existing `POST/GET /v1/payments` (+ cancel, bitcoin/lightning helpers)
- **Settlement:** Bitcoin on-chain dual-output / Lightning merchant invoice + independent fee leg
- **Invariant:** No simulated `PAID`; node-verified settlement only

### Mode 2 — Recurring Subscriptions & Mandates

- **NWC (NIP-47) capped spending mandates:** customer grants a connection URI; SatoshiFlow stores only an **encrypted vault reference** (never raw URI/secret in logs or API responses)
- **Local pre-flight:** before `pay_invoice`, enforce mandate `ACTIVE`, budget (`spentMsatInPeriod` + invoice ≤ `maxAmountMsat`), and period rollover
- **Fallback:** if NWC fails, budget exceeded, wallet offline, or mandate revoked/paused → scheduled invoice-renewal (create PaymentIntent on merchant node) + `subscription.invoice_due` webhook
- **Dunning:** retries on **days 1, 3, 5** within `gracePeriodDays` (default **7**); then `EXPIRED`
- **API:** `/v1/plans`, `/v1/mandates`, `/v1/subscriptions`

### Mode 3 — Pay-As-You-Go / Metered Services

- **API:** existing `/v1/microcredits/*` (L402 + `BigInt` msat metering)
- **Extensions:** usage plans via `BillingPlan` (`kind: METERED`), optional NWC auto-top-up linked to a `PaymentMandate`
- Debit remains idempotent; insufficient balance → HTTP 402 / L402 challenge (never fake credit)

### Mode 4 — Accumulating / “Pay Small, Small” (Layaway & Structured Instalments)

Customer pays **arbitrary partial amounts** or scheduled instalments **directly to the merchant’s own wallet** until 100% funded.

| Field / policy | Behavior |
| --- | --- |
| Progress | Verified cumulative `paidMsat` / `paidMinor` vs `targetMsat` / `targetAmountMinor` |
| FX policy | `FIXED_CRYPTO_TARGET` · `FIAT_PEGGED_DYNAMIC` (**default for USD-priced items**) · `STABLECOIN_1_TO_1` |
| Platform fee | **0.5% (50 bps)** accrued separately (`feeMsatAccrued`); sub-dust → `MERCHANT_PAID_PERIODIC` fee obligation |
| Overpayment | Record `overpaidMsat`; emit `installment_plan.overpaid`; still complete when target met |
| Expiry | `expiresAt`; unpaid/partial → `EXPIRED` + webhook; refunds are **merchant-controlled** (SatoshiFlow never custodially refunds) |
| Completion | At ≥100% verified funding → `COMPLETED` + `installment_plan.completed` |
| Concurrency | Optimistic `version` + idempotency keys on partial payment intents / settlement hooks |

**API:** `/v1/installment-plans`

### Mode 5 — Future Multi-Rail Extensibility

- **`SettlementRail` adapter interface** in `packages/blockchain`
- **`SettlementNetwork` enum:** `BITCOIN_ONCHAIN`, `BITCOIN_LIGHTNING`, `USDT_EVM`, `USDC_EVM`, `USDT_TRON`, `USDC_SOLANA`, `USDT_TAPROOT_ASSETS`
- Active now: Bitcoin On-Chain + Lightning
- Future plugins: opt-in stablecoin / Taproot Assets via **stateless atomic fee-split routers** or **direct transfer + periodic fee settlement**
- **Must not** alter frozen `PaymentRail`

---

## 3. Data model (additive Prisma)

New enums/models only — never break existing tables or `PaymentRail`.

| Model | Role |
| --- | --- |
| `BillingPlan` | Template: `ONE_TIME` \| `RECURRING` \| `METERED` \| `LAYAWAY` / instalment; interval `DAILY\|WEEKLY\|MONTHLY\|YEARLY`; `amountMinor`, `currency`, `defaultFxPolicy`, `gracePeriodDays` |
| `PaymentMandate` | NWC NIP-47 spending mandate; `maxAmountMsat`, `period`, `spentMsatInPeriod`, `status: ACTIVE\|PAUSED\|REVOKED\|EXPIRED`; `nwcSecretRef` (vault) |
| `Subscription` / `SubscriptionCycle` | Lifecycle + per-cycle PaymentIntent; dunning counters; optional `mandateId` |
| `InstallmentPlan` / `InstallmentPayment` | Layaway progress, FX, fees, optimistic versioning, idempotency |

---

## 4. REST surface (additive)

Preserve all existing `/v1/payments` and `/v1/microcredits/*` routes.

| Resource | Paths |
| --- | --- |
| Plans | `POST/GET /v1/plans`, `GET/PATCH/DELETE /v1/plans/:id` |
| Mandates | `POST /v1/mandates`, `GET /v1/mandates/:id`, `POST .../revoke`, `POST .../pause`, `POST .../resume` |
| Subscriptions | `POST/GET /v1/subscriptions`, `GET /v1/subscriptions/:id`, pause/resume/cancel, `POST .../renew` (trigger/preview renewal invoice) |
| Installment plans | `POST/GET /v1/installment-plans`, `GET .../:id`, `POST .../payments` (next partial intent), settlement hook, cancel/expire |

Auth: existing Bearer API keys + scopes (`payments:read` / `payments:write`). Cross-tenant isolation on every read/write.

---

## 5. Webhooks (signed outbox)

Emit via existing outbox + HMAC delivery:

**Mandates:** `mandate.created`, `mandate.revoked`, `mandate.budget_exceeded`  
**Subscriptions:** `subscription.created`, `subscription.renewed`, `subscription.invoice_due`, `subscription.past_due`, `subscription.cancelled`, `subscription.expired`  
**Installments:** `installment_plan.created`, `installment_plan.payment_received`, `installment_plan.overpaid`, `installment_plan.completed`, `installment_plan.expired`, `installment_plan.cancelled`

Idempotency: `aggregateId:eventType:evidenceId` (same outbox pattern as payments).

---

## 6. Worker consumers (additive)

Existing five consumers unchanged. New queues:

| Queue | Job | Behavior |
| --- | --- | --- |
| `sf.subscriptions.bill` | `subscription-billing` | Generate renewal PaymentIntent; attempt NWC auto-pay if active mandate; else invoice-due webhook |
| `sf.subscriptions.dunning` | `dunning-retry` | Retries days 1, 3, 5 within grace; `EXPIRED` when grace ends |
| `sf.installments.expire` | `installment-expiry` | Open/partially-paid past `expiresAt` → `EXPIRED` + webhook |

Graceful shutdown + metrics alongside existing runtime.

---

## 7. NWC (NIP-47) rules

1. Parse `nostr+walletconnect://` URIs in `packages/blockchain` / API service layer
2. Persist **encrypted vault ref only** (`nwcSecretRef`)
3. Pre-flight budget + status before any `pay_invoice`
4. Test injection allowed in lab/test only — **never fake success in production**
5. On failure / revoke / budget exceed → invoice-renewal fallback (never silent skip)

---

## 8. Satoshi Store showcase (public API only)

Store consumes **only** public REST/SDK + signed webhooks:

1. One-time book purchase (existing)
2. Satoshi Book Club subscription (NWC option + invoice fallback + live status badge)
3. Pay Small, Small layaway (arbitrary partials, progress bar, FX badge, unlock on `installment_plan.completed`)
4. Pay-Per-Chapter reader (L402 micro-credit pass)

---

## 9. Acceptance gates

- `pnpm typecheck` · `pnpm lint` · `pnpm build` · `pnpm openapi:check` · `pnpm test`
- `pytest` in `packages/sdk-python` (no committed venv)
- Docker Compose YAML validation
- Edge cases: revoked/budget/offline NWC → fallback; dunning 1/3/5; webhook idempotency; layaway partials/overpay/FX/fee/concurrency/expiry; cross-tenant isolation; no NWC secret leakage
