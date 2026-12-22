import { describe, expect, it } from 'vitest';
import { getHealthStatus } from './health.js';

describe('@satoshiflow/api health', () => {
  it('returns ok', () => {
    expect(getHealthStatus()).toEqual({ status: 'ok', service: 'satoshiflow-api' });
  });
});
