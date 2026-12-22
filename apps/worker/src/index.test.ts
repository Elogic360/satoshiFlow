import { describe, expect, it } from 'vitest';
import { listWorkerQueues, WEBHOOK_QUEUE } from './index.js';

describe('@satoshiflow/worker', () => {
  it('exports frozen queue names including webhook delivery', () => {
    const queues = listWorkerQueues();
    expect(queues).toContain('sf.webhooks.deliver');
    expect(queues).toContain('sf.outbox.relay');
    expect(queues).toContain('sf.payments.expire');
    expect(WEBHOOK_QUEUE).toBe('sf.webhooks.deliver');
  });
});
