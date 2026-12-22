/**
 * Shared liveness / readiness check helpers.
 * Readiness probes Postgres, Valkey/Redis, and optional Bitcoin RPC —
 * never returns secrets or connection strings.
 */

export type CheckStatus = 'ok' | 'error' | 'skipped';

export interface DependencyCheck {
  name: 'postgres' | 'redis' | 'bitcoin_rpc';
  status: CheckStatus;
  latency_ms?: number;
  /** Safe, non-secret detail (e.g. chain name, error class). */
  detail?: string;
}

export interface LivenessResult {
  status: 'ok';
  service: string;
}

export interface ReadinessResult {
  status: 'ready' | 'not_ready';
  service: string;
  checks: DependencyCheck[];
}

export function liveness(service: string): LivenessResult {
  return { status: 'ok', service };
}

export async function checkPostgres(
  ping: () => Promise<boolean>,
): Promise<DependencyCheck> {
  const started = Date.now();
  try {
    const ok = await ping();
    return {
      name: 'postgres',
      status: ok ? 'ok' : 'error',
      latency_ms: Date.now() - started,
      ...(ok ? {} : { detail: 'ping_failed' }),
    };
  } catch (error) {
    return {
      name: 'postgres',
      status: 'error',
      latency_ms: Date.now() - started,
      detail: error instanceof Error ? error.name : 'unknown_error',
    };
  }
}

export async function checkRedis(
  ping: () => Promise<boolean>,
): Promise<DependencyCheck> {
  const started = Date.now();
  try {
    const ok = await ping();
    return {
      name: 'redis',
      status: ok ? 'ok' : 'error',
      latency_ms: Date.now() - started,
      ...(ok ? {} : { detail: 'ping_failed' }),
    };
  } catch (error) {
    return {
      name: 'redis',
      status: 'error',
      latency_ms: Date.now() - started,
      detail: error instanceof Error ? error.name : 'unknown_error',
    };
  }
}

export async function checkBitcoinRpc(
  getInfo: (() => Promise<{ chain?: string }>) | null | undefined,
): Promise<DependencyCheck> {
  if (!getInfo) {
    return { name: 'bitcoin_rpc', status: 'skipped', detail: 'not_configured' };
  }
  const started = Date.now();
  try {
    const info = await getInfo();
    return {
      name: 'bitcoin_rpc',
      status: 'ok',
      latency_ms: Date.now() - started,
      ...(info.chain ? { detail: `chain=${info.chain}` } : {}),
    };
  } catch (error) {
    return {
      name: 'bitcoin_rpc',
      status: 'error',
      latency_ms: Date.now() - started,
      detail: error instanceof Error ? error.name : 'unknown_error',
    };
  }
}

export function assembleReadiness(
  service: string,
  checks: DependencyCheck[],
  options?: { requireBitcoinRpc?: boolean },
): ReadinessResult {
  const required = checks.filter((c) => {
    if (c.name === 'bitcoin_rpc' && !options?.requireBitcoinRpc) {
      return c.status !== 'skipped';
    }
    return c.name === 'postgres' || c.name === 'redis' || c.name === 'bitcoin_rpc';
  });

  const failed = required.some((c) => c.status === 'error');
  // Postgres + Redis are always required when present in the check list.
  const coreFailed = checks
    .filter((c) => c.name === 'postgres' || c.name === 'redis')
    .some((c) => c.status === 'error');

  return {
    status: coreFailed || failed ? 'not_ready' : 'ready',
    service,
    checks,
  };
}
