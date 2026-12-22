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

  it('rejects non-decimal amounts', () => {
    expect(() =>
      createPaymentRequestSchema.parse({
        amount: 100,
        storeId: '11111111-1111-4111-8111-111111111111',
      }),
    ).toThrow();
  });
});
