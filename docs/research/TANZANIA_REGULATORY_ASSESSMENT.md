# SatoshiFlow — Tanzania Regulatory & Business-Readiness Assessment

**Date:** December 22, 2026  
**Target Jurisdiction:** United Republic of Tanzania  
**Target Repository Path:** `docs/research/TANZANIA_REGULATORY_ASSESSMENT.md`  

**Related docs:** [Technical Research](./TECHNICAL_RESEARCH.md) · [Project Status](../architecture/PROJECT_STATUS.md) · [Implementation Roadmap](../architecture/IMPLEMENTATION_ROADMAP.md) · [Security Audit](../security/SECURITY_AUDIT.md) · [Docs Index](../README.md)

> **FORMAL COMPLIANCE GATE — PRODUCTION HOLD:**  
> Live commercial launch of SatoshiFlow in Tanzania is **GATED** on obtaining formal written legal advice from qualified Tanzanian financial-services counsel and, where advised, engaging the **Bank of Tanzania (BoT)** (including via the BoT FinTech Regulatory Sandbox). This document is technical-regulatory research based on public official sources and **does not constitute legal advice**.

---

## 1. Executive Summary

As of **December 2026**, Tanzania sits in an active regulatory transition regarding virtual assets and Bitcoin payment infrastructure:

- **Not Legal Tender:** Only the Tanzanian Shilling (TZS) is legal tender under Sections 26–27 of the *Bank of Tanzania Act, 2006*.
- **Not Blankly Prohibited, Yet Restricted for Licensed Payment Providers:** The Bank of Tanzania's *2024 National Payment System Annual Report* clarifies that cryptocurrencies are **not legally prohibited** in Tanzania, **but** BoT restricts licensed payment system providers from cryptocurrency operations (including issuance, distribution, and settlement of virtual assets).
- **Taxed Since July 2024, Still Unlicensed as of Late 2026:** The *Finance Act, 2024* amended the *Income Tax Act (Cap. 332)* to recognize "digital assets" and impose a **3% withholding tax** on digital asset transfers/exchanges. However, no general Virtual Asset Service Provider (VASP) licensing regime has yet been gazetted.
- **Active Regulatory Drafting (July 2026):** In July 2026, BoT Governor Emmanuel Tutuba publicly confirmed that BoT completed a virtual-assets sector assessment, submitted a regulatory concept to the Ministry of Finance, and is finalising formal laws and regulations for cryptocurrencies, virtual assets, and stablecoins.
- **FinTech Regulatory Sandbox Operational (2024–2026):** BoT's *FinTech Regulatory Sandbox Regulations, 2024* are live with quarterly cohorts (3rd Cohort opened June 24, 2026), providing a formal channel to test innovative financial technologies not yet covered by existing rules.
- **Critical Engineering Takeaway:** Being **non-custodial** substantially reduces custodial/safekeeping risk, **but does NOT automatically exempt SatoshiFlow** from payment-system licensing scrutiny, foreign-exchange rules, AML/CFT obligations, or tax compliance—especially when SatoshiFlow orchestrates merchant checkouts and collects **per-transaction processing fees**.

---

## 2. Official Sources, Legal Instruments & Timeline (2015–2026)

| Instrument / Source | Date | Current Status (Dec 2026) | Key Relevant Provisions |
| --- | --- | --- | --- |
| **Bank of Tanzania Act, 2006** (ss. 26–27) | 2006 | In force | Establishes BoT as sole issuer of banknotes/coins and declares the Tanzanian Shilling (TZS) the sole legal tender in Tanzania. |
| **National Payment Systems Act, 2015** (Act No. 4 of 2015; Cap. 437 R.E. 2023) — *TanzLII* | 2015 (R.E. 2023) | In force | Governs licensing, regulation, and oversight of payment systems, payment system providers, and electronic payment instruments in Tanzania. |
| **Payment Systems (Licensing and Approval) Regulations, 2015** (made under s. 56(1), (2)(a)–(b) of NPS Act) — *bot.go.tz* | 2015 | In force | Prohibits operating a payment system without a BoT license (Reg. 3); sets eligibility for banks/financial institutions and non-bank corporate entities incorporated in Tanzania (Reg. 4–6), governance, risk management, and scope of services. |
| **BoT Public Notice / Press Release: "Bank of Tanzania Not Involved in Cryptocurrency"** — *bot.go.tz* | Nov 29, 2019 | Never formally rescinded (nuanced by 2024 NPS Report) | Warned the public against trading, marketing, and using virtual currencies; stated cryptocurrencies are not legal tender and that such activities contravene existing foreign-exchange regulations. |
| **Finance Act, 2024** (amending *Income Tax Act, Cap. 332*, s. 3 & withholding provisions) | Effective Jul 1, 2024 | In force | Defined "digital asset" as an asset for income tax purposes and introduced a **3% withholding tax** on digital asset transfers/exchange transactions (platform owners/facilitators bear withholding/remittance obligations where applicable). |
| **Bank of Tanzania (FinTech Regulatory Sandbox) Regulations, 2024** & BoT Circular Ref. `LD.170/515/02/633` — *bot.go.tz / OAG MIS* | Sep 24, 2024 / Nov 28, 2024 | In force (Quarterly cohorts active; 3rd Cohort opened Jun 24, 2026) | Creates a controlled "test and learn" environment for financial products/services not yet fully covered by existing BoT frameworks. |
| **BoT 2024 National Payment System Annual Report** & **Annual Financial Inclusion Report 2024** | Published 2025 | Official BoT position | Clarifies cryptocurrencies are **not legally prohibited**, but BoT restricts payment system providers from cryptocurrency operations (issuance, distribution, settlement). Notes FIU/stakeholder FATF-aligned virtual-asset & VASP risk assessment and National Cryptocurrency Technical Committee pilot (Dar es Salaam & Zanzibar). |
| **Foreign Exchange (Use of Foreign Currency) Regulations, 2025** (GN No. 198 of 2025 — *Kanuni za Matumizi ya Fedha za Kigeni za Mwaka 2025*) — *bot.go.tz / TanzLII* | Mar 28 / Apr 4, 2025 | In force | Restricts domestic pricing and settlement of goods/services in foreign currencies within Tanzania (subject to narrow exemptions such as designated tourism/foreign-visitor services). |
| **BoT Governor Emmanuel Tutuba Statement** (50th Dar es Salaam International Trade Fair; *Daily News*, Jul 13, 2026; *The Citizen*, Jul 30, 2026) | Jul 2026 | Policy drafting / pre-enactment | Confirmed BoT completed a virtual-assets sector assessment, submitted a regulatory concept to the Ministry of Finance, and is finalising laws and regulations for supervision of virtual assets, cryptocurrencies, and stablecoins. |

---

## 3. Activity-by-Activity Legal Separation Matrix

SatoshiFlow's regulatory exposure depends heavily on **what activity it performs**, not merely on marketing labels like "non-custodial":

| Activity Category | Does SatoshiFlow Perform This? | Regulatory Risk Level in Tanzania | Why It Matters |
| --- | --- | --- | --- |
| **1. Pure Software Licensing (Self-Hosted / Flat-Fee SaaS)** | Possible business model variant | **Lower** (subject to counsel) | Licensing open-source or self-hosted invoicing software without touching funds or charging per-transaction percentages is generally furthest from regulated payment-system operation—similar to self-hosted BTCPay Server. |
| **2. Payment System Operation / Payment Processing** | **Potentially Yes** (if operating hosted checkout + orchestration + transaction routing) | **High** | Under the *National Payment Systems Act, 2015* (Reg. 3 of the 2015 Licensing Regulations), operating a "payment system" without a BoT license is prohibited. Even non-custodial orchestration can be scrutinized if it functions as a commercial payment rail for merchants. |
| **3. Merchant Payment Facilitation** | **Yes** (core product: hosted checkout, quote engine, webhook confirmation) | **High** | BoT's 2024 NPS Annual Report explicitly notes restrictions on payment system providers engaging in virtual-asset settlement/distribution. Facilitating domestic merchant payments in BTC also intersects with TZS legal-tender and 2025 Foreign Currency Regulations if goods are priced/settled domestically. |
| **4. Virtual-Asset Exchange (BTC ↔ TZS / USD)** | **No** (out of scope for SatoshiFlow) | **Very High** (avoided by design) | Converting Bitcoin to TZS/USD would squarely trigger VASP/exchange, foreign-exchange, and FIU AML/CFT licensing/reporting regimes. SatoshiFlow strictly excludes fiat conversion. |
| **5. Custody / Hosted Wallet Services** | **No** (prohibited by Non-Negotiable Principle 2.1) | **Very High** (avoided by design) | Holding merchant private keys or pooling merchant sale proceeds would constitute custody/safekeeping and electronic money/payment-intermediary activity. |
| **6. Merchant Settlement** | **Direct Peer-to-Peer** (Customer → Merchant wallet/node) | **Medium–High** | Although funds settle directly on Bitcoin/Lightning without passing through SatoshiFlow's wallet, SatoshiFlow controls the checkout instructions and confirmation webhooks. |
| **7. Receiving Per-Transaction Processing Fees (0.5%–1%)** | **Yes** (core revenue model) | **Medium–High** | **Critical nuance:** Charging a percentage fee per transaction (and receiving BTC directly via a second output or fee invoice) looks commercially closer to a **payment processor / payment facilitator** than a flat-fee software vendor, and may trigger **Income Tax Act (3% digital asset withholding / corporate tax / VAT)** and **FIU reporting** questions. |

---

## 4. Open Legal Questions Requiring Tanzanian Legal Counsel

Before any commercial or live-mainnet deployment targeting Tanzanian merchants or consumers, qualified Tanzanian legal counsel MUST provide written opinions on:

1. **NPS Act Scope:** Does a hosted, non-custodial Bitcoin/Lightning checkout and webhook orchestration platform that never holds merchant funds constitute a "payment system" or "payment system provider" requiring licensing under the *National Payment Systems Act, 2015* and its 2015 Licensing Regulations?
2. **Per-Transaction Fee vs Flat SaaS Fee:** Does collecting a percentage processing fee per transaction (via a second Bitcoin output or separate Lightning invoice) cross a regulatory boundary compared to charging merchants a flat monthly software subscription fee in TZS/USD?
3. **2019 BoT Notice & 2024 NPS Report Interaction:** Given BoT's restriction on licensed payment system providers handling virtual assets, can an unlicensed non-bank Tanzanian company legally facilitate non-custodial Bitcoin payments for Tanzanian merchants today, or must it wait for the pending BoT virtual-assets legislation?
4. **Domestic Pricing & 2025 Foreign Currency Regulations (GN No. 198 of 2025):** Do Tanzanian merchants accepting Bitcoin for domestic goods/services contravene the *Bank of Tanzania Act* legal-tender provisions or the *Foreign Exchange (Use of Foreign Currency) Regulations, 2025* (versus cross-border / export / digital-goods sales to non-residents)?
5. **Tax & Withholding Obligations (*Finance Act, 2024*):** Under the amended *Income Tax Act (Cap. 332)*, does SatoshiFlow qualify as an entity/platform required to withhold and remit the **3% digital asset tax** on facilitated transfers, or only on its own digital-asset fee disposals? What VAT / Digital Services Tax (DST) rules apply?
6. **AML/CFT & Financial Intelligence Unit (FIU):** Under Tanzania's *Anti-Money Laundering Act* and FATF Recommendation 15 (aligned with the ongoing national VASP risk assessment), would SatoshiFlow be classified as a reporting person / VASP requiring KYB/KYC on merchants, Travel Rule controls, or STR filing?
7. **Entity Structure & Cross-Border Scope:** Should SatoshiFlow initially launch strictly as **open-source / developer sandbox infrastructure** or target **cross-border / non-Tanzanian merchants** while Tanzanian virtual-asset regulations are finalized?

---

## 5. BoT FinTech Regulatory Sandbox Assessment & Recommended Path

### Is a BoT Sandbox Application Appropriate?
**YES — strongly recommended if SatoshiFlow intends to serve Tanzanian merchants commercially before the upcoming virtual-assets legislation is enacted.**

- Under the **Bank of Tanzania (FinTech Regulatory Sandbox) Regulations, 2024**, the Sandbox exists specifically to test *"financial products and services that are not yet fully covered by existing regulatory frameworks under the BoT mandate"* on a quarterly cohort schedule (3rd Cohort opened June 24, 2026).
- Because BoT is actively finalizing its digital-assets regulatory framework (as confirmed by Governor Tutuba in July 2026), applying to an upcoming quarterly cohort—backed by Tanzanian legal counsel, a clear non-custodial technical architecture, merchant KYB controls, and a bounded pilot (e.g., Satoshi Store / selected pilot merchants)—is the cleanest legitimate pathway to obtain formal regulatory clarity rather than operating in a legal grey zone.

### Production Activation Compliance Gate Checklist
SatoshiFlow MUST remain in **Sandbox / Regtest / Testnet** mode for Tanzania until all of the following gates are signed off:

- [ ] Written legal opinion from qualified Tanzanian financial-services counsel answering all 7 questions in Section 4.
- [ ] Formal determination of commercial fee structure (per-transaction BTC fee vs flat SaaS license) and TRA tax/withholding compliance setup.
- [ ] Decision on BoT FinTech Regulatory Sandbox application (quarterly intake) OR confirmation of enacted BoT Virtual Assets Regulations licensing requirements.
- [ ] Merchant KYB/AML onboarding policy and Terms of Service reviewed by counsel (explicitly disclaiming custody, exchange, and legal-tender status).
- [ ] Explicit geo/environment controls separating `sandbox`/`regtest` from `mainnet` live activation.
