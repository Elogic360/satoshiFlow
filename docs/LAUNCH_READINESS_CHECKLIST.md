# SatoshiFlow Launch Readiness Checklist (Phases 0–10)

**Last updated:** December 22, 2026 (Phase 10)  
**Stack base:** engineering on branch lineage through Phase 9 Satoshi Store  
**Compliance:** Mainnet commercial go-live also requires [TANZANIA_MAINNET_GATE.md](./compliance/TANZANIA_MAINNET_GATE.md)

---

## 1. Engineering scorecard

| Phase | Focus | Ready? | Evidence |
| --- | --- | --- | --- |
| **0** | Audit, secret scrub tip, frozen contracts | ✅ | `docs/audit`, `docs/security`, `docs/architecture/INTEGRATION_CONTRACTS.md` |
| **1** | Strict TS monorepo, Compose, headless regtest, CI scripts | ✅ | `pnpm-workspace`, `docker-compose*.yml`, `scripts/regtest/*` |
| **2** | Watch-only descriptors, scoped LN credentials | ✅ | `packages/blockchain`, wallet routes, credential guard |
| **3** | Fee engine, quotes, dust → FeeObligation | ✅ | `packages/money`, payment create plans |
| **4** | On-chain multi-output / Pay-to-Many | ✅ | Bitcoin rail + Proof Gate 1 regtest |
| **5** | Lightning dual-node non-custodial | ✅ | Lightning rail + Proof Gate 2 regtest |
| **6** | Router, outbox webhooks, SSE, reconciliation | ✅ | `PaymentRouter`, workers, Proof Gate 3 |
| **7** | OpenAPI 3.1 + sdk-js | ✅ | `docs/api`, `pnpm openapi:check`, `packages/sdk-js` |
| **8** | Checkout + merchant dashboard | ✅ | `apps/checkout`, `apps/dashboard` (no simulate controls) |
| **9** | Satoshi Store (public API only) | ✅ | `apps/satoshi-store`, isolation tests |
| **10** | Test pyramid, security/perf, observability, runbooks, gates | ✅ | This doc + `packages/observability` + `tests/security` + `docs/runbooks` |

---

## 2. Three Proof Gates

| Gate | Requirement | Command / artifact |
| --- | --- | --- |
| **1 — Bitcoin multi-output** | PSBT / Pay-to-Many dual output + dust → FeeObligation fallback | `pnpm test:regtest:proof1` (requires regtest up) |
| **2 — Lightning non-custodial** | Dual-node invoices; independent fee verification | `pnpm test:regtest:proof2` |
| **3 — Node-verified ledger** | `BIGINT` double-entry matches node; zero commingling | `REGTEST_ENABLED=1 vitest run --project regtest tests/regtest/reconciliation-proof3.regtest.test.ts` |

Optional store E2E (Polar/regtest): `tests/regtest/satoshi-store-e2e.regtest.test.ts` with `RUN_REGTEST_E2E=1`.

---

## 3. Test pyramid commands

Run from repo root after `pnpm install` and `.env` from `.env.example`:

```bash
pnpm typecheck
pnpm lint
pnpm test                 # unit + security + checkout/dashboard/store unit
pnpm test:security        # OWASP / secrets / invariants / concurrency
pnpm build
pnpm openapi:check
```

### Gated regtest / Polar

```bash
pnpm compose:config
pnpm regtest:bootstrap    # headless bitcoind + 3× LND
pnpm test:regtest:proof1
pnpm test:regtest:proof2
# Proof 3 + store E2E as above when stack is healthy
```

Polar remains **optional desktop DX** — see `docs/testing/POLAR_SETUP.md`. CI must not require Polar GUI.

### Perf smoke

```bash
pnpm --filter @satoshiflow/api start:dev   # terminal 1
pnpm perf:smoke                            # terminal 2 — scripts/perf/smoke-load.mjs
```

Expect scrapeable `GET /metrics`, `/healthz` p95 low locally, error rate &lt; 5%.

---

## 4. Observability gate

| Check | Endpoint / signal |
| --- | --- |
| Liveness | `GET /healthz` (aliases: `/health`, `/health/live`) |
| Readiness | `GET /readyz` — Postgres, Redis, optional Bitcoin RPC (required in production) |
| Metrics | `GET /metrics` — Prometheus text; production requires `METRICS_SCRAPE_TOKEN`. Worker process exposes its own registry on `WORKER_METRICS_PORT` |
| Correlation | `x-request-id` and `x-correlation-id` on HTTP responses, logs, and webhook deliveries |
| Redaction | Pino paths in `@satoshiflow/observability` — no macaroons/passwords/API keys |

---

## 5. Security gate (Phase 10 suite)

- [x] No hardcoded `xprv` / admin macaroon hex / PEM keys / mnemonics in source
- [x] No production `/confirm` that marks `PAID`
- [x] Non-custodial ledger + credential guard + Store isolation
- [x] Idempotency + webhook + ledger concurrency stress
- [x] Helmet, rate-limit headers, strict CORS, Argon2id, `sf_test_`/`sf_live_`, timing-safe HMAC

---

## 6. Runbooks

| Doc | Purpose |
| --- | --- |
| [runbooks/INCIDENT_RESPONSE.md](./runbooks/INCIDENT_RESPONSE.md) | Severity, triage, metrics, rollback |
| [runbooks/REORG_AND_STUCK_PAYMENT.md](./runbooks/REORG_AND_STUCK_PAYMENT.md) | Reorg, RBF, 0-conf vs PAID, LN discrepancies |
| [runbooks/NODE_FAILOVER_AND_KEY_ROTATION.md](./runbooks/NODE_FAILOVER_AND_KEY_ROTATION.md) | Macaroons, API keys, webhooks, JWT/AES |
| [runbooks/RECONCILIATION_MISMATCH.md](./runbooks/RECONCILIATION_MISMATCH.md) | Investigate without mutating ledger history |

---

## 7. Compliance hold

Engineering ready **does not** authorize Tanzanian mainnet commercial launch. Complete and sign [compliance/TANZANIA_MAINNET_GATE.md](./compliance/TANZANIA_MAINNET_GATE.md) (BoT NPS/Sandbox, TRA 3%, GN No. 198/2025, FIU AML/CFT).
