# Runbook: Incident Response

**Audience:** On-call platform / QA  
**Related:** [SECURITY_AUDIT.md](../security/SECURITY_AUDIT.md) · [LAUNCH_READINESS_CHECKLIST.md](../LAUNCH_READINESS_CHECKLIST.md) · metrics via `GET /metrics`

---

## 1. Severity levels

| Level | Examples | Response |
| --- | --- | --- |
| **SEV-1** | Mainnet fund-loss risk, wrong fee destination, admin macaroon leak, ledger corruption | Page immediately; freeze mainnet flags; rotate keys |
| **SEV-2** | Checkout down, webhook DLQ surge, reconciliation mismatches > threshold, Redis/Postgres outage | Respond within 15 minutes; mitigate then root-cause |
| **SEV-3** | Elevated latency, intermittent 5xx, single merchant webhook failures | Business hours; ticket + fix |
| **SEV-4** | Docs / DX / non-prod only | Backlog |

Production commercial launch remains **compliance-gated** — see [TANZANIA_MAINNET_GATE.md](../compliance/TANZANIA_MAINNET_GATE.md). Prefer disabling `SATOSHIFLOW_ENV=mainnet` over hot-patching if fund integrity is unclear.

---

## 2. Triage checklist (first 10 minutes)

1. **Confirm blast radius:** sandbox vs testnet vs mainnet (`SATOSHIFLOW_ENV`).
2. **Liveness / readiness:**
   - `GET /healthz` → process up
   - `GET /readyz` → Postgres + Redis (+ Bitcoin RPC in production)
3. **Metrics scrape:** `GET /metrics`
   - `satoshiflow_http_requests_total` / `_duration_seconds`
   - `satoshiflow_webhook_deliveries_total{outcome="failed|dlq"}`
   - `satoshiflow_outbox_lag`
   - `satoshiflow_reconciliation_mismatches_total`
   - `satoshiflow_payment_intents_total`
4. **Correlation:** grab `x-request-id` / `x-correlation-id` from failing checkout or webhook delivery; search structured logs (`request_id`).
5. **Non-custodial sanity:** merchant sale proceeds must never appear in platform fee wallets. If suspected, treat as **SEV-1**.

---

## 3. Log / metric queries

Structured Pino logs redact secrets (`authorization`, macaroons, passwords, `credentialHex`). Never paste raw macaroons into tickets.

Example filters (adapt to your log backend):

```text
service:satoshiflow-api AND level:error AND request_id:"req_…"
service:satoshiflow-worker AND msg:"webhook.delivery.audit" AND status:DEAD_LETTER
metric:satoshiflow_outbox_lag > 100
metric:satoshiflow_reconciliation_mismatches_total increase > 0
```

Webhook deliveries carry `x-request-id` and `X-SatoshiFlow-Delivery-Id` — join merchant-side logs on those headers.

---

## 4. Containment & rollback

| Symptom | Containment | Rollback |
| --- | --- | --- |
| Bad API deploy | Drain traffic; keep workers paused if ledger risk | Redeploy previous image/tag; keep DB migrations forward-only |
| Webhook storm / DLQ | Pause `sf.webhooks.deliver` consumer; fix signing/URL | Replay from outbox after fix (`POST /v1/webhooks/deliveries/:id/replay`) |
| Wrong fee descriptor / LN fee node | Stop creating new payments; leave in-flight open | Rotate fee destination env; **do not** rewrite ledger — post reversing journals |
| Secret leak | Rotate (see [NODE_FAILOVER_AND_KEY_ROTATION.md](./NODE_FAILOVER_AND_KEY_ROTATION.md)) | Treat history as burned |

**Never** use `POST /v1/payments/:id/confirm` in production — it returns `SIMULATION_DISABLED`.

---

## 5. Communication

- Internal: severity, env, customer impact, next update time.
- Merchants: only confirmed payment-state facts (use dashboard / webhooks), never guess settlement.
- Regulatory / counsel: escalate SEV-1 mainnet incidents per Tanzania gate before public statements.
