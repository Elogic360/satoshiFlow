# SatoshiFlow — Security Audit (Phase 0)

**Date:** December 22, 2026  
**Scope:** Tracked repository content + Git history inspection  
**Related:** [Initial Repository Audit](../audit/INITIAL_REPOSITORY_AUDIT.md) · [System Architecture](../architecture/SYSTEM_ARCHITECTURE.md) · [Docs Index](../README.md)

> **Never paste secret values into docs, tickets, chat, or `.env.example`.**  
> This document describes **locations and classes** of secrets, not the secrets themselves.

---

## 1. Executive Summary

The prototype stored **live Polar/LND admin credentials and infrastructure passwords in source**. Phase 0 removes them from the **active working tree** and replaces them with environment variables. **Git history still contains the secrets** and must be scrubbed (or the credentials rotated and treated as burned) before any shared or production use.

Non-custodial product rules (no merchant seeds/xprv; no silent fund redirection) are **documented** but **not enforced** by code yet.

---

## 2. Committed Credential / Macaroon Findings

| Finding | Location (historical / prior) | Severity | Phase 0 status |
| --- | --- | --- | --- |
| Hex-encoded **LND admin macaroon** literal | `scripts/verify-lightning.ts`, `scripts/verify-lightning.js` (introduced in first commit) | **Critical** | Removed from working tree; loads via `LND_MACAROON_PATH` / `LND_MACAROON_HEX` |
| Absolute path to Polar `admin.macaroon` | `apps/api/server.js`, `scripts/test_end_to_end.js` | **Critical** | Replaced with env path; prefer baked invoices macaroon |
| Bitcoin RPC username/password literals | `apps/api/server.js`, `scripts/verify-blockchain.*`, `scripts/test_end_to_end.js` | **High** | Env: `BITCOIN_RPC_USER` / `BITCOIN_RPC_PASSWORD` |
| Postgres connection string with password | `apps/api/server.js`, `scripts/test_end_to_end.js`, `docs/SATOSHIFLOW_BUILD_REPORT.md` | **High** | Env: `DATABASE_URL`; doc redacted |
| Hardcoded webhook HMAC secret | `apps/api/server.js` (`/v1/webhooks/sign`) | **High** | Env: `WEBHOOK_HMAC_SECRET` |
| Default registration password fallback | `apps/api/server.js` | **Medium** | Removed; password required |
| TLS verification disabled for LND | `LightningProvider`, API, e2e | **High** | Controlled by `LND_TLS_REJECT_UNAUTHORIZED` (default true) |
| Machine-local Polar paths | `scripts/update_polar_networks.py` | **Medium** | Still machine-specific; not a secret but non-portable |

**Additional auth weaknesses (not “leaked secrets” but security defects):**

- Passwords hashed with raw SHA-256 (not argon2id/bcrypt/scrypt).
- API keys stored as SHA-256 hashes but **never checked** on requests.
- CORS `Access-Control-Allow-Origin: *`.
- Unauthenticated global reads of stores/products/payments metrics.
- Simulation endpoint forces financial `PAID` status.

---

## 3. Git History Cleanup Instructions

The macaroon hex and other credentials appear in commit `5889f6f` (“first commit”) and subsequent blobs. Removing them from the tip is **not enough**.

### 3.1 Immediate operational response

1. **Treat all leaked credentials as compromised.**
2. On any Polar/LND node that issued the leaked admin macaroon: **stop using that macaroon**; regenerate node credentials / recreate network if unsure.
3. Rotate Postgres roles/passwords and Bitcoin RPC credentials that ever matched committed values.
4. Rotate any webhook signing secret that matched the hardcoded value.
5. Ensure `.gitignore` excludes `.env`, `*.macaroon`, `*.rune`, `*.pem`, `*.key` (Phase 0 updated).

### 3.2 History rewrite (maintainer-only)

Perform on a coordinated maintenance window. Force-push requires org agreement.

**Option A — `git filter-repo` (recommended):**

```bash
# Install git-filter-repo, then from a fresh clone:
git filter-repo --path scripts/verify-lightning.ts --path scripts/verify-lightning.js --invert-paths
# Or use --replace-text with a secrets file listing EXACT leaked strings
# (keep the replace-text file out of the repo; destroy after use):
#   git filter-repo --replace-text ../private-secrets-to-purge.txt
#
# private-secrets-to-purge.txt format (one per line):
#   LITERAL_SECRET_VALUE==>REMOVED
```

**Option B — BFG Repo-Cleaner:**

```bash
# Put exact leaked strings in passwords.txt (local only), then:
bfg --replace-text passwords.txt
git reflog expire --expire=now --all && git gc --prune=now --aggressive
```

After rewrite:

```bash
git push --force --all
git push --force --tags
```

Notify every collaborator to **re-clone** (do not rebase onto rewritten history casually).

### 3.3 If history cannot be rewritten immediately

- Keep the Phase 0 tip clean.
- Document the leak as open risk.
- **Rotate everything** listed in §3.1.
- Restrict repo visibility until scrubbed.

---

## 4. Phase 0 Working-Tree Remediation

| Change | Purpose |
| --- | --- |
| `.env.example` | Placeholder-only configuration contract |
| `.gitignore` | Ignore `.env`, macaroons, keys; allow `.env.example` |
| `apps/api/server.js` | Read `DATABASE_URL`, BTC RPC, LND, webhook secret from env |
| `scripts/verify-lightning.*` | No embedded macaroon hex |
| `scripts/verify-blockchain.*` | No embedded RPC password |
| `scripts/test_end_to_end.js` | Env-driven credentials |
| Docs | Redact connection strings; never reprint secrets |

---

## 5. Initial Threat Model

### 5.1 Assets

| Asset | Sensitivity |
| --- | --- |
| Merchant watch-only descriptors / xpubs | Confidential (privacy + address linkage) |
| Merchant LND macaroons / CLN runes | **Secret** — least privilege only |
| Platform fee destination keys/descriptors | Secret / confidential |
| API keys & webhook secrets | Secret |
| Payment metadata, PII (emails) | Confidential |
| Ledger integrity | Integrity-critical |
| Customer funds | Must **never** be held by SatoshiFlow |

### 5.2 Trust boundaries

```
[Customer Wallet] --pays--> [Merchant Wallet/Node]     (direct settlement)
[Customer Wallet] --fee-->  [SatoshiFlow Fee Dest]    (independent output/invoice OR merchant-paid later)
[Merchant Dashboard] --HTTPS+API key--> [SatoshiFlow API]
[SatoshiFlow API] --watch-only RPC--> [bitcoind wallet disable_private_keys]
[SatoshiFlow API] --scoped macaroon--> [Merchant LND/CLN]
[SatoshiFlow Worker] --HMAC POST--> [Merchant webhook URL]
[Satoshi Store] --public /v1 only--> [SatoshiFlow API]
```

**Must never exist:** SatoshiFlow requesting merchant seed/xprv; server silently rewriting customer payment destination to platform wallet for the **sale amount**.

### 5.3 Adversaries & threats

| Threat | Impact | Current exposure | Target control |
| --- | --- | --- | --- |
| Stolen admin macaroon | Full node control (pay, open channels, etc.) | Leaked in git history | Bake invoices-only macaroon; history scrub; rotate |
| Stolen RPC password | Drain hot wallet if keys enabled | Was in source | Watch-only wallet; env secrets; no `send*` in API |
| Unauth `/confirm` | False paid → ship goods / corrupt ledger | Present in prototype | Remove endpoint; state machine gates |
| Premature ledger | False revenue / merchant balance | Present | Post only after verified settlement |
| Webhook secret leak | Forge merchant events | Was hardcoded | Per-endpoint secret; HMAC + timestamp skew |
| XSS on checkout | Session/API abuse | Static HTML prototype | CSP, no inline secrets, framework rebuild |
| Supply-chain / deps | RCE | Standard Node risk | Lockfile audit, CI |
| Insider with DB | PII + payment graph | Weak auth | Encryption at rest, least-privilege DB roles |
| Regulatory (TZ) | Legal shutdown | See regulatory assessment | Compliance gate before mainnet commercial |

### 5.4 Non-custodial invariants (security policy)

1. Reject any input containing `xprv` / `tprv` / WIF / BIP39 mnemonic at validation boundary.
2. Merchant on-chain funds: watch-only descriptors only (`disable_private_keys=true`).
3. Merchant Lightning: scoped credentials only (`invoices:read invoices:write info:read offchain:read` or CLN rune equivalent) — **never** admin macaroon in app config.
4. Customer sale amount must not be invoiced to SatoshiFlow’s node as the primary destination.
5. Fee collection must be independently verifiable (`txid:vout` or separate `r_hash`) or billed via `FeeObligation`.
6. `0-conf` / mempool → `PAYMENT_DETECTED` only; never `PAID`.
7. Frontend cannot transition to `PAID` / `ACCOUNTED`.

---

## 6. Open Security Follow-Ups (post–Phase 0)

- [ ] Rewrite Git history or complete credential rotation attestation. **Maintainer-only** — requires rotating live Polar/LND/Postgres/RPC credentials and a coordinated force-push; this PR cannot complete that without those actions.
- [x] Lab simulate / confirm paths gated: Fastify uses `ALLOW_PAYMENT_SIMULATION` (forbidden in production/mainnet); legacy `apps/api/server.cjs` hides `/confirm` and `/webhooks/sign` unless `SATOSHIFLOW_ENABLE_LAB_ENDPOINTS=true` and `NODE_ENV !== production`.
- [x] API key middleware + org scoping (Phases 1+).
- [x] Replace SHA-256 password hashing with argon2id (Phase 1+ auth).
- [x] `LightningProvider` / LND client verify TLS by default and honor `LND_TLS_CERT_PATH` / `LND_TLS_REJECT_UNAUTHORIZED`.
- [x] Production/mainnet config loader rejects unsafe simulation flags, placeholder secrets, and regtest network (see `@satoshiflow/config`).
- [ ] Add secret scanning CI (e.g. gitleaks) on PRs.
- [ ] Threat-model review when Satoshi Store and webhooks go live.
