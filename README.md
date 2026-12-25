# SatoshiFlow

Non-custodial Bitcoin & Lightning payment infrastructure for merchants: independent verification of merchant receipt and SatoshiFlow fee, exact satoshi double-entry accounting, public `/v1` API + SDK.

## Status (Phases 0–10)

| Phase | Focus | Status |
| --- | --- | --- |
| **0** | Discovery, audit, frozen contracts | Complete |
| **1** | Strict TS workspace, Compose, headless regtest | Complete |
| **2** | Watch-only wallets + scoped LN credentials | Complete |
| **3** | Fee engine, quotes, dust → FeeObligation | Complete |
| **4** | On-chain multi-output / Pay-to-Many | Complete |
| **5** | Lightning dual-node non-custodial | Complete |
| **6** | Payment router, outbox webhooks, SSE, reconciliation | Complete |
| **7** | OpenAPI 3.1 + `@satoshiflow/sdk-js` (ESM/CJS/TS) + `satoshiflow` Python SDK | Complete |
| **8** | Hosted checkout + merchant dashboard | Complete |
| **9** | Satoshi Store (public API only) | Complete |
| **10** | Test pyramid, security/perf, observability, runbooks, compliance gate | **This branch** |

Docs index: **[docs/README.md](./docs/README.md)** · UI/UX + architecture diagrams: **[docs/architecture/UIUX_FLOW_AND_DIAGRAMS.md](./docs/architecture/UIUX_FLOW_AND_DIAGRAMS.md)** · Launch scorecard: [docs/LAUNCH_READINESS_CHECKLIST.md](./docs/LAUNCH_READINESS_CHECKLIST.md) · Tanzania mainnet hold: [docs/compliance/TANZANIA_MAINNET_GATE.md](./docs/compliance/TANZANIA_MAINNET_GATE.md)

Interactive walkthrough: [SatoshiFlow UI/UX canvas](https://cursor.com/canvas/store-555d1136-4413-4618-9f47-a4352d8eaf02/a62048a3-9ff8-4e2e-80d2-33f98924eb10) · Notion: [UI/UX Flow & System Architecture](https://app.notion.com/p/43fecb6b6c1f81b1aac0e05a2c97eea0)

## Architecture (monorepo)

```
apps/
  api/              # Fastify /v1 — auth, payments, wallets, webhooks, /metrics, /healthz, /readyz
  worker/           # BullMQ webhook consumer + /metrics; settlement queues start with injected stores
  checkout/         # Hosted checkout UI (SSE; no simulate-pay)
  dashboard/        # Merchant portal + developer docs surface
  satoshi-store/    # Phase 9 bookshop demo — sdk-js + HMAC webhooks only
packages/
  observability/    # Prometheus metrics, correlation IDs, Pino redaction, health helpers
  config/           # Zod env loader (sandbox vs production)
  contracts/        # Payment enums, errors, transitions
  shared/           # Integer money helpers + ids
  types/            # Shared types + FeeEngine
  validation/       # Zod request schemas
  database/         # Prisma sketch + ledger / state-machine / outbox
  blockchain/       # Bitcoin RPC + LND/CLN clients, credential guard
  money/            # Quote / fee / dust split helpers
  sdk-js/           # Public JS/TS HTTP client (ESM + CJS) + webhook verifier
  sdk-python/       # Public Python 3.10+ HTTP client (satoshiflow) — parity with sdk-js
```

## Prerequisites

- Node.js ≥ 20
- pnpm 10 (`packageManager` in root `package.json`)
- Docker Engine + Compose v2 (Postgres, Valkey, headless regtest)
  - **Linux:** Docker Engine — Polar does **not** support Docker Desktop on Linux

## Quickstart

```bash
cp .env.example .env
# Fill placeholders — never commit secrets or macaroons.
# @satoshiflow/config and lab scripts load `.env` from the repo root automatically.
# Polar lab ports are often RPC :18447 / LND REST :8082; Compose regtest defaults remain :18443 / :8080.

pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm openapi:check
```

### Core infrastructure (Postgres + Valkey)

```bash
docker compose -f docker-compose.yml up -d
docker compose -f docker-compose.yml config   # validate
```

Apply `packages/database/migrate.sql` for SQL bootstrap, or use Prisma migrations as wired.

### API + worker

```bash
pnpm --filter @satoshiflow/api start:dev
pnpm --filter @satoshiflow/worker start      # after build, or via tsx
```

Health: `GET /healthz` · Ready: `GET /readyz` · Metrics: `GET /metrics` (production requires `Authorization: Bearer $METRICS_SCRAPE_TOKEN`). Worker scrapes: `WORKER_METRICS_PORT` (default `9464`).

`main()` starts all five workers via `startWorkerRuntime`: `sf.webhooks.deliver`, `sf.onchain.watch`, `sf.lightning.watch`, `sf.outbox.relay`, and `sf.payments.expire`, with graceful `SIGINT`/`SIGTERM` shutdown and metrics on `WORKER_METRICS_PORT`.

`POST /v1/payments/:id/confirm` always returns **SIMULATION_DISABLED** outside lab simulation flags (forbidden in production/mainnet).

### Polar / headless regtest

```bash
docker compose -f docker-compose.regtest.yml config
pnpm regtest:bootstrap    # start, fund, open channels
pnpm regtest:balances
pnpm test:regtest:proof1  # Bitcoin multi-output proof gate
pnpm test:regtest:proof2  # Lightning dual-node proof gate
pnpm regtest:down
```

Guides: [docs/testing/REGTEST_GUIDE.md](./docs/testing/REGTEST_GUIDE.md) · [docs/testing/POLAR_SETUP.md](./docs/testing/POLAR_SETUP.md)

### Perf smoke

```bash
pnpm perf:smoke           # scripts/perf/smoke-load.mjs against API_BASE_URL
pnpm test:security        # secrets, confirm ban, non-custodial, OWASP, concurrency
```

## Workspace scripts

| Script | What it does |
| --- | --- |
| `pnpm build` | Build packages/apps that define `build` |
| `pnpm typecheck` | Strict TypeScript across workspace |
| `pnpm lint` | ESLint (flat config) |
| `pnpm test` / `pnpm test:unit` | Vitest unit + security projects + UI package tests |
| `pnpm test:security` | Security / invariant / OWASP suite |
| `pnpm test:integration` | Integration project |
| `pnpm test:regtest` | Regtest harness |
| `pnpm openapi:check` | OpenAPI 3.1 drift check |
| `pnpm perf:smoke` | Lightweight HTTP load smoke |
| `pnpm compose:config` | Validate both compose files |

## Docs map

| Area | Path |
| --- | --- |
| System architecture & contracts | `docs/architecture/` |
| API / SDK / webhooks | `docs/api/` |
| Security audit | `docs/security/SECURITY_AUDIT.md` |
| Tanzania regulatory research | `docs/research/TANZANIA_REGULATORY_ASSESSMENT.md` |
| Launch readiness | `docs/LAUNCH_READINESS_CHECKLIST.md` |
| Mainnet compliance gate | `docs/compliance/TANZANIA_MAINNET_GATE.md` |
| Operational runbooks | `docs/runbooks/` |
| Satoshi Store guide | `docs/SATOSHI_STORE_GUIDE.md` |

## Non-negotiables

- Never store merchant private keys or seed phrases.
- Never silently redirect merchant funds to SatoshiFlow.
- No simulated `PAID` in production/mainnet paths.
- Tanzania commercial launch is compliance-gated — see `docs/compliance/TANZANIA_MAINNET_GATE.md`.
