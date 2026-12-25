import { describe, expect, it, vi } from 'vitest';
import { processInstallmentExpiryJob } from './expiry-worker.js';

describe('processInstallmentExpiryJob', () => {
  it('delegates to installment processor with job now', async () => {
    const processExpiries = vi.fn(async () => ({ expired: ['ilp_1'] }));

    const result = await processInstallmentExpiryJob(
      { data: { nowIso: '2026-01-15T08:00:00.000Z' } },
      { processExpiries },
    );

    expect(result.expired).toEqual(['ilp_1']);
    expect(processExpiries).toHaveBeenCalledWith(new Date('2026-01-15T08:00:00.000Z'));
  });
});
