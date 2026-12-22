import { describe, expect, it } from 'vitest';
import { calculateCustomerPaysFee, planOnChainFeeSplit } from './index.js';

describe('@satoshiflow/money', () => {
  it('builds a customer-pays quote with fee + total', () => {
    const quote = calculateCustomerPaysFee(200_000n, 50);
    expect(quote.merchantSats).toBe(200_000n);
    expect(quote.totalAmountSats).toBe(quote.merchantSats + quote.feeSats);
  });

  it('signals MERCHANT_PAID_PERIODIC when customer-pays fee is under P2WPKH dust', () => {
    // ~0.5% of 58_000 sats ≈ 292 < 294 dust → periodic obligation fallback
    const below = planOnChainFeeSplit({
      merchantSats: 58_000n,
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
      feeScriptType: 'P2WPKH',
    });
    expect(below.kind).toBe('MERCHANT_PAID_PERIODIC');
    expect(below.feeBelowDust).toBe(true);
    expect(below.feeSats).toBeLessThan(294n);

    const above = planOnChainFeeSplit({
      merchantSats: 100_000n,
      feeMode: 'CUSTOMER_PAYS',
      feeBps: 50,
      feeScriptType: 'P2WPKH',
    });
    expect(above.kind).toBe('DUAL_OUTPUT');
    expect(above.feeSats).toBeGreaterThanOrEqual(294n);
  });
});
