import { describe, expect, it } from 'vitest';
import { btcToSats, customerPaysTotalSats, satsToBtc } from './money.js';
import { createPrefixedId } from './ids.js';
import { isPaymentStatus } from '@satoshiflow/contracts';

describe('@satoshiflow/shared', () => {
  it('converts BTC ↔ sats without floating point', () => {
    expect(btcToSats('1.5')).toBe(150_000_000n);
    expect(satsToBtc(150_000_000n)).toBe('1.50000000');
  });

  it('computes customer-pays totals with integer ceil', () => {
    const result = customerPaysTotalSats(100_000n, 50);
    expect(result.merchantSats).toBe(100_000n);
    expect(result.feeSats).toBe(503n);
    expect(result.customerTotalSats).toBe(100_503n);
  });

  it('re-exports frozen payment contracts', () => {
    expect(isPaymentStatus('PAYMENT_READY')).toBe(true);
    expect(createPrefixedId('pay')).toMatch(/^pay_[a-f0-9]+$/);
  });
});
