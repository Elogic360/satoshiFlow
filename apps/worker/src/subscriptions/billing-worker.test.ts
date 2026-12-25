import { describe, expect, it, vi } from 'vitest';
import { processSubscriptionBillingJob } from './billing-worker.js';

describe('processSubscriptionBillingJob', () => {
  it('delegates to billing processor with job now', async () => {
    const processDueBilling = vi.fn(async () => ({ billed: ['sub_1', 'sub_2'] }));

    const result = await processSubscriptionBillingJob(
      { data: { nowIso: '2026-06-01T12:00:00.000Z' } },
      { processDueBilling },
    );

    expect(result.billed).toEqual(['sub_1', 'sub_2']);
    expect(processDueBilling).toHaveBeenCalledWith(new Date('2026-06-01T12:00:00.000Z'));
  });

  it('uses current time when nowIso omitted', async () => {
    const processDueBilling = vi.fn(async () => ({ billed: [] }));
    await processSubscriptionBillingJob({ data: {} }, { processDueBilling });
    expect(processDueBilling).toHaveBeenCalledWith(expect.any(Date));
  });
});
