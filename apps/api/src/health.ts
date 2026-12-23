/**
 * API health helpers — liveness + readiness over Postgres, Redis, optional bitcoind.
 * Secrets and connection strings are never included in responses.
 */

import {
  assembleReadiness,
  checkBitcoinRpc,
  checkPostgres,
  checkRedis,
  liveness,
  type DependencyCheck,
  type LivenessResult,
  type ReadinessResult,
} from '@satoshiflow/observability';

export type HealthStatus = LivenessResult;

export function getHealthStatus(): HealthStatus {
  return liveness('satoshiflow-api');
}

export interface ReadinessDeps {
  pingStore: () => Promise<boolean>;
  pingRedis?: (() => Promise<boolean>) | null;
  bitcoinRpcInfo?: (() => Promise<{ chain?: string }>) | null;
  requireBitcoinRpc?: boolean;
}

export async function getReadinessStatus(deps: ReadinessDeps): Promise<ReadinessResult> {
  const checks: DependencyCheck[] = [
    await checkPostgres(deps.pingStore),
    await checkRedis(deps.pingRedis ?? (async () => true)),
    await checkBitcoinRpc(deps.bitcoinRpcInfo ?? null),
  ];
  return assembleReadiness('satoshiflow-api', checks, {
    requireBitcoinRpc: deps.requireBitcoinRpc ?? false,
  });
}

export type { ReadinessResult, DependencyCheck };
