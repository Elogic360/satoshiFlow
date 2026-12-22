import { describe, expect, it } from 'vitest';
import { buildCustomerPaysQuote } from './index.js';

describe('@satoshiflow/money', () => {
  it('builds a customer-pays quote draft', () => {
    const quote = buildCustomerPaysQuote(200_000n, 50);
    expect(quote.merchantSats).toBe(200_000n);
    expect(quote.customerTotalSats).toBe(quote.merchantSats + quote.feeSats);
  });
});
