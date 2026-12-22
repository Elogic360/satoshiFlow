# Tanzania Mainnet Gate (Pre-Launch Compliance Checklist)

**Status:** Formal **HOLD** on commercial mainnet until counsel sign-off  
**Authority:** [TANZANIA_REGULATORY_ASSESSMENT.md](../research/TANZANIA_REGULATORY_ASSESSMENT.md)  
**Engineering completion ≠ legal go-live.**

This checklist separates **regtest / sandbox engineering** (Phases 0–10 code) from **live mainnet commercial operation** targeting Tanzanian merchants or consumers.

---

## 1. Hard separation

| Mode | Allowed | Forbidden |
| --- | --- | --- |
| `lab` / `sandbox` / `regtest` | Local Polar, Compose regtest, CI proofs, Satoshi Store demo | Real customer funds, TRA remittances as if live |
| `testnet` / public test networks | External wallet tests with test coins | Marketing as “live payments in TZ” |
| `mainnet` / `production` | Only after **all gates below** are signed | Simulation endpoints, `ALLOW_PAYMENT_SIMULATION=true`, `CORS_ALLOWED_ORIGINS=*`, placeholder RPC secrets |

Config already rejects simulation + regtest chain on production-like envs (`packages/config`).

---

## 2. Bank of Tanzania (BoT) — NPS Act & FinTech Sandbox

Reference assessment §§2–5.

- [ ] Written opinion: does hosted non-custodial checkout + fee collection constitute a **payment system / PSP** under the *National Payment Systems Act, 2015* and 2015 Licensing Regulations?
- [ ] Decision recorded: **BoT FinTech Regulatory Sandbox** application (Regulations, 2024; quarterly cohorts) **OR** wait for enacted virtual-assets regulations.
- [ ] If sandbox: cohort application package (architecture, non-custodial controls, pilot merchants, KYB) filed with counsel.
- [ ] Confirm 2019 BoT notice / 2024 NPS Annual Report restrictions on licensed PSPs and virtual assets are addressed in the opinion.

**Owner:** Founder + Tanzanian financial-services counsel  
**Engineering cannot self-clear this box.**

---

## 3. TRA — 3% digital-asset withholding (Finance Act, 2024)

- [ ] Counsel opinion on whether SatoshiFlow must withhold/remit **3%** on facilitated digital-asset transfers vs only on its own fee disposals.
- [ ] Mechanics documented: taxable event, withholding agent, remittance calendar, invoice trail (sats + TZS equivalent source).
- [ ] VAT / Digital Services Tax treatment for platform fees reviewed.
- [ ] Accounting export from ledger (`BIGINT` sats) supports TRA audit without mutating history.

---

## 4. GN No. 198 of 2025 — TZS pricing / foreign currency

*Foreign Exchange (Use of Foreign Currency) Regulations, 2025.*

- [ ] Counsel opinion: domestic goods/services priced or settled in BTC vs TZS legal tender / FX rules.
- [ ] Product policy: which merchant categories may price in BTC (e.g. cross-border / export / non-resident) vs must price in TZS.
- [ ] Checkout copy disclaims BTC is **not** legal tender in Tanzania.
- [ ] No BTC↔TZS exchange feature (out of product scope — keep it that way).

---

## 5. FIU — AML/CFT counsel sign-off

- [ ] Classification opinion: reporting person / VASP exposure under AML Act + FATF R.15 alignment.
- [ ] Merchant KYB policy + ToS (no custody, no exchange, no legal-tender claim) counsel-reviewed.
- [ ] STR / recordkeeping procedures drafted if advised.
- [ ] Travel Rule applicability assessed (likely limited if pure non-custodial software — **confirm in writing**).

---

## 6. Engineering prerequisites (necessary, not sufficient)

All must be green **before** counsel will even consider mainnet:

- [ ] Phases 0–10 engineering scorecard complete — [LAUNCH_READINESS_CHECKLIST.md](../LAUNCH_READINESS_CHECKLIST.md)
- [ ] Three Proof Gates verified on regtest (multi-output, dual-node LN, ledger reconciliation)
- [ ] `pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm openapi:check`
- [ ] Security suite (`pnpm test:security`) — no hardcoded secrets; `/confirm` disabled; non-custodial invariants
- [ ] Runbooks reviewed: incident, reorg, key rotation, reconciliation
- [ ] `SATOSHIFLOW_ENV=mainnet` feature flag defaults **off** until this document is signed
- [ ] No production simulation endpoints; Helmet, CORS allow-list, Argon2id, scoped API keys

---

## 7. Sign-off block

| Role | Name | Date | Signature / ref |
| --- | --- | --- | --- |
| Tanzanian counsel (NPS / Sandbox) | | | |
| Tanzanian counsel (TRA tax) | | | |
| Tanzanian counsel (FIU AML/CFT) | | | |
| Founder / CEO | | | |
| Platform engineering lead | | | |

**Until all rows are complete, mainnet commercial traffic targeting Tanzania remains blocked.**
