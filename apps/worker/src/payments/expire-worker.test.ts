import { describe, expect, it, vi } from 'vitest';
import { processExpirePaymentsJob, type ExpirePaymentsStore } from './expire-worker.js';

describe('processExpirePaymentsJob', () => {
  it('transitions expired unpaid payments to EXPIRED', async () => {
    const payment = {
      id: 'pay_old',
      merchantId: 'mer_1',
      status: 'PAYMENT_READY' as const,
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
      rail: 'LIGHTNING' as const,
    };
    const store: ExpirePaymentsStore = {
      listExpirablePayments: vi.fn(async () => [payment]),
      patchPayment: vi.fn(async () => ({ ...payment, status: 'EXPIRED' as const })),
      getBitcoinAttempt: vi.fn(async () => ({ status: 'INSTR_ISSUED' })),
      updateBitcoinAttempt: vi.fn(async () => ({})),
      getLightningAttempt: vi.fn(async () => ({ status: 'MERCHANT_INVOICE_OPEN' })),
      updateLightningAttempt: vi.fn(async () => ({})),
    };

    const result = await processExpirePaymentsJob(
      { data: { nowIso: '2026-01-01T00:00:00.000Z' } },
      { store },
    );
    expect(result.expired).toEqual(['pay_old']);
    expect(store.patchPayment).toHaveBeenCalledWith(
      'mer_1',
      'pay_old',
      expect.objectContaining({ status: 'EXPIRED' }),
    );
    expect(store.updateLightningAttempt).toHaveBeenCalledWith('pay_old', {
      status: 'EXPIRED',
    });
  });
});
