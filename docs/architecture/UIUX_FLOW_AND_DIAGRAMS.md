# UI/UX Flow & System Architecture Diagrams

Interactive walkthrough: [SatoshiFlow UI/UX flow and system architecture](https://cursor.com/canvas/store-555d1136-4413-4618-9f47-a4352d8eaf02/a62048a3-9ff8-4e2e-80d2-33f98924eb10)

Notion project doc: [UI/UX Flow & System Architecture Diagrams](https://app.notion.com/p/43fecb6b6c1f81b1aac0e05a2c97eea0)

A screen-by-screen tour of Satoshi Store, Hosted Checkout, the webhook-verified receipt, and the Merchant Dashboard, followed by the SatoshiFlow architecture, payment rails, state machines, ledger, and webhook pipeline as built on the Phase 10 monorepo (`apps/satoshi-store`, `apps/checkout`, `apps/dashboard`, `apps/api`, `apps/worker`).

**Sources:** `Elogic360/satoshiFlow` · `packages/contracts`, `packages/database`, `packages/money` · `docs/SATOSHI_STORE_GUIDE.md`

---

## 1. End-to-end experience

A purchase crosses three apps. The store sells the books, SatoshiFlow Hosted Checkout collects a non-custodial Bitcoin or Lightning payment, and the store fulfils only after a signed webhook. The merchant watches the same payment in the dashboard.

### Journey

```mermaid
flowchart LR
  A["1 · Satoshi Store<br/>catalogue → cart → order"] --> B["2 · Hosted Checkout<br/>Lightning / Bitcoin, SSE"]
  B --> C["3 · Verified receipt<br/>HMAC webhook → unlock"]
  C --> D["4 · Merchant Dashboard<br/>ledger, fees, webhooks"]
```

| Local app | Port |
| --- | --- |
| SatoshiFlow API | `3000` |
| Hosted Checkout | `5173` |
| Merchant Dashboard | `5174` |
| Satoshi Store Vite | `5175` (proxies `/api` → `4010`) |
| Satoshi Store API | `4010` |

---

### Stage 1 — Satoshi Store Landing & Cart

Satoshi Store is the independent bookshop demo. It has no separate marketing landing page: the landing is the catalogue at `/`, with the hero line “Satoshi Store — a curated bookshop for Bitcoin, Lightning, distributed systems, and FinTech”. The store creates orders through `@satoshiflow/sdk-js` and hands the customer to Hosted Checkout.

Shared layout: top bar “Satoshi Store · Bitcoin bookshop” with nav “Catalogue · Orders · Cart (n)”, and a footer line “Independent merchant demo · talks to SatoshiFlow only via @satoshiflow/sdk-js + signed webhooks”.

```mermaid
flowchart LR
  L["Catalogue /<br/>hero + book grid<br/>GET /api/books"] --> BD["Book detail /books/:sku<br/>GET /api/books/:sku<br/>Add to cart"]
  L --> CD
  BD --> CD["Cart drawer (overlay)<br/>quantity steppers, total in sats"]
  CD --> SC["Store checkout /checkout, /cart<br/>optional email<br/>Pay with SatoshiFlow"]
  SC --> OC["Server: POST /api/orders<br/>SDK payments.create → POST /v1/payments"]
  OC --> HC["Redirect to returned checkout_url<br/>Hosted Checkout"]
```

**Catalogue grid (sample books):** Mastering Bitcoin — Antonopoulos — 12,000 sats · $12.00; Bitcoin whitepaper — S. Nakamoto — 1,000 sats · $1.00; Programming Bitcoin — J. Song — 15,000 sats · $15.00; Mastering Lightning — Antonopoulos et al. — 14,000 sats · $14.00; BOLT Spec Field Guide — Store Editorial — 8,000 sats · $8.00; Designing Data-Intensive Apps — M. Kleppmann — 18,000 sats · $18.00.

| Screen | Route | Calls | Notes |
| --- | --- | --- | --- |
| Catalogue (landing) | `/` | `GET /api/books` | Hero plus grid of books priced in sats and USD |
| Book detail | `/books/:sku` | `GET /api/books/:sku` | Category, ISBN, SKU, description, Add to cart |
| Cart drawer | overlay | local cart state | Quantity steppers, total, Checkout link |
| Store checkout | `/checkout`, `/cart` | `POST /api/orders` | Optional email; redirects to `checkout_url` |
| Order creation (server) | — | SDK `payments.create` → `POST /v1/payments` | `Idempotency-Key satoshi-store-{orderId}`; `feeMode=CUSTOMER_PAYS`; `railPreference=AUTO`; `lightningFeeStrategy=MERCHANT_PAID_PERIODIC`; return/cancel URLs in metadata |

The browser never holds the SatoshiFlow API key. Store-local routes are served by `apps/satoshi-store`; only the store server calls `/v1`.

---

### Stage 2 — Hosted Checkout (SSE + Bitcoin PSBT/Pay-to-Many & Lightning modes)

Hosted Checkout (`apps/checkout`, branded “SatoshiFlow Pay”) opens from `?token=…`, `/c/:token`, or `/pay/:token`. It loads `GET /v1/checkout/:token` and subscribes to `GET /v1/checkout/:token/events` over SSE, refetching on `PAYMENT_DETECTED`, `CONFIRMING`, `PAID`, `FEE_PENDING`, `PARTIALLY_PAID`, `UNDERPAID`, `OVERPAID`, and `EXPIRED`, with reconnect backoff from 1 s to 30 s. Rail tabs appear only when orchestration is `BOTH`.

Shared checkout layout: header “SatoshiFlow Pay” with a “● Live updates” indicator; payment ID `pay_…`; status line with countdown; amount breakdown; status badges; rail tabs; rail panel; footer “Non-custodial hosted checkout · SatoshiFlow”.

**Fee / amount breakdown (default 50 bps / 0.5%):** Merchant amount (e.g. 27,000 sats) · SatoshiFlow fee · either “Customer pays merchant amount” (`MERCHANT_PAID_PERIODIC` / dust fallback) or “Total due = merchant + fee” (`CUSTOMER_PAYS` dual-output / dual-invoice).

```mermaid
flowchart TB
  O["Open ?token=… / /c/:token / /pay/:token"] --> G["GET /v1/checkout/:token"]
  G --> SSE["Subscribe SSE GET /v1/checkout/:token/events<br/>refetch on status events · backoff 1 s → 30 s"]
  G --> T{"Rail tabs (only if orchestration = BOTH)"}
  T --> L1["Lightning · one tap<br/>MERCHANT_PAID_PERIODIC<br/>one merchant BOLT11 QR"]
  T --> L2["Lightning · dual invoice<br/>CUSTOMER_DUAL_INVOICE<br/>Step 1 merchant + Step 2 fee BOLT11"]
  T --> B1["Bitcoin · two-output<br/>DUAL_OUTPUT<br/>Pay-to-Many: Electrum CSV / Sparrow CSV / Bitcoin Core JSON"]
  T --> B2["Bitcoin · fallback<br/>MERCHANT_PAID_PERIODIC or fee below dust<br/>single BIP21 QR to merchant"]
  B1 --> PSBT["Verify signed PSBT<br/>POST /v1/payments/:id/bitcoin/verify-psbt"]
  B2 --> PSBT
  PSBT --> CONF["Confirmation progress<br/>confirmations / required · 0-conf RBF notice"]
  CONF --> DET["PAYMENT_DETECTED (0-conf, never PAID)"]
  DET --> PAID
  L1 --> PAID["Terminal: PAID / FEE_PENDING / UNDERPAID / OVERPAID / EXPIRED / CANCELLED<br/>proofs + Return to merchant"]
  L2 --> PAID
  SSE -.live updates.-> DET
  PAID --> RET["Return to store /orders/:id/return"]
```

| Panel | Condition in code | What the customer sees |
| --- | --- | --- |
| Lightning · one tap | `lightning.mode` or `lightning_fee_strategy` = `MERCHANT_PAID_PERIODIC` | One merchant BOLT11 QR; fee billed to merchant as FeeObligation |
| Lightning · dual invoice | mode `CUSTOMER_DUAL_INVOICE`, `independent_invoices = 2`, or `TWO_STEP_CUSTOMER` | Step 1 merchant invoice, Step 2 separate SatoshiFlow fee invoice |
| Bitcoin · two-output | `bitcoin.uses_multi_output` and `plan_kind = DUAL_OUTPUT` | Pay-to-Many exports: Electrum CSV, Sparrow CSV, Bitcoin Core JSON |
| Bitcoin · fallback | `plan_kind = MERCHANT_PAID_PERIODIC`, or fee below dust | Single BIP21 QR and merchant address; dust threshold shown |
| PSBT verify | every Bitcoin panel | Paste signed PSBT → `POST /v1/payments/:id/bitcoin/verify-psbt` |
| Confirmations | every Bitcoin panel | confirmations / required; 0-conf RBF notice |
| Terminal | `PAID`, `FEE_PENDING`, `UNDERPAID`, `OVERPAID`, `EXPIRED`, `CANCELLED` | Proofs and Return to merchant link |

Dust floors at the default 3 sat/vB are 294 sats (P2WPKH), 330 sats (P2WSH, P2TR) and 546 sats (P2PKH). When the fee output would fall below its floor, the plan becomes a single merchant output and the fee is recorded as a merchant obligation. BIP21 never splits outputs; BIP70 is not used (`bip21_splits_outputs: false`, `uses_bip70: false`). A single BOLT11 is never split across two nodes (`fake_single_payment_split: false`).

| Checkout path | Purpose | API |
| --- | --- | --- |
| `/?token=:id`, `/pay/:id`, `/c/:id` | Load session | `GET /v1/checkout/:token` |
| same | Live status | SSE `GET /v1/checkout/:token/events` |
| Bitcoin dual-output | Pay-to-Many + PSBT paste | Embedded `bitcoin.pay_to_many`; `POST /v1/payments/:id/bitcoin/verify-psbt` |

---

### Stage 3 — Webhook-Verified Receipt & Fulfilment

After checkout the customer returns to `/orders/:id/return`. The page only polls the store’s own `GET /api/orders/:id`; the order status changes only when SatoshiFlow posts a signed webhook to `POST /api/webhooks/satoshiflow`. The store verifies it with `SatoshiFlowClient.constructEvent` (HMAC-SHA256, replay window, eventId dedupe) and unlocks `GET /api/orders/:id/download` only once the order is `PAID`. **The return URL never marks an order paid.**

```mermaid
flowchart TB
  R["/orders/:id/return<br/>polls GET /api/orders/:id every 2 s"] --> P["PENDING_PAYMENT<br/>Waiting for SatoshiFlow webhook… Locked"]
  P --> D["PAYMENT_DETECTED<br/>Payment detected (0-conf / first evidence). Waiting for confirmed PAID webhook… Locked"]
  D --> PD["PAID<br/>Digital receipt unlocked<br/>Receipt code + per-book download tokens<br/>GET /api/orders/:id/download"]
  P --> PD
  P -. payment.underpaid .-> U["UNDERPAID<br/>Receipt stays locked (can still move to PAID)"]
  U --> PD
  P -. payment.expired .-> E["EXPIRED · Locked"]
  WH["SatoshiFlow signed webhook<br/>POST /api/webhooks/satoshiflow<br/>constructEvent (HMAC-SHA256)"] -.only source of status change.-> P
  AD["/admin/orders · Store orders & webhook log<br/>GET /api/orders + GET /api/webhooks/log every 4 s"]
```

| Webhook event | Store order status | Receipt |
| --- | --- | --- |
| `payment.payment_detected`, `payment.partially_paid` | `PAYMENT_DETECTED` | Locked |
| `payment.paid`, `payment.accounted` | `PAID` | Unlocked: receipt code and per-book download tokens |
| `payment.expired` | `EXPIRED` | Locked |
| `payment.underpaid` | `UNDERPAID` | Locked (can still move to PAID) |
| other event types | unchanged | Acknowledged and logged |

---

### Stage 4 — Merchant Dashboard & Developer Portal

The Merchant Portal (`apps/dashboard`) sits behind sign-in at `/login` and `/register` and uses a left sidebar with five areas plus the merchant account and Sign out. Every figure comes from the live `/v1` API; the dashboard contains no simulate-pay controls.

```mermaid
flowchart LR
  SI["Sign-in /login, /register"] --> OV["Overview /<br/>Merchant Direct Receipts · Platform Fee Obligations<br/>Payments tracked · Reconciliation last run"]
  SI --> PY["Payments /payments<br/>filters + Detail drawer + Cancel"]
  SI --> WA["Wallets & Nodes /wallets<br/>watch-only descriptor · scoped LN credentials"]
  SI --> LE["Ledger & Reconciliation /ledger<br/>journals · fee obligations · recon runs"]
  SI --> DP["Developer Portal /developers<br/>API keys · webhooks · deliveries · OpenAPI & SDK"]
```

| Area | Route | API endpoints |
| --- | --- | --- |
| Overview | `/` | `GET /v1/payments`, `GET /v1/fee-obligations`, optional `GET /v1/reconciliation/runs/:id` |
| Payments | `/payments` | `GET /v1/payments`, `GET /v1/payments/:id`, `GET /v1/payments/:id/lightning`, `POST /v1/payments/:id/cancel` |
| Wallets & Nodes | `/wallets` | `GET /v1/wallets`, `PUT /v1/wallets/onchain`, `PUT /v1/wallets/lightning` |
| Ledger & Reconciliation | `/ledger` | `GET /v1/ledger/entries`, `GET /v1/fee-obligations`, `POST /v1/fee-obligations/:id/settle-invoice`, `POST /v1/reconciliation/runs`, `GET /v1/reconciliation/runs/:id` |
| Developer Portal | `/developers` | `GET/POST /v1/api-keys`, `DELETE /v1/api-keys/:id`, `GET/POST /v1/webhooks`, `GET /v1/webhooks/deliveries`, `POST /v1/webhooks/deliveries/:id/replay`, `GET /v1/openapi.json` |
| Sign-in | `/login`, `/register` | `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/merchants/register` |

Wallets accept **watch-only** Bitcoin descriptors / xpubs and **scoped** Lightning macaroons / CLN runes. Private keys, seeds, xprv, WIF, and `admin.macaroon` are rejected.

---

## 2. Full system architecture & Satoshi Store isolation boundary

```mermaid
flowchart LR
  subgraph ISO["Satoshi Store isolation boundary — public API only"]
    store["Satoshi Store<br/>apps/satoshi-store"]
  end
  checkout["Hosted Checkout<br/>apps/checkout · SSE"]
  dash["Merchant Dashboard<br/>apps/dashboard · portal + dev portal"]
  api["SatoshiFlow API<br/>apps/api · Fastify /v1"]
  pg[("PostgreSQL<br/>payments, ledger, outbox")]
  vk[("Valkey / Redis<br/>BullMQ queues")]
  worker["Workers<br/>apps/worker · BullMQ"]
  btc["bitcoind watch-only<br/>merchant descriptors"]
  mln["Merchant LND / CLN<br/>scoped macaroon / rune"]
  fln["SatoshiFlow fee node<br/>platform fee invoices only"]
  obs["Observability<br/>/metrics · /healthz · /readyz"]

  store -->|"SDK → /v1/payments"| api
  checkout -->|"public checkout + SSE"| api
  dash -->|"merchant /v1"| api
  api -->|"state + outbox"| pg
  api -->|enqueue| vk
  vk -->|jobs| worker
  worker -->|"transitions + ledger"| pg
  worker -->|"txid:vout"| btc
  worker -->|LookupInvoice| mln
  worker -->|"fee r_hash"| fln
  worker -.->|"HMAC webhooks"| store
  api -.-> obs
```

| BullMQ queue | Worker | Job |
| --- | --- | --- |
| `sf.onchain.watch` | confirmation-watcher | Verify outputs in bitcoind, track confirmations, RBF and reorgs |
| `sf.lightning.watch` | settlement-watcher | LookupInvoice on merchant and fee nodes independently |
| `sf.outbox.relay` | relay-worker | Claim outbox rows and create idempotent deliveries |
| `sf.webhooks.deliver` | webhook-worker | Sign and POST webhooks with backoff, up to 8 attempts |
| `sf.payments.expire` | expire-worker | Expire unpaid payments and attempts |
| `sf.fees.bill` | fee billing | Periodic merchant fee obligations |

- **Isolation boundary:** Satoshi Store may use only `@satoshiflow/sdk-js` / `satoshiflow` (Python), the public `/v1` REST API, and signed webhooks; `isolation.boundary.test.ts` fails the build on imports from database, blockchain, api, or worker internals.
- **Zero custody:** merchants register watch-only descriptors and scoped node credentials; the API rejects private keys, seeds, and `admin.macaroon`.
- **Readiness:** `/readyz` checks Postgres, Redis, and optionally bitcoind RPC; `/healthz` is liveness.

### Fee & pricing model (implemented)

| Lever | Behaviour |
| --- | --- |
| Default rate | `SATOSHIFLOW_FEE_BPS=50` (0.5%) — integer ceil math in `packages/money` |
| `CUSTOMER_PAYS` (default) | Merchant receives `merchantSats`; customer pays `ceil(merchantSats * 10000 / (10000 - bps))` |
| `MERCHANT_PAYS` | Customer pays exactly `merchantSats`; fee accrued as FeeObligation |
| On-chain `DUAL_OUTPUT` | Two outputs when customer-pays, multi-output wallet, fee ≥ dust and ≥ `SATOSHIFLOW_MIN_ONCHAIN_FEE_SATS` (default 1000), fee descriptor configured |
| On-chain fallback | Single merchant BIP21 + FeeObligation |
| Lightning `MERCHANT_PAID_PERIODIC` (default) | One merchant BOLT11 + FeeObligation |
| Lightning `CUSTOMER_DUAL_INVOICE` | Two independent BOLT11s; `PAID` only when both settle |

**Is this architecture realistic / implementable with Lightning nodes?** Yes for regtest / Polar / scoped production nodes: merchants supply watch-only on-chain descriptors and least-privilege LND/CLN credentials; SatoshiFlow runs a separate fee node for platform invoices. Settlement is verified by independent `txid:vout` / `LookupInvoice` proofs — not by trusting the browser. Mainnet go-live remains behind the Tanzania compliance gate (`docs/compliance/TANZANIA_MAINNET_GATE.md`).

---

## 3. Non-custodial payment rail sequences

### Bitcoin on-chain multi-output sequence

```mermaid
sequenceDiagram
  participant cust as Customer wallet (Sparrow / Electrum / Core)
  participant co as Hosted Checkout
  participant api as SatoshiFlow API
  participant btc as bitcoind (watch-only)
  participant m as Merchant wallet (direct receipt)
  participant f as SatoshiFlow fee (fee output)
  co->>api: GET /v1/checkout/:token
  api-->>co: Pay-to-Many exports (DUAL_OUTPUT) or single URI
  Note over api: If the fee output is below dust, plan is MERCHANT_PAID_PERIODIC: one output to the merchant plus a FeeObligation.
  cust->>m: Output 0: merchant sats (customer-signed tx)
  cust->>f: Output 1: fee sats (same tx)
  co->>api: optional POST …/bitcoin/verify-psbt
  btc-->>api: mempool txid seen → PAYMENT_DETECTED
  Note over api: 0-conf never becomes PAID (full-RBF).
  btc-->>api: confirmed: verify merchant txid:vout and fee txid:vout
  api-->>co: SSE PAID → refetch → Payment complete
```

### Lightning non-custodial sequence

```mermaid
sequenceDiagram
  participant cust as Customer wallet (Lightning)
  participant co as Hosted Checkout
  participant api as SatoshiFlow API / worker
  participant m as Merchant LND/CLN (scoped credentials)
  participant f as SatoshiFlow fee node
  api->>m: create merchant invoice (merchant sats)
  api->>f: create fee invoice (dual-invoice mode only)
  co->>api: GET /v1/checkout/:token
  api-->>co: independent BOLT11 invoice(s)
  cust->>m: pay merchant invoice
  cust->>f: pay fee invoice (dual-invoice mode)
  api->>m: LookupInvoice merchant r_hash
  api->>f: LookupInvoice fee r_hash
  Note over api: One leg settled → PARTIALLY_PAID / FEE_PENDING. Periodic mode: merchant settled + FeeObligation recorded → PAID.
  api-->>co: SSE PAID when policy satisfied
```

---

## 4. Payment, fee and store order state machines

### PaymentStatus

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> QUOTED
  QUOTED --> PAYMENT_READY
  PAYMENT_READY --> PAYMENT_DETECTED: on-chain
  PAYMENT_DETECTED --> CONFIRMING
  CONFIRMING --> PAID
  PAYMENT_READY --> PARTIALLY_PAID: Lightning leg
  PARTIALLY_PAID --> PAID
  PAYMENT_READY --> PAID: Lightning
  PAID --> ACCOUNTED: ledger posted
  PAYMENT_DETECTED --> REPLACED: RBF / reorg
  REPLACED --> PAYMENT_DETECTED: new tx
  PAYMENT_READY --> UNDERPAID
  UNDERPAID --> PAID
  PAYMENT_READY --> EXPIRED
  CONFIRMING --> FAILED
  EXPIRED --> [*]
  FAILED --> [*]
  ACCOUNTED --> [*]
```

States: `CREATED`, `QUOTED`, `PAYMENT_READY`, `PAYMENT_DETECTED` (0-conf / mempool), `CONFIRMING`, `PARTIALLY_PAID` (one leg settled), `PAID` (node-verified), `ACCOUNTED` (ledger posted), `REPLACED` (RBF / reorg), `UNDERPAID`, `EXPIRED` (terminal), `FAILED` (terminal).

**Implementation note:** create currently inserts `PAYMENT_READY` immediately (quote fields still populated). On-chain 0-conf → `PAYMENT_DETECTED` only; N confirmations → `PAID` then ledger → `ACCOUNTED`.

### FeeObligation

```mermaid
stateDiagram-v2
  [*] --> OPEN: fee recorded as obligation
  OPEN --> INVOICED: settle invoice issued
  INVOICED --> PAID
  OPEN --> PAID
  OPEN --> CANCELLED
  OPEN --> WRITTEN_OFF
  INVOICED --> CANCELLED
  INVOICED --> WRITTEN_OFF
  PAID --> [*]
  CANCELLED --> [*]
  WRITTEN_OFF --> [*]
```

Reasons include `ONCHAIN_FEE_SUB_DUST`, `ONCHAIN_WALLET_NO_MULTI_OUTPUT`, `LIGHTNING_MERCHANT_PAID_PERIODIC`, `MERCHANT_PAYS_POLICY`.

### Store order

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT
  PENDING_PAYMENT --> PAYMENT_DETECTED
  PAYMENT_DETECTED --> PAID
  PENDING_PAYMENT --> PAID
  PENDING_PAYMENT --> UNDERPAID
  UNDERPAID --> PAID: receipt unlocked
  PENDING_PAYMENT --> EXPIRED
  PAYMENT_DETECTED --> FAILED
  PAID --> [*]
  EXPIRED --> [*]
  FAILED --> [*]
```

| Rule | Where enforced | Effect |
| --- | --- | --- |
| Independent legs | Checkout badges, `transitionPayment` | `merchant_payment_status` and `fee_payment_status` tracked separately; PAID needs merchant leg plus fee leg or FeeObligation |
| 0-conf RBF guard | `payment-transitions.ts`, on-chain watcher | Mempool or 0 confirmations can only reach `PAYMENT_DETECTED` |
| Node proof required | `transitionPayment` | PAID rejected without `nodeProof` |
| Dual-rail race | `PaymentRouter.onRailSettled` | Losing rail’s attempt marked `SUPERSEDED`; ledger never mutated |
| Reorg / RBF | `handleReorgOrReplacement` | Status `REPLACED`, attempt `RBF_CONFLICT`; compensating `REVERSAL_` journal, never edits |
| Idempotency | seen eventIds | Duplicate evidence returns duplicate, no double posting |
| No browser PAID | `POST /v1/payments/:id/confirm` | Returns `SIMULATION_DISABLED` outside lab flags |

---

## 5. BIGINT double-entry ledger, reconciliation and outbox webhooks

### BIGINT double-entry ledger

```mermaid
flowchart LR
  proof["Node-verified PAID<br/>txid:vout / r_hash"] --> post["postJournalEntry<br/>idempotencyKey, nodeProof"]
  post --> bal["assertJournalBalanced<br/>SUM(DEBIT) = SUM(CREDIT), ≥ 2 lines, amounts > 0"]
  bal --> sep["assertCustodySeparation<br/>MERCHANT_* vs FEE_* journals"]
  sep --> mr["MERCHANT_NON_CUSTODIAL<br/>merchant direct receipts"]
  sep --> pf["PLATFORM_FEE<br/>platform fee revenue"]
  sep -.-> pc["PLATFORM_CONTROL<br/>balancing / clearing"]
  mr -.->|"reorg"| rev["REVERSAL_ journal<br/>compensating, reversesEntryId"]
```

Amounts are BIGINT satoshis. A `MERCHANT_` journal that posts to a `PLATFORM_FEE` account, or a `FEE_` journal that posts to a `MERCHANT_NON_CUSTODIAL` account, raises `LedgerComminglingError`. Live journals use `SETTLEMENT_DUAL` or `MERCHANT_SETTLEMENT` (obligation-only). Custody scopes: `MERCHANT_NON_CUSTODIAL` vs `PLATFORM_FEE`.

### Node reconciliation

```mermaid
flowchart LR
  run["POST /v1/reconciliation/runs<br/>ReconciliationEngine"] --> led["Ledger journals per payment<br/>merchant vs fee sums"]
  run --> btc["bitcoind txid:vout<br/>skip SUPERSEDED / EXPIRED"]
  run --> ln["LND LookupInvoice r_hash<br/>merchant + fee nodes"]
  run --> obl["FeeObligations<br/>settled amounts"]
  led --> cmp{"Compare ledger vs nodes"}
  btc --> cmp
  ln --> cmp
  obl --> cmp
  cmp -->|agree| ok["MATCHED / CLEAN<br/>zero commingling"]
  cmp -.->|differ| bad["Discrepancies<br/>e.g. COMMINGLING_DETECTED"]
```

### Transactional outbox webhook pipeline

```mermaid
sequenceDiagram
  participant w as Watchers (on-chain / Lightning)
  participant pg as PostgreSQL (state + outbox, one tx)
  participant relay as sf.outbox.relay
  participant deliver as sf.webhooks.deliver
  participant store as Satoshi Store (/api/webhooks/satoshiflow)
  w->>pg: transition + ledger + OutboxEvent PENDING
  relay->>pg: claim pending (batch ≤ 50) → PROCESSING
  relay->>deliver: create delivery per active, subscribed endpoint
  Note over relay,deliver: Existing delivery for the same endpoint, event and evidence is reused (idempotent).
  deliver->>store: POST raw body, X-SatoshiFlow-Signature: t=…,v1=HMAC-SHA256
  store->>store: constructEvent → dedupe eventId → update order
  store-->>deliver: 200 received
  Note over deliver: Failure: exponential backoff 2 s × 2^(attempt−1); after 8 attempts → DEAD_LETTER; replay from Developer Portal.
```

1. **Atomic write** — Payment state, ledger and the outbox event commit together, so no webhook exists without its state change.
2. **Relay** — Outbox statuses move `PENDING → PROCESSING → PUBLISHED`, or `FAILED → DEAD_LETTER`.
3. **Signed delivery** — Headers carry the signature, `X-SatoshiFlow-Event`, `X-SatoshiFlow-Delivery-Id` and correlation IDs; the 300 s replay window is checked.
4. **Verified fulfilment** — The store rejects missing (401) or invalid (400) signatures and logs every delivery as accepted, duplicate or rejected.

---

## 6. Related docs

| Document | Role |
| --- | --- |
| [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | Runtime topology |
| [PAYMENT_STATE_MACHINES.md](./PAYMENT_STATE_MACHINES.md) | Frozen payment transitions |
| [INTEGRATION_CONTRACTS.md](./INTEGRATION_CONTRACTS.md) | Package boundaries, HMAC, queues |
| [../SATOSHI_STORE_GUIDE.md](../SATOSHI_STORE_GUIDE.md) | Store-local API + isolation |
| [../api/SDK_QUICKSTART.md](../api/SDK_QUICKSTART.md) | JS / TS / Python SDKs |
| [../api/WEBHOOKS_GUIDE.md](../api/WEBHOOKS_GUIDE.md) | Webhook signing & `constructEvent` |
| [../compliance/TANZANIA_MAINNET_GATE.md](../compliance/TANZANIA_MAINNET_GATE.md) | Mainnet legal hold |
