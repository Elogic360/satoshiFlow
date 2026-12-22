# SatoshiFlow

Non-custodial Bitcoin & Lightning payment platform (prototype → production refactor).

## Status

**Phase 0 (Discovery / Audit / Architecture)** is in progress. The API under `apps/api/server.js` is a **lab prototype**, not the production Fastify stack.

Start here: **[docs/README.md](./docs/README.md)** → [Project Status](./docs/architecture/PROJECT_STATUS.md).

## Quick local setup

1. Copy `.env.example` → `.env` and fill placeholders (never commit secrets).
2. Provision PostgreSQL; apply `packages/database/migrate.sql` (Prisma becomes source of truth in Phase 1).
3. Optional: Polar or regtest bitcoind/LND — point env vars at watch-only / least-privilege credentials.
4. `node apps/api/server.js`

## Non-negotiables

- Never store merchant private keys or seed phrases.
- Never silently redirect merchant funds to SatoshiFlow.
- No simulated `PAID` in production paths.
- Tanzania commercial launch is compliance-gated — see `docs/research/TANZANIA_REGULATORY_ASSESSMENT.md`.
