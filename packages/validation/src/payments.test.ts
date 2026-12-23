import { describe, expect, it } from 'vitest';
import { createPaymentRequestSchema } from './payments.js';

describe('@satoshiflow/validation payments', () => {
  it('accepts a valid payment create payload', () => {
    const parsed = createPaymentRequestSchema.parse({
      amount: '100.00',
      currency: 'USD',
      storeId: '11111111-1111-4111-8111-111111111111',
      railPreference: 'AUTO',
      feeMode: 'CUSTOMER_PAYS',
      lightningFeeStrategy: 'MERCHANT_PAID_PERIODIC',
    });
    expect(parsed.amount).toBe('100.00');
  });

  it('accepts amountSats without fiat amount', () => {
    const parsed = createPaymentRequestSchema.parse({
      amountSats: '100000',
      feeMode: 'CUSTOMER_PAYS',
    });
    expect(parsed.amountSats).toBe('100000');
  });

  it('rejects non-decimal amounts', () => {
    expect(() =>
      createPaymentRequestSchema.parse({
        amount: 100,
        storeId: '11111111-1111-4111-8111-111111111111',
      }),
    ).toThrow();
  });

  it('rejects missing amount and amountSats', () => {
    expect(() => createPaymentRequestSchema.parse({ currency: 'USD' })).toThrow();
  });

  it('accepts CUSTOMER_DUAL_INVOICE lightning fee strategy', () => {
    const parsed = createPaymentRequestSchema.parse({
      amountSats: '100000',
      railPreference: 'LIGHTNING',
      lightningFeeStrategy: 'CUSTOMER_DUAL_INVOICE',
    });
    expect(parsed.lightningFeeStrategy).toBe('CUSTOMER_DUAL_INVOICE');
  });
});
