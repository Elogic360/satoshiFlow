import { describe, expect, it } from 'vitest';
import { getHealthStatus, getReadinessStatus } from './health.js';

describe('@satoshiflow/api health', () => {
  it('returns liveness ok', () => {
    expect(getHealthStatus()).toEqual({ status: 'ok', service: 'satoshiflow-api' });
  });

  it('returns readiness with dependency checks and no secrets', async () => {
    const result = await getReadinessStatus({
      pingStore: async () => true,
      pingRedis: async () => true,
      bitcoinRpcInfo: async () => ({ chain: 'regtest' }),
    });
    expect(result.status).toBe('ready');
    expect(result.checks.map((c) => c.name).sort()).toEqual([
      'bitcoin_rpc',
      'postgres',
      'redis',
    ]);
    expect(JSON.stringify(result)).not.toMatch(/password|macaroon|CHANGE_ME|postgresql:\/\//i);
  });

  it('returns not_ready shape when store ping fails', async () => {
    const result = await getReadinessStatus({
      pingStore: async () => false,
      pingRedis: async () => true,
    });
    expect(result.status).toBe('not_ready');
  });
});
