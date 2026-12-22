# SatoshiFlow

Non-custodial Bitcoin & Lightning payment platform (prototype → production refactor).

## Status

**Phase 0 (Discovery / Audit / Architecture)** is in progress. The API under `apps/api/server.js` is a **lab prototype**, not the production Fastify stack.

Start here: **[docs/README.md](./docs/README.md)** → [Project Status](./docs/architecture/PROJECT_STATUS.md).

## Quick local setup

1. Copy `.env.example` → `.env` and fill placeholders (never commit secrets). The API and lab scripts load `.env` from the repository root automatically.
2. Provision PostgreSQL; apply `packages/database/migrate.sql` (Prisma becomes source of truth in Phase 1).
3. Optional: Polar or regtest bitcoind/LND — point env vars at watch-only / least-privilege credentials. Polar defaults in the prototype are RPC `:18447` and LND REST `:8082`.
4. `node apps/api/server.js`
5. Lab-only simulate/sign routes stay disabled unless `SATOSHIFLOW_ENABLE_LAB_ENDPOINTS=true` and `NODE_ENV` is not `production`.

## Non-negotiables

- Never store merchant private keys or seed phrases.
- Never silently redirect merchant funds to SatoshiFlow.
- No simulated `PAID` in production paths.
- Tanzania commercial launch is compliance-gated — see `docs/research/TANZANIA_REGULATORY_ASSESSMENT.md`.
