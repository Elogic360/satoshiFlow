# Polar Developer Setup (Optional Desktop DX)

**Status:** Phase 1 — developer workflow  
**Related:** [Regtest Guide](./REGTEST_GUIDE.md) · [Technical Research §3.3](../research/TECHNICAL_RESEARCH.md) · [System Architecture §8](../architecture/SYSTEM_ARCHITECTURE.md)

Polar is an optional **desktop GUI** for interactive Lightning/Bitcoin lab work. SatoshiFlow CI does **not** depend on Polar.

---

## Hard requirements (Linux)

1. Install **Docker Engine** (Docker Server) — not Docker Desktop.
2. Polar’s official docs state that **Docker Desktop on Linux is unsupported** (file-sharing incompatibility; see Polar issue discussion around Linux Docker Desktop).
3. There is **no official `polar` CLI**. Do not invent or document a fake `polar` binary. Use the Polar desktop app (and optionally Polar MCP against a running GUI instance).

---

## Topology to mirror CI / headless compose

Match the three-node Lightning layout used by `docker-compose.regtest.yml`:

| Role | Purpose |
| --- | --- |
| Bitcoin Core (regtest) | Chain backend + optional watch-only / customer on-chain wallets |
| Customer LND | Pays merchant & SatoshiFlow invoices; opens channels |
| Merchant LND | Merchant settlement invoices (scoped macaroon only) |
| SatoshiFlow LND | Platform fee invoices only |

Pinned versions aligned with **Polar v4.0.0**:

- Bitcoin Core: **29.0** (`btcpayserver/bitcoin:29.0` in CI compose)
- LND: **v0.19.3-beta** (`lightninglabs/lnd:v0.19.3-beta`)

---

## Suggested Polar network

1. Create a new Polar network on **regtest**.
2. Add 1× Bitcoin Core (29.0) and 3× LND (v0.19.3).
3. Name nodes clearly: `customer`, `merchant`, `satoshiflow` (or Alice/Bob/Carol mapped in your notes).
4. Mine blocks, fund the customer node, open channels:
   - Customer → Merchant (large local balance → inbound liquidity for merchant)
   - Customer → SatoshiFlow (smaller channel for fee invoices)
5. On the **merchant** node, bake a least-privilege macaroon (do not use `admin.macaroon` in app config):

```bash
lncli bakemacaroon invoices:read invoices:write info:read offchain:read
```

6. Point local `.env` at Polar-exported REST/gRPC ports and **paths** to macaroons/TLS certs. Never commit those files.

---

## Helper scripts in this repo

| Script | Role |
| --- | --- |
| `scripts/update_polar_networks.py` | Optional local Polar chart sync (machine-specific paths; not for CI) |
| `scripts/regtest/*` | **Headless** Docker Compose helpers — use these for reproducible automation |

Polar GUI and headless compose are parallel workflows. Prefer `scripts/regtest/bootstrap.sh` when you need something scriptable or CI-like.

---

## Security notes

- Never commit `*.macaroon`, `tls.cert`, or hex admin macaroons.
- Prefer `LND_MACAROON_PATH` over `LND_MACAROON_HEX`.
- Keep `SATOSHIFLOW_ENV=lab` or `sandbox` for Polar experiments; never enable simulation flags in production/mainnet.
