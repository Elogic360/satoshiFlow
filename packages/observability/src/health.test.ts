import { describe, expect, it } from 'vitest';
import {
  assembleReadiness,
  checkBitcoinRpc,
  checkPostgres,
  checkRedis,
  liveness,
} from './health.js';

describe('@satoshiflow/observability health', () => {
  it('returns liveness without dependency detail', () => {
    expect(liveness('satoshiflow-api')).toEqual({
      status: 'ok',
      service: 'satoshiflow-api',
    });
  });

  it('marks not_ready when postgres fails', async () => {
    const checks = [
      await checkPostgres(async () => false),
      await checkRedis(async () => true),
      await checkBitcoinRpc(null),
    ];
    const result = assembleReadiness('satoshiflow-api', checks);
    expect(result.status).toBe('not_ready');
    expect(result.checks.find((c) => c.name === 'postgres')?.status).toBe('error');
    expect(result.checks.find((c) => c.name === 'bitcoin_rpc')?.status).toBe('skipped');
  });

  it('is ready when postgres and redis succeed', async () => {
    const checks = [
      await checkPostgres(async () => true),
      await checkRedis(async () => true),
      await checkBitcoinRpc(async () => ({ chain: 'regtest' })),
    ];
    const result = assembleReadiness('satoshiflow-api', checks);
    expect(result.status).toBe('ready');
    expect(result.checks.every((c) => c.status === 'ok')).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/password|macaroon|secret/i);
  });
});
