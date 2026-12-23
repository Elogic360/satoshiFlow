# SatoshiFlow

Non-custodial Bitcoin & Lightning payment platform (prototype → production).

## Status

| Phase | Focus | Status |
| --- | --- | --- |
| **0** | Discovery, audit, frozen contracts | Complete on branch `cursor/phase-0-discovery-audit-c8fc` |
| **1** | Strict TS workspace, Compose, headless regtest, CI | **This branch** |
| 2–10 | Wallets → rails → workers → Store → compliance | Not started |

Docs index: **[docs/README.md](./docs/README.md)** · Contracts: [INTEGRATION_CONTRACTS.md](./docs/architecture/INTEGRATION_CONTRACTS.md)

## Architecture (monorepo)

```
apps/
  api/              # Prototype server.js + typed health scaffold
  worker/           # BullMQ worker scaffold (processors in later phases)
  checkout/         # Static prototype + package scaffold
  dashboard/        # Static prototype + package scaffold
  satoshi-store/    # Public-API-only storefront scaffold (Phase 9)
packages/
  config/           # Zod env loader (sandbox vs production)
  contracts/        # Payment enums, errors, transitions
  shared/           # Integer money helpers + contract re-exports
  types/            # Shared types + FeeEngine
  validation/       # Zod request schemas
  database/         # Prisma schema + migrate.sql (runtime wiring later)
  blockchain/       # Bitcoin/LND provider stubs
  money/            # Quote/fee helpers
  sdk-js/           # Public HTTP client scaffold
```

## Prerequisites

- Node.js ≥ 20
- pnpm 10 (`packageManager` field in root `package.json`)
- Docker Engine + Compose v2 (for infrastructure / regtest)
  - **Linux:** use Docker Engine — Polar does **not** support Docker Desktop on Linux

## Setup

```bash
cp .env.example .env
# Fill placeholders — never commit secrets or macaroons

pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

The prototype API and lab scripts load `.env` from the repository root automatically (`scripts/load-env.js`).

### Core infrastructure (Postgres + Valkey)

```bash
docker compose -f docker-compose.yml up -d
docker compose -f docker-compose.yml config   # validate
```

Apply `packages/database/migrate.sql` for the prototype API, or use Prisma in later phases.

### Headless regtest (bitcoind + 3 LND)

```bash
docker compose -f docker-compose.regtest.yml config
pnpm regtest:bootstrap    # start, fund, open channels
pnpm regtest:balances
pnpm regtest:down         # stop; add --wipe via scripts/regtest/reset.sh --wipe
```

Guides: [docs/testing/REGTEST_GUIDE.md](./docs/testing/REGTEST_GUIDE.md) · [docs/testing/POLAR_SETUP.md](./docs/testing/POLAR_SETUP.md)

Polar lab defaults in the prototype are Bitcoin RPC `:18447` and LND REST `:8082` (override for Compose regtest).

### Prototype API (lab only)

```bash
# Requires DATABASE_URL and optional Bitcoin/LND env
node apps/api/server.js
```

`POST /v1/payments/:id/confirm` and `POST /v1/webhooks/sign` stay disabled unless `SATOSHIFLOW_ENABLE_LAB_ENDPOINTS=true` and `NODE_ENV` is not `production`.

## Workspace scripts

| Script | What it does |
| --- | --- |
| `pnpm build` | Build packages/apps that define `build` |
| `pnpm typecheck` | Strict TypeScript across workspace |
| `pnpm lint` | ESLint (flat config) |
| `pnpm test` / `pnpm test:unit` | Vitest unit tests |
| `pnpm test:integration` | Integration project (empty until wired) |
| `pnpm test:regtest` | Validate regtest compose (set `REGTEST_BOOT=1` to boot) |
| `pnpm compose:config` | Validate both compose files |

## Non-negotiables

- Never store merchant private keys or seed phrases.
- Never silently redirect merchant funds to SatoshiFlow.
- No simulated `PAID` in production/mainnet paths.
- Tanzania commercial launch is compliance-gated — see `docs/research/TANZANIA_REGULATORY_ASSESSMENT.md`.
