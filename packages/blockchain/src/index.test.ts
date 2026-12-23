import { describe, expect, it } from 'vitest';
import {
  BitcoinProvider,
  LightningProvider,
  assertLeastPrivilegeCredentials,
  normalizeLightningFeeMode,
} from './index.js';

describe('@satoshiflow/blockchain', () => {
  it('constructs providers without performing network I/O', () => {
    const btc = new BitcoinProvider({
      url: 'http://127.0.0.1:18443',
      user: 'bitcoin',
      pass: 'bitcoin',
    });
    const ln = new LightningProvider({
      url: 'https://127.0.0.1:8080',
      macaroonHex: '00',
      rejectUnauthorized: false,
    });
    expect(btc).toBeInstanceOf(BitcoinProvider);
    expect(ln).toBeInstanceOf(LightningProvider);
  });

  it('exports Lightning Phase 5 helpers', () => {
    expect(normalizeLightningFeeMode('TWO_STEP_CUSTOMER')).toBe('CUSTOMER_DUAL_INVOICE');
    expect(() =>
      assertLeastPrivilegeCredentials({
        implementation: 'LND',
        credential: 'ab'.repeat(16),
        credentialLabel: 'admin.macaroon',
      }),
    ).toThrow();
  });
});
