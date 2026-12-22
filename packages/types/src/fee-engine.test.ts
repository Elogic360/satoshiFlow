import { describe, expect, it } from 'vitest';
import { FeeEngine } from './fee-engine.js';

describe('@satoshiflow/types FeeEngine', () => {
  it('returns integer satoshis for a customer-pays quote', () => {
    const sats = FeeEngine.calculateCustomerTotalSatoshis(10_000, 6_000_000, 50);
    expect(typeof sats).toBe('bigint');
    expect(sats > 0n).toBe(true);
  });
});
