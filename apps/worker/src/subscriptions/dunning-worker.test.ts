import { describe, expect, it, vi } from 'vitest';
import { processDunningRetryJob } from './dunning-worker.js';

describe('processDunningRetryJob', () => {
  it('delegates to dunning processor with job now', async () => {
    const processDunning = vi.fn(async () => ({
      retried: ['sub_past'],
      expired: ['sub_grace_end'],
    }));

    const result = await processDunningRetryJob(
      { data: { nowIso: '2026-06-05T00:00:00.000Z' } },
      { processDunning },
    );

    expect(result.retried).toEqual(['sub_past']);
    expect(result.expired).toEqual(['sub_grace_end']);
    expect(processDunning).toHaveBeenCalledWith(new Date('2026-06-05T00:00:00.000Z'));
  });
});
