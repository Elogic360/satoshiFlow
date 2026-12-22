import { describe, expect, it } from 'vitest';
import {
  DATABASE_PACKAGE,
  DEMO_MERCHANT,
  assertPrismaSchemaPresent,
  seedDevLedgerFixtures,
} from './index.js';

describe('@satoshiflow/database package', () => {
  it('exposes package identity and schema path', () => {
    expect(DATABASE_PACKAGE).toBe('@satoshiflow/database');
    expect(assertPrismaSchemaPresent()).toContain('schema.prisma');
  });

  it('seeds demo merchant fixtures without real secrets', () => {
    const seeded = seedDevLedgerFixtures({ merchantSlug: DEMO_MERCHANT.slug });
    expect(seeded.merchantSlug).toBe('demo-merchant');
    expect(DEMO_MERCHANT.onchainDescriptor).toContain('tpub');
    expect(DEMO_MERCHANT.onchainDescriptor.toLowerCase()).not.toContain('xprv');
    expect(DEMO_MERCHANT.lightningSecretRef).toMatch(/^vault:/);
    expect(seeded.ledger.listAccounts().length).toBeGreaterThanOrEqual(5);
  });
});
