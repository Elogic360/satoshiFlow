# SatoshiFlow Documentation Index

**Last updated:** December 22, 2026 (Phase 1 infrastructure)

Legend:

| Tag | Meaning |
| --- | --- |
| **Implemented (doc)** | Document describes verified current repository behavior and/or artifacts that exist in-tree |
| **Target / Planned** | Document freezes architecture or contracts for future phases; code may not exist yet |
| **Historical** | Pre–Phase 0 notes; may overclaim — prefer Phase 0 docs |

---

## Research

| Document | Status |
| --- | --- |
| [research/TECHNICAL_RESEARCH.md](./research/TECHNICAL_RESEARCH.md) | **Implemented (doc)** — protocol validity research (Phase 0 deliverable) |
| [research/TANZANIA_REGULATORY_ASSESSMENT.md](./research/TANZANIA_REGULATORY_ASSESSMENT.md) | **Implemented (doc)** — regulatory research; commercial launch gated |

---

## Audit & Security

| Document | Status |
| --- | --- |
| [audit/INITIAL_REPOSITORY_AUDIT.md](./audit/INITIAL_REPOSITORY_AUDIT.md) | **Implemented (doc)** — verified against codebase |
| [security/SECURITY_AUDIT.md](./security/SECURITY_AUDIT.md) | **Implemented (doc)** — working-tree scrub done; history scrub pending ops |

---

## Architecture & Contracts

| Document | Status |
| --- | --- |
| [architecture/PROJECT_STATUS.md](./architecture/PROJECT_STATUS.md) | **Implemented (doc)** — honest build status |
| [architecture/IMPLEMENTATION_ROADMAP.md](./architecture/IMPLEMENTATION_ROADMAP.md) | **Target / Planned** — Phases 0–10 gates |
| [architecture/SYSTEM_ARCHITECTURE.md](./architecture/SYSTEM_ARCHITECTURE.md) | **Target / Planned** — Fastify/Prisma/Redis/OTel/regtest topology |
| [architecture/PAYMENT_STATE_MACHINES.md](./architecture/PAYMENT_STATE_MACHINES.md) | **Target / Planned** — frozen states (prototype incomplete) |
| [architecture/INTEGRATION_CONTRACTS.md](./architecture/INTEGRATION_CONTRACTS.md) | **Target / Planned** — frozen shared contracts for parallel agents |
| [architecture/ARCHITECTURE.md](./architecture/ARCHITECTURE.md) | **Historical** — early synthesis; superseded by Phase 0 architecture set |

---

## API & SDK (Phase 7)

| Document | Status |
| --- | --- |
| [api/openapi.json](./api/openapi.json) | **Implemented** — OpenAPI 3.1 from live Fastify (`pnpm openapi:generate` / `openapi:check`) |
| [api/API_REFERENCE.md](./api/API_REFERENCE.md) | **Implemented (doc)** — `/v1` routes matching Phases 3–6 |
| [api/WEBHOOKS_GUIDE.md](./api/WEBHOOKS_GUIDE.md) | **Implemented (doc)** — HMAC headers, replay window, `constructEvent` |
| [api/SDK_QUICKSTART.md](./api/SDK_QUICKSTART.md) | **Implemented (doc)** — `@satoshiflow/sdk-js` namespaces & helpers |
| [`examples/`](../examples/) | **Implemented** — `create-payment.ts`, `webhook-handler.ts` |

---

## Testing

| Document | Status |
| --- | --- |
| [testing/POLAR_SETUP.md](./testing/POLAR_SETUP.md) | **Implemented (doc)** — Polar DX; Docker Engine on Linux; no fake CLI |
| [testing/REGTEST_GUIDE.md](./testing/REGTEST_GUIDE.md) | **Implemented (doc)** — Polar + headless Compose regtest |

---

## Satoshi Store (Phase 9)

| Document | Status |
| --- | --- |
| [SATOSHI_STORE_GUIDE.md](./SATOSHI_STORE_GUIDE.md) | **Implemented (doc)** — merchant boundary, setup, webhooks, Polar/regtest purchase |

## Other

| Document | Status |
| --- | --- |
| [SATOSHIFLOW_BUILD_REPORT.md](./SATOSHIFLOW_BUILD_REPORT.md) | **Historical** — prototype lab report; credentials redacted in Phase 0 |

---

## Repository config (non-docs)

| Artifact | Status |
| --- | --- |
| [../.env.example](../.env.example) | **Implemented** — placeholder env contract |
| [../docker-compose.yml](../docker-compose.yml) | **Implemented** — Postgres 16.6 + Valkey 8.0.2 |
| [../docker-compose.regtest.yml](../docker-compose.regtest.yml) | **Implemented** — bitcoind 29.0 + 3× LND v0.19.3-beta |
| `scripts/regtest/*` | **Implemented** — real RPC helpers (no fake settlement) |
| `apps/api/server.js` | **Prototype only** — not production architecture |
| `packages/database/prisma/schema.prisma` | **Sketch present** — runtime still raw SQL |
| `packages/config`, `packages/contracts`, `packages/shared` | **Implemented** — typed config + frozen enums (Phase 1) |

---

## Reading order for new agents

1. [PROJECT_STATUS.md](./architecture/PROJECT_STATUS.md)  
2. [INITIAL_REPOSITORY_AUDIT.md](./audit/INITIAL_REPOSITORY_AUDIT.md)  
3. [TECHNICAL_RESEARCH.md](./research/TECHNICAL_RESEARCH.md)  
4. [INTEGRATION_CONTRACTS.md](./architecture/INTEGRATION_CONTRACTS.md)  
5. [PAYMENT_STATE_MACHINES.md](./architecture/PAYMENT_STATE_MACHINES.md)  
6. [IMPLEMENTATION_ROADMAP.md](./architecture/IMPLEMENTATION_ROADMAP.md) assigned phase  
