import { describe, expect, it } from 'vitest';
import { listWorkerQueues } from './index.js';

describe('@satoshiflow/worker', () => {
  it('exposes frozen BullMQ queue names', () => {
    expect(listWorkerQueues()).toContain('sf.webhooks.deliver');
  });
});
