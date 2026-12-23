# Runbook: Chain Reorgs, RBF & Stuck Payments

**Audience:** On-chain / Lightning platform engineers  
**Related:** [PAYMENT_STATE_MACHINES.md](../architecture/PAYMENT_STATE_MACHINES.md) · [INTEGRATION_CONTRACTS.md](../architecture/INTEGRATION_CONTRACTS.md)

---

## 1. State vocabulary (do not invent new statuses)

| Status | Meaning |
| --- | --- |
| `PAYMENT_DETECTED` | 0-conf / mempool evidence seen — **not** safe to ship goods |
| `CONFIRMING` | Included in a block; waiting for `BITCOIN_REQUIRED_CONFIRMATIONS` |
| `PAID` / `ACCOUNTED` | Policy-complete settlement + (when applicable) ledger post |
| `REPLACED` | RBF / conflicting tx replaced prior attempt |
| `UNDERPAID` / `PARTIALLY_PAID` | Amount or rail incomplete |
| `EXPIRED` | Intent timed out unpaid |

Checkout UI must treat `PAYMENT_DETECTED` as **pending**, never paid.

---

## 2. Bitcoin reorg handling

1. **Detect:** confirmation watcher sees `confirmations` drop or best tip changes; conflicting txid for same outpoints.
2. **Action:**
   - If depth < required confirmations → move back toward `PAYMENT_DETECTED` / `CONFIRMING` per state machine (never jump to `PAID`).
   - If a previously accounted payment is reorged out → **SEV-1**: do **not** delete ledger rows; open reconciliation discrepancy; post a **reversing journal** after node proof of replacement or loss.
3. **Merchant messaging:** withhold fulfillment until confirmations recover; surface `CONFIRMING` in dashboard/SSE.
4. **Metrics:** watch `satoshiflow_reconciliation_mismatches_total{kind="BITCOIN_OUTPUT_MISMATCH"}`.

### RBF replacements

- Watcher must track replacement txids (`REPLACED` on superseded attempt).
- Verify **both** merchant and fee outputs independently on the **winning** tx (Pay-to-Many / multi-output).
- Dust / merchant-paid periodic path: only merchant output is on-chain; fee is a `FeeObligation` — do not invent a second output after the fact.

---

## 3. Stuck on-chain payments

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Forever `PAYMENT_DETECTED` | Low fee / mempool eviction | Advise merchant/customer RBF or wait; expire intent if past `expiresAt` |
| `CONFIRMING` but confirmations stall | Node lag / wrong wallet | Check `GET /readyz` bitcoin_rpc; `getblockchaininfo`; rescan watch-only descriptors |
| Merchant paid, fee missing | Partial multi-output / wrong PSBT | Underpaid / obligation path; never mark full `PAID` without fee policy satisfied |
| Double-spend race | Competing txs | Keep both attempts; settle winner only |

Expire via worker queue `sf.payments.expire` — ledger untouched for unpaid expires.

---

## 4. Lightning HTLC / invoice discrepancies

1. **Independent invoices:** merchant sale invoice and SatoshiFlow fee invoice settle on **different** nodes. Partial success is first-class (`PARTIALLY_PAID`).
2. **Lookup:** worker uses scoped macaroon/rune `LookupInvoice` / `listinvoices` by `r_hash` — never `SendPayment` with admin rights.
3. **HTLC in-flight:** keep `PAYMENT_DETECTED` / rail-pending until `SETTLED`; do not ledger-post on `OPEN`/`ACCEPTED`.
4. **Invoice mismatch (amount / settled vs ledger):** open reconciliation run (`POST /v1/reconciliation/runs`); follow [RECONCILIATION_MISMATCH.md](./RECONCILIATION_MISMATCH.md).
5. **Expired invoice vs open payment intent:** expire payment; create a new intent — do not revive BOLT11.

---

## 5. What not to do

- Do not call simulation `/confirm`.
- Do not mutate historical ledger lines.
- Do not “fix” paid in the dashboard when node proof is missing.
- Do not import admin macaroons to force-settle.
