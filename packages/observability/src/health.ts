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

export function bitcoinNetworkToChain(network: string): string {
  if (network === 'mainnet') return 'main';
  if (network === 'testnet') return 'test';
  return network;
}

export async function checkBitcoinRpc(
  getInfo: (() => Promise<{ chain?: string }>) | null | undefined,
  options?: { expectedChain?: string; timeoutMs?: number },
): Promise<DependencyCheck> {
  if (!getInfo) {
    return { name: 'bitcoin_rpc', status: 'skipped', detail: 'not_configured' };
  }
  const started = Date.now();
  const timeoutMs = options?.timeoutMs ?? 3_000;
  try {
    const info = await withTimeout(getInfo(), timeoutMs);
    if (options?.expectedChain && info.chain && info.chain !== options.expectedChain) {
      return {
        name: 'bitcoin_rpc',
        status: 'error',
        latency_ms: Date.now() - started,
        detail: `chain_mismatch expected=${options.expectedChain} got=${info.chain}`,
      };
    }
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

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('TimeoutError')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function assembleReadiness(
  service: string,
  checks: DependencyCheck[],
  options?: { requireBitcoinRpc?: boolean },
): ReadinessResult {
  const coreFailed = checks
    .filter((c) => c.name === 'postgres' || c.name === 'redis')
    .some((c) => c.status === 'error');

  const bitcoin = checks.find((c) => c.name === 'bitcoin_rpc');
  const bitcoinFailed = Boolean(
    options?.requireBitcoinRpc && bitcoin && bitcoin.status !== 'ok',
  );

  return {
    status: coreFailed || bitcoinFailed ? 'not_ready' : 'ready',
    service,
    checks,
  };
}
