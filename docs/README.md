# SatoshiFlow Documentation Index

**Last updated:** December 22, 2026 (Phase 10 — observability, security suite, runbooks, compliance gate)

Legend:

| Tag | Meaning |
| --- | --- |
| **Implemented (doc)** | Document describes verified current repository behavior and/or artifacts that exist in-tree |
| **Target / Planned** | Document freezes architecture or contracts for future phases; code may not exist yet |
| **Historical** | Pre–Phase 0 notes; may overclaim — prefer Phase 0 docs |

---

## Launch & compliance (Phase 10)

| Document | Status |
| --- | --- |
| [LAUNCH_READINESS_CHECKLIST.md](./LAUNCH_READINESS_CHECKLIST.md) | **Implemented (doc)** — Phases 0–10 scorecard, proof gates, test pyramid |
| [compliance/TANZANIA_MAINNET_GATE.md](./compliance/TANZANIA_MAINNET_GATE.md) | **Implemented (doc)** — pre-mainnet legal gate (engineering ≠ go-live) |

---

## Runbooks (Phase 10)

| Document | Status |
| --- | --- |
| [runbooks/INCIDENT_RESPONSE.md](./runbooks/INCIDENT_RESPONSE.md) | **Implemented (doc)** |
| [runbooks/REORG_AND_STUCK_PAYMENT.md](./runbooks/REORG_AND_STUCK_PAYMENT.md) | **Implemented (doc)** |
| [runbooks/NODE_FAILOVER_AND_KEY_ROTATION.md](./runbooks/NODE_FAILOVER_AND_KEY_ROTATION.md) | **Implemented (doc)** |
| [runbooks/RECONCILIATION_MISMATCH.md](./runbooks/RECONCILIATION_MISMATCH.md) | **Implemented (doc)** |
| [runbooks/SELF_HOSTED_CI.md](./runbooks/SELF_HOSTED_CI.md) | **Implemented (doc)** — Woodpecker self-hosted CI + local pre-push |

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
| [architecture/UIUX_FLOW_AND_DIAGRAMS.md](./architecture/UIUX_FLOW_AND_DIAGRAMS.md) | **Implemented (doc)** — four-stage UI/UX walkthrough, route/API tables, Mermaid architecture diagrams |
| [architecture/PROJECT_STATUS.md](./architecture/PROJECT_STATUS.md) | **Implemented (doc)** — honest build status |
| [architecture/IMPLEMENTATION_ROADMAP.md](./architecture/IMPLEMENTATION_ROADMAP.md) | **Target / Planned** — Phases 0–10 gates |
| [architecture/SYSTEM_ARCHITECTURE.md](./architecture/SYSTEM_ARCHITECTURE.md) | **Target / Planned** — Fastify/Prisma/Redis/OTel/regtest topology |
| [architecture/PAYMENT_STATE_MACHINES.md](./architecture/PAYMENT_STATE_MACHINES.md) | **Target / Planned** — frozen states (prototype incomplete) |
| [architecture/INTEGRATION_CONTRACTS.md](./architecture/INTEGRATION_CONTRACTS.md) | **Target / Planned** — frozen shared contracts for parallel agents |
| [architecture/ARCHITECTURE.md](./architecture/ARCHITECTURE.md) | **Historical** — early synthesis; superseded by Phase 0 architecture set |

Interactive canvas: [SatoshiFlow UI/UX flow](https://cursor.com/canvas/store-555d1136-4413-4618-9f47-a4352d8eaf02/a62048a3-9ff8-4e2e-80d2-33f98924eb10) · Notion: [UI/UX Flow & System Architecture](https://app.notion.com/p/43fecb6b6c1f81b1aac0e05a2c97eea0)

---

## API & SDK (Phase 7)

| Document | Status |
| --- | --- |
| [api/openapi.json](./api/openapi.json) | **Implemented** — OpenAPI 3.1 from live Fastify (`pnpm openapi:generate` / `openapi:check`) |
| [api/API_REFERENCE.md](./api/API_REFERENCE.md) | **Implemented (doc)** — `/v1` routes matching Phases 3–6 |
| [api/WEBHOOKS_GUIDE.md](./api/WEBHOOKS_GUIDE.md) | **Implemented (doc)** — HMAC headers, replay window, `constructEvent` |
| [api/SDK_QUICKSTART.md](./api/SDK_QUICKSTART.md) | **Implemented (doc)** — JS / TypeScript / Python SDK namespaces & helpers |
| [`packages/sdk-js`](../packages/sdk-js/) | **Implemented** — `@satoshiflow/sdk-js` (ESM + CJS, `.d.ts`) |
| [`packages/sdk-python`](../packages/sdk-python/) | **Implemented** — `satoshiflow` Python 3.10+ (parity with sdk-js) |
| [`examples/`](../examples/) | **Implemented** — TS, JS, and Python create-payment / webhook examples |

---

## Testing

| Document | Status |
| --- | --- |
| [testing/POLAR_SETUP.md](./testing/POLAR_SETUP.md) | **Implemented (doc)** — Polar DX; Docker Engine on Linux; no fake CLI |
| [testing/REGTEST_GUIDE.md](./testing/REGTEST_GUIDE.md) | **Implemented (doc)** — Polar + headless Compose regtest |
| `tests/security/*` | **Implemented** — secrets scan, confirm ban, non-custodial, OWASP, concurrency |
| `scripts/perf/smoke-load.mjs` | **Implemented** — lightweight load smoke (`pnpm perf:smoke`) |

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
| `apps/api/server.js` / `server.cjs` | **Prototype only** — not production architecture |
| `packages/database/prisma/schema.prisma` | **Sketch present** — runtime still raw SQL / memory store in tests |
| `packages/observability` | **Implemented** — metrics, correlation, redaction, health (Phase 10) |
| `packages/config`, `packages/contracts`, `packages/shared` | **Implemented** — typed config + frozen enums |

---

## Reading order for new agents

1. [LAUNCH_READINESS_CHECKLIST.md](./LAUNCH_READINESS_CHECKLIST.md)  
2. [INTEGRATION_CONTRACTS.md](./architecture/INTEGRATION_CONTRACTS.md)  
3. [PROJECT_STATUS.md](./architecture/PROJECT_STATUS.md)  
4. [TECHNICAL_RESEARCH.md](./research/TECHNICAL_RESEARCH.md)  
5. [TANZANIA_MAINNET_GATE.md](./compliance/TANZANIA_MAINNET_GATE.md)  
6. Assigned runbook under [runbooks/](./runbooks/)  

