# SatoshiFlow — Project Status

**Last updated:** December 22, 2026 (Phase 1)  
**Repository:** `Elogic360/satoshiFlow`  
**Related:** [Implementation Roadmap](./IMPLEMENTATION_ROADMAP.md) · [Initial Audit](../audit/INITIAL_REPOSITORY_AUDIT.md) · [Docs Index](../README.md)

---

## Current phase

| Phase | Name | Status |
| --- | --- | --- |
| **0** | Discovery, Repository Audit, Security Cleanup, Architecture & Integration Contracts | **Complete** (branch `cursor/phase-0-discovery-audit-c8fc`) |
| **1** | Workspace skeleton, Compose, headless regtest, Polar docs, CI | **In progress** |
| 2–10 | See roadmap | **Not started** |

---

## Honest implementation status

| Capability | Status | Notes |
| --- | --- | --- |
| Strict TS monorepo + CI | **Phase 1** | pnpm workspace, eslint, vitest, `.github/workflows/ci.yml` |
| Config / contracts packages | **Phase 1** | `@satoshiflow/config`, `contracts`, `shared` tested |
| Docker Compose (Postgres/Valkey) | **Phase 1** | Pinned images + healthchecks |
| Headless CI regtest topology | **Phase 1** | `docker-compose.regtest.yml` + `scripts/regtest/*` |
| Monorepo + prototype API | **Prototype** | `apps/api/server.js` — not Fastify/Zod yet |
| PostgreSQL schema sketch | **Present** | Prisma + SQL; runtime uses raw `pg` |
| Non-custodial on-chain (watch-only + dual output) | **Not built** | Uses `getnewaddress` / single BIP21 |
| Lightning merchant-node + fee strategy | **Not built** | Single invoice to configured node |
| Settlement watchers / workers | **Scaffold only** | `apps/worker` package; BullMQ processors later |
| Real FX quotes | **Not built** | Hardcoded/fallback rate |
| Double-entry on verified settle | **Incorrect** | Ledger at create-time |
| Auth / API keys enforced | **Not built** | Keys created, not checked |
| Webhook delivery | **Not built** | Sign helper only |
| OpenAPI / OpenTelemetry | **Not built** | |
| Satoshi Store | **Phase 9 app** | Independent bookshop via sdk-js + HMAC webhooks only |
| Tanzania commercial compliance | **Blocked** | See regulatory assessment — legal counsel gate |

---

## Non-negotiable rules (active)

1. Non-custodial by design — no merchant private keys/seeds; no silent redirection of merchant funds.
2. Bitcoin: watch-only descriptors; customer-signed two-output or merchant-paid fee billing; dust guards; 0-conf ≠ PAID.
3. Lightning: no single BOLT11 split across two nodes; two-step or merchant-paid fee billing; least-privilege credentials.
4. No simulated financial success in production paths.
5. Preserve existing prototype code via planned refactor, not silent discard.

---

## Unresolved decisions (need owners)

| Decision | Options | Recommendation |
| --- | --- | --- |
| ORM | Prisma (already in repo) vs Drizzle | **Prisma** — schema already authored; keep as source of truth |
| HTTP framework | Fastify (directive) vs Express (declared unused) vs raw http (actual) | **Fastify + Zod** per master directive |
| Default Lightning fee UX | Two-step checkout vs merchant-paid periodic | **Merchant-paid periodic** as default UX; two-step optional |
| Default on-chain fee UX | PSBT/Pay-to-Many vs merchant-paid for all | **PSBT/Pay-to-Many for compatible wallets**; auto-fallback to merchant-paid below dust/min fee |
| Satoshi Store hosting | Monorepo app vs separate repo | **Monorepo `apps/satoshi-store`** consuming public `/v1` only |
| Tanzania launch path | Sandbox-only vs counsel-led BoT sandbox application | **Hold commercial mainnet**; counsel + BoT sandbox path |

---

## Phase 0 deliverables checklist

- [x] Research reports under `docs/research/`
- [x] Initial repository audit (10 sections)
- [x] Security audit + credential scrub from working tree
- [x] `.env.example` (placeholders only)
- [x] Architecture docs + integration contracts
- [x] Docs index
- [ ] Git history scrub / credential rotation attestation (ops follow-up — see security audit)
