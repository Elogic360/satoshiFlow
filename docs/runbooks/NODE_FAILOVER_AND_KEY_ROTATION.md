# Runbook: Node Failover & Key Rotation

**Audience:** Platform / security  
**Related:** [SECURITY_AUDIT.md](../security/SECURITY_AUDIT.md) · `.env.example`

> Never paste secret values into tickets, chat, or docs. Rotate first, document **that** you rotated.

---

## 1. Inventory of secrets

| Secret | Used by | Storage |
| --- | --- | --- |
| Merchant LND baked macaroon / CLN rune | API (encrypted at rest) + worker watchers | `DATA_ENCRYPTION_KEY` envelope; path preferred over hex |
| SatoshiFlow fee node macaroon/rune | Fee invoices only | Env path `LND_SATOSHIFLOW_MACAROON_PATH` |
| Bitcoin RPC user/password | Watch-only wallet | Env |
| API keys (`sf_test_` / `sf_live_`) | Merchants | HMAC-hashed at rest with `API_KEY_PEPPER` |
| Webhook endpoint secrets (`whsec_…`) | Worker HMAC | Per-endpoint; shown once at create |
| JWT access/refresh | Dashboard sessions | `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` |
| AES data key | Lightning credential encryption | `DATA_ENCRYPTION_KEY` (32-byte hex) |
| Session secret | Cookie/session | `SESSION_SECRET` |

**Forbidden in app runtime:** `admin.macaroon`, seed phrases, `xprv`, spend permissions (`onchain:write`, `offchain:write`, CLN `pay`/`withdraw`).

---

## 2. Rotating merchant Lightning credentials

1. On merchant node, bake a **new** invoices-scoped macaroon (LND) or invoice rune (CLN):
   - LND: `invoices:read invoices:write info:read offchain:read`
   - CLN: `invoice`, `listinvoices`, `getinfo`, … — never `pay`/`withdraw`
2. Merchant updates via `PUT /v1/wallets/lightning` with new `credentialHex` / label (not `admin.macaroon`).
3. API re-encrypts with current `DATA_ENCRYPTION_KEY`.
4. Invalidate old macaroon/rune on the node (`bakemacaroon` revoke / recreate rune).
5. Confirm watcher can `LookupInvoice` on an open test payment.

### Failover (merchant node down)

- Payments that already have BOLT11 stay settleable if the node returns; otherwise keep intent open until expiry.
- Dual-rail (`AUTO`): on-chain path may still win; supersede Lightning attempt without ledger mutation.
- Do **not** redirect invoices to SatoshiFlow fee node for merchant amount.

---

## 3. Rotating SatoshiFlow fee node credentials

1. Bake new fee-node invoices macaroon; update `LND_SATOSHIFLOW_MACAROON_PATH` (or CLN rune env).
2. Rolling restart API + worker.
3. Revoke old credential.
4. Smoke: create dual-invoice lab payment; settle fee leg only on fee node.

---

## 4. Rotating API keys

1. Dashboard / `POST /v1/api-keys` → create replacement (`sf_live_` vs `sf_test_` must match environment).
2. Deploy new key to merchant systems.
3. `DELETE /v1/api-keys/:id` on the old key.
4. Confirm 401 on old bearer token.

---

## 5. Rotating webhook secrets

1. Create a new webhook endpoint (or rotate via recreate — secrets are shown once).
2. Update merchant verifier with new `whsec_`.
3. Delete old endpoint.
4. Replay failed deliveries after cutover if needed.

Signature scheme is unchanged: `X-SatoshiFlow-Signature: t=…,v1=…` over `${t}.${raw_body}` with timing-safe compare.

---

## 6. Rotating JWT / AES / pepper

| Key | Procedure |
| --- | --- |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Deploy new secrets → all sessions invalidate → users re-login |
| `API_KEY_PEPPER` | **Breaking:** existing API key hashes become unverifiable. Create new keys for all merchants **before** removing old pepper, or plan a dual-pepper verify window in code before cutover |
| `DATA_ENCRYPTION_KEY` | Must re-encrypt all `lightningSecretRef` values under the new key inside a maintenance window; never lose the old key until migration completes |
| `SESSION_SECRET` | Same as JWT — forces re-auth |

Production/mainnet config refuses missing JWT/pepper/encryption keys and `CORS_ALLOWED_ORIGINS=*`.

---

## 7. Bitcoin RPC / watch-only wallet

- RPC creds: rotate bitcoind user; update env; restart API/worker.
- Wallet must remain `disable_private_keys=true`.
- After failover to a new bitcoind, re-import watch-only descriptors and verify `getblockchaininfo` via `/readyz`.
