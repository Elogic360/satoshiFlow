# Regtest Guide — Polar + Headless CI

**Status:** Phase 1  
**Related:** [Polar Setup](./POLAR_SETUP.md) · [Integration Contracts](../architecture/INTEGRATION_CONTRACTS.md)

SatoshiFlow supports two regtest workflows:

1. **Polar (interactive)** — desktop GUI for exploring channels/invoices.
2. **Headless Docker Compose (CI / automation)** — pinned `bitcoind` + 3× LND.

There is no official Polar headless CLI. Automated tests must use Compose.

---

## A. Interactive Polar

See [POLAR_SETUP.md](./POLAR_SETUP.md).

Summary:

- Docker Engine on Linux (not Docker Desktop).
- 1 Bitcoin Core + 3 LND nodes matching CI versions.
- Export ports/macaroon paths into `.env` (never commit secrets).

---

## B. Headless CI / local Compose

### Files

| File | Purpose |
| --- | --- |
| `docker-compose.regtest.yml` | Isolated internal network; pinned images |
| `scripts/regtest/start.sh` | Start + wait for health |
| `scripts/regtest/health.sh` | Real `bitcoin-cli` / `lncli getinfo` checks |
| `scripts/regtest/generate-blocks.sh` | Mine blocks |
| `scripts/regtest/fund-wallets.sh` | Mature coinbase, fund LND + customer-onchain |
| `scripts/regtest/open-channels.sh` | Customer → merchant & customer → satoshiflow |
| `scripts/regtest/balances.sh` | Inspect balances |
| `scripts/regtest/reset.sh` | `down` (+ optional `--wipe`) |
| `scripts/regtest/bootstrap.sh` | start → fund → channels |
| `scripts/regtest/run-harness.sh` | CI entry (config validate; optional live boot) |

### Images (pinned)

- `btcpayserver/bitcoin:29.0`
- `lightninglabs/lnd:v0.19.3-beta` ×3 (`lnd-customer`, `lnd-merchant`, `lnd-satoshiflow`)

RPC/REST ports are **not** published to the host. Scripts use `docker compose exec`.

### Quick start

```bash
cp .env.example .env
# Set BITCOIN_RPC_USER / BITCOIN_RPC_PASSWORD (compose defaults to satoshi/satoshi for lab)

pnpm regtest:bootstrap   # or: bash scripts/regtest/bootstrap.sh
pnpm regtest:balances
pnpm regtest:down        # or: bash scripts/regtest/reset.sh --wipe
```

### Validate compose without booting

```bash
docker compose -f docker-compose.regtest.yml config
pnpm test:regtest        # validates config; set REGTEST_BOOT=1 to boot
```

### Core app dependencies (Postgres / Valkey)

```bash
docker compose -f docker-compose.yml up -d
docker compose -f docker-compose.yml config
```

---

## What “real” means here

These scripts call **actual** Bitcoin Core and LND RPCs inside containers. They do not invent fake invoices, fake txids, or simulated settlement events. End-to-end payment proof against the ledger is a later phase acceptance gate; Phase 1 delivers the reproducible topology and helpers.
