import { createPrefixedId } from '@satoshiflow/shared';
import {
  PLATFORM_ACCOUNT_CODES,
  merchantDirectContraCode,
  merchantDirectReceiptCode,
} from '../ledger/invariants.js';
import type { LedgerAccountRecord } from '../ledger/types.js';
import { MemoryLedger } from '../ledger/memory-ledger.js';

/**
 * Dev/test chart-of-accounts + demo merchant fixtures.
 * Non-production only — no real secrets, macaroons, or seed phrases.
 */
export interface DevSeedResult {
  merchantId: string;
  merchantSlug: string;
  ledger: MemoryLedger;
  platformAccounts: LedgerAccountRecord[];
  merchantAccounts: LedgerAccountRecord[];
}

export function createPlatformChartOfAccounts(): LedgerAccountRecord[] {
  return [
    {
      id: createPrefixedId('lac'),
      code: PLATFORM_ACCOUNT_CODES.FEE_ASSET,
      name: 'Platform Fee Asset (BTC)',
      type: 'ASSET',
      custodyScope: 'PLATFORM_FEE',
      merchantId: null,
      currency: 'BTC',
      isActive: true,
    },
    {
      id: createPrefixedId('lac'),
      code: PLATFORM_ACCOUNT_CODES.FEE_REVENUE,
      name: 'Platform Fee Revenue',
      type: 'REVENUE',
      custodyScope: 'PLATFORM_FEE',
      merchantId: null,
      currency: 'BTC',
      isActive: true,
    },
    {
      id: createPrefixedId('lac'),
      code: PLATFORM_ACCOUNT_CODES.CONTROL_CLEARING,
      name: 'Platform Control Clearing',
      type: 'CONTROL',
      custodyScope: 'PLATFORM_CONTROL',
      merchantId: null,
      currency: 'BTC',
      isActive: true,
    },
  ];
}

export function createMerchantControlAccounts(merchantId: string): LedgerAccountRecord[] {
  return [
    {
      id: createPrefixedId('lac'),
      code: merchantDirectReceiptCode(merchantId),
      name: 'Merchant Direct Settlement (non-custodial)',
      type: 'CONTROL',
      custodyScope: 'MERCHANT_NON_CUSTODIAL',
      merchantId,
      currency: 'BTC',
      isActive: true,
    },
    {
      id: createPrefixedId('lac'),
      code: merchantDirectContraCode(merchantId),
      name: 'Merchant Direct Settlement Contra',
      type: 'CONTROL',
      custodyScope: 'MERCHANT_NON_CUSTODIAL',
      merchantId,
      currency: 'BTC',
      isActive: true,
    },
  ];
}

export function seedDevLedgerFixtures(options?: {
  merchantId?: string;
  merchantSlug?: string;
}): DevSeedResult {
  const merchantId = options?.merchantId ?? createPrefixedId('mer');
  const merchantSlug = options?.merchantSlug ?? 'demo-merchant';
  const ledger = new MemoryLedger();

  const platformAccounts = createPlatformChartOfAccounts();
  const merchantAccounts = createMerchantControlAccounts(merchantId);

  for (const account of [...platformAccounts, ...merchantAccounts]) {
    ledger.seedAccount(account);
  }

  return {
    merchantId,
    merchantSlug,
    ledger,
    platformAccounts,
    merchantAccounts,
  };
}

/** Demo watch-only descriptor — public test vector, not a real wallet. */
export const DEMO_WATCH_ONLY_DESCRIPTOR =
  "wpkh([00000000/84'/1'/0']tpubD6NzVbkrYhZ4XgiXtGrdW5XDAPFCL9h7we1vwNCpn8tQeyn4knKNik2oNQKgmUqY1fQe4eQF9ZpH6hYqK8demo000000000000000000000/0/*)#checksum";

export const DEMO_MERCHANT = {
  name: 'Demo Merchant',
  slug: 'demo-merchant',
  email: 'demo@example.com',
  /** Placeholder Argon2id-looking hash — not a real password verifier. */
  passwordHash:
    '$argon2id$v=19$m=65536,t=3,p=1$c2F0b3NoaWZsb3dkZW1v$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  apiKeyPrefix: 'sf_test_',
  /** Hashed API key material placeholder — never a live secret. */
  apiKeyHash: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
  onchainDescriptor: DEMO_WATCH_ONLY_DESCRIPTOR,
  lightningNodePubkey: '02' + 'ab'.repeat(32),
  lightningEndpoint: 'https://127.0.0.1:8080',
  lightningTlsCertFingerprint: '00'.repeat(32),
  lightningSecretRef: 'vault:secret/data/lab/demo-merchant-invoice-macaroon',
} as const;
