# SatoshiFlow — Phase 0 Technical Research & Product Validity Verification

**Date:** December 22, 2026  
**Status:** Verified against primary protocol specifications and official documentation  
**Target Repository Path:** `docs/research/TECHNICAL_RESEARCH.md`

**Related docs:** [Tanzania Regulatory Assessment](./TANZANIA_REGULATORY_ASSESSMENT.md) · [Initial Repository Audit](../audit/INITIAL_REPOSITORY_AUDIT.md) · [System Architecture](../architecture/SYSTEM_ARCHITECTURE.md) · [Payment State Machines](../architecture/PAYMENT_STATE_MACHINES.md) · [Integration Contracts](../architecture/INTEGRATION_CONTRACTS.md) · [Docs Index](../README.md)

---

## Executive Verdict: The Three Core Proofs

Before writing production code, SatoshiFlow must prove three foundational claims against real protocol rules and real Bitcoin/Lightning nodes—not checkout mockups:

| Proof | Core Question | Verdict | Technically Valid Production Design |
| --- | --- | --- | --- |
| **Proof 1: Bitcoin On-Chain** | Can a customer sign **one** transaction paying Merchant (Output A) and SatoshiFlow (Output B) separately? | **YES — with explicit wallet-compatibility constraints & dust guards** | Standard **BIP 21 / BIP 321 QR codes CANNOT** instruct multi-output sends, and **BIP 70 is deprecated/removed**. Multi-output customer-signed transactions work natively via **Pay-to-Many instructions** and **BIP 174 PSBT** in compatible wallets (Bitcoin Core, Sparrow, Electrum, partial BlueWallet). Incompatible wallets MUST get an explicit non-custodial fallback (merchant-paid periodic fee billing or explicit two-step send)—never silent redirection to a SatoshiFlow wallet. |
| **Proof 2: Lightning Network** | Can a customer pay the **merchant's own node** while SatoshiFlow independently collects and verifies its fee? | **YES — via two independent invoices or merchant-paid fee billing (NOT via a single split BOLT 11 payment)** | A standard **BOLT 11 invoice pays one destination pubkey**, and **MPP splits routes to one recipient**, not between two unrelated recipients. Non-custodial Lightning MUST use either: **(A)** two-step customer checkout (Merchant invoice + separate SatoshiFlow fee invoice, verified independently with partial-success handling) or **(B)** single customer payment directly to Merchant's node + merchant-paid periodic fee invoice (recommended default UX). |
| **Proof 3: Accounting & Regtest Proof** | Can SatoshiFlow prove from **real node data** that Merchant received the exact sale amount and SatoshiFlow received only its fee? | **YES — via watch-only descriptor monitoring, scoped merchant LND/CLN credentials, double-entry satoshi ledger, and headless CI regtest** | **Polar v4.0.0** is a desktop GUI (no official headless CLI; Linux requires Docker Engine, not Docker Desktop). For automated CI, use a pinned headless **Docker Compose regtest topology** (`bitcoind` + 3 separate `lnd` nodes: customer, merchant, satoshiflow) that verifies exact on-chain `txid:vout` outputs and independent Lightning `r_hash` settlements against an immutable double-entry satoshi ledger. |

---

## 1. Proof 1 — Bitcoin On-Chain Non-Custodial Multi-Output Payment

### 1.1 Protocol & Standard Verification

#### BIP 21 & BIP 321 (URI Scheme) — Single-Destination Only
- **Primary Sources:**
  - BIP 21 (*URI Scheme*, Status: Closed, superseded by BIP 321): `https://bips.dev/21/`
  - BIP 321 (*URI Scheme*, Status: Complete, 2024-11-15, Matt Corallo): `https://bips.dev/321/`
- **Verified Specification:**
  ```abnf
  bitcoinurn     = "bitcoin:" [ bitcoinaddress ] [ "?" bitcoinparams ]
  bitcoinaddress = *base58 / *bech32 / *bech32m
  bitcoinparams  = bitcoinparam [ "&" bitcoinparams ]
  ```
- **Critical Finding:** Neither BIP 21 nor BIP 321 defines a mechanism for instructing a wallet to construct a **multi-output** on-chain transaction paying two different addresses simultaneously. While BIP 321 permits multiple query parameters with the same key for *alternative* payment instructions (e.g., offering `lightning=` or `sp=` alongside an on-chain address), a wallet scanning a `bitcoin:` QR code picks **one** payment instruction and sends to **one** recipient.
- **Architectural Rule:** SatoshiFlow MUST NOT claim that scanning an ordinary BIP 21 / BIP 321 QR code splits an on-chain payment between the merchant and SatoshiFlow.

#### BIP 70 (Payment Protocol) — Deprecated & Removed
- **Primary Sources:**
  - BIP 70 (*Payment Protocol*, 2013-07-29): `https://github.com/bitcoin/bips/blob/master/bip-0070.mediawiki`
  - Bitcoin Core PR #17165 (removal of BIP 70 from Bitcoin Core GUI in v0.20): `https://github.com/bitcoin/bitcoin/pull/17165`
- **Critical Finding:** Although BIP 70 historically allowed signed protobuf `PaymentDetails` containing multiple `Output` entries, it relied on X.509 certificate authorities, suffered from security/complexity vulnerabilities, and was **removed from Bitcoin Core in v0.20** and abandoned by the broader wallet ecosystem.
- **Architectural Rule:** SatoshiFlow MUST NOT implement or rely on BIP 70.

#### Output Descriptors (BIP 380–386) & Watch-Only Wallets in Bitcoin Core
- **Primary Sources:**
  - Bitcoin Core Descriptors Documentation: `https://github.com/bitcoin/bitcoin/blob/master/doc/descriptors.md`
  - Bitcoin Core RPC Reference: `https://bitcoincore.org/en/doc/`
- **Verified Capabilities:**
  - Bitcoin Core natively supports watch-only descriptor wallets created via `createwallet` with `disable_private_keys=true` and `descriptors=true`.
  - Supported script types include `pkh()` (P2PKH), `wpkh()` (P2WPKH, BIP 84), `sh(wpkh())` (P2SH-P2WPKH, BIP 49), `tr()` (P2TR Taproot, BIP 86), and `wsh(sortedmulti(...))`.
  - **Descriptor Checksum Validation:** `getdescriptorinfo` validates descriptor syntax and computes/verifies the BIP 380 8-character checksum.
  - **Importing & Deriving Without Private Keys:** `importdescriptors` loads a merchant's ranged watch-only descriptor (e.g., `wpkh([fingerprint/84h/0h/0h]xpub.../0/*)#checksum`) into a dedicated watch-only wallet; `deriveaddresses` deterministically derives fresh, never-reused receive addresses at monotonically increasing indices tracked in PostgreSQL.
  - **Private Key Rejection:** SatoshiFlow MUST reject any descriptor or key containing `xprv`, `tprv`, `yprv`, `zprv`, WIF private keys, or BIP 39 mnemonics at the validation layer before persistence.

#### PSBT (BIP 174 & BIP 370) & Transaction Construction
- **Primary Source:** Bitcoin Core PSBT Documentation: `https://github.com/bitcoin/bitcoin/blob/master/doc/psbt.md`
- **Verified Workflow:**
  - Roles: **Creator** → **Updater** → **Signer** (customer wallet) → **Combiner** → **Finalizer** → **Extractor** → **Broadcast** (`sendrawtransaction`).
  - Relevant Bitcoin Core RPCs: `walletcreatefundedpsbt`, `createpsbt`, `decodepsbt`, `analyzepsbt`, `walletprocesspsbt`, `finalizepsbt`, `testmempoolaccept`, `sendrawtransaction`.
  - **Important Constraint:** A server (SatoshiFlow) cannot unilaterally select a customer's UTXOs unless the customer's wallet either (a) constructs the multi-output transaction locally from SatoshiFlow's two-output specification, or (b) supplies its UTXOs / change address (or uses a PSBT-capable wallet extension/flow) for SatoshiFlow to construct an unsigned BIP 174 PSBT that the customer inspects, signs, and broadcasts.

#### Dust Limits, Fee Rates & RBF / Conflict Detection
- **Dust Limits (Bitcoin Core default `dustRelayFee = 3 sat/vB`):**
  | Output Script Type | Output Size | Spend Input Overhead | Effective `nSize` | Default Dust Threshold |
  | --- | --- | --- | --- | --- |
  | P2PKH (Legacy) | 34 B | 148 B | 182 vB | **546 sats** |
  | P2SH (Wrapped SegWit) | 32 B | 148 B | 180 vB | **540 sats** |
  | P2WPKH (Native SegWit) | 31 B | 67 vB | 98 vB | **294 sats** |
  | P2TR (Taproot) | 43 B | 67 vB | 110 vB | **330 sats** |
  | P2WSH | 43 B | 67 vB | 110 vB | **330 sats** |
- **Critical Economic Impact on 0.5%–1% On-Chain Fees:**
  - If SatoshiFlow uses a P2WPKH fee destination (294-sat dust floor) and a 0.5% fee, any payment below **58,800 sats** produces a fee output below Bitcoin Core's dust limit—which nodes will reject as non-standard (`dust`). Even slightly above 294 sats (e.g., 500 sats), spending that UTXO later may cost more in consolidation mining fees than its value.
  - **Required Engineering Rule:** SatoshiFlow's `FeeEngine` and `PaymentRouter` MUST enforce:
    1. `feeOutputSats >= max(scriptDustLimitSats, configuredMinOnchainFeeSats)` (e.g., minimum 1,000 sats for an on-chain split fee output), **OR**
    2. Automatically route small-ticket on-chain payments to the **Merchant-Paid Periodic Fee** model (single output to merchant; fee accumulated in `FeeObligation`) and disclose this clearly.
- **RBF & Conflict Monitoring:**
  - Modern Bitcoin Core enforces **full-RBF** by default (any unconfirmed mempool transaction can be replaced by a higher-fee conflicting transaction, not just BIP 125 opt-in `nSequence < 0xfffffffe`).
  - Therefore, mempool detection (`confirmations === 0`) MUST transition a payment only to `PAYMENT_DETECTED` (never `PAID` or `SETTLED`).
  - The on-chain watcher MUST inspect `gettransaction` / `getrawtransaction` for `walletconflicts` and reorg drops (`confirmations < 0` or disappeared txid), transitioning replaced transactions cleanly and never double-counting.

### 1.2 Real Wallet Compatibility Matrix (Multi-Output Customer-Signed Transactions)

| Wallet | Standard BIP 21/321 QR Multi-Output? | Native Multi-Output ("Pay to Many")? | BIP 174 PSBT Import / Sign? | SatoshiFlow Support Mode |
| --- | --- | --- | --- | --- |
| **Bitcoin Core** (regtest / mainnet) | No | Yes (`sendmany`, `createrawtransaction`) | Yes (full RPC & GUI) | Primary automated test & power-user mode |
| **Sparrow Wallet** | No | Yes (multi-recipient UI + CSV import) | Yes (File, QR, USB hardware) | Full two-output support (CSV / copy-paste / PSBT) |
| **Electrum** | No | Yes ("Pay to Many": `address, amount` lines) | Yes (File / base64 / QR) | Full two-output support (Pay-to-Many snippet / PSBT) |
| **BlueWallet** | No | Batch send on supported HD wallets | Partial (PSBT import/sign; QR format interoperability caveats exist, e.g., BlueWallet #8004) | Supported with explicit PSBT/manual verification notice |
| **Common Mobile Wallets** (Muun, Phoenix, Strike, Cash App, Exchange withdrawals) | No | No | No | **Incompatible with single-tx split** → must use explicit non-custodial fallback |

### 1.3 Technically Valid On-Chain Payment & Fallback Architecture

1. **Primary Mode (Multi-Output Split Payment — Compatible Wallets):**
   - Hosted Checkout displays:
     - **Output 1 (Merchant):** exact derived watch-only address + exact integer sats (e.g., `100,000 sats`).
     - **Output 2 (SatoshiFlow Fee):** exact platform fee address + exact integer sats (e.g., `1,000 sats`).
     - One-click **Pay-to-Many** export (Electrum `address, BTC` lines and Sparrow CSV) and **unsigned PSBT helper** for wallets that supply input UTXOs.
   - SatoshiFlow's on-chain watcher verifies that the broadcast transaction contains **both** expected outputs (`scriptPubKey` matching the derived addresses and `value` in satoshis ≥ expected amounts), tracking merchant settlement and fee receipt **independently** per output `txid:vout` until the configured confirmation threshold is met.
2. **Explicit Non-Custodial Fallback (Incompatible Wallets / Sub-Dust Fees):**
   - **Preferred Fallback — Merchant-Paid Periodic Fee Policy:** Checkout displays a standard single-output **BIP 321/21 QR code** paying 100% directly to the merchant's watch-only address. Once confirmed on-chain, SatoshiFlow marks the merchant payment `SETTLED` and records a `FeeObligation` billed to the merchant on a periodic settlement invoice.
   - **Alternative Fallback (Explicit Two-Step Send):** Only when merchant policy requires customer-paid fees AND the fee exceeds dust + economic threshold, Checkout may explicitly display Step 1 (Merchant QR) and Step 2 (Fee QR), tracking each transaction independently.
   - **Prohibited Shortcut:** SatoshiFlow MUST NEVER silently send 100% of customer funds to a SatoshiFlow-controlled address to "forward later" under the non-custodial mode.

---

## 2. Proof 2 — Lightning Non-Custodial Merchant Node + Separate Fee Collection

### 2.1 Why Standard BOLT 11 & MPP Cannot Split a Single Payment Between Two Unrelated Recipients

- **Protocol Verification (BOLT 11 & BOLT 4 MPP):**
  - A **BOLT 11** invoice binds a single payment to **one destination node public key**, **one `payment_hash`** (SHA-256 of a secret preimage known only to that recipient), and **one `payment_secret`**.
  - **Multi-Path Payments (MPP)** allow a sender to split a payment across multiple *routing paths* to overcome individual channel capacity limits, **all terminating at the same single recipient** using the same `payment_hash` and `payment_secret`. The recipient releases the single preimage only when all shards sum to the full invoice amount.
  - Because two unrelated nodes (Merchant Node and SatoshiFlow Node) do not share a single atomic preimage settlement protocol in standard BOLT 11 wallets, **one normal Lightning wallet payment cannot atomically pay both the Merchant and SatoshiFlow** without one party acting as a custodial/routing intermediary.
- **Architectural Rule:** SatoshiFlow MUST NOT claim or fake a single-invoice split Lightning payment.

### 2.2 Official Node Provider APIs & Least-Privilege Credentials

#### LND (Primary Lightning Provider)
- **Primary Sources:**
  - LND Macaroons: `https://docs.lightning.engineering/lightning-network-tools/lnd/macaroons`
  - LND REST / gRPC API Reference: `https://lightning.engineering/api-docs/api/lnd/rest-endpoints/` and `https://lightning.engineering/api-docs/api/lnd/lightning/subscribe-invoices/`
- **Verified REST Endpoints:**
  - `POST /v1/invoices` (`AddInvoice`) — generate BOLT 11 invoice on the merchant's own node (passing `value` in sats, `memo`, `expiry`).
  - `GET /v1/invoice/{r_hash_str}` (`LookupInvoice`) — idempotent polling/reconciliation of invoice `state` (`OPEN`, `ACCEPTED`, `SETTLED`, `CANCELED`) and `amt_paid_sat`.
  - `GET /v1/invoices/subscribe` (`SubscribeInvoices`) — server-to-client streaming notifications of newly added/settled invoices with `add_index` and `settle_index` cursors for crash-safe resumption.
  - `GET /v1/channels` (`ListChannels`) & `GET /v1/balance/channels` — verify active channels and `remote_balance` (inbound liquidity) before offering Lightning at checkout.
  - `GET /v1/getinfo` — verify node identity pubkey, network (`regtest` / `testnet` / `mainnet`), and `synced_to_chain` status.
- **Least-Privilege Macaroon Security:**
  - LND ships with 8 default macaroons. `admin.macaroon` grants full spending authority and **MUST NOT** be requested from merchants.
  - Default `invoice.macaroon` grants `address, invoice: read & write; onchain: read`, and `readonly.macaroon` grants read access including `info` and `offchain:read` (channel liquidity).
  - **Best Practice:** Provide merchants a one-line `lncli bakemacaroon` command to bake a minimal custom macaroon:
    ```bash
    lncli bakemacaroon invoices:read invoices:write info:read offchain:read
    ```
    This permits creating/subscribing to invoices and reading inbound channel liquidity while **cryptographically blocking** `offchain:write` (sending Lightning payments), `onchain:write` (spending on-chain funds), and `macaroon:write`.
  - Credentials (macaroon hex/base64 + TLS cert) MUST be encrypted at rest (envelope encryption / AES-256-GCM with KMS or dedicated master key) and redacted from all logs and error responses.

#### Core Lightning (CLN — Secondary Provider)
- **Primary Sources:**
  - CLN `invoice`: `https://docs.corelightning.org/reference/invoice`
  - CLN `listinvoices` / `waitinvoice`: `https://docs.corelightning.org/reference/listinvoices`, `https://docs.corelightning.org/reference/waitinvoice`
- **Verified JSON-RPC Methods:**
  - `invoice(amount_msat, label, description, [expiry])` — creates BOLT 11 invoice (exact millisatoshi precision).
  - `listinvoices([label | payment_hash])` — queries status (`unpaid`, `paid`, `expired`) and `amount_received_msat`.
  - `waitinvoice(label)` — blocks until invoice is paid or expired.
  - `listpeerchannels` — inspects inbound liquidity (`receivable_msat`).
  - **Least-Privilege Auth:** CLN `commando` plugin runes restrict remote RPC access strictly to `method=invoice|listinvoices|waitinvoice|listpeerchannels|getinfo`, blocking `pay` and `withdraw`.

### 2.3 Two Technically Valid Non-Custodial Lightning Fee Strategies

| Strategy | Customer Experience | Money Flow | Partial-Failure Handling | Recommended Role |
| --- | --- | --- | --- | --- |
| **Strategy A: Two-Step Customer Checkout** | One SatoshiFlow Checkout URL; UI explicitly shows **Step 1 of 2 (Merchant Payment)** and **Step 2 of 2 (Platform Fee)**—two distinct wallet scans/taps | Customer → Merchant Node (BOLT 11 #1); Customer → SatoshiFlow Node (BOLT 11 #2) | Independent `PaymentAttempt` records. If Step 1 is `SETTLED` and Step 2 fails/expires: Merchant payment is `SETTLED`, Fee status is `UNPAID`/`FAILED` (falls back to merchant fee obligation or retry—**never** falsely marked as received). | Supported when merchant selects `CUSTOMER_PAYS` fee policy on Lightning |
| **Strategy B: Merchant-Paid Periodic Fee Billing** | **One** checkout QR, **one** BOLT 11 invoice, **one** customer wallet tap | 100% Customer → Merchant Node; SatoshiFlow records a `FeeObligation` settled separately by Merchant via periodic fee invoice | Zero customer friction; merchant fee invoices tracked in SatoshiFlow's own accounts receivable ledger. | **Recommended Default** for Lightning UX while staying 100% non-custodial |
| **Custodial Relay (Disabled)** | One invoice to SatoshiFlow, then SatoshiFlow pays Merchant | Customer → SatoshiFlow → Merchant | Custodial liability & liquidity risk | **Explicitly excluded** from non-custodial mode; gated behind compliance & explicit opt-in |

---

## 3. Proof 3 — Accounting, BTCPay Server Reference & Polar / Headless CI Regtest

### 3.1 BTCPay Server Reference Architecture Analysis
- **Primary Sources:**
  - BTCPay Server Architecture: `https://docs.btcpayserver.org/Docker/architecture/`
  - BTCPay Server Invoices: `https://docs.btcpayserver.org/Invoices/`
  - BTCPay Server Wallet Setup: `https://docs.btcpayserver.org/Users/wallet-setup/`
- **Key Proven Patterns Adopted by SatoshiFlow:**
  1. **Watch-Only Wallet Separation:** BTCPay Server never stores merchant private keys; it delegates blockchain indexing for merchant xpubs/descriptors to a dedicated watcher component (NBXplorer in BTCPay; SatoshiFlow's `apps/worker` + `packages/bitcoin` watch-only descriptor wallets in Bitcoin Core).
  2. **Explicit Invoice Lifecycle:** BTCPay separates `New` (awaiting payment) → `Processing` (detected / awaiting confirmations) → `Settled` (confirmed & final) alongside `Expired` and `Invalid` (conflicted/double-spent). SatoshiFlow mirrors this strict separation so `PAYMENT_DETECTED` never triggers settlement.
  3. **Signed Webhooks:** HMAC-SHA256 webhook signatures with event IDs, timestamps, and transactional outbox retries so merchant backends (like Satoshi Store) never trust frontend redirect URLs.
- **Where SatoshiFlow Extends Beyond BTCPay Server:**
  - Multi-tenant SaaS organization/store isolation with versioned **FeePolicy** engine.
  - Independent tracking of **Merchant Receipt** vs **SatoshiFlow Fee Receipt** (two separate settlement states per payment).
  - Immutable **double-entry satoshi ledger** with automated node-to-ledger reconciliation.

### 3.2 Node-Verified Accounting Proof (Double-Entry Invariants)
To prove from real node data that the merchant received the exact sale amount and SatoshiFlow received only its fee:
1. **Strict Integer Accounting:** All BTC amounts are stored in integer satoshis (`BIGINT`); all fiat reference amounts use exact decimal strings/numeric columns (`NUMERIC(20, 8)`). Zero IEEE-754 floating-point math.
2. **Separation of Custody in the Ledger:**
   - Merchant direct receipts are recorded in **Merchant Direct-Settlement Control Accounts** (explicitly tagged `custody_scope = 'MERCHANT_NON_CUSTODIAL'`)—**never** as SatoshiFlow cash/asset balances.
   - SatoshiFlow fee receipts are recorded in **Platform Fee Asset / Revenue Accounts** (`custody_scope = 'PLATFORM_FEE'`) only when SatoshiFlow's own node confirms receipt.
3. **Proof Reconciliation Query:**
   - **On-chain:** For a settled payment, reconciliation queries `bitcoind` (`getrawtransaction` / `gettransaction`) by `txid` and asserts:
     - `vout[merchant].scriptPubKey.address === expectedMerchantAddress` AND `valueSats === expectedMerchantSats` AND `confirmations >= policyConfirmations`.
     - `vout[fee].scriptPubKey.address === expectedFeeAddress` AND `valueSats === expectedFeeSats` AND `confirmations >= policyConfirmations`.
   - **Lightning:** Reconciliation queries the Merchant LND node (`LookupInvoice(merchantRHash)`) asserting `state === 'SETTLED'` and `amt_paid_sat === expectedMerchantSats`, and independently queries SatoshiFlow's LND node (`LookupInvoice(feeRHash)`) asserting `state === 'SETTLED'` and `amt_paid_sat === expectedFeeSats`.

### 3.3 Lightning Polar Findings & Linux Requirements
- **Primary Source:** Official Polar Repository (`https://github.com/jamaljsr/polar`, v4.0.0)
- **Verified Facts:**
  1. **No Official Headless Polar CLI:** Polar is an Electron desktop GUI application (`.deb`, `.AppImage`, `.rpm`, `.dmg`, `.exe`) that orchestrates local Docker containers. **There is no official `polar` CLI binary**—scripts MUST NOT invent one.
  2. **Polar MCP Server:** Polar v4.0.0 includes an MCP server (`jamaljsr/polar-mcp`) for programmatic control of a running Polar desktop instance, useful for interactive local dev workflows.
  3. **Linux Docker Requirement:** Polar's official README explicitly warns that **Docker Desktop on Linux is NOT supported** (file-sharing incompatibility, `jamaljsr/polar#636`). Linux developers MUST install **Docker Engine (Docker Server)** natively.
  4. **Polar v4.0.0 Supported Node Versions:** Bitcoin Core (`v30.0`, `v29.0`, `v28.0`, `v27.0`, `v26.0`), LND (`v0.20.0`, `v0.19.3`, `v0.18.5`), Core Lightning (`v25.12`, `v25.09.3`).

### 3.4 Reproducible Headless CI Regtest Topology (Docker Compose)
Because automated CI pipelines cannot run an Electron desktop GUI, SatoshiFlow will ship a dedicated headless Docker Compose regtest profile (`infrastructure/compose/docker-compose.regtest.yml`) using **pinned images** aligned with Polar v4.0.0:

| Service | Pinned Docker Image | Role | Exposed Internal Ports (Isolated Network) |
| --- | --- | --- | --- |
| `bitcoind` | `btcpayserver/bitcoin:29.0` (or `bitcoin/bitcoin:29.0`) | Regtest chain backend + watch-only merchant/fee wallets + customer test wallet | RPC `18443`, ZMQ `28332`/`28333` |
| `lnd-customer` | `lightninglabs/lnd:v0.19.3-beta` | Independent Customer Lightning node (pays merchant & fee invoices) | gRPC `10009`, REST `8080`, P2P `9735` |
| `lnd-merchant` | `lightninglabs/lnd:v0.19.3-beta` | Independent Merchant Lightning node (Satoshi Store; scoped `invoice` macaroon only given to SatoshiFlow) | gRPC `10009`, REST `8080`, P2P `9735` |
| `lnd-satoshiflow` | `lightninglabs/lnd:v0.19.3-beta` | Independent SatoshiFlow Fee Lightning node (collects platform fees only) | gRPC `10009`, REST `8080`, P2P `9735` |

**Bootstrap & Verification Flow (CI & Local):**
1. Start `bitcoind` + all 3 `lnd` containers on a dedicated `satoshiflow-regtest-net` bridge network (no RPC/macaroon ports bound to `0.0.0.0`).
2. Bootstrap script mines 101 regtest blocks to mature coinbase outputs, funds `lnd-customer` (e.g., 10 BTC), `lnd-merchant` (1 BTC), and `lnd-satoshiflow` (1 BTC), and funds a separate `customer-onchain` wallet in `bitcoind`.
3. `lnd-customer` connects as peer and opens two independent channels:
   - `lnd-customer → lnd-merchant` (e.g., 5,000,000 sats local balance → provides 5M sats inbound liquidity to merchant)
   - `lnd-customer → lnd-satoshiflow` (e.g., 1,000,000 sats local balance → provides 1M sats inbound liquidity to SatoshiFlow)
4. Mine 6 blocks to confirm both channels; verify `active: true` and `remote_balance > 0` on both merchant and platform nodes.
5. Bake a least-privilege macaroon on `lnd-merchant` (`invoices:read invoices:write info:read offchain:read`) and register it in SatoshiFlow's Satoshi Store configuration.
6. Run automated end-to-end tests proving both **Bitcoin multi-output on-chain** and **Lightning two-step / merchant-paid** purchases through Satoshi Store, asserting exact balance deltas on all 3 nodes and zero discrepancies in the double-entry ledger.

---

## 4. Unsupported Assumptions Explicitly Rejected

1. **Rejected:** *"Scanning a standard BIP 21 QR code splits a Bitcoin payment into merchant + fee outputs."* → **False.** BIP 21 / BIP 321 only encodes a single destination.
2. **Rejected:** *"BIP 70 can be used for universal multi-output wallet compatibility."* → **False.** Removed from Bitcoin Core in v0.20 and abandoned across modern wallets.
3. **Rejected:** *"Lightning MPP can split one payment between the merchant and SatoshiFlow."* → **False.** MPP splits routing paths to a single recipient pubkey/payment_hash.
4. **Rejected:** *"Polar has an official CLI for headless CI."* → **False.** Polar is a desktop GUI; CI must use a pinned Docker Compose regtest stack.
5. **Rejected:** *"0.5% on-chain fee outputs always work for any order size."* → **False.** Outputs below Bitcoin Core's dust threshold (294 sats P2WPKH / 330 sats P2TR / 546 sats P2PKH) are rejected as non-standard.
6. **Rejected:** *"Mempool detection (0-conf) means the merchant is paid."* → **False.** Full-RBF allows unconfirmed replacement; confirmation policy must be enforced before `PAID`/`SETTLED`.
