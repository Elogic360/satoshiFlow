# Runbook: Reconciliation Mismatch

**Audience:** Finance / ledger / platform  
**Related:** Proof Gate 3 (node-verified `BIGINT` ledger) · [SYSTEM_ARCHITECTURE.md](../architecture/SYSTEM_ARCHITECTURE.md)

---

## 1. Principles

1. **Append-only ledger** — never `UPDATE`/`DELETE` journal lines. Correct with **reversing entries**.
2. **Node is source of settlement truth** — bitcoind `txid:vout` and Lightning invoice state outrank dashboard guesses.
3. **Zero commingling** — merchant direct receipts must not sit in `PLATFORM_FEE_*` accounts.
4. Simulation `/confirm` is disabled; do not invent paid state to clear a mismatch.

---

## 2. Trigger

- Metric: `satoshiflow_reconciliation_mismatches_total`
- API: `POST /v1/reconciliation/runs` → status `DISCREPANCIES_FOUND`
- Discrepancy kinds include:
  - `BITCOIN_OUTPUT_MISMATCH` / `BITCOIN_OUTPUT_MISSING`
  - `LIGHTNING_INVOICE_MISMATCH` / `LIGHTNING_INVOICE_MISSING`
  - `LEDGER_NODE_BALANCE_MISMATCH`
  - `FEE_OBLIGATION_MISMATCH`
  - commingling / proof failures in run summary

---

## 3. Investigation steps

1. Pull the run + discrepancies (`GET` reconciliation routes / dashboard finance view).
2. Note `payment_intent_id`, expected vs observed JSON (sats as integer strings).
3. **On-chain:**
   - `gettxout` / `getrawtransaction` on watch-only wallet for merchant and fee outpoints.
   - Confirm amounts match ledger merchant receipt vs platform fee asset independently.
4. **Lightning:**
   - `LookupInvoice` on **merchant** node for sale `r_hash`.
   - `LookupInvoice` on **fee** node for fee `r_hash` (or confirm open `FeeObligation` if periodic).
5. **Ledger:**
   - List journals for payment (`GET /v1/ledger/entries`).
   - Verify balanced debits/credits and account codes (`MERCHANT_DIRECT_*` vs `PLATFORM_FEE_*`).
6. Correlate with `x-request-id` from original payment create and webhook delivery ids.

---

## 4. Resolution patterns

| Finding | Resolution |
| --- | --- |
| Node shows correct sats; ledger wrong amount | Post reversing journal + corrected journal with new idempotency key and node proof |
| Ledger correct; node temporarily stale | Re-run reconciliation after node catch-up; no ledger write |
| Fee obligation open but fee invoice settled | Mark obligation `PAID` via normal worker path once proof exists; re-run recon |
| Merchant amount posted to fee account | SEV-1: reversing entries; audit credential/fee routing; never “move” by update |
| Duplicate journals from double-delivery | Idempotency should prevent; if bypassed, reverse the duplicate |
| Payment not actually settled | Do not force `PAID`; expire or leave underpaid; notify merchant |

### Reversing journal sketch

```text
Original: DEBIT merchant_direct_receipt 100000 / CREDIT merchant_direct_contra 100000
Reversal: CREDIT merchant_direct_receipt 100000 / DEBIT merchant_direct_contra 100000
          (journalCode REVERSAL_*, reversesEntryId=<original>)
```

Workers and API already reject unbalanced and commingling posts.

---

## 5. Closure

1. Re-run reconciliation until `CLEAN` or accepted residual documented.
2. Confirm metrics no longer increment for that kind.
3. If mainnet funds at risk, follow [INCIDENT_RESPONSE.md](./INCIDENT_RESPONSE.md) SEV-1.
4. Never close a mismatch by deleting rows or toggling simulation flags in production.
