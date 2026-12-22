/**
 * Strict non-custodial invariants:
 * - merchant proceeds never commingle into SatoshiFlow fee accounts
 * - API rejects private keys / admin macaroons
 * - Satoshi Store never imports internal SF DB/ledger/API packages
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LedgerComminglingError,
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
  seedDevLedgerFixtures,
} from '@satoshiflow/database';
import { assertLeastPrivilegeCredentials } from '@satoshiflow/blockchain';
import { buildApp } from '../../apps/api/src/app.js';
import { MemoryStore } from '../../apps/api/src/store/memory-store.js';

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)));

describe('security: non-custodial invariants', () => {
  it('rejects ledger journals that mix merchant receipts into platform fee accounts', () => {
    const { ledger, merchantId } = seedDevLedgerFixtures();
    expect(() =>
      ledger.postJournalEntry({
        idempotencyKey: 'sec:commingle',
        journalCode: 'MERCHANT_SETTLEMENT',
        lines: [
          {
            accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
            direction: 'DEBIT',
            amountSats: 50_000n,
          },
          {
            accountCode: merchantDirectContraCode(merchantId),
            direction: 'CREDIT',
            amountSats: 50_000n,
          },
        ],
      }),
    ).toThrow(LedgerComminglingError);

    // Control: proper dual settlement still works
    const ok = ledger.postJournalEntry({
      idempotencyKey: 'sec:ok-dual',
      journalCode: 'SETTLEMENT_DUAL',
      lines: [
        {
          accountCode: merchantDirectReceiptCode(merchantId),
          direction: 'DEBIT',
          amountSats: 50_000n,
        },
        {
          accountCode: merchantDirectContraCode(merchantId),
          direction: 'CREDIT',
          amountSats: 50_000n,
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
          direction: 'DEBIT',
          amountSats: 250n,
        },
        {
          accountCode: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
          direction: 'CREDIT',
          amountSats: 250n,
        },
      ],
    });
    expect(ok.status).toBe('posted');
  });

  it('rejects admin macaroons and private-key material via credential guard', () => {
    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: 'deadbeef'.repeat(16),
        credentialLabel: 'admin.macaroon',
        declaredPermissions: ['invoices:read', 'invoices:write'],
      }),
    ).toThrow();

    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: '00'.repeat(32),
        credentialLabel: 'seed-xprv-material',
        declaredPermissions: ['address:write', 'onchain:write'],
      }),
    ).toThrow();
  });

  it('API lightning wallet registration rejects over-privileged scopes', async () => {
    const store = new MemoryStore();
    const app = await buildApp({ store, logger: false });
    const slug = `nc-${Date.now()}`;
    const reg = await app.inject({
      method: 'POST',
      url: '/v1/merchants/register',
      payload: {
        merchantName: 'Noncustodial Co',
        merchantSlug: slug,
        email: `${slug}@example.com`,
        password: 'correct-horse-battery',
      },
    });
    expect(reg.statusCode).toBe(201);
    const tokens = (reg.json() as { tokens: { accessToken: string } }).tokens;

    const bad = await app.inject({
      method: 'PUT',
      url: '/v1/wallets/lightning',
      headers: { authorization: `Bearer ${tokens.accessToken}` },
      payload: {
        implementation: 'LND',
        nodePubkey: '02'.repeat(33),
        endpoint: 'https://127.0.0.1:8081',
        credentialHex: 'ab'.repeat(32),
        credentialLabel: 'admin.macaroon',
        allowedScopes: ['uri:/lnrpc.Lightning/SendCoins'],
      },
    });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);

    await app.close();
  });

  it('Satoshi Store package.json has no internal SF deps', () => {
    const pkg = JSON.parse(
      readFileSync(join(repoRoot, 'apps/satoshi-store/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(deps['@satoshiflow/database']).toBeUndefined();
    expect(deps['@satoshiflow/blockchain']).toBeUndefined();
    expect(deps['@satoshiflow/api']).toBeUndefined();
    expect(deps['@satoshiflow/worker']).toBeUndefined();
    expect(deps['@satoshiflow/sdk-js']).toBeTruthy();
  });
});
