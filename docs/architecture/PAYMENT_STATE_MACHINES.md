# SatoshiFlow — Payment State Machines

**Status:** Frozen contract for Phases 1–10 (prototype does **not** fully implement these)  
**Related:** [Integration Contracts](./INTEGRATION_CONTRACTS.md) · [Technical Research](../research/TECHNICAL_RESEARCH.md) · [Docs Index](../README.md)

---

## 1. Hard rules

1. **Idempotent transitions only** — applying the same event twice must not double-book ledger or webhooks.
2. **Never allow frontend-driven `CREATED → PAID`** (or any jump to `PAID` / `ACCOUNTED` without settlement proof).
3. **`POST /v1/payments/:id/confirm` is a simulation shortcut** — forbidden in production builds; documented for removal.
4. **0-conf / mempool detection ⇒ `PAYMENT_DETECTED` only** — never `PAID` (full-RBF awareness).
5. Merchant receipt and fee receipt are tracked **independently**; payment-level `PAID` requires policy-complete settlement (both rails satisfied **or** fee deferred via `FeeObligation` per configured strategy).

---

## 2. Common payment states

Canonical `Payment.status` enum (string values frozen):

| State | Meaning |
| --- | --- |
| `CREATED` | Payment row exists; no locked quote yet |
| `QUOTED` | FX locked; satoshi amounts computed; quote expiry set |
| `PAYMENT_READY` | Instructions issued (addresses/invoices/PSBT/Pay-to-Many text) |
| `PAYMENT_DETECTED` | On-chain: in mempool / 0-conf observed (RBF possible) |
| `CONFIRMING` | On-chain: included in block; waiting for N confirmations |
| `PARTIALLY_PAID` | One leg succeeded (e.g. merchant LN paid, fee unpaid) — see rail substates |
| `PAID` | Settlement policy satisfied for merchant funds (+ fee or obligation) |
| `ACCOUNTED` | Immutable ledger entries committed; webhook `payment.accounted` eligible |
| `UNDERPAID` | Observed amount &lt; required (terminal or recoverable per policy) |
| `EXPIRED` | Quote or payment window elapsed without success |
| `FAILED` | Unrecoverable error / abandoned |
| `REPLACED` | On-chain original tx replaced via RBF/conflict |

**Allowed high-level transitions:**

```text
CREATED → QUOTED → PAYMENT_READY → PAYMENT_DETECTED → CONFIRMING → PAID → ACCOUNTED
                 ↘                 ↘ PARTIALLY_PAID ↗
                 ↘ EXPIRED / FAILED / UNDERPAID
PAYMENT_DETECTED → REPLACED → PAYMENT_DETECTED (new tx) | FAILED
```

Lightning may skip `PAYMENT_DETECTED`/`CONFIRMING` and go `PAYMENT_READY → PARTIALLY_PAID|PAID` based on invoice settles.

---

## 3. Bitcoin on-chain rail substates

Stored on `PaymentAttempt` (and future rail columns) — not only on `Payment.status`:

| Substate | Meaning |
| --- | --- |
| `INSTR_ISSUED` | Merchant address + fee address (or single merchant + obligation) issued |
| `MEMPOOL_SEEN` | txid seen in mempool; outputs matched or partially matched |
| `MERCHANT_OUT_OK` | Merchant `txid:vout` amount/script verified |
| `FEE_OUT_OK` | Fee `txid:vout` verified **or** `FEE_OBLIGATION_RECORDED` |
| `CONFIRMED_N` | confirmations ≥ threshold |
| `RBF_CONFLICT` | `walletconflicts` / disappearance detected |

**Output verification rule:** For split mode, require **both** merchant and fee outputs (scriptPubKey + sats ≥ expected) before payment-level `PAID`, unless fee mode is periodic obligation.

**Dust rule:** If fee sats &lt; script dust limit or configured minimum → do not create fee output; set `FEE_OBLIGATION_RECORDED` and allow merchant-only single output.

---

## 4. Lightning rail substates

| Substate | Meaning |
| --- | --- |
| `MERCHANT_INVOICE_OPEN` | BOLT11 on merchant node created |
| `FEE_INVOICE_OPEN` | SatoshiFlow fee invoice created (two-step mode) |
| `MERCHANT_SETTLED` | Merchant `r_hash` settled |
| `FEE_SETTLED` | Fee `r_hash` settled |
| `FEE_OBLIGATION_RECORDED` | Merchant-paid periodic mode |
| `PARTIAL_SUCCESS` | Exactly one of merchant/fee settled in two-step mode |

**Payment-level mapping:**

- Two-step: `PAID` only when `MERCHANT_SETTLED && FEE_SETTLED` (or documented grace policy — default: both required).
- Merchant-paid fee: `PAID` when `MERCHANT_SETTLED && FEE_OBLIGATION_RECORDED`.

---

## 5. Idempotent transition API (worker-internal)

```ts
// Pseudocode contract — implement in Phase 1+
transitionPayment({
  paymentId,
  from: PaymentStatus[],      // allowed current states
  to: PaymentStatus,
  eventId: string,            // idempotency key for this evidence
  evidence: SettlementEvidence
}): Promise<'applied' | 'duplicate' | 'rejected'>
```

- `eventId` examples: `onchain:txid`, `onchain:txid:vout:merchant`, `ln:r_hash`, `sim:confirm` (lab only).
- Ledger posting keyed by `(paymentId, journalCode)` unique constraint.
- Webhook emissions keyed by `(paymentId, eventType, evidenceId)`.

---

## 6. Forbidden transitions

| Transition | Why forbidden |
| --- | --- |
| `CREATED → PAID` | No quote/instructions/settlement |
| `QUOTED → PAID` | No settlement proof |
| `PAYMENT_READY → PAID` via HTTP from browser | Frontend-driven settlement |
| Any → `ACCOUNTED` without `PAID` | Ledger must follow settlement |
| `PAID → PAYMENT_READY` | No rewind without compensating journal (out of scope v1) |

---

## 7. Prototype gap (current code)

| Behavior today | Required |
| --- | --- |
| Insert as `PAYMENT_READY` immediately | Start `CREATED` → `QUOTED` → `PAYMENT_READY` |
| `/confirm` sets `PAID` | Delete/disable; worker evidence only |
| No `PAYMENT_DETECTED` | Implement watcher |
| Ledger at create | Ledger at `ACCOUNTED` after `PAID` |
